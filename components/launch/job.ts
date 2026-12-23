'use client'

import { useCallback, useEffect, useState } from 'react'
import { dec } from '@/lib/decimal'
import { apiGet } from '@/lib/hooks/useApi'
import { deriveTokenAddress, launchCurve, tickSpacing, type LaunchCurve, type PoolType } from '@/lib/launch'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

/**
 * Three ways in:
 *  - launch:  a new token and its market (token + pool in one block, then the curve)
 *  - token:   a new token only; its market can come later
 *  - market:  a market for a token that already exists (`/launch/new?token=0x…`): pool, then the curve
 */
export type Kind = 'launch' | 'token' | 'market'
export type Stage = 'waiting-token' | 'waiting-pool' | 'ready-curve' | 'waiting-curve' | 'done' | 'failed'

/** A launch under way, as this browser keeps it: a reload carries on where it was. */
export interface LaunchJob {
  kind: Kind
  stage: Stage
  name: string
  symbol: string
  tokenAddress: string
  deployTx?: string
  // market part (launch / market)
  quote?: { segment: string; address: string; symbol: string }
  curve?: LaunchCurve
  curveAmount?: string
  poolTx?: string
  poolId?: string
  curveTx?: string
  error?: string
  /** The step that stopped it. */
  failedAt?: 'token' | 'pool' | 'curve'
  /** Its deploy is in a block, whatever came after. */
  made?: boolean
  startedAt: number
}

/** What a launch is started with. `deploy` for a new token, `market` when it gets a pool and a curve. */
export interface LaunchPlan {
  kind: Kind
  name: string
  symbol: string
  supply: string
  existingToken: string | null
  deploy: Record<string, unknown> | null
  market: { quote: { segment: string; address: string; symbol: string }; curveAmount: string; startPrice: number; multiple: number; feeTier: number; poolType: PoolType; cost: string } | null
}

interface Receipt {
  success: boolean
  error: string
  data: Record<string, unknown>
}

const jobKey = (slot: string, trader: string) => `qrdx-trade:launch:${slot}:${trader.toLowerCase()}`

/** The launch this account has under way on this network, as saved; anything else there is ignored rather than rendered. */
export function savedJob(slot: string, trader: string | null): LaunchJob | null {
  if (!trader) return null
  try {
    const j: unknown = JSON.parse(localStorage.getItem(jobKey(slot, trader)) ?? 'null')
    const ok = !!j && typeof j === 'object' && (['stage', 'kind', 'symbol', 'tokenAddress'] as const).every((k) => typeof (j as LaunchJob)[k] === 'string')
    return ok ? (j as LaunchJob) : null
  } catch {
    return null
  }
}

/** The receipt, or null while the transaction waits for a block. */
async function receipt(apiBase: string, txHash: string): Promise<Receipt | null> {
  try {
    return (await apiGet<Receipt>(`${apiBase}/receipts/${txHash}`)).data
  } catch {
    return null
  }
}

/** Runs a launch: signs its operations in order, follows their receipts, and keeps where it is. */
export function useLaunchJob() {
  const w = useWallet()
  const { slot, apiBase } = useNet()
  const [job, setJob] = useState<LaunchJob | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => setJob(savedJob(slot, w.trader)), [w.trader, slot])
  const save = useCallback(
    (j: LaunchJob | null) => {
      setJob(j)
      if (!w.trader) return
      try {
        if (j) localStorage.setItem(jobKey(slot, w.trader), JSON.stringify(j))
        else localStorage.removeItem(jobKey(slot, w.trader))
      } catch {
        /* progress then lives in memory only */
      }
    },
    [w.trader, slot]
  )

  const createPool = async (m: NonNullable<LaunchPlan['market']>, tokenAddress: string, symbol: string) => {
    const curve = launchCurve({ token: tokenAddress, quote: m.quote.address, startPrice: m.startPrice, multiple: m.multiple, spacing: tickSpacing(m.feeTier) })
    const pool = await w.sendExchange({
      op: 'CREATE_POOL',
      params: { token0: curve.token0, token1: curve.token1, fee_tier: m.feeTier, pool_type: m.poolType, initial_price: curve.initialPrice, stake_amount: m.cost },
      label: `Create ${symbol}/${m.quote.symbol} pool`,
    })
    return { curve, poolTx: pool.txHash }
  }

  const start = async (plan: LaunchPlan) => {
    if (!w.trader) return
    setBusy(true)
    setMsg(null)
    let pending: LaunchJob | null = null
    const base = { kind: plan.kind, name: plan.name, symbol: plan.symbol, startedAt: Date.now() / 1000, ...(plan.market && { quote: plan.market.quote, curveAmount: plan.market.curveAmount }) }
    try {
      if (plan.kind === 'market') {
        const { curve, poolTx } = await createPool(plan.market!, plan.existingToken!, plan.symbol)
        save({ ...base, stage: 'waiting-pool', tokenAddress: plan.existingToken!, curve, poolTx })
        return
      }
      const deploy = await w.sendExchange({ op: 'TOKEN_DEPLOY', params: plan.deploy!, label: `Create ${plan.symbol} (${plan.supply} supply)` })
      if (deploy.nonce === undefined) throw new Error('This wallet version does not report the nonce it signed with. Update QRDX Wallet.')
      const tokenAddress = deriveTokenAddress(w.trader, deploy.nonce, plan.symbol)
      pending = { ...base, stage: plan.kind === 'token' ? 'waiting-token' : 'waiting-pool', tokenAddress, deployTx: deploy.txHash }
      save(pending)
      if (plan.market) {
        // Same block as the deploy: the wallet signed it with the next nonce, and the node
        // includes a sender's operations in nonce order.
        const { curve, poolTx } = await createPool(plan.market, tokenAddress, plan.symbol)
        save({ ...pending, curve, poolTx })
      }
    } catch (e) {
      const message = (e as Error).message
      setMsg(message)
      // The deploy went out: the token will exist, without a pool. Keep the record and say so.
      if (pending) save({ ...pending, stage: 'failed', failedAt: 'pool', error: `${message} ${pending.symbol} itself was already sent, so it comes without a market. You can start one now.` })
    } finally {
      setBusy(false)
    }
  }

  // Follow the receipts.
  useEffect(() => {
    // A coin whose pool was refused in the wallet is still on its way.
    const alone = job?.stage === 'failed' && job.failedAt === 'pool' && !job.made && !!job.deployTx
    if (!job || !(alone || ['waiting-token', 'waiting-pool', 'waiting-curve'].includes(job.stage))) return
    let stop = false
    const fail = (failedAt: LaunchJob['failedAt'], error: string, made = job.made) => save({ ...job, stage: 'failed', failedAt, error, made })
    const tick = async () => {
      if (alone) {
        const d = await receipt(apiBase, job.deployTx!)
        if (stop || !d) return
        return d.success ? save({ ...job, made: true }) : fail('token', `Token creation failed: ${d.error}`)
      }
      if (job.deployTx && (job.stage === 'waiting-token' || job.stage === 'waiting-pool')) {
        const d = await receipt(apiBase, job.deployTx)
        if (stop || !d) return
        if (!d.success) return fail('token', `Token creation failed: ${d.error}`)
        if (String(d.data.token_address).toLowerCase() !== job.tokenAddress) return fail('token', `The node created the token at ${String(d.data.token_address)}, not at ${job.tokenAddress}.`)
        if (job.stage === 'waiting-token') return save({ ...job, stage: 'done' })
      }
      if (job.stage === 'waiting-pool') {
        if (!job.poolTx) return
        const p = await receipt(apiBase, job.poolTx)
        if (stop || !p) return
        if (!p.success) return fail('pool', `${job.kind === 'launch' ? 'The token exists, but creating' : 'Creating'} its pool failed: ${p.error}`, true)
        save({ ...job, stage: 'ready-curve', poolId: String(p.data.pool_id) })
      } else if (job.stage === 'waiting-curve' && job.curveTx) {
        const c = await receipt(apiBase, job.curveTx)
        if (stop || !c) return
        if (!c.success) return fail('curve', `Depositing the curve failed: ${c.error}`, true)
        save({ ...job, stage: 'done' })
      }
    }
    void tick()
    // A block every 250 ms: a receipt is usually there within a second.
    const id = setInterval(tick, 1000)
    return () => {
      stop = true
      clearInterval(id)
    }
  }, [job, apiBase, save])

  /** The last step: the coins onto their curve, quoted by the node for the pool as it is now. */
  const deposit = async () => {
    if (!job?.poolId || !job.curve || !job.curveAmount || !job.quote) return
    setBusy(true)
    setMsg(null)
    try {
      const { data: q } = await apiGet<{ liquidity: string; amount0: string; amount1: string }>(
        `${apiBase}/quote/liquidity?pool=${job.poolId}&tickLower=${job.curve.tickLower}&tickUpper=${job.curve.tickUpper}&${job.curve.depositSide}=${job.curveAmount}`
      )
      const other = job.curve.depositSide === 'amount0' ? q.amount1 : q.amount0
      if (dec(other) > 0n) throw new Error(`The pool's price moved into the curve; it now wants ${other} ${job.quote.symbol} too. Add liquidity from the pool page.`)
      const tx = await w.sendExchange({
        op: 'ADD_LIQUIDITY',
        params: { pool_id: job.poolId, tick_lower: job.curve.tickLower, tick_upper: job.curve.tickUpper, amount: q.liquidity },
        label: `Deposit ${job.symbol} launch curve`,
      })
      save({ ...job, stage: 'waiting-curve', curveTx: tx.txHash })
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return { job, busy, msg, start, deposit, reset: () => save(null) }
}

'use client'

import { useMemo } from 'react'
import { useApi } from '@/lib/hooks/useApi'
import type { AccountResponse, ApiAsset, IndexPrice, LpPosition, PnlResponse } from '@/lib/types'
import { useNet } from '@/lib/wallet/WalletContext'

type Prices = { prices: Record<string, IndexPrice | null> }

/** One of the pools of GET /pools, as far as a position in it needs it. */
export interface PoolRow {
  poolId: string
  token0: ApiAsset
  token1: ApiAsset
  market: { base: ApiAsset; quote: ApiAsset; path: string }
  feeRate: string
  tick: number
  marketPrice: string | null
}

/** GET /staking/{address}. */
export interface Staked {
  stakes: { validator: string; shares: string; value: string; warming_up: { amount: string; active_from_epoch: number }[] }[]
  payouts: { id: number; kind: string; amount: string; due_epoch: number; validator: string }[]
}

export interface TokenRow {
  key: string
  asset: ApiAsset
  amount: number
  available: string
  inOrders: string
  usd: number | null
  price: IndexPrice | null
}

export interface LpRow {
  position: LpPosition
  pool: PoolRow | null
  /** What the position and its uncollected fees are worth; null when a token has no USD price. */
  usd: number | null
  feesUsd: number | null
}

/** A part of what the account owns, as the dot map and the list beside it show it. */
export interface Part {
  key: string
  label: string
  /** What it is, when it is not a token in the wallet. */
  note?: string
  usd: number
  asset?: ApiAsset
  view?: 'holdings' | 'open'
}

/** The key /prices answers a token under (native QRDX: its slug). */
const priceKey = (address: string) => (address.toUpperCase() === 'QRDX' ? 'qrdx' : address.toLowerCase())
const PQ = /^0xPQ[0-9a-fA-F]{64}$/

/** Everything the portfolio page shows of one account, valued in USD at today's prices. */
export function usePortfolio(address: string | null, a: AccountResponse | null) {
  const { apiBase } = useNet()
  const pnl = useApi<PnlResponse>(address ? `${apiBase}/accounts/${address}/pnl` : null, 30_000)
  const lp = a?.lpPositions
  const pools = useApi<{ pools: PoolRow[] }>(lp?.length ? `${apiBase}/pools` : null, 60_000)
  // Only a wallet account stakes: sub-accounts and vaults cannot.
  const staking = useApi<Staked>(address && PQ.test(address) ? `${apiBase}/staking/${address}` : null, 60_000)

  const held = useMemo(() => (a?.balances ?? []).filter((b) => Number(b.balance) > 0 || Number(b.inOrders) > 0), [a])
  const collateral = a?.perp?.collateral_token || null
  const staked = useMemo(() => {
    const s = staking.data
    if (!s) return 0
    return s.stakes.reduce((n, x) => n + Number(x.value) + x.warming_up.reduce((m, w) => m + Number(w.amount), 0), 0) + s.payouts.reduce((n, p) => n + Number(p.amount), 0)
  }, [staking.data])

  const assets = useMemo(() => {
    const keys = new Set(held.map((b) => b.asset.segment.toLowerCase()))
    if (collateral) keys.add(priceKey(collateral))
    for (const p of lp ?? []) keys.add(priceKey(p.token0)).add(priceKey(p.token1))
    if (staked > 0) keys.add('qrdx')
    return [...keys].sort().join(',')
  }, [held, collateral, lp, staked])
  const prices = useApi<Prices>(assets ? `${apiBase}/prices?assets=${assets}` : null, 30_000)

  const value = useMemo(() => {
    const p = prices.data?.prices ?? {}
    // A token is asked for by its address or its slug: read it under whichever has a price.
    const priced = (address: string, slug?: string | null) => p[priceKey(address)] ?? (slug ? p[slug.toLowerCase()] : null) ?? null
    const tokens: TokenRow[] = held.map((b) => {
      const amount = Number(b.balance) + Number(b.inOrders)
      const price = p[b.asset.segment.toLowerCase()] ?? null
      return { key: b.asset.segment, asset: b.asset, amount, available: b.balance, inOrders: b.inOrders, usd: price ? amount * Number(price.price) : null, price }
    })
    tokens.sort((x, y) => (y.usd ?? -1) - (x.usd ?? -1))
    const lpRows: LpRow[] = (lp ?? []).map((position) => {
      const pool = pools.data?.pools.find((x) => x.poolId === position.pool_id) ?? null
      const [p0, p1] = [priced(position.token0, pool?.token0.slug), priced(position.token1, pool?.token1.slug)]
      const worth = (x0: string, x1: string) => {
        if ((!p0 && Number(x0) > 0) || (!p1 && Number(x1) > 0)) return null
        return Number(x0) * Number(p0?.price ?? 0) + Number(x1) * Number(p1?.price ?? 0)
      }
      const feesUsd = worth(position.fees0, position.fees1)
      const amounts = worth(position.amount0, position.amount1)
      return { position, pool, feesUsd, usd: amounts === null || feesUsd === null ? null : amounts + feesUsd }
    })
    lpRows.sort((x, y) => (y.usd ?? -1) - (x.usd ?? -1))
    const collateralPrice = collateral ? priced(collateral) : null
    const margin = a?.perp && collateralPrice ? Number(a.perp.equity) * Number(collateralPrice.price) : 0
    const wallet = tokens.reduce((s, r) => s + (r.usd ?? 0), 0)
    const pooled = lpRows.reduce((s, r) => s + (r.usd ?? 0), 0)
    const stakedUsd = p.qrdx ? staked * Number(p.qrdx.price) : 0
    const parts: Part[] = [
      ...tokens.filter((t) => t.usd).map((t) => ({ key: t.key, label: t.asset.symbol, usd: t.usd!, asset: t.asset })),
      ...(pooled > 0 ? [{ key: '#pools', label: 'Liquidity', note: 'In pools, with uncollected fees', usd: pooled, view: 'holdings' as const }] : []),
      ...(margin > 0 ? [{ key: '#margin', label: 'Perps margin', note: 'Equity behind your positions', usd: margin, view: 'open' as const }] : []),
      ...(stakedUsd > 0 ? [{ key: '#staked', label: 'Staked QRDX', note: 'Delegated to validators', usd: stakedUsd, view: 'holdings' as const }] : []),
    ].sort((x, y) => y.usd - x.usd)
    return {
      tokens,
      lp: lpRows,
      parts,
      wallet,
      pooled,
      margin,
      staked,
      stakedUsd,
      total: wallet + pooled + margin + stakedUsd,
      unpriced: tokens.filter((t) => t.usd === null).length + lpRows.filter((r) => r.usd === null && pools.data).length,
      /** The account and its prices are in (an empty account needs none). */
      ready: !!a && (!assets || !!prices.data) && (!lp?.length || !!pools.data),
    }
  }, [held, prices.data, a, collateral, lp, pools.data, staked, assets])

  return { pnl, value, staking: staking.data }
}

export type PortfolioData = ReturnType<typeof usePortfolio>

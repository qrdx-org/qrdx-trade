'use client'

import { useMemo, useState } from 'react'
import { Nothing, PageHeader, Pill, Segment, Stats } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { PairBadge } from '@/components/trade/TokenBadge'
import { useAccount } from '@/lib/hooks/useAccount'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { dec, isAmount } from '@/lib/decimal'
import { compact, fixed, price as fmtPrice, size as fmtSize } from '@/lib/format'
import { orientPrice } from '@/lib/pairs'
import { useNodeStream } from '@/lib/hooks/useNodeStream'
import { useApi, useDebounced } from '@/lib/hooks/useApi'
import type { ApiAsset, LpPosition } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

interface PoolDetailData {
  pool_id: string
  token0: string
  token1: string
  token0Asset: ApiAsset
  token1Asset: ApiAsset
  fee_rate: string
  tick_spacing: number
  price: string
  tick: number
  liquidity: string
  positions: number
  volume: [string, string]
  paused: boolean
  ticks: { tick: number; liquidity_net: string }[]
  twap?: { price: string | null }
  market: { base: ApiAsset; quote: ApiAsset; path: string; inverted: boolean }
}

// qrdx-node constants.py EXCHANGE_MIN_TICK / EXCHANGE_MAX_TICK; prices are 1.0001^tick.
const MIN_TICK = -887272
const MAX_TICK = 887272
const LOG_BASE = Math.log(1.0001)

const RANGES = [
  { id: '1', label: '±1%', pct: 0.01 },
  { id: '5', label: '±5%', pct: 0.05 },
  { id: '20', label: '±20%', pct: 0.2 },
  { id: 'full', label: 'Full range', pct: null },
] as const

/** Range around the current tick, on the pool's tick spacing (the node refuses anything else). */
export function rangeTicks(tick: number, spacing: number, pct: number | null): [number, number] {
  if (pct === null) return [Math.ceil(MIN_TICK / spacing) * spacing, Math.floor(MAX_TICK / spacing) * spacing]
  const lo = Math.floor((tick + Math.log(1 - pct) / LOG_BASE) / spacing) * spacing
  const hi = Math.ceil((tick + Math.log(1 + pct) / LOG_BASE) / spacing) * spacing
  return [Math.max(lo, Math.ceil(MIN_TICK / spacing) * spacing), Math.min(hi === lo ? lo + spacing : hi, Math.floor(MAX_TICK / spacing) * spacing)]
}

const tickPrice = (t: number) => Math.pow(1.0001, t)

export function PoolDetail({ poolId }: { poolId: string }) {
  const { apiBase, network } = useNet()
  const w = useWallet()
  const pool = useApi<PoolDetailData>(`${apiBase}/pools/${poolId}?twap=3600`, 10_000)
  // The pool changed in a block (a swap, a deposit): re-read it.
  useNodeStream(network.nodeUrl, [`spot_pools:${poolId}`], pool.refresh, 1_000)
  const account = useAccount()
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>('5')
  const [side, setSide] = useState<0 | 1>(0)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const p = pool.data
  const [lower, upper] = useMemo(
    () => (p ? rangeTicks(p.tick, p.tick_spacing, RANGES.find((r) => r.id === range)!.pct) : [0, 0]),
    [p, range]
  )
  const debounced = useDebounced(amount, 350)
  const quotePath =
    p && isAmount(debounced) && dec(debounced) > 0n
      ? `${apiBase}/quote/liquidity?pool=${poolId}&tickLower=${lower}&tickUpper=${upper}&amount${side}=${debounced}`
      : null
  const q = useApi<{ liquidity: string; amount0: string; amount1: string; in_range: boolean }>(quotePath)

  if (pool.error && !p) {
    return <p className="p-10 text-center text-sm text-muted-foreground">{pool.error.message}</p>
  }
  if (!p) return <p className="p-10 text-center text-sm text-muted-foreground">Loading pool…</p>

  const [t0, t1] = [p.token0Asset, p.token1Asset]
  const balance = (a: ApiAsset) => (a.address && account.data?.balances.find((b) => b.asset.address === a.address)?.balance) || '0'
  const mine = (account.data?.lpPositions ?? []).filter((x) => x.pool_id === poolId)

  const problem = (() => {
    if (p.paused) return 'This pool is paused.'
    if (!isAmount(amount) || dec(amount) <= 0n) return 'Enter an amount.'
    if (q.error) return q.error.message
    if (!q.data) return 'Getting a quote…'
    if (dec(q.data.liquidity) <= 0n) return 'That amount buys no liquidity in this range.'
    if (dec(q.data.amount0) > dec(balance(t0))) return `Not enough ${t0.symbol}.`
    if (dec(q.data.amount1) > dec(balance(t1))) return `Not enough ${t1.symbol}.`
    return null
  })()

  const send = async (key: string, op: string, params: Record<string, unknown>, label: string) => {
    setBusy(key)
    setMsg(null)
    try {
      await w.sendExchange({ op, params, label })
      setMsg({ ok: true, text: 'Submitted. It executes in the next block.' })
      if (op === 'ADD_LIQUIDITY') setAmount('')
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(null)
    }
  }

  // Read as the pair's market does (QRDX in USDC), whichever way round the node keeps the pool.
  const { base, quote, inverted } = p.market
  const show = (price: string | null | undefined) => orientPrice(price, inverted)
  const ref = Number(show(p.price))
  const unit = `${quote.symbol} per ${base.symbol}`
  const [low, high] = inverted ? [1 / tickPrice(upper), 1 / tickPrice(lower)] : [tickPrice(lower), tickPrice(upper)]

  return (
    <main>
      <PageHeader
        back={{ href: '/pools', label: 'Pools' }}
        badge={<PairBadge base={base} quote={quote} size="lg" />}
        title={[{ text: `${base.symbol}/${quote.symbol}` }]}
        text={
          <>
            <span className="num text-foreground">{fixed(String(Number(p.fee_rate) * 100), 2)}%</span> on every swap, 70% of it to the liquidity in range.
            {p.paused && <span className="text-warn"> This pool is paused.</span>}
            {[t0, t1]
              .filter((a) => !a.verified)
              .map((a) => (
                <span key={a.segment} className="mt-1 block text-[13px] text-warn">
                  {a.symbol} is unverified: <span className="break-all font-mono text-xs">{a.address}</span>
                </span>
              ))}
          </>
        }
        actions={
          <>
            <Pill href={`/swap?from=${quote.segment}&to=${base.segment}`} variant="outline">
              Swap
            </Pill>
            <Pill href={p.market.path} arrow>
              Open the market
            </Pill>
          </>
        }
      >
        <Stats
          items={[
            { label: 'Price', value: fmtPrice(show(p.price), ref), sub: unit },
            { label: '1h TWAP', value: p.twap?.price ? fmtPrice(show(p.twap.price), ref) : '—', sub: unit },
            { label: 'Active liquidity', value: fixed(p.liquidity, 2), sub: 'in range now' },
            { label: 'Volume', value: compact(p.volume[inverted ? 1 : 0]), sub: `${base.symbol}, all time` },
          ]}
        />
      </PageHeader>

      <div className="mx-auto mt-10 grid w-full max-w-[1200px] grid-cols-1 gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section>
          <h2 className="text-[22px] font-medium tracking-[-0.03em]">Your positions</h2>
          {!w.trader ? (
            <div className="mt-4 rounded-xl border">
              <Nothing title="Your positions live here">Connect the QRDX Wallet to see what you have in this pool, and collect what it has earned.</Nothing>
            </div>
          ) : mine.length === 0 ? (
            <div className="mt-4 rounded-xl border">
              <Nothing title="No positions yet">Choose a range beside, and an amount. The narrower the range, the more of each fee it earns while the price is inside.</Nothing>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {mine.map((pos) => (
                <PositionCard
                  key={pos.position_id}
                  pos={pos}
                  t0={t0}
                  t1={t1}
                  market={p.market}
                  busy={busy}
                  onCollect={() => send(`c${pos.position_id}`, 'REMOVE_LIQUIDITY', { pool_id: poolId, position_id: pos.position_id, amount: '0' }, `Collect fees from ${t0.symbol}/${t1.symbol}`)}
                  onRemove={() => send(`r${pos.position_id}`, 'REMOVE_LIQUIDITY', { pool_id: poolId, position_id: pos.position_id }, `Remove ${t0.symbol}/${t1.symbol} position`)}
                />
              ))}
            </div>
          )}
        </section>

        <section className="h-fit rounded-xl border bg-card p-5 lg:sticky lg:top-6">
          <h2 className="text-[15px] font-medium tracking-tight">Add liquidity</h2>
          <div className="mt-4">
            <Segment fill label="Price range" value={range} onChange={(v) => setRange(v as typeof range)} options={RANGES.map((r) => ({ value: r.id, label: r.id === 'full' ? 'Full' : r.label }))} />
          </div>
          <p className="num mt-3 text-xs leading-relaxed text-muted-foreground">
            {range === 'full' ? '0' : fmtPrice(String(low), ref)} to {range === 'full' ? '∞' : fmtPrice(String(high), ref)} {unit}
            <span className="block">Ticks {lower} to {upper}</span>
          </p>
          <label className="field mt-4 flex h-12 items-center gap-3 px-3">
            <input value={amount} onChange={(e) => setAmount(e.target.value.trim())} inputMode="decimal" placeholder="0.00" aria-label={`${(side === 0 ? t0 : t1).symbol} amount`} className="num min-w-0 flex-1 bg-transparent text-lg" />
            <Segment
              size="xs"
              label="Deposit measured in"
              value={String(side)}
              onChange={(v) => setSide(Number(v) as 0 | 1)}
              options={[
                { value: '0', label: t0.symbol },
                { value: '1', label: t1.symbol },
              ]}
            />
          </label>
          <div className="mt-4 space-y-2 border-y py-3 text-xs">
            <Line k={`${t0.symbol} deposit`} v={q.data ? fmtSize(q.data.amount0) : '—'} sub={w.trader ? `bal ${fmtSize(balance(t0))}` : undefined} />
            <Line k={`${t1.symbol} deposit`} v={q.data ? fmtSize(q.data.amount1) : '—'} sub={w.trader ? `bal ${fmtSize(balance(t1))}` : undefined} />
            <Line k="Liquidity" v={q.data ? fixed(q.data.liquidity, 4) : '—'} />
            {q.data && !q.data.in_range && <p className="text-warn">The price is outside this range: it earns no fees until the price moves into it.</p>}
          </div>
          <div className="mt-3">
            {!w.trader ? (
              <ConnectButton className="w-full" />
            ) : (
              <Button
                className="w-full"
                disabled={!!problem || busy !== null || !w.rightNetwork}
                onClick={() =>
                  send('add', 'ADD_LIQUIDITY', { pool_id: poolId, tick_lower: lower, tick_upper: upper, amount: q.data!.liquidity }, `Add liquidity to ${t0.symbol}/${t1.symbol}`)
                }
              >
                {busy === 'add' ? 'Confirm in wallet…' : problem && problem !== 'Getting a quote…' ? problem : 'Add liquidity'}
              </Button>
            )}
          </div>
          {msg && <p className={cn('mt-2 text-xs', msg.ok ? 'text-bid' : 'text-ask')}>{msg.text}</p>}
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            The deposit is what the node charges if the price has not moved when the block executes. The receipt carries the
            position id.
          </p>
        </section>
      </div>
    </main>
  )
}

/** One end of a position's range as its market quotes it; the ends of a full-range position are 0 and ∞. */
function edge(price: string, inverted: boolean): string {
  const v = inverted ? 1 / Number(price) : Number(price)
  if (!(v > 1e-15)) return '0'
  return v > 1e15 ? '∞' : fmtPrice(orientPrice(price, inverted))
}

function PositionCard({
  pos,
  t0,
  t1,
  market,
  busy,
  onCollect,
  onRemove,
}: {
  pos: LpPosition
  t0: ApiAsset
  t1: ApiAsset
  market: PoolDetailData['market']
  busy: string | null
  onCollect: () => void
  onRemove: () => void
}) {
  return (
    <div className="num rounded-xl border bg-card p-4 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-mono text-muted-foreground">{pos.position_id.slice(0, 12)}</span>
        <span className={pos.in_range ? 'text-bid' : 'text-warn'}>{pos.in_range ? 'In range' : 'Out of range'}</span>
      </div>
      <div className="mt-1">
        Range {edge(market.inverted ? pos.price_upper : pos.price_lower, market.inverted)} to {edge(market.inverted ? pos.price_lower : pos.price_upper, market.inverted)} {market.quote.symbol} per {market.base.symbol}
      </div>
      <div className="mt-1 grid grid-cols-2 gap-1">
        <span>
          {fmtSize(pos.amount0)} {t0.symbol} + {fmtSize(pos.amount1)} {t1.symbol}
        </span>
        <span className="text-right text-bid">
          fees {fmtSize(pos.fees0)} {t0.symbol} + {fmtSize(pos.fees1)} {t1.symbol}
        </span>
      </div>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy !== null} onClick={onCollect}>
          Collect fees
        </Button>
        <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy !== null} onClick={onRemove}>
          Remove all
        </Button>
      </div>
    </div>
  )
}

function Line({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{k}</span>
      <span className="tabular">
        {v}
        {sub && <span className="ml-2 text-muted-foreground">{sub}</span>}
      </span>
    </div>
  )
}

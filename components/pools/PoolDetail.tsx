'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AddLiquidity, type Draft } from '@/components/pools/AddLiquidity'
import { PositionCard } from '@/components/pools/PositionCard'
import { RangeChart, type DepthBar } from '@/components/pools/RangeChart'
import { WhatIf } from '@/components/pools/WhatIf'
import { PANEL, showPrice, SplitBar, useOnLanded } from '@/components/earn/bits'
import { Nothing, PageHeader, Pill, Segment, Shimmer, Stats, WRAP } from '@/components/motion'
import { Section } from '@/components/portfolio/bits'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { PairBadge } from '@/components/trade/TokenBadge'
import { compact, fixed, percent, price as fmtPrice } from '@/lib/format'
import { useAccount } from '@/lib/hooks/useAccount'
import { useApi } from '@/lib/hooks/useApi'
import { useNodeStream } from '@/lib/hooks/useNodeStream'
import { amountsAt, buckets, isFull, liquidityFor, LP_SHARE, orientRange, orientTick, priceTick, rangeTicks, segments, tickPrice, tokensIn } from '@/lib/liquidity'
import { dollars } from '@/lib/portfolio'
import type { ApiAsset, CandleSeries, IndexPrice, LpPosition } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

interface PoolDetailData {
  pool_id: string
  token0Asset: ApiAsset
  token1Asset: ApiAsset
  fee_rate: string
  tick_spacing: number
  price: string
  liquidity: string
  positions: number
  paused: boolean
  ticks: { tick: number; liquidity_net: string }[]
  volume24h: string | null
  change24h: string | null
  market: { base: ApiAsset; quote: ApiAsset; path: string; inverted: boolean }
}

const SPANS = [
  { id: '1d', label: '1D', interval: '15m', limit: 96, seconds: 86_400 },
  { id: '1w', label: '1W', interval: '1h', limit: 168, seconds: 7 * 86_400 },
  { id: '1m', label: '1M', interval: '4h', limit: 180, seconds: 30 * 86_400 },
] as const

/** One pool: its price and what is in it on one chart, a range to earn in, and what you have there. */
export function PoolDetail({ poolId }: { poolId: string }) {
  const { apiBase, network } = useNet()
  const pool = useApi<PoolDetailData>(`${apiBase}/pools/${poolId}`, 10_000)
  // The pool changed in a block (a swap, a deposit): re-read it.
  useNodeStream(network.nodeUrl, [`spot_pools:${poolId}`], pool.refresh, 1_000)
  if (pool.error && !pool.data)
    return (
      <main>
        <Nothing title="This pool could not be read" action={<Pill href="/pools">All pools</Pill>}>
          {pool.error.message}
        </Nothing>
      </main>
    )
  if (!pool.data) return <Loading />
  return <Pool p={pool.data} refresh={pool.refresh} />
}

function Pool({ p, refresh }: { p: PoolDetailData; refresh: () => void }) {
  const { apiBase } = useNet()
  const w = useWallet()
  const account = useAccount()
  useOnLanded(refresh)
  const { base, quote, inverted } = p.market
  const spacing = p.tick_spacing
  const poolTick = priceTick(Number(p.price))
  const tick = orientTick(poolTick, inverted)
  const price = tickPrice(tick)

  const [range, setRange] = useState<[number, number]>(() => rangeTicks(tick, spacing, 0.2))
  const [draft, setDraft] = useState<Draft>({ side: 'base', amount: '' })
  const [span, setSpan] = useState<(typeof SPANS)[number]['id']>('1d')
  const full = isFull(range, spacing)

  // ── What the pool holds ──
  const segs = useMemo(() => segments(p.ticks), [p.ticks])
  const depth = useCallback(
    (lo: number, hi: number, n: number): DepthBar[] => {
      const [a, b] = orientRange([lo, hi], inverted)
      const out = buckets(segs, a, b, n, poolTick).map((x) => {
        const [bb, qq] = inverted ? [x.amount1, x.amount0] : [x.amount0, x.amount1]
        const [l, h] = orientRange([x.lo, x.hi], inverted)
        return { lo: l, hi: h, base: bb, quote: qq, worth: bb * price + qq }
      })
      return inverted ? out.reverse() : out
    },
    [segs, inverted, poolTick, price]
  )
  const held = useMemo(() => tokensIn(segs, poolTick), [segs, poolTick])
  const [heldBase, heldQuote] = inverted ? [held[1], held[0]] : held

  // ── What it is worth ──
  const prices = useApi<{ prices: Record<string, IndexPrice | null> }>(`${apiBase}/prices?assets=${base.segment},${quote.segment}`, 30_000)
  const [pb, pq] = [prices.data?.prices[base.segment.toLowerCase()], prices.data?.prices[quote.segment.toLowerCase()]]
  const usd = useCallback(
    (b: string, q: string): number | null => {
      if ((!pb && Number(b) > 0) || (!pq && Number(q) > 0)) return null
      return Number(b) * Number(pb?.price ?? 0) + Number(q) * Number(pq?.price ?? 0)
    },
    [pb, pq]
  )
  const inQuote = (v: number) => (pq ? dollars(v * Number(pq.price)) : `${compact(v)} ${quote.symbol}`)
  const worth = heldBase * price + heldQuote
  const volume = p.volume24h === null ? null : Number(p.volume24h)
  const fees = volume === null ? null : volume * Number(p.fee_rate) * LP_SHARE

  // ── Where the price has been ──
  const s = SPANS.find((x) => x.id === span)!
  const candles = useApi<CandleSeries>(`${apiBase}/markets/${base.segment}/${quote.segment}/candles?interval=${s.interval}&limit=${s.limit}`, 30_000)
  const history = useMemo(() => {
    if (!candles.data) return candles.error ? { from: 0, to: 1, points: [] } : null
    const to = Math.floor(Date.now() / 1000)
    const from = to - s.seconds
    // An index of another exchange is not this pool's past.
    const rows = candles.data.kind === 'market' ? candles.data.candles.filter((c) => c.t >= from && Number(c.c) > 0) : []
    return { from, to, points: rows.length ? [...rows.map((c) => ({ t: Math.min(c.t, to), tick: priceTick(Number(c.c)) })), { t: to, tick }] : [] }
  }, [candles.data, candles.error, s.seconds, tick])

  // ── Yours ──
  const value = (x: LpPosition) => (inverted ? usd(x.amount1, x.amount0) : usd(x.amount0, x.amount1)) ?? 0
  const mine = (account.data?.lpPositions ?? []).filter((x) => x.pool_id === p.pool_id).sort((a, b) => value(b) - value(a))
  const mineRanges = mine.map((x) => ({ range: orientRange([x.tick_lower, x.tick_upper], inverted), earning: x.in_range }))
  const balance = (a: ApiAsset) => (a.address && account.data?.balances.find((b) => b.asset.address === a.address)?.balance) || '0'

  // ── What the deposit would hold at another price ──
  const [lo, hi] = orientRange(range, inverted)
  const outside = tick >= range[1] || tick <= range[0]
  const typed = Number(draft.amount)
  const takesBase = tick < range[1]
  const side = takesBase && (draft.side === 'base' || tick <= range[0]) ? 'base' : 'quote'
  const L = useMemo(() => {
    const index = (side === 'base') !== inverted ? 0 : 1
    if (typed > 0 && side === draft.side) return liquidityFor(index, typed, lo, hi, poolTick) ?? 0
    const [x, y] = amountsAt(1, lo, hi, poolTick)
    const one = inverted ? y * price + x : x * price + y
    return one > 0 ? 1000 / one : 0
  }, [typed, side, draft.side, inverted, lo, hi, poolTick, price])
  const at = useCallback(
    (px: number) => {
      const [x, y] = amountsAt(L, lo, hi, orientTick(priceTick(px), inverted))
      return inverted ? { base: y, quote: x } : { base: x, quote: y }
    },
    [L, lo, hi, inverted]
  )

  // A pool this page is left open on: a new pool starts from its own price.
  useEffect(() => setRange(rangeTicks(tick, spacing, 0.2)), [p.pool_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const unit = `${quote.symbol} per ${base.symbol}`
  return (
    <main className="pb-8">
      <PageHeader
        back={{ href: '/pools', label: 'Pools' }}
        badge={<PairBadge base={base} quote={quote} size="xl" />}
        title={[{ text: `${base.symbol}/${quote.symbol}` }]}
        text={
          <>
            Every swap here pays <span className="num text-foreground">{fixed(String(Number(p.fee_rate) * 100), 2)}%</span>, and 70% of that goes to whoever has liquidity at the price it trades at.
            {p.paused && <span className="text-warn"> This pool is paused.</span>}
            {[p.token0Asset, p.token1Asset]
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
            <Pill href={p.market.path} variant="outline">
              Open the market
            </Pill>
          </>
        }
      >
        <Stats
          items={[
            { label: 'In the pool', value: inQuote(worth), sub: `${p.positions.toLocaleString()} position${p.positions === 1 ? '' : 's'}` },
            { label: 'Swapped, 24 h', value: volume === null ? '—' : inQuote(volume), sub: volume === null ? 'no history yet' : 'through this pool' },
            { label: 'Earned, 24 h', value: fees === null ? '—' : inQuote(fees), sub: 'by everyone with liquidity in range' },
            { label: 'Price', value: fmtPrice(price.toFixed(18), price), sub: p.change24h === null ? unit : `${unit}, ${percent(p.change24h)} in 24 h` },
          ]}
        />
      </PageHeader>

      <div className={cn(WRAP, 'mt-10 grid grid-cols-1 items-start gap-6 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10')}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div>
              <h2 className="text-[1.45rem] font-medium leading-tight tracking-[-0.03em] sm:text-[1.75rem]">Pick where you earn</h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">Drag the band to where you think the price will be. The bars are the tokens waiting at each price: fewer around yours, more of the fee for you.</p>
            </div>
            <Segment label="Price history" value={span} onChange={(v) => setSpan(v as typeof span)} options={SPANS.map((x) => ({ value: x.id, label: x.label }))} />
          </div>
          <div className="mt-6 rounded-2xl border bg-card p-4 sm:p-6">
            <RangeChart tick={tick} range={range} full={full} spacing={spacing} depth={depth} history={history} mine={mineRanges} onRange={setRange} base={base.symbol} quote={quote.symbol} />
          </div>
        </div>
        <aside className={PANEL}>
          <AddLiquidity
            poolId={p.pool_id}
            market={p.market}
            spacing={spacing}
            tick={tick}
            active={Number(p.liquidity)}
            paused={p.paused}
            range={range}
            full={full}
            onRange={setRange}
            draft={draft}
            onDraft={setDraft}
            balance={balance}
            usd={usd}
          />
        </aside>
      </div>

      <div className={WRAP}>
        <Section title="Your positions" text={mine.length ? 'Collect what they earned, or take out any part, whenever you like.' : undefined}>
          {!w.trader ? (
            <div className="rounded-2xl border border-dashed">
              <Nothing title="Yours show up here">Connect the QRDX Wallet to see what you have in this pool and collect what it has earned.</Nothing>
            </div>
          ) : !account.data ? (
            <Shimmer className="h-64 w-full rounded-2xl" />
          ) : !mine.length ? (
            <div className="rounded-2xl border border-dashed">
              <Nothing title="Nothing here yet">Pick a range on the chart and an amount beside it. Your position shows up here with the next block.</Nothing>
            </div>
          ) : (
            <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
              {mine.map((x) => (
                <PositionCard key={x.position_id} pos={x} market={p.market} now={price.toFixed(18)} usd={usd} />
              ))}
            </div>
          )}
        </Section>

        <Section
          title="If the price moves"
          text={
            outside
              ? 'This range is off the price for now. Drag across to see what it would hold.'
              : `A pool sells what goes up and buys what goes down, so as the price leaves, you end up with more of the weaker token. Drag across to see how much.`
          }
        >
          <WhatIf price={price} at={at} base={base.symbol} quote={quote.symbol} example={!(typed > 0 && side === draft.side)} />
        </Section>

        <Section title="What is in it">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="rounded-2xl border bg-card p-5 sm:p-6">
              <p className="text-[13px] text-muted-foreground">Tokens in every position</p>
              <SplitBar
                className="mt-5"
                tall
                label="Tokens in the pool by value"
                parts={[
                  { key: 'b', label: base.symbol, value: heldBase * price, text: compact(heldBase), look: 'full' },
                  { key: 'q', label: quote.symbol, value: heldQuote, text: compact(heldQuote), look: 'light' },
                ]}
              />
            </div>
            <div className="rounded-2xl border bg-card p-5 sm:p-6">
              <p className="text-[13px] text-muted-foreground">Who gets each fee</p>
              <SplitBar
                className="mt-5"
                tall
                label="How a swap's fee is shared"
                parts={[
                  { key: 'l', label: 'Liquidity in range', value: 70, text: '70%', look: 'full' },
                  { key: 'c', label: 'Whoever opened the pool', value: 15, text: '15%', look: 'half' },
                  { key: 't', label: 'Treasury', value: 10, text: '10%', look: 'light' },
                  { key: 'v', label: 'Validators', value: 5, text: '5%', look: 'line' },
                ]}
              />
            </div>
          </div>
          <p className="mt-5 flex items-center gap-1.5 text-xs text-muted-foreground">
            Pool <span className="font-mono">{p.pool_id}</span>
            {p.token1Asset.address && p.token1Asset.address !== 'QRDX' && <ExplorerLink id={p.token1Asset.address} />}
            <span className="num">· active liquidity {fixed(p.liquidity, 2)} · prices step {showPrice((tickPrice(spacing) - 1) * 100, 1)}% at a time</span>
          </p>
        </Section>
      </div>
    </main>
  )
}

function Loading() {
  return (
    <main aria-busy="true">
      <PageHeader back={{ href: '/pools', label: 'Pools' }} title={[{ text: 'Pool' }]} text="Reading it from the node.">
        <Shimmer className="h-[104px] w-full rounded-xl" />
      </PageHeader>
      <div className={cn(WRAP, 'mt-14 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_400px]')}>
        <Shimmer className="h-[560px] w-full rounded-2xl" />
        <Shimmer className="h-[560px] w-full rounded-2xl" />
      </div>
    </main>
  )
}

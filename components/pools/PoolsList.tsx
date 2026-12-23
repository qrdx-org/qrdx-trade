'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Search } from 'lucide-react'
import { PositionCard } from '@/components/pools/PositionCard'
import { How, SplitBar, showPrice, useOnLanded } from '@/components/earn/bits'
import { Nothing, PageHeader, Pill, Segment, Shimmer, spotlight, Stats, WRAP } from '@/components/motion'
import { Fact, Section } from '@/components/portfolio/bits'
import { PairBadge } from '@/components/trade/TokenBadge'
import { compact, fixed, percent, price as fmtPrice } from '@/lib/format'
import { useAccount } from '@/lib/hooks/useAccount'
import { useApi } from '@/lib/hooks/useApi'
import { useNodeStream } from '@/lib/hooks/useNodeStream'
import { LP_SHARE } from '@/lib/liquidity'
import { dollars } from '@/lib/portfolio'
import type { ApiAsset, IndexPrice } from '@/lib/types'
import { useNet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

export interface PoolRow {
  poolId: string
  token0: ApiAsset
  token1: ApiAsset
  market: { base: ApiAsset; quote: ApiAsset; path: string }
  feeTier: number
  feeRate: string
  tickSpacing: number
  price: string
  marketPrice: string | null
  tick: number
  liquidity: string
  positions: number
  volume: [string, string]
  paused: boolean
  /** With ?detail=1: what is in it, its shape around the price, and its last 24 h. Null where not known. */
  tokens?: [string, string] | null
  shape?: number[] | null
  volume24h?: string | null
  change24h?: string | null
}

/** A pool with its figures in dollars, where its tokens have a price. */
interface Valued {
  p: PoolRow
  inverted: boolean
  worth: number | null
  volume: number | null
  fees: number | null
}

const SORTS = [
  { id: 'worth', label: 'Largest' },
  { id: 'volume', label: 'Busiest' },
  { id: 'fees', label: 'Most earned' },
] as const
/** This many as cards; the rest as rows. */
const CARDS = 8

export function PoolsList() {
  const { apiBase, network } = useNet()
  const account = useAccount()
  const { data, error, refresh } = useApi<{ pools: PoolRow[] }>(`${apiBase}/pools?detail=1`, 15_000)
  useNodeStream(network.nodeUrl, ['spot_pools'], refresh, 4_000)
  useOnLanded(refresh)
  const [sort, setSort] = useState<(typeof SORTS)[number]['id']>('worth')
  const [q, setQ] = useState('')

  const pools = data?.pools
  const assets = useMemo(() => [...new Set((pools ?? []).flatMap((p) => [p.token0.segment, p.token1.segment]).map((s) => s.toLowerCase()))].sort().slice(0, 50).join(','), [pools])
  const prices = useApi<{ prices: Record<string, IndexPrice | null> }>(assets ? `${apiBase}/prices?assets=${assets}` : null, 30_000)
  const px = prices.data?.prices
  const valued = useMemo<Valued[]>(
    () =>
      (pools ?? []).map((p) => {
        const of = (a: ApiAsset) => (px?.[a.segment.toLowerCase()] ? Number(px[a.segment.toLowerCase()]!.price) : null)
        const [u0, u1, uq] = [of(p.token0), of(p.token1), of(p.market.quote)]
        const volume = p.volume24h != null && uq !== null ? Number(p.volume24h) * uq : null
        return {
          p,
          inverted: p.market.base.segment !== p.token0.segment,
          worth: p.tokens && u0 !== null && u1 !== null ? Number(p.tokens[0]) * u0 + Number(p.tokens[1]) * u1 : null,
          volume,
          fees: volume === null ? null : volume * Number(p.feeRate) * LP_SHARE,
        }
      }),
    [pools, px]
  )
  const sum = (k: 'worth' | 'volume' | 'fees') => (valued.some((v) => v[k] !== null) ? valued.reduce((n, v) => n + (v[k] ?? 0), 0) : null)
  const needle = q.trim().toLowerCase()
  const shown = valued
    .filter(({ p }) => !needle || `${p.market.base.symbol}/${p.market.quote.symbol} ${p.market.base.name} ${p.market.quote.name} ${p.poolId}`.toLowerCase().includes(needle))
    .sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1))
  const usdFor = (p: PoolRow) => (b: string, qt: string) => {
    const [pb, pq] = [px?.[p.market.base.segment.toLowerCase()], px?.[p.market.quote.segment.toLowerCase()]]
    if ((!pb && Number(b) > 0) || (!pq && Number(qt) > 0)) return null
    return Number(b) * Number(pb?.price ?? 0) + Number(qt) * Number(pq?.price ?? 0)
  }
  const mine = (account.data?.lpPositions ?? [])
    .map((pos) => ({ pos, v: valued.find((x) => x.p.poolId === pos.pool_id) }))
    .filter((x): x is { pos: typeof x.pos; v: Valued } => !!x.v)
    .map(({ pos, v }) => {
      const usd = usdFor(v.p)
      return { pos, v, usd, worth: (v.inverted ? usd(pos.amount1, pos.amount0) : usd(pos.amount0, pos.amount1)) ?? 0, fees: (v.inverted ? usd(pos.fees1, pos.fees0) : usd(pos.fees0, pos.fees1)) ?? 0 }
    })
    .sort((a, b) => b.worth - a.worth)
  const earning = mine.filter((m) => m.pos.in_range).length

  return (
    <main className="pb-8">
      <PageHeader
        eyebrow={`Liquidity, ${network.name}`}
        title={[{ text: 'Earn from every' }, { text: 'swap', serif: true }]}
        text="Put two tokens in a pool and other people’s swaps go through them. Each one pays a fee, and 70% of it is yours to share with everyone else at that price."
        actions={
          <>
            <Pill href="/launch" variant="outline">
              Launch a coin
            </Pill>
            <Pill href="/pools/new" arrow>
              New pool
            </Pill>
          </>
        }
      >
        <Stats
          items={[
            { label: 'In pools', value: sum('worth') === null ? '—' : dollars(sum('worth')!), sub: pools ? `${pools.length} pool${pools.length === 1 ? '' : 's'}` : undefined },
            { label: 'Swapped, 24 h', value: sum('volume') === null ? '—' : dollars(sum('volume')!), sub: 'through every pool' },
            { label: 'Earned, 24 h', value: sum('fees') === null ? '—' : dollars(sum('fees')!), sub: 'by people with liquidity' },
            { label: 'Positions', value: pools ? pools.reduce((n, p) => n + p.positions, 0).toLocaleString('en-US') : '—', sub: 'open now' },
          ]}
        />
      </PageHeader>

      <div className={WRAP}>
        {mine.length > 0 && (
          <Section
            className="mt-12 sm:mt-16"
            title="Your liquidity"
            text={
              <>
                <span className="num text-foreground">{dollars(mine.reduce((n, m) => n + m.worth, 0))}</span> in {mine.length} position{mine.length === 1 ? '' : 's'}, with <span className="num text-foreground">{dollars(mine.reduce((n, m) => n + m.fees, 0))}</span> in fees to collect.{' '}
                {earning === mine.length ? 'All of it is earning.' : `${earning} of ${mine.length} ${earning === 1 ? 'is' : 'are'} earning: the price is outside the others.`}
              </>
            }
          >
            <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
              {mine.slice(0, 4).map((m) => (
                <PositionCard key={m.pos.position_id} pos={m.pos} market={{ ...m.v.p.market, inverted: m.v.inverted }} now={m.v.p.marketPrice} usd={m.usd} link />
              ))}
            </div>
            {mine.length > 4 && (
              <p className="mt-5 text-sm">
                <Link href="/portfolio?view=holdings" className="group inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground">
                  {mine.length - 4} more in your portfolio <ArrowUpRight className="h-4 w-4 transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </Link>
              </p>
            )}
          </Section>
        )}

        <Section
          className={mine.length ? undefined : 'mt-12 sm:mt-16'}
          title="All pools"
          text="The bars are the tokens waiting at each price, from half of today’s to double it."
          right={
            valued.length > 1 && (
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="field flex h-9 items-center gap-2 rounded-full px-3.5">
                  <Search className="h-3.5 w-3.5 text-muted-foreground" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a token" aria-label="Find a pool by token" className="w-28 bg-transparent text-[13px]" />
                </label>
                <Segment label="Order" value={sort} onChange={(v) => setSort(v as typeof sort)} options={SORTS.map((s) => ({ value: s.id, label: s.label }))} />
              </div>
            )
          }
        >
          {error && !data ? (
            <div className="rounded-2xl border border-dashed">
              <Nothing title="Pools could not be read">The QRDX node did not answer. This page keeps asking.</Nothing>
            </div>
          ) : !data ? (
            <Shimmer className="h-80 w-full rounded-2xl" />
          ) : !pools!.length ? (
            <div className="rounded-2xl border border-dashed">
              <Nothing title={`No pools on ${network.name} yet`} action={<Pill href="/pools/new">Create a pool</Pill>}>
                A pool prices two tokens against each other and fills swaps alongside the order book. Open the first one: choose a pair, a fee and a starting price.
              </Nothing>
            </div>
          ) : !shown.length ? (
            <div className="rounded-2xl border border-dashed">
              <Nothing title="No pool like that" action={<Pill onClick={() => setQ('')} variant="outline">Show all</Pill>}>
                Nothing here trades “{q}”.
              </Nothing>
            </div>
          ) : (
            <>
              <div className={cn('grid grid-cols-1 gap-5', shown.length > 1 && 'md:grid-cols-2')}>
                {shown.slice(0, CARDS).map((v) => (
                  <PoolCard key={v.p.poolId} v={v} lead={shown.length === 1} />
                ))}
              </div>
              {shown.length > CARDS && <PoolRows rows={shown.slice(CARDS)} />}
            </>
          )}
        </Section>

        <Section title="How it pays" text="Three things decide what you make: how much trades, the fee, and whether the price stays where your tokens are.">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <How title="You pick a range" text="Your tokens only work between two prices you choose. Narrower means a bigger share of each fee.">
              <span className="absolute inset-y-0 rounded-lg bg-foreground/[0.07]" style={{ left: `${(4 / 13) * 100}%`, width: `${(5 / 13) * 100}%` }} />
              {[8, 13, 20, 30, 43, 55, 62, 55, 43, 30, 20, 13, 8].map((h, i) => (
                <span key={i} className="relative flex flex-1 items-end justify-center" style={{ height: '100%' }}>
                  <span className={cn('w-2.5 rounded-t-[3px]', i > 3 && i < 9 ? 'bg-foreground' : 'bg-foreground/20')} style={{ height: `${h * 1.3}%` }} />
                </span>
              ))}
            </How>
            <How title="Swaps pay you" text="The fee is taken from each swap and shared by everyone whose range the price is in. Collect it whenever you like.">
              <SplitBar tall className="relative w-full self-center" label="Each fee" parts={[{ key: 'l', label: 'Liquidity', value: 70, text: '70%', look: 'full' }, { key: 'r', label: 'Creator and network', value: 30, text: '30%', look: 'light' }]} />
            </How>
            <How title="The price can leave" text="Outside your range you earn nothing and hold only the weaker token, which can be worth less than having kept both.">
              <span className="absolute inset-y-3 left-[8%] w-[40%] rounded-md bg-foreground/10" />
              <span className="absolute inset-x-0 bottom-1/2 h-px bg-foreground/15" />
              <span className="absolute bottom-[26%] left-[72%] top-[26%] w-[3px] rounded-full bg-warn" />
            </How>
          </div>
        </Section>
      </div>
    </main>
  )
}

const usdOr = (v: number | null) => (v === null ? '—' : dollars(v))

function PoolCard({ v, lead }: { v: Valued; lead: boolean }) {
  const { p } = v
  const { base, quote } = p.market
  const now = Number(p.marketPrice)
  return (
    <Link href={`/pools/${p.poolId}`} onPointerMove={spotlight} className="spot group block rounded-2xl border bg-card p-5 transition-colors duration-300 hover:border-foreground/25 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <span className="flex min-w-0 items-center gap-3">
          <PairBadge base={base} quote={quote} size="lg" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[17px] font-medium tracking-tight">
              <span className="truncate">
                {base.symbol}/{quote.symbol}
              </span>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
            <span className="num block text-[13px] text-muted-foreground">
              {fixed(String(Number(p.feeRate) * 100), 2)}% fee
              {p.paused && <span className="text-warn"> · paused</span>}
              {(!p.token0.verified || !p.token1.verified) && <span className="text-warn"> · unverified</span>}
            </span>
          </span>
        </span>
        <span className="text-right">
          <span className="num block text-[17px] font-medium tracking-[-0.02em]">{fmtPrice(p.marketPrice)}</span>
          <span className="num block text-[13px] text-muted-foreground">{p.change24h != null ? <span className={cn(Number(p.change24h) > 0 ? 'text-bid' : Number(p.change24h) < 0 && 'text-ask')}>{percent(p.change24h)}</span> : quote.symbol}</span>
        </span>
      </div>
      <Shape shape={p.shape ?? null} now={now} tall={lead} />
      <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-foreground/[0.07] pt-5">
        <Fact k="In the pool">{v.worth === null ? '—' : dollars(v.worth)}</Fact>
        <Fact k="Swapped, 24 h">{usdOr(v.volume)}</Fact>
        <Fact k="Earned, 24 h">{usdOr(v.fees)}</Fact>
      </dl>
    </Link>
  )
}

/** What a pool holds at each price, with today's in the middle. */
function Shape({ shape, now, tall }: { shape: number[] | null; now: number; tall: boolean }) {
  if (!shape) return <div className={cn('mt-6 rounded-lg bg-foreground/[0.03]', tall ? 'h-48' : 'h-28')} />
  const top = Math.max(...shape) || 1
  return (
    <div className="mt-6" role="img" aria-label="Tokens in the pool by price, from half of today’s price to double it">
      <div className={cn('flex items-end gap-[2px] sm:gap-[3px]', tall ? 'h-48' : 'h-28')}>
        {shape.map((v, i) => (
          <span key={i} className={cn('min-h-px flex-1 rounded-t-[3px] transition-[height] duration-700 ease-out-expo', i === shape.length / 2 - 1 || i === shape.length / 2 ? 'bg-foreground' : 'bg-foreground/30')} style={{ height: `${v > 0 ? Math.max(3, (v / top) * 100) : 0}%` }} />
        ))}
      </div>
      <div className="num relative mt-2 flex justify-between text-[11px] text-muted-foreground">
        <span>{showPrice(now / 2, now)}</span>
        <span className="text-foreground">{showPrice(now)} now</span>
        <span>{showPrice(now * 2, now)}</span>
      </div>
    </div>
  )
}

function PoolRows({ rows }: { rows: Valued[] }) {
  return (
    <ul className="mt-8 border-t">
      {rows.map(({ p, worth, volume }) => (
        <li key={p.poolId} className="border-b">
          <Link href={`/pools/${p.poolId}`} className="flex items-center gap-4 px-1 py-3.5 transition-colors hover:bg-foreground/[0.03]">
            <PairBadge base={p.market.base} quote={p.market.quote} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium tracking-tight">
                {p.market.base.symbol}/{p.market.quote.symbol}
              </span>
              <span className="num block text-xs text-muted-foreground">
                {fixed(String(Number(p.feeRate) * 100), 2)}% fee{p.paused && ', paused'}
              </span>
            </span>
            <span className="num hidden text-right text-[13px] text-muted-foreground sm:block">{volume === null ? '' : `${compact(volume, '$')} in 24 h`}</span>
            <span className="num w-28 text-right text-sm font-medium">{worth === null ? `${p.positions} open` : dollars(worth)}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

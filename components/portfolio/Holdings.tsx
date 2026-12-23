'use client'

import { useId, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeftRight, ArrowUpRight } from 'lucide-react'
import { useAccounts } from '@/components/accounts/AccountsContext'
import { Nothing, Pill, Shimmer } from '@/components/motion'
import { NftImage } from '@/components/nfts/NftMedia'
import { Fact, Money, RailLabel, Section, spread, useWidth } from '@/components/portfolio/bits'
import type { LpRow, PortfolioData, Staked, TokenRow } from '@/components/portfolio/usePortfolio'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { PairBadge, TokenBadge } from '@/components/trade/TokenBadge'
import { price as fmtPrice, size as fmtSize } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { orientPrice } from '@/lib/pairs'
import { railAt, share } from '@/lib/portfolio'
import type { CandleSeries } from '@/lib/types'
import { useNet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

/** Worth a dollar by design: a chart of one says nothing. */
const DOLLARS = new Set(['USDC', 'USDT', 'DAI', 'USDS', 'PYUSD'])
const HOURS = 72
const EXCHANGES: Record<string, string> = { kraken: 'Kraken', coinbase: 'Coinbase', coingecko: 'CoinGecko' }
/** Cards for this many tokens; the rest are rows. */
const CARDS = 9
/** Uniswap v3's outermost ticks, less the widest spacing: a position from end to end. */
const FULL = 887_000

const action = 'press inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-foreground/15 px-4 text-[13px] font-medium hover:border-foreground/40'

/** What the account holds: its tokens as cards, then what is working elsewhere (pools, staking) and its NFTs. */
export function HoldingsView({ address, data, own }: { address: string; data: PortfolioData; own: boolean }) {
  const { value, staking } = data
  const priced = value.tokens.filter((t) => t.usd !== null)
  const cards = priced.slice(0, CARDS)
  const rows = [...priced.slice(CARDS), ...value.tokens.filter((t) => t.usd === null)]
  if (!value.ready) return <Shimmer className="mt-12 h-80 w-full rounded-2xl sm:mt-16" />
  return (
    <>
      <Section className="mt-12 sm:mt-16" title="Tokens" text={cards.length ? 'Dollar figures are at today’s prices, from public exchanges or this network’s own pools.' : undefined}>
        {!value.tokens.length ? (
          <div className="rounded-2xl border border-dashed">
            <Nothing title="No tokens here yet" action={own && <Pill href="/swap" arrow>Swap into a token</Pill>}>
              Tokens sent to this account, or bought with it, show up here.
            </Nothing>
          </div>
        ) : (
          <>
            {cards.length > 0 && (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {cards.map((t, i) => (
                  <TokenCard key={t.key} t={t} total={value.total} own={own} lead={i === 0 ? leadSpan(cards.length) : undefined} />
                ))}
              </div>
            )}
            {rows.length > 0 && <TokenRows rows={rows} title={cards.length ? 'Everything else' : undefined} own={own} />}
          </>
        )}
      </Section>
      {value.lp.length > 0 && (
        <Section title="Liquidity" text="Tokens at work in pools. A position earns fees while the price is inside its range." right={<Pill href="/pools" variant="outline">All pools</Pill>}>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {value.lp.map((r) => (
              <LpCard key={r.position.position_id} r={r} />
            ))}
          </div>
        </Section>
      )}
      {staking && value.staked > 0 && <Stakes s={staking} usd={value.stakedUsd} total={value.staked} own={own} />}
      <Nfts address={address} />
    </>
  )
}

/** The first card takes the width the others leave over, so the rows come out even. */
const leadSpan = (n: number) => cn(n % 2 === 1 && 'sm:col-span-2', ['lg:col-span-1', 'lg:col-span-3', 'lg:col-span-2'][n % 3])

/** Where a token trades: the first step of the route it is priced by, else against USDC. */
function marketOf(t: TokenRow): string | null {
  const r = t.price?.route
  if (r && r.length >= 2) return `${r[0]}/${r[1]}`
  return DOLLARS.has(t.asset.symbol) || t.price?.source === 'route' ? null : `${t.asset.segment}/usdc`
}

function TokenCard({ t, total, own, lead }: { t: TokenRow; total: number; own: boolean; lead?: string }) {
  const { openTransfer, accounts } = useAccounts()
  const market = marketOf(t)
  const s = t.asset
  return (
    <article className={cn('flex flex-col rounded-2xl border bg-card p-5 sm:p-6', lead)}>
      <div className="flex items-start gap-3">
        <TokenBadge asset={s} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[17px] font-medium leading-tight tracking-tight">{s.symbol}</h3>
          <p className="truncate text-[13px] text-muted-foreground">{s.verified ? s.name : <span className="text-warn">Unverified</span>}</p>
        </div>
        {s.address && s.address !== 'QRDX' && <ExplorerLink id={s.address} className="mt-1" />}
      </div>
      <Money v={t.usd} className="mt-6 block text-[1.6rem] font-medium leading-none tracking-[-0.03em]" />
      <p className="num mt-2 text-[13px] text-muted-foreground">
        <span className="money">{fmtSize(String(t.amount))}</span> {s.symbol} at ${fmtPrice(t.price?.price)}
        {Number(t.inOrders) > 0 && (
          <>
            , <span className="money">{fmtSize(t.inOrders)}</span> in orders
          </>
        )}
      </p>
      <div className="mt-5 min-h-[92px] flex-1">{market ? <Trend market={market} /> : <p className="flex h-[92px] items-end text-xs text-muted-foreground">Made to stay at one dollar{t.price?.source && t.price.source !== 'route' ? `; priced on ${EXCHANGES[t.price.source] ?? t.price.source}` : ''}.</p>}</div>
      <div className="mt-5" title="Share of everything this account owns">
        <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <span className="block h-full min-w-[3px] rounded-full bg-foreground transition-[width] duration-700 ease-out-expo" style={{ width: total > 0 ? `${(100 * t.usd!) / total}%` : 0 }} />
        </div>
        <p className="num mt-1.5 text-xs text-muted-foreground">{share(t.usd!, total)} of the account</p>
      </div>
      {own && (
        <div className="mt-5 flex flex-wrap gap-2">
          {market && (
            <Link href={`/trade/${market}`} className={action}>
              Trade
            </Link>
          )}
          <Link href={`/swap?from=${s.segment}`} className={action}>
            Swap
          </Link>
          {accounts.length > 1 && s.address && (
            <button type="button" className={action} onClick={() => openTransfer({ asset: s.address! })}>
              Move
            </button>
          )}
        </div>
      )}
    </article>
  )
}

/** A token's last three days of hourly closes, and whose they are. Point to read one. */
function Trend({ market }: { market: string }) {
  const { apiBase } = useNet()
  const { data, error } = useApi<CandleSeries>(`${apiBase}/markets/${market}/candles?interval=1h&limit=${HOURS}`, 120_000)
  const [ref, w] = useWidth<HTMLDivElement>()
  const [at, setAt] = useState<number | null>(null)
  const id = useId()
  const pts = useMemo(() => (data && data.kind !== 'none' ? data.candles.map((c) => ({ t: c.t, v: Number(c.c) })).filter((p) => p.v > 0) : []), [data])
  const H = 64
  if (error || (data && pts.length < 2)) return <p className="flex h-[92px] items-end text-xs text-muted-foreground">No price history yet.</p>
  if (!data) return <Shimmer className="h-[92px] w-full rounded-lg" />
  const [lo, hi] = [Math.min(...pts.map((p) => p.v)), Math.max(...pts.map((p) => p.v))]
  const x = (i: number) => 4 + (i / (pts.length - 1)) * Math.max(w - 8, 1)
  const y = (v: number) => (hi > lo ? 5 + (1 - (v - lo) / (hi - lo)) * (H - 10) : H / 2)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const change = (pts[pts.length - 1].v / pts[0].v - 1) * 100
  const i = at ?? pts.length - 1
  return (
    <div
      ref={ref}
      className="touch-pan-y"
      onPointerMove={(e) => setAt(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - e.currentTarget.getBoundingClientRect().left - 4) / Math.max(w - 8, 1)) * (pts.length - 1)))))}
      onPointerLeave={() => setAt(null)}
    >
      <svg width="100%" height={H} role="img" aria-label={`${data.label}, last three days: ${change.toFixed(2)}%`} className="block overflow-visible">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="hsl(var(--foreground))" stopOpacity={0.12} />
            <stop offset="1" stopColor="hsl(var(--foreground))" stopOpacity={0} />
          </linearGradient>
        </defs>
        {w > 0 && (
          <>
            <g className="curve-in">
              <path d={`${line}V${H}H4Z`} fill={`url(#${id})`} />
              <path d={line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-foreground" />
            </g>
            {at !== null && <line x1={x(i)} x2={x(i)} y1={0} y2={H} className="stroke-foreground/40" />}
            <circle cx={x(i)} cy={y(pts[i].v)} r={4} strokeWidth={2} className="fill-foreground stroke-card" />
          </>
        )}
      </svg>
      <p className="num mt-2 flex h-5 justify-between gap-3 text-xs text-muted-foreground">
        {at === null ? (
          <>
            <span>
              <span className={change > 0.005 ? 'text-bid' : change < -0.005 ? 'text-ask' : undefined}>
                {change > 0 ? '+' : ''}
                {change.toFixed(2)}%
              </span>{' '}
              in 3 days
            </span>
            <span className="truncate">{data.label}</span>
          </>
        ) : (
          <>
            <span className="text-foreground">{fmtPrice(String(pts[i].v))}</span>
            <span>{new Date(pts[i].t * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric' })}</span>
          </>
        )}
      </p>
    </div>
  )
}

function TokenRows({ rows, title, own }: { rows: TokenRow[]; title?: string; own: boolean }) {
  return (
    <div className={title ? 'mt-10' : ''}>
      {title && <h3 className="mb-2 text-[15px] font-medium tracking-tight">{title}</h3>}
      <ul className="divide-y divide-foreground/[0.07] border-y border-foreground/[0.07]">
        {rows.map((t) => (
          <li key={t.key} className="flex items-center gap-3 px-1 py-3.5 sm:px-3">
            <TokenBadge asset={t.asset} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium tracking-tight">{t.asset.symbol}</span>
              <span className="flex gap-1.5 text-xs text-muted-foreground">
                <span className="truncate">{t.asset.name}</span>
                {!t.asset.verified && <span className="shrink-0 text-warn">unverified</span>}
              </span>
            </span>
            <span className="text-right">
              <span className="num money block text-[15px] font-medium">{fmtSize(String(t.amount))}</span>
              <span className="block text-xs text-muted-foreground">{t.usd === null ? 'no dollar price' : <Money v={t.usd} />}</span>
            </span>
            {t.asset.address && <ExplorerLink id={t.asset.address} />}
            {own && (
              <Link href={`/swap?from=${t.asset.segment}`} aria-label={`Swap ${t.asset.symbol}`} title="Swap" className="press grid h-9 w-9 place-items-center rounded-full border border-foreground/15 hover:border-foreground/40">
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A liquidity position: its range as a band, with the price now on it. */
function LpCard({ r }: { r: LpRow }) {
  const { position: p, pool } = r
  const inverted = !!pool && (pool.market.base.address ?? '').toLowerCase() !== p.token0.toLowerCase()
  const full = p.tick_lower <= -FULL && p.tick_upper >= FULL
  const now = pool?.marketPrice ? Number(pool.marketPrice) : null
  const ends = [orientPrice(p.price_lower, false), orientPrice(p.price_upper, false)].map((x) => (x && Number(x) > 0 ? orientPrice(x, inverted) : null))
  const [lo, hi] = inverted ? [ends[1], ends[0]] : ends
  const [ref, w] = useWidth<HTMLDivElement>()
  const [a, b, c] = full ? [0, 1, now ? 0.5 : null] : railAt([lo ? Number(lo) : null, hi ? Number(hi) : null, now], w ? Math.min(0.2, 40 / w) : 0.12)
  // The two ends and the price now, each named under its mark.
  const names = [
    { at: a ?? 0, label: 'From', value: full ? 'any price' : lo ? fmtPrice(lo) : '0' },
    { at: b ?? 1, label: 'To', value: full ? 'any price' : hi ? fmtPrice(hi) : '∞' },
    ...(c !== null && pool?.marketPrice ? [{ at: c, label: 'Now', value: fmtPrice(pool.marketPrice) }] : []),
  ]
  const xs = w ? spread(names.map((n) => n.at * w), w) : []
  const [t0, t1] = inverted ? [[p.amount1, p.fees1], [p.amount0, p.fees0]] : [[p.amount0, p.fees0], [p.amount1, p.fees1]]
  return (
    <article className="rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3 sm:gap-4">
        <Link href={`/pools/${p.pool_id}`} className="group flex min-w-0 items-center gap-3">
          <PairBadge base={pool?.market.base} quote={pool?.market.quote} size="lg" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[15px] font-medium tracking-tight sm:text-[17px]">
              <span className="truncate">{pool ? `${pool.market.base.symbol}/${pool.market.quote.symbol}` : p.pool_id}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
            <span className={cn('block text-[13px]', p.in_range ? 'text-bid' : 'text-warn')}>
              {p.in_range ? 'Earning fees' : 'Out of range'}
              {!p.in_range && <span className="max-sm:hidden">, not earning</span>}
            </span>
          </span>
        </Link>
        <Money v={r.usd} className="text-[17px] font-medium tracking-[-0.02em] sm:text-xl" />
      </div>
      <div ref={ref} className="mt-8" role="img" aria-label={names.map((n) => `${n.label} ${n.value}`).join(', ')}>
        <div className="relative h-7">
          <span className="absolute inset-x-0 top-1/2 h-px bg-foreground/15" />
          {a !== null && b !== null && <span className={cn('absolute inset-y-1 rounded-md', p.in_range ? 'bg-bid/25' : 'bg-foreground/10')} style={{ left: `${Math.min(a, b) * 100}%`, width: `${Math.abs(b - a) * 100}%` }} />}
          {c !== null && <span className="absolute inset-y-0 w-[3px] -translate-x-1/2 rounded-full bg-foreground transition-[left] duration-700 ease-out-expo" style={{ left: `${c * 100}%` }} />}
        </div>
        <div className="relative mt-2 h-8">{w > 0 && names.map((n, i) => <RailLabel key={n.label} x={xs[i]} label={n.label} value={n.value} />)}</div>
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-foreground/[0.07] pt-5">
        <Fact k="In the pool">
          <span className="money">{fmtSize(t0[0])}</span> {pool?.market.base.symbol}
          <span className="block">
            <span className="money">{fmtSize(t1[0])}</span> {pool?.market.quote.symbol}
          </span>
        </Fact>
        <Fact k={<>Fees to collect{r.feesUsd !== null && <>, <Money v={r.feesUsd} /></>}</>}>
          <span className="money">{fmtSize(t0[1])}</span> {pool?.market.base.symbol}
          <span className="block">
            <span className="money">{fmtSize(t1[1])}</span> {pool?.market.quote.symbol}
          </span>
        </Fact>
      </dl>
    </article>
  )
}

function Stakes({ s, usd, total, own }: { s: Staked; usd: number; total: number; own: boolean }) {
  const waiting = s.payouts.reduce((n, p) => n + Number(p.amount), 0)
  return (
    <Section title="Staked" text="QRDX delegated to validators, earning a share of what they are paid." right={own && <Pill href="/stake" variant="outline">Manage stake</Pill>}>
      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <p className="num money text-[1.6rem] font-medium leading-none tracking-[-0.03em]">{fmtSize(String(total))} QRDX</p>
        <p className="mt-2 text-[13px] text-muted-foreground">
          <Money v={usd || null} />
          {waiting > 0 && (
            <>
              , <span className="num money">{fmtSize(String(waiting))}</span> QRDX on its way back
            </>
          )}
        </p>
        <ul className="mt-6 space-y-4">
          {s.stakes.map((x) => {
            const amount = Number(x.value) + x.warming_up.reduce((n, y) => n + Number(y.amount), 0)
            return (
              <li key={x.validator}>
                <p className="mb-1.5 flex justify-between gap-4 text-[13px]">
                  <span className="truncate font-mono text-xs leading-5 text-muted-foreground">
                    {x.validator.slice(0, 10)}…{x.validator.slice(-6)}
                  </span>
                  <span className="num money font-medium">{fmtSize(String(amount))}</span>
                </p>
                <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
                  <span className="block h-full min-w-[3px] rounded-full bg-foreground" style={{ width: `${total > 0 ? (100 * amount) / total : 0}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </Section>
  )
}

interface Nft {
  collection: string
  token_id: string
  uri: string | null
  name: string | null
  collection_name: string | null
  listing: { live: boolean; priceDisplay?: string } | null
}
const NFTS = 12

function Nfts({ address }: { address: string }) {
  const { apiBase } = useNet()
  const { data } = useApi<{ items: Nft[] }>(/^0xPQ/.test(address) ? `${apiBase}/nfts/accounts/${address}` : null, 60_000)
  const [all, setAll] = useState(false)
  if (!data?.items.length) return null
  const items = all ? data.items : data.items.slice(0, NFTS)
  return (
    <Section title="NFTs" text={`${data.items.length.toLocaleString('en-US')} held. Not counted in the account’s value.`} right={<Pill href="/nfts" variant="outline">NFT market</Pill>}>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-5 lg:grid-cols-6">
        {items.map((n) => (
          <li key={`${n.collection}:${n.token_id}`}>
            <Link href={`/nfts/${n.collection}?item=${n.token_id}`} className="group block">
              <span className="block overflow-hidden rounded-xl border">
                <NftImage uri={n.uri} name={n.name ?? `#${n.token_id}`} rounded="rounded-none" className="transition-transform duration-700 ease-out-expo group-hover:scale-[1.04]" />
              </span>
              <span className="mt-2 block truncate text-[13px] font-medium">{n.name ?? `#${n.token_id}`}</span>
              <span className="block truncate text-xs text-muted-foreground">{n.listing?.live ? 'For sale' : n.collection_name}</span>
            </Link>
          </li>
        ))}
      </ul>
      {data.items.length > NFTS && (
        <div className="mt-8 flex justify-center">
          <Pill variant="outline" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${data.items.length}`}
          </Pill>
        </div>
      )}
    </Section>
  )
}

'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Block, PageHeader, Pill, Stats } from '@/components/motion'
import { MarketList } from '@/components/trade/MarketSelector'
import { PairBadge, TokenBadge } from '@/components/trade/TokenBadge'
import { VERIFIED_ASSETS } from '@/lib/assets'
import { dec, mul, div, str } from '@/lib/decimal'
import { compact, percent, price as fmtPrice, tone, usd } from '@/lib/format'
import { useNodeStream } from '@/lib/hooks/useNodeStream'
import { useApi } from '@/lib/hooks/useApi'
import type { IndexPrice, Launch, MarketsResponse, SpotMarket } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useNet } from '@/lib/wallet/WalletContext'
import { PriceHalftone } from './PriceHalftone'

/** A spot market's 24 h volume in USD: quote volume ÷ price × the base's USD price. Null when any part is unknown. */
function volumeUsd(m: SpotMarket): string | null {
  if (!m.volume24h || !m.last || !m.baseUsd || dec(m.last) <= 0n) return null
  return str(mul(div(dec(m.volume24h), dec(m.last)), dec(m.baseUsd.price)))
}

export function MarketsTable() {
  const { apiBase, network, slot } = useNet()
  const markets = useApi<MarketsResponse>(`${apiBase}/markets`, 10_000)
  // Any market's ticker moved in a block: re-read the list (at most every 2 s).
  useNodeStream(network.nodeUrl, ['tickers'], markets.refresh, 3_000)
  const prices = useApi<{ prices: Record<string, IndexPrice | null> }>(`${apiBase}/prices`, 30_000)
  const launches = useApi<{ launches: Launch[] }>(`${apiBase}/launches?limit=12`, 30_000)
  const listed = VERIFIED_ASSETS.filter((a) => {
    const p = prices.data?.prices[a.slug]
    return p && p.source !== 'route'
  })

  const spot = useMemo(() => (markets.data?.spot ?? []).filter((m) => m.status === 'live'), [markets.data])
  const summary = useMemo(() => {
    let vol = 0n
    let priced = 0
    for (const m of spot) {
      const v = volumeUsd(m)
      if (v) {
        vol += dec(v)
        priced++
      }
    }
    for (const m of markets.data?.perps ?? []) {
      if (m.volume24h && Number(m.volume24h) > 0) {
        vol += dec(m.volume24h)
        priced++
      }
    }
    return {
      volume: priced ? str(vol) : null,
      community: spot.filter((m) => !m.base.verified).length,
    }
  }, [spot, markets.data])
  // Spot and perpetual markets side by side. A perp's volume is already in USD (its quote).
  const rows = useMemo<Mini[]>(
    () => [
      ...spot.map((m) => ({ id: m.id, path: m.path, badge: <PairBadge base={m.base} quote={m.quote} size="sm" />, name: m.base.symbol, tail: `/${m.quote.symbol}`, last: m.last, change: m.change24h, volume: m.volume24h, volumeUsd: volumeUsd(m) })),
      ...(markets.data?.perps ?? []).map((m) => ({
        id: m.id,
        path: m.path,
        badge: <TokenBadge asset={m.baseAsset ?? { symbol: m.symbol, color: '#64748b', verified: true }} size="sm" />,
        name: m.symbol,
        tail: '-PERP',
        last: m.markPrice,
        change: m.change24h,
        volume: m.volume24h,
        volumeUsd: m.volume24h,
      })),
    ],
    [spot, markets.data]
  )
  const topVolume = useMemo(() => rows.filter((m) => Number(m.volume ?? 0) > 0).sort((a, b) => Number(b.volumeUsd ?? 0) - Number(a.volumeUsd ?? 0)).slice(0, 4), [rows])
  const movers = useMemo(
    () => rows.filter((m) => m.change !== null && Number(m.change) !== 0).sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change))).slice(0, 4),
    [rows]
  )
  const fresh = (launches.data?.launches ?? []).filter((l) => l.market).slice(0, 4)
  // The header's chart: the first perpetual (BTC on QRDX networks).
  const lead = markets.data?.perps[0] ?? null

  return (
    <div>
      <PageHeader
        eyebrow={slot === 'test' ? `${network.name}, test tokens` : network.name}
        title={[{ text: 'Every market,' }, { text: 'on chain', serif: true }]}
        text="Spot pairs and perpetuals on the QRDX chain. Order books, pool prices and fills come from the chain itself; USD index prices from public exchanges are marked as reference."
        actions={
          <>
            <Pill href="/launch" variant="outline">
              Launch a coin
            </Pill>
            <Pill href={spot[0]?.path ?? '/trade/qrdx/usdc'} arrow>
              Open the terminal
            </Pill>
          </>
        }
      >
        {lead && <PriceHalftone apiBase={apiBase} market={lead} className="mb-8" />}
        <Stats
          items={[
            { label: '24h volume', value: summary.volume ? usd(summary.volume) : markets.data ? '$0' : '—', sub: 'at USD reference prices', title: "Spot at each base asset's USD price, plus perpetuals" },
            { label: 'Spot markets', value: markets.data ? String(spot.length) : '—', sub: 'books and pools' },
            { label: 'Perpetuals', value: markets.data ? String(markets.data.perps.length) : '—', sub: 'on mark price' },
            { label: 'Community coins', value: markets.data ? String(summary.community) : '—', sub: 'launched by anyone' },
          ]}
        />
      </PageHeader>

      <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-8">
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          <Highlight title="Most traded" empty="No trades in the last 24 hours.">
            {topVolume.map((m) => (
              <MiniRow key={m.id} m={m} right={<span className="num text-muted-foreground">{m.volumeUsd ? compact(m.volumeUsd, '$') : compact(m.volume)}</span>} />
            ))}
          </Highlight>
          <Highlight title="Biggest moves, 24h" empty="No market has a day of prices yet.">
            {movers.map((m) => (
              <MiniRow key={m.id} m={m} right={<span className={cn('num font-medium', tone(m.change))}>{percent(m.change)}</span>} />
            ))}
          </Highlight>
          <Highlight
            title="New coins"
            href="/launch"
            empty={
              <>
                No coin has launched on {network.name} yet.{' '}
                <Link href="/launch" className="font-medium text-foreground hover:underline">
                  Launch the first
                </Link>
              </>
            }
          >
            {fresh.map((l) => (
              <Link key={l.token.segment} href={l.market!.path} className="flex items-center justify-between rounded-lg px-2 py-2 text-[13px] transition-colors hover:bg-foreground/[0.05]">
                <span className="flex min-w-0 items-center gap-2">
                  <TokenBadge asset={l.token} size="sm" />
                  <span className="truncate font-medium">{l.token.symbol}</span>
                  <span className="truncate text-xs text-muted-foreground">{l.token.name}</span>
                </span>
                <span className="num shrink-0 text-xs text-muted-foreground">
                  {l.market!.priceUsd ? `$${fmtPrice(l.market!.priceUsd, Number(l.market!.priceUsd))}` : `${fmtPrice(l.market!.price)} ${l.market!.quote.symbol}`}
                </span>
              </Link>
            ))}
          </Highlight>
        </div>

        <section className="mt-4 overflow-hidden rounded-xl border bg-card">
          <MarketList dense={false} />
        </section>

        <Block label="Index prices" right="Reference only, not QRDX order-book prices">
          <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:grid-cols-4">
            {listed.map((a) => {
              const p = prices.data!.prices[a.slug]!
              return (
                <div key={a.slug} className="flex items-center gap-3 bg-card px-4 py-3.5">
                  <TokenBadge asset={{ symbol: a.symbol, color: a.color, verified: true, slug: a.slug }} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">{a.symbol}</span>
                      <span className="num">{usd(p.price)}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span className="capitalize">{p.source}</span>
                      <span className={cn('num', tone(p.change24h))}>{percent(p.change24h)}</span>
                    </div>
                  </div>
                </div>
              )
            })}
            {prices.error && !prices.data && <p className="text-xs text-muted-foreground">Index prices unavailable.</p>}
          </div>
        </Block>
      </div>
    </div>
  )
}

function Highlight({ title, href, empty, children }: { title: string; href?: string; empty: React.ReactNode; children: React.ReactNode }) {
  const none = !(Array.isArray(children) ? children.length : children)
  return (
    <div className="flex flex-col rounded-xl border bg-card p-3">
      <div className="mb-1 flex items-center justify-between px-2 pb-1 pt-1">
        <h3 className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{title}</h3>
        {href && (
          <Link href={href} className="group flex items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
            All <ArrowUpRight className="h-3 w-3 transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>
      {none ? <p className="flex flex-1 items-center justify-center px-4 py-7 text-center text-[13px] leading-relaxed text-muted-foreground">
          <span>{empty}</span>
        </p> : children}
    </div>
  )
}

interface Mini {
  id: string
  path: string
  badge: React.ReactNode
  name: string
  tail: string
  last: string | null
  change: string | null
  volume: string | null
  volumeUsd: string | null
}

function MiniRow({ m, right }: { m: Mini; right: React.ReactNode }) {
  return (
    <Link href={m.path} className="flex items-center justify-between rounded-lg px-2 py-2 text-[13px] transition-colors hover:bg-foreground/[0.05]">
      <span className="flex items-center gap-2">
        {m.badge}
        <span className="font-medium">
          {m.name}
          <span className="text-muted-foreground">{m.tail}</span>
        </span>
      </span>
      <span className="flex items-center gap-3 text-xs">
        <span className="num">{fmtPrice(m.last)}</span>
        {right}
      </span>
    </Link>
  )
}

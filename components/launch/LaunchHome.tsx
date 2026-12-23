'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Search } from 'lucide-react'
import { How, SplitBar, useOnLanded } from '@/components/earn/bits'
import { CoinCard, CurveBars, type CoinView } from '@/components/launch/CoinCard'
import { CurveChart, FirstBuy } from '@/components/launch/CurveChart'
import { savedJob, type LaunchJob } from '@/components/launch/job'
import { MyTokens } from '@/components/launch/MyTokens'
import { Nothing, PageHeader, Pill, Segment, Shimmer, Stats, WRAP } from '@/components/motion'
import { Section } from '@/components/portfolio/bits'
import { compact, timeAgo } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import type { Launch } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

const SORTS = [
  { value: 'new', label: 'Newest' },
  { value: 'cap', label: 'Largest' },
  { value: 'volume', label: 'Busiest' },
] as const
type Sort = (typeof SORTS)[number]['value']
const PAGE = 24

export const viewOf = (l: Launch): CoinView => ({
  asset: l.token,
  address: l.token.address,
  creator: l.creator,
  createdAt: l.createdAt,
  supply: l.totalSupply,
  fixedSupply: l.fixedSupply,
  freezable: l.freezable,
  description: l.description,
  href: l.market?.path ?? null,
  market: l.market && { unit: l.market.quote.symbol, cap: l.market.marketCap, capUsd: l.market.marketCapUsd, price: l.market.price, change24h: l.market.change24h, volume24h: l.market.volume24h, curve: l.market.curve },
})

/** The launchpad: the coins people have made, yours to look after, and how a launch works. Making one is /launch/new. */
export function LaunchHome() {
  const { apiBase, network, slot } = useNet()
  const w = useWallet()
  const { costs } = useFeatures()
  const { data, error, refresh } = useApi<{ launches: Launch[]; height: number | null }>(`${apiBase}/launches?limit=200`, 10_000)
  useOnLanded(refresh)
  const [sort, setSort] = useState<Sort>('new')
  const [only, setOnly] = useState<'all' | 'trading'>('all')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [job, setJob] = useState<LaunchJob | null>(null)
  useEffect(() => setJob(savedJob(slot, w.trader)), [slot, w.trader])

  const all = data?.launches
  const trading = all?.filter((l) => l.market) ?? []
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const num = (v: string | null | undefined) => Number(v ?? 0)
    return (all ?? [])
      .filter((l) => (only === 'all' || l.market) && (!needle || `${l.token.name} ${l.token.symbol} ${l.token.address} ${l.creator}`.toLowerCase().includes(needle)))
      .sort((a, b) =>
        sort === 'cap'
          ? num(b.market?.marketCapUsd ?? b.market?.marketCap) - num(a.market?.marketCapUsd ?? a.market?.marketCap)
          : sort === 'volume'
            ? num(b.market?.volume24h) - num(a.market?.volume24h)
            : b.createdHeight - a.createdHeight
      )
  }, [all, sort, only, q])
  const burn = costs.poolBurnSubsidized ? `${Number(costs.poolBurnSubsidized).toLocaleString('en-US')} QRDX` : null

  return (
    <main className="pb-8">
      <PageHeader
        eyebrow={`Launchpad, ${network.name}`}
        title={[{ text: 'Launch a' }, { text: 'coin', serif: true }]}
        text="Name it, choose where its price starts, and people can buy it from the next block. No code, no contract to deploy."
        actions={
          <Pill href="/launch/new" arrow>
            Create a coin
          </Pill>
        }
      >
        <Stats
          items={[
            { label: 'Coins', value: all ? (all.length === 200 ? '200+' : String(all.length)) : '—', sub: 'made by the community' },
            { label: 'Trading', value: all ? String(trading.length) : '—', sub: 'with a market of their own' },
            { label: 'Latest', value: all?.[0]?.createdAt ? <span suppressHydrationWarning>{timeAgo(all[0].createdAt)}</span> : '—', sub: all?.[0]?.token.name },
            { label: 'Cost to launch', value: burn ?? '—', sub: 'or only gas, without a market' },
          ]}
        />
      </PageHeader>

      <div className={WRAP}>
        {job && job.stage !== 'done' && (
          <Link href="/launch/new" className="group mt-10 flex items-center justify-between gap-4 rounded-2xl border border-foreground/30 bg-card px-5 py-4 transition-colors hover:border-foreground">
            <span>
              <span className="block text-[15px] font-medium tracking-tight">{job.stage === 'failed' ? `The launch of ${job.symbol} stopped` : job.stage === 'ready-curve' ? `${job.symbol} needs one more signature` : `${job.symbol} is launching`}</span>
              <span className="text-[13px] text-muted-foreground">{job.stage === 'failed' ? 'See what happened, and what to do next.' : 'Pick up where you left off.'}</span>
            </span>
            <ArrowRight className="h-4 w-4 transition-transform duration-500 ease-out-expo group-hover:translate-x-1" />
          </Link>
        )}

        <MyTokens launches={all ?? []} />

        <Section
          title="Community coins"
          text="Anyone can make one, under any name, and nobody checks them. Look at the address, and at what its creator can still do, before you buy."
          right={
            (all?.length ?? 0) > 3 && (
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="field flex h-9 items-center gap-2 rounded-full px-3.5">
                  <Search className="h-3.5 w-3.5 text-muted-foreground" />
                  <input value={q} onChange={(e) => (setQ(e.target.value), setShown(PAGE))} placeholder="Find a coin" aria-label="Find a coin by name, ticker or address" className="w-28 bg-transparent text-[13px]" />
                </label>
                <Segment label="Which coins" value={only} onChange={(v) => setOnly(v)} options={[{ value: 'all', label: 'All' }, { value: 'trading', label: 'Trading' }]} />
                <Segment label="Order" value={sort} onChange={(v) => setSort(v)} options={SORTS} />
              </div>
            )
          }
        >
          {!all ? (
            error ? (
              <Box title="The coins could not be read">The {network.name} node did not answer. This page keeps asking.</Box>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy>
                {[0, 1, 2].map((i) => (
                  <Shimmer key={i} className="h-64 rounded-2xl" />
                ))}
              </div>
            )
          ) : !all.length ? (
            <Box title={`No coins on ${network.name} yet`} action={<Pill href="/launch/new">Make the first one</Pill>}>
              It shows up here as soon as its block lands, with its price and how far along its curve it is.
            </Box>
          ) : !rows.length ? (
            <Box title={q ? `Nothing like “${q}”` : 'None of them is trading yet'} action={<Pill variant="outline" onClick={() => (setQ(''), setOnly('all'))}>Show all</Pill>}>
              {q ? 'Search by name, ticker, or the address of the coin or its creator.' : 'Whoever holds a coin can start its market.'}
            </Box>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {rows.slice(0, shown).map((l) => (
                  <CoinCard key={l.token.segment} c={viewOf(l)}>
                    {!l.market && (
                      <Link href={`/launch/new?token=${l.token.address}`} className="group/l mt-4 inline-flex items-center gap-1 text-[13px] font-medium">
                        Start its market <ArrowRight className="h-3.5 w-3.5 transition-transform duration-500 ease-out-expo group-hover/l:translate-x-0.5" />
                      </Link>
                    )}
                  </CoinCard>
                ))}
                {rows.length < 3 && !q && <NewCard wide={rows.length === 1} />}
              </div>
              {rows.length > shown && (
                <div className="mt-8 flex justify-center">
                  <Pill variant="outline" onClick={() => setShown((n) => n + PAGE)}>
                    Show {Math.min(PAGE, rows.length - shown)} more
                  </Pill>
                </div>
              )}
            </>
          )}
        </Section>

        <Section title="The price climbs a curve" text="All of a new coin waits in its own pool, cheapest first. Each buy takes the next ones and the price moves up. A sale moves it back down. Drag to see it happen.">
          <Try />
        </Section>

        <Section title="What happens when you launch" text="Three signatures, a few blocks from start to finish. Then it trades like everything else here.">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <How title="You make it" text="A name, a ticker and how many there are. Keep some for yourself if you like: everyone can see how much.">
              <SplitBar tall className="w-full self-center" label="An example split" parts={[{ key: 'c', label: 'For sale', value: 90, text: '90%', look: 'full' }, { key: 'k', label: 'Yours', value: 10, text: '10%', look: 'line' }]} />
            </How>
            <How title="It goes on its curve" text="Your coins wait in a pool in your name. You can take them back out, and buyers can see whether you have.">
              <CurveBars sold={0.4} className="h-24 w-full max-w-[240px]" />
            </How>
            <How title="It trades everywhere" text="Swaps, the order book and other people’s pools, from the first block. You earn from every swap through your curve.">
              <span className="flex items-center gap-3 self-center">
                {['Swap', 'Book', 'Pools'].map((t) => (
                  <span key={t} className="grid h-16 w-16 place-items-center rounded-full border border-foreground/25 text-[13px] font-medium">
                    {t}
                  </span>
                ))}
              </span>
            </How>
          </div>
        </Section>
      </div>
    </main>
  )
}

/** The place the next coin takes, while there are few. */
function NewCard({ wide }: { wide: boolean }) {
  return (
    <Link href="/launch/new" className={cn('group flex min-h-56 flex-col items-start justify-between rounded-2xl border border-dashed border-foreground/20 p-5 transition-colors hover:border-foreground/50', wide && 'lg:col-span-2')}>
      <CurveBars sold={0} className="h-20 w-full opacity-70 transition-opacity duration-500 group-hover:opacity-100" />
      <span>
        <span className="flex items-center gap-1.5 text-[17px] font-medium tracking-tight">
          Yours could be next <ArrowRight className="h-4 w-4 transition-transform duration-500 ease-out-expo group-hover:translate-x-1" />
        </span>
        <span className="mt-1 block text-[13px] text-muted-foreground">Create a coin and its market in one go.</span>
      </span>
    </Link>
  )
}

const CAPS = [1000, 5000, 25_000]

/** A curve to play with: a made-up coin, and labelled as one. */
function Try() {
  const [cap, setCap] = useState(5000)
  const [multiple, setMultiple] = useState(100)
  const supply = 1e9
  const curve = useMemo(() => ({ supply, from: cap / supply, to: (cap * multiple) / supply }), [cap, multiple])
  return (
    <div className="rounded-2xl border bg-card p-5 sm:p-8">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <p className="text-[13px] text-muted-foreground">
          An example: a made-up coin with <span className="num">1B</span> supply, priced in dollars.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Segment label="Worth at the start" value={String(cap)} onChange={(v) => setCap(Number(v))} options={CAPS.map((c) => ({ value: String(c), label: `$${compact(c).replace('.00', '')}` }))} />
          <Segment label="Curve ends at" value={String(multiple)} onChange={(v) => setMultiple(Number(v))} options={[10, 100, 1000].map((m) => ({ value: String(m), label: `${m.toLocaleString('en-US')}×` }))} />
        </div>
      </div>
      <CurveChart curve={curve} supply={supply} unit="USD" usd={1} start={0.7} />
      <FirstBuy curve={curve} supply={supply} unit="USD" coin="coins" fee={0.01} usd={null} />
    </div>
  )
}

function Box({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed">
      <Nothing className="py-20" title={title} action={action}>
        {children}
      </Nothing>
    </div>
  )
}

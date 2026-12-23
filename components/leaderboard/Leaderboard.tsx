'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowRight, ChevronDown, Search } from 'lucide-react'
import { How, Ring } from '@/components/earn/bits'
import { Collapse, Nothing, PageHeader, Pill, Segment, Shimmer, spotlight, Stats, WRAP } from '@/components/motion'
import { CopyIcon, Fact, Section, toneOf } from '@/components/portfolio/bits'
import { PnlCurve } from '@/components/portfolio/PnlCurve'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { shortAddress } from '@/lib/assets'
import { compact } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import type { LeaderRow } from '@/lib/leaders'
import { dollars, pnlCurve, type RangeId } from '@/lib/portfolio'
import type { PnlResponse } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { Field } from './Field'

const WINDOWS = [
  { id: 'day', label: '24H', span: 'in the last 24 hours', range: '24h' },
  { id: 'week', label: '7D', span: 'in the last 7 days', range: '7d' },
  { id: 'month', label: '30D', span: 'in the last 30 days', range: '30d' },
  { id: 'all', label: 'All time', span: 'so far', range: 'all' },
] as const
type Window = (typeof WINDOWS)[number]['id']
type Metric = 'pnl' | 'volume'
type Market = 'spot' | 'perps'

interface Board {
  market: Market
  window: Window
  metric: Metric
  rows: LeaderRow[]
  /** Spot: every trader counted (rows may be fewer), the trades they made, and how far back those go. */
  traders?: number
  trades?: number
  from?: number | null
  truncated?: boolean
}
const PAGE = 25
/** The board's columns, for its heading and its rows. */
const GRID = 'grid-cols-[2rem_minmax(0,1fr)_auto_1rem] gap-x-3 px-2 sm:grid-cols-[2.5rem_minmax(0,1fr)_minmax(120px,1.2fr)_8.5rem_7rem_5rem_1rem] sm:gap-x-5 sm:px-3'

/**
 * Who trades best: spot traders counted from the node's trades, perps traders as the node ranks them.
 * The whole field at once, then the first three, then everyone, each of whom opens to their own curve.
 */
export function Leaderboard() {
  const { apiBase, network } = useNet()
  const w = useWallet()
  const router = useRouter()
  const params = useSearchParams()
  const { history, known } = useFeatures()
  const market: Market = params.get('market') === 'perps' ? 'perps' : 'spot'
  const span: Window = WINDOWS.find((x) => x.id === params.get('window'))?.id ?? 'week'
  const metric: Metric = params.get('by') === 'volume' ? 'volume' : 'pnl'
  const go = (next: { market?: Market; window?: Window; by?: Metric }) => {
    const q = new URLSearchParams({ market, window: span, by: metric, ...next })
    router.replace(`/leaderboard?${q}`, { scroll: false })
  }

  const board = useApi<Board>(history ? `${apiBase}/leaderboard?market=${market}&window=${span}&metric=${metric}&limit=${market === 'spot' ? 500 : 100}` : null, 30_000)
  const [open, setOpen] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => (setOpen(null), setShown(PAGE)), [market, span, metric])

  const d = board.data
  const rows = useMemo(() => d?.rows ?? [], [d])
  // Perps results are in the market's collateral, which has no sign of its own.
  const money: Say = market === 'spot' ? whole : (v: number, signed = false) => `${signed && v > 0 ? '+' : v < 0 ? '-' : ''}${compact(Math.abs(v))}`
  const words = WINDOWS.find((x) => x.id === span)!
  const me = w.trader?.toLowerCase() ?? null
  const mine = me ? rows.findIndex((r) => r.account.toLowerCase() === me) : -1
  const [up, down] = [rows.filter((r) => (r.pnl ?? 0) > 0).length, rows.filter((r) => (r.pnl ?? 0) < 0).length]
  const best = Math.max(1, ...rows.map((r) => Math.abs((metric === 'pnl' ? r.pnl : r.volume) ?? 0)))
  const ranked = useMemo(() => rows.map((r, i) => ({ r, i })), [rows])
  const needle = q.trim().toLowerCase()
  const found = needle ? ranked.filter(({ r }) => r.account.toLowerCase().includes(needle)) : ranked
  const total = d?.traders ?? rows.length

  /** Open one trader's row, wherever it is in the list, and bring it into view. */
  const pick = (account: string) => {
    const at = rows.findIndex((r) => r.account === account)
    setQ('')
    setShown((n) => Math.max(n, Math.ceil((at + 1) / PAGE) * PAGE))
    setOpen(account)
    requestAnimationFrame(() => list.current?.querySelector(`[data-account="${account}"]`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
  }

  return (
    <main className="pb-8">
      <PageHeader
        eyebrow={`Leaderboard, ${network.name}`}
        title={[{ text: 'Who trades it' }, { text: 'best', serif: true }]}
        text={market === 'spot' ? 'Everyone who has traded here, and how it went for them. Counted from the trades on the chain, so nobody can leave out the bad ones.' : 'Everyone who has closed a perpetuals trade, by what they kept after fees. A position counts once it closes.'}
        actions={
          <Segment
            label="Market"
            value={market}
            onChange={(v) => go({ market: v })}
            options={[
              { value: 'spot', label: 'Spot' },
              { value: 'perps', label: 'Perps' },
            ]}
          />
        }
      >
        <Stats
          items={[
            { label: 'Traders', value: d ? total.toLocaleString('en-US') : '—', sub: words.span },
            { label: 'Ahead', value: d ? up.toLocaleString('en-US') : '—', sub: d && rows.length ? `${Math.round((up / rows.length) * 100)}% of them made something` : 'made something' },
            { label: 'Behind', value: d ? down.toLocaleString('en-US') : '—', sub: 'lost something' },
            { label: 'Trades', value: d ? (d.trades ?? rows.reduce((s, r) => s + r.trades, 0)).toLocaleString('en-US') : '—', sub: d?.truncated && d.from ? <span suppressHydrationWarning>the latest, back to {new Date(d.from * 1000).toLocaleString([], { month: 'short', day: 'numeric' })}</span> : 'counted' },
          ]}
        />
      </PageHeader>

      <div className={WRAP}>
        <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
          <Segment label="Over" value={span} onChange={(v) => go({ window: v })} options={WINDOWS.map((x) => ({ value: x.id, label: x.label }))} />
          <Segment
            label="Rank by"
            value={metric}
            onChange={(v) => go({ by: v })}
            options={[
              { value: 'pnl', label: 'Made or lost' },
              { value: 'volume', label: 'Traded' },
            ]}
          />
        </div>

        {known && !history ? (
          <Box title="Nothing to rank here">The {network.name} node does not keep a history of trades.</Box>
        ) : !d ? (
          board.error ? (
            <Box title="The board could not be read">The {network.name} node did not answer. This page keeps asking.</Box>
          ) : (
            <div className="mt-10 space-y-10" aria-busy>
              <Shimmer className="h-44 rounded-2xl" />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <Shimmer key={i} className="h-52 rounded-2xl" />
                ))}
              </div>
            </div>
          )
        ) : !rows.length ? (
          <Box
            title={`No ${market === 'spot' ? 'spot' : 'perpetuals'} trades ${span === 'all' ? 'yet' : words.span}`}
            action={
              <span className="flex flex-wrap justify-center gap-2.5">
                <Pill href={market === 'spot' ? '/trade' : '/perps'}>Make the first one</Pill>
                {market === 'perps' && (
                  <Pill variant="outline" onClick={() => go({ market: 'spot' })}>
                    See spot traders
                  </Pill>
                )}
              </span>
            }
          >
            {market === 'spot' ? 'The first trade puts its trader on the board.' : 'The first one to close a trade is first on the board.'}
          </Box>
        ) : (
          <>
            {rows.length > 3 && (
              <Section
                className="!mt-12"
                title={metric === 'pnl' ? 'Everyone at once' : 'Everyone, by how much they traded'}
                text={metric === 'pnl' ? 'One dot is one trader. The further from the middle, the more they made or lost: each line is ten or more times the one before it.' : 'One dot is one trader. The further right, the more they traded: each line is ten or more times the one before it.'}
              >
                <Field rows={rows} metric={metric} money={money} mine={mine >= 0 ? rows[mine].account : null} picked={open} onPick={pick} />
              </Section>
            )}

            <Section title="The first three" text={metric === 'pnl' ? `Who made the most ${words.span}.` : `Who traded the most ${words.span}.`}>
              <ol className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {rows.slice(0, 3).map((r, i) => (
                  <Winner key={r.account} r={r} place={i + 1} metric={metric} money={money} best={Math.abs(valueOf(rows[0], metric) ?? 0) || 1} me={i === mine} onOpen={() => pick(r.account)} />
                ))}
              </ol>
            </Section>

            {w.trader && (
              <Section title="Your place">
                {mine >= 0 ? (
                  <div className="flex flex-wrap items-center gap-x-10 gap-y-6 rounded-2xl border border-foreground/30 bg-card p-5 sm:p-7">
                    <Ring at={1 - mine / Math.max(1, total)} size={84} stroke={5} label={`Ahead of ${total - mine - 1} of ${total} traders`}>
                      <span className="num text-xl font-medium tracking-tight">{mine + 1}</span>
                    </Ring>
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="text-[1.3rem] font-medium leading-tight tracking-[-0.03em]">
                        {mine === 0 ? 'You are first' : `Ahead of ${(total - mine - 1).toLocaleString('en-US')} of ${total.toLocaleString('en-US')} traders`}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {mine > 0 ? <Gap above={rows[mine - 1]} own={rows[mine]} metric={metric} money={money} place={mine} /> : `Nobody ${metric === 'pnl' ? 'made' : 'traded'} more ${words.span}.`}
                      </p>
                    </div>
                    <Pill variant="outline" onClick={() => pick(rows[mine].account)}>
                      Show me in the list
                    </Pill>
                  </div>
                ) : (
                  <p className="rounded-2xl border border-dashed px-5 py-6 text-sm text-muted-foreground">
                    You are not on this board: {total > rows.length ? `it shows the first ${rows.length} of ${total}.` : `this account has no ${market === 'spot' ? 'spot trades' : 'closed perpetuals trades'} ${words.span}.`}
                  </p>
                )}
              </Section>
            )}

            <Section
              title="The whole board"
              text="Press a trader to see how they got there."
              right={
                <label className="field flex h-9 items-center gap-2 rounded-full px-3.5">
                  <Search className="h-3.5 w-3.5 text-muted-foreground" />
                  <input value={q} onChange={(e) => (setQ(e.target.value), setShown(PAGE))} placeholder="Find an address" aria-label="Find a trader by address" className="w-36 bg-transparent text-[13px]" />
                </label>
              }
            >
              {found.length === 0 ? (
                <Box className="mt-0" title="Nobody by that address" action={<Pill variant="outline" onClick={() => setQ('')}>Show everyone</Pill>}>
                  They may not have traded {words.span}.
                </Box>
              ) : (
                <>
                <div aria-hidden className={cn(GRID, 'hidden border-b border-foreground/[0.07] pb-2.5 text-xs text-muted-foreground sm:grid')}>
                  <span />
                  <span>Trader</span>
                  <span />
                  <span className="text-right">{metric === 'pnl' ? 'Made or lost' : 'Traded'}</span>
                  <span className="text-right">{metric === 'pnl' ? 'Traded' : 'Made or lost'}</span>
                  <span className="text-right">Trades</span>
                </div>
                <ol ref={list} className="border-t border-foreground/[0.07] sm:border-t-0">
                  {found.slice(0, shown).map(({ r, i }) => (
                    <Row key={r.account} r={r} place={i + 1} metric={metric} money={money} best={best} range={words.range} me={i === mine} open={open === r.account} onToggle={() => setOpen(open === r.account ? null : r.account)} />
                  ))}
                </ol>
                </>
              )}
              {found.length > shown && (
                <div className="mt-8 flex justify-center">
                  <Pill variant="outline" onClick={() => setShown((n) => n + PAGE)}>
                    Show {Math.min(PAGE, found.length - shown)} more
                  </Pill>
                </div>
              )}
              {total > rows.length && !needle && shown >= found.length && <p className="mt-6 text-center text-[13px] text-muted-foreground">The first {rows.length} of {total.toLocaleString('en-US')} traders.</p>}
            </Section>
          </>
        )}

        <Section title="How it is counted" text={d?.truncated && d.from ? <>This network has more trades than are counted here: the board covers the latest {d.trades?.toLocaleString('en-US')}, back to <span suppressHydrationWarning>{new Date(d.from * 1000).toLocaleString([], { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>.</> : 'The same way for everyone.'}>
          {market === 'spot' ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <How title="What they made or lost" text="What they bought is worth something today. Take away what they paid, add what they sold for, and take away what that would be worth now.">
                <span className="num flex items-baseline gap-3 text-[1.5rem] font-medium tracking-[-0.03em]">
                  <span className="text-muted-foreground">paid $10</span> <ArrowRight className="h-4 w-4 self-center" /> <span>worth $13</span> <span className="text-bid">+$3</span>
                </span>
              </How>
              <How title="At today’s prices" text="A coin nobody has sold yet still counts, at what it would fetch now. So results move with the market, even for those who do nothing.">
                <span className="relative block h-16 w-48">
                  <svg viewBox="0 0 192 64" className="h-full w-full" aria-hidden>
                    <path d="M4 52 C40 50 50 22 84 30 S132 50 188 10" fill="none" strokeWidth="2.5" strokeLinecap="round" className="stroke-foreground" />
                    <circle cx="188" cy="10" r="4" className="fill-foreground" />
                  </svg>
                </span>
              </How>
              <How title="What is left out" text="Coins put into pools and the fees they earn, coins received as a gift, and trades in coins without a price in dollars.">
                <span className="flex flex-wrap justify-center gap-2 self-center">
                  {['Pools', 'Gifts', 'No price'].map((t) => (
                    <span key={t} className="rounded-full border border-dashed border-foreground/30 px-3.5 py-1.5 text-[13px] text-muted-foreground">
                      {t}
                    </span>
                  ))}
                </span>
              </How>
            </div>
          ) : (
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Every fill on a perpetual counts, whoever makes it. A result is what a trader kept from the positions they closed, after fees and funding. What is still open does not count until it closes.</p>
          )}
        </Section>
      </div>
    </main>
  )
}

/** Dollars, without the cents once there are thousands of them. */
const whole: Say = (v, signed = false) => dollars(v, signed).replace(/(,\d{3})\.\d\d$/, '$1')
const valueOf = (r: LeaderRow, metric: Metric) => (metric === 'pnl' ? r.pnl : r.volume)
type Say = (v: number, signed?: boolean) => string

function Winner({ r, place, metric, money, best, me, onOpen }: { r: LeaderRow; place: number; metric: Metric; money: Say; best: number; me: boolean; onOpen: () => void }) {
  const v = valueOf(r, metric)
  return (
    <li>
      <button type="button" onClick={onOpen} onPointerMove={spotlight} className={cn('spot press flex h-full w-full flex-col rounded-2xl border bg-card p-5 text-left transition-colors duration-300 hover:border-foreground/40 sm:p-6', place === 1 && 'border-foreground/35')}>
        <span className="flex items-start justify-between gap-4">
          <span className="serif text-[3.4rem] leading-[0.8]">{place}</span>
          <span className="font-mono text-xs text-muted-foreground">{me ? <span className="rounded-full border border-foreground/40 px-2 py-0.5 font-sans font-medium text-foreground">You</span> : shortAddress(r.account, 5)}</span>
        </span>
        <span className={cn('num mt-8 block text-[2rem] font-medium leading-none tracking-[-0.04em]', metric === 'pnl' && v !== null && toneOf(v))}>{v === null ? 'No price' : money(v, metric === 'pnl')}</span>
        <span aria-hidden className="mt-5 block h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <span className={cn('block h-full rounded-full', metric === 'pnl' ? (v && v < 0 ? 'bg-ask' : 'bg-bid') : 'bg-foreground')} style={{ width: `${(Math.abs(v ?? 0) / best) * 100}%` }} />
        </span>
        <span className="num mt-3 block text-[13px] text-muted-foreground">
          {metric === 'pnl' ? `${money(r.volume)} traded` : r.pnl === null ? 'no price' : `${r.pnl < 0 ? 'Down' : 'Up'} ${money(Math.abs(r.pnl))}`}, {r.trades.toLocaleString('en-US')} {r.trades === 1 ? 'trade' : 'trades'}
        </span>
      </button>
    </li>
  )
}

/** How far the next place up is. */
function Gap({ above, own, metric, money, place }: { above: LeaderRow; own: LeaderRow; metric: Metric; money: Say; place: number }) {
  const [a, b] = [valueOf(above, metric), valueOf(own, metric)]
  if (a === null || b === null) return <>Some of what you traded has no price in dollars.</>
  return (
    <>
      <span className="num text-foreground">{money(a - b)}</span> more and you are number {place}.
    </>
  )
}

function Row({ r, place, metric, money, best, range, me, open, onToggle }: { r: LeaderRow; place: number; metric: Metric; money: Say; best: number; range: RangeId; me: boolean; open: boolean; onToggle: () => void }) {
  const v = valueOf(r, metric)
  // Losses to the left of the middle, gains to the right, all to one scale.
  const reach = (Math.abs(v ?? 0) / best) * 100
  return (
    <li data-account={r.account} className={cn('scroll-mt-24 border-b border-foreground/[0.07] transition-colors duration-300', open && 'bg-foreground/[0.025]')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className={cn(GRID, 'group grid w-full items-center py-4 text-left transition-colors hover:bg-foreground/[0.035]')}>
        <span className={cn('num text-[15px]', place <= 3 ? 'font-medium' : 'text-muted-foreground')}>{place}</span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-[13px]">{shortAddress(r.account, 6)}</span>
          {me && <span className="shrink-0 rounded-full border border-foreground/40 px-2 py-0.5 text-[11px] font-medium">You</span>}
        </span>
        <span aria-hidden className="relative hidden h-1.5 rounded-full bg-foreground/[0.07] sm:block">
          {metric === 'pnl' ? (
            <>
              <span className="absolute inset-y-[-4px] left-1/2 w-px bg-foreground/30" />
              <span className={cn('absolute inset-y-0 rounded-full', v !== null && v < 0 ? 'right-1/2 bg-ask' : 'left-1/2 bg-bid')} style={{ width: `max(2px, ${reach / 2}%)` }} />
            </>
          ) : (
            <span className="absolute inset-y-0 left-0 rounded-full bg-foreground" style={{ width: `max(2px, ${reach}%)` }} />
          )}
        </span>
        <span className="text-right">
          <span className={cn('num block text-[15px] font-medium', metric === 'pnl' && v !== null && toneOf(v))}>{v === null ? 'No price' : money(v, metric === 'pnl')}</span>
          <span className="num block text-xs text-muted-foreground sm:hidden">{r.trades.toLocaleString('en-US')} trades</span>
        </span>
        <span className={cn('num hidden text-right text-[13px] sm:block', metric === 'volume' && r.pnl !== null ? toneOf(r.pnl) : 'text-muted-foreground')}>{metric === 'pnl' ? money(r.volume) : r.pnl === null ? 'No price' : money(r.pnl, true)}</span>
        <span className="num hidden text-right text-[13px] text-muted-foreground sm:block">{r.trades.toLocaleString('en-US')}</span>
        <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform duration-500 ease-out-expo', open && 'rotate-180')} />
      </button>
      <Collapse open={open}>{open && <Story r={r} range={range} money={money} />}</Collapse>
    </li>
  )
}

/** How one trader got there: their profit over time, and the way to the whole account. */
function Story({ r, range, money }: { r: LeaderRow; range: RangeId; money: Say }) {
  const { apiBase } = useNet()
  const pnl = useApi<PnlResponse>(`${apiBase}/accounts/${r.account}/pnl`)
  const curve = useMemo(() => (pnl.data ? pnlCurve(pnl.data, range) : null), [pnl.data, range])
  const t = pnl.data?.totals
  return (
    <div className="px-2 pb-8 pt-2 sm:px-3">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted-foreground">
        <span className="break-all font-mono text-xs">{r.account}</span> <CopyIcon value={r.account} /> <ExplorerLink id={r.account} />
      </div>
      <div className="mt-6">
        {curve && curve.points.length > 1 ? (
          <>
            <PnlCurve even curve={curve} onPoint={() => {}} />
            <p className="mt-3 text-[13px] text-muted-foreground">One step for each trade, spot and perpetuals together, in dollars. The dashed end is what it still holds, at today’s prices.</p>
          </>
        ) : pnl.data || pnl.error ? (
          <p className="rounded-xl border border-dashed px-4 py-10 text-center text-[13px] text-muted-foreground">{pnl.error ? 'Its history could not be read just now.' : 'There is no history to draw for this stretch.'}</p>
        ) : (
          <Shimmer className="h-[280px] rounded-xl sm:h-[400px]" />
        )}
      </div>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <dl className="grid grid-cols-2 gap-x-10 gap-y-4 sm:flex">
          <Fact k="Traded">{money(r.volume)}</Fact>
          <Fact k="Trades">{r.trades.toLocaleString('en-US')}</Fact>
          {t && t.wins + t.losses > 0 && (
            <Fact k="Sold at a profit">
              {t.wins} of {t.wins + t.losses}
            </Fact>
          )}
        </dl>
        <Link href={`/portfolio?address=${r.account}`} className="group inline-flex items-center gap-1.5 text-sm font-medium">
          See everything it holds <ArrowRight className="h-4 w-4 transition-transform duration-500 ease-out-expo group-hover:translate-x-1" />
        </Link>
      </div>
    </div>
  )
}

function Box({ title, children, action, className }: { title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('mt-10 rounded-2xl border border-dashed', className)}>
      <Nothing className="py-20" title={title} action={action}>
        {children}
      </Nothing>
    </div>
  )
}

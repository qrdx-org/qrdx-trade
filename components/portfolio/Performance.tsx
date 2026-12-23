'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { Collapse, Nothing, Pill, Shimmer } from '@/components/motion'
import { Fact, Money, Section, toneOf } from '@/components/portfolio/bits'
import { compact, price as fmtPrice, size as fmtSize } from '@/lib/format'
import { dailyPnl, dayKey, dollars, monthWeeks, type Day } from '@/lib/portfolio'
import type { PnlMarket, PnlResponse } from '@/lib/types'
import { cn } from '@/lib/utils'

/** How the trading has gone: the figures, the days, and the markets it happened on. */
export function PerformanceView({ pnl, error, own, onDay }: { pnl: PnlResponse | null; error: string | null; own: boolean; onDay: (day: string) => void }) {
  if (!pnl)
    return error ? (
      <div className="mt-12 rounded-2xl border border-dashed sm:mt-16">
        <Nothing title="Could not read the trades">{error}</Nothing>
      </div>
    ) : (
      <Shimmer className="mt-12 h-80 w-full rounded-2xl sm:mt-16" />
    )
  if (!pnl.totals.trades && !pnl.markets.length)
    return (
      <div className="mt-12 rounded-2xl border border-dashed sm:mt-16">
        <Nothing className="py-20" title="Nothing to measure yet" action={own && <Pill href="/trade" arrow>Find a market</Pill>}>
          {own ? 'Once you trade, your good and bad days, your win rate and your best markets show up here.' : 'This account has not traded yet.'}
        </Nothing>
      </div>
    )
  return (
    <>
      <Figures pnl={pnl} />
      <Calendar pnl={pnl} onDay={onDay} />
      <Markets markets={pnl.markets} />
    </>
  )
}

function Figures({ pnl }: { pnl: PnlResponse }) {
  const t = pnl.totals
  const decided = t.wins + t.losses
  const rate = decided ? (t.wins / decided) * 100 : 0
  const cell = 'bg-card p-5 sm:p-6'
  return (
    <section className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border bg-border sm:mt-16 sm:grid-cols-2 lg:grid-cols-4">
      <div className={cell}>
        <p className="text-[13px] text-muted-foreground">Settled</p>
        <Money v={Number(t.realizedUsd)} signed className={cn('mt-2 block text-2xl font-medium tracking-[-0.03em]', toneOf(Number(t.realizedUsd)))} />
        <p className="mt-1 text-[13px] text-muted-foreground">from closed trades</p>
      </div>
      <div className={cell}>
        <p className="text-[13px] text-muted-foreground">Still open</p>
        <Money v={Number(t.unrealizedUsd)} signed className={cn('mt-2 block text-2xl font-medium tracking-[-0.03em]', toneOf(Number(t.unrealizedUsd)))} />
        <p className="mt-1 text-[13px] text-muted-foreground">moves with the price</p>
      </div>
      <div className={cell}>
        <p className="text-[13px] text-muted-foreground">Closes that made money</p>
        <p className="num mt-2 text-2xl font-medium tracking-[-0.03em]">{decided ? `${rate.toFixed(0)}%` : '—'}</p>
        {decided ? (
          <>
            <div className="mt-3 flex h-1.5 gap-0.5" aria-hidden>
              {t.wins > 0 && <span className="h-full rounded-full bg-bid" style={{ flexGrow: t.wins }} />}
              {t.losses > 0 && <span className="h-full rounded-full bg-ask" style={{ flexGrow: t.losses }} />}
            </div>
            <p className="num mt-2 text-[13px] text-muted-foreground">
              {t.wins} won, {t.losses} lost
            </p>
          </>
        ) : (
          <p className="mt-1 text-[13px] text-muted-foreground">nothing closed yet</p>
        )}
      </div>
      <div className={cell}>
        <p className="text-[13px] text-muted-foreground">Traded</p>
        <Money v={Number(t.volumeUsd)} className="mt-2 block text-2xl font-medium tracking-[-0.03em]" />
        <p className="num mt-1 text-[13px] text-muted-foreground">
          in {t.trades.toLocaleString('en-US')} trade{t.trades === 1 ? '' : 's'}
        </p>
      </div>
    </section>
  )
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Each day of a month by what it settled. The amount and its sign are printed, so colour only repeats them. */
function Calendar({ pnl, onDay }: { pnl: PnlResponse; onDay: (day: string) => void }) {
  const days = useMemo(() => dailyPnl(pnl), [pnl])
  const today = dayKey(Date.now() / 1000)
  const keys = [...days.keys()].sort()
  const latest = keys[keys.length - 1] ?? today
  const [month, setMonth] = useState(latest.slice(0, 7))
  const [y, m] = month.split('-').map(Number)
  const shift = (by: number) => {
    const d = new Date(y, m - 1 + by, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const mine = keys.filter((k) => k.startsWith(month)).map((k) => days.get(k)!)
  const scale = Math.max(...mine.map((d) => Math.abs(d.realized)), 0)
  const total = mine.reduce((s, d) => s + d.realized, 0)
  const by = [...mine].sort((a, b) => b.realized - a.realized)
  const [best, worst] = [by[0], by[by.length - 1]]
  const dayOf = (d: Day) => new Date(`${d.day}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })
  const arrow = 'press grid h-9 w-9 place-items-center rounded-full border border-foreground/15 hover:border-foreground/40 disabled:pointer-events-none disabled:opacity-30'
  return (
    <Section
      title="Day by day"
      text="What each day’s closed trades made or lost. Open a day to see its trades."
      right={
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Month before" className={arrow} disabled={!keys.length || month <= keys[0].slice(0, 7)} onClick={() => shift(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-36 text-center text-sm font-medium" aria-live="polite">
            {new Date(y, m - 1, 1).toLocaleDateString([], { month: 'long', year: 'numeric' })}
          </span>
          <button type="button" aria-label="Month after" className={arrow} disabled={month >= today.slice(0, 7)} onClick={() => shift(1)}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div key={month} className="swap-in">
          <div className="grid grid-cols-7 gap-1.5 pb-2 text-xs text-muted-foreground sm:gap-2" aria-hidden>
            {WEEKDAYS.map((d) => (
              <span key={d} className="px-1 sm:px-2">
                {d}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {monthWeeks(y, m - 1)
              .flat()
              .map((k, i) => {
                if (!k) return <span key={i} />
                const d = days.get(k)
                const n = Number(k.slice(8))
                const base = 'flex h-[58px] flex-col justify-between rounded-lg p-1.5 text-left sm:h-[88px] sm:rounded-xl sm:p-2.5'
                if (!d?.active)
                  return (
                    <span key={i} className={cn(base, 'num bg-foreground/[0.025] text-xs text-muted-foreground', k > today && 'opacity-40', k === today && 'ring-1 ring-inset ring-foreground/30')}>
                      {n}
                    </span>
                  )
                const flat = Math.abs(d.realized) < 0.005
                const a = flat || !scale ? 0.07 : 0.14 + 0.4 * (Math.abs(d.realized) / scale)
                const words = flat ? 'nothing settled' : dollars(d.realized, true)
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onDay(k)}
                    aria-label={`${dayOf(d)}: ${words}${d.trades ? `, ${d.trades} trades` : ''}. Show its trades`}
                    className={cn(base, 'press hover:ring-2 hover:ring-inset hover:ring-foreground/60', k === today && 'ring-1 ring-inset ring-foreground/30')}
                    style={{ background: `hsl(var(${flat ? '--foreground' : d.realized > 0 ? '--bid' : '--ask'}) / ${a.toFixed(3)})` }}
                  >
                    <span className="num text-xs">{n}</span>
                    <span className="min-w-0">
                      {!flat && (
                        <span className="num money block truncate text-[10px] font-medium leading-tight sm:text-sm">
                          {d.realized > 0 ? '+' : ''}
                          <span className="sm:hidden">{tiny(d.realized, true)}</span>
                          <span className="max-sm:hidden">{tiny(d.realized)}</span>
                        </span>
                      )}
                      {!!d.trades && (
                        <span className={cn('num block truncate text-[10px] leading-tight text-foreground/65 sm:text-xs', !flat && 'max-sm:hidden')}>
                          {d.trades}
                          <span className="max-sm:hidden"> trade{d.trades === 1 ? '' : 's'}</span>
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
          </div>
        </div>
        <dl className="grid grid-cols-2 content-start gap-x-6 gap-y-6 lg:grid-cols-1 lg:pt-7">
          <Big k="This month" v={mine.length ? total : null} />
          <Big k="Days traded" text={String(mine.length)} />
          {best && best.realized > 0 && <Big k={`Best day, ${dayOf(best)}`} v={best.realized} />}
          {worst && worst.realized < 0 && <Big k={`Worst day, ${dayOf(worst)}`} v={worst.realized} />}
        </dl>
      </div>
    </Section>
  )
}

function Big({ k, v, text }: { k: string; v?: number | null; text?: string }) {
  return (
    <div>
      <dt className="text-[13px] text-muted-foreground">{k}</dt>
      <dd className={cn('num mt-1 text-xl font-medium tracking-[-0.02em]', typeof v === 'number' && toneOf(v))}>{text ?? (typeof v === 'number' ? <span className="money">{dollars(v, true)}</span> : '—')}</dd>
    </div>
  )
}

/** Dollars that fit a day's square; to the dollar where the square is a phone's. */
function tiny(v: number, phone = false): string {
  const a = Math.abs(v)
  if (a >= 1000) return phone ? compact(v, '$').replace(/\.\d\d/, '') : compact(v, '$').replace(/(\.\d)\d/, '$1')
  return `${v < 0 ? '-' : ''}$${a >= 100 || (phone && a >= 1) ? a.toFixed(0) : a.toFixed(2)}`
}

/**
 * Each market's result as a bar from the middle: right for a gain, left for a loss, solid for what
 * is settled and pale for what is still open. A row opens to its figures.
 */
function Markets({ markets }: { markets: PnlMarket[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const rows = markets.map((m) => {
    const settled = m.realizedUsd === null ? null : Number(m.realizedUsd)
    const rest = Number(m.unrealizedUsd ?? 0)
    return { m, key: `${m.kind}:${m.market}`, settled, rest, total: settled === null ? null : settled + rest }
  })
  // The longest reach on either side sets the scale for every row.
  const reach = Math.max(...rows.map((r) => (r.settled === null ? 0 : Math.max(Math.max(r.settled, 0) + Math.max(r.rest, 0), Math.max(-r.settled, 0) + Math.max(-r.rest, 0)))), 0.01)
  if (!rows.length) return null
  return (
    <Section
      title="Market by market"
      text="Gains reach right, losses left. Open a market for the detail."
      right={
        <div className="flex gap-5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-5 rounded-sm bg-foreground/80" /> Settled
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-5 rounded-sm bg-foreground/30" /> Still open
          </span>
        </div>
      }
    >
      <ul className="divide-y divide-foreground/[0.07] border-y border-foreground/[0.07]">
        {rows.map((r) => {
          const on = open === r.key
          return (
            <li key={r.key}>
              <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.key)} className="group grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 px-1 py-5 text-left transition-colors hover:bg-foreground/[0.02] sm:grid-cols-[180px_1fr_150px] sm:px-3">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium tracking-tight">{r.m.market}</span>
                  <span className="num block text-xs text-muted-foreground">
                    {r.m.kind === 'perp' ? 'Perps' : 'Spot'}, {r.m.trades} trade{r.m.trades === 1 ? '' : 's'}
                  </span>
                </span>
                <span className="relative order-last col-span-2 h-5 sm:order-none sm:col-span-1" aria-hidden>
                  <span className="absolute inset-y-[-6px] left-1/2 w-px bg-foreground/20" />
                  {r.settled !== null && (['right', 'left'] as const).map((side) => {
                    const part = (v: number) => Math.max(side === 'right' ? v : -v, 0)
                    const parts = [[part(r.settled!), 1], [part(r.rest), 0.38]].filter(([v]) => v > 0)
                    if (!parts.length) return null
                    return (
                      <span key={side} className={cn('absolute inset-y-0 flex w-1/2 gap-0.5', side === 'right' ? 'left-1/2 pl-0.5' : 'right-1/2 flex-row-reverse pr-0.5')}>
                        {parts.map(([v, o], i) => (
                          <span
                            key={i}
                            className={cn('h-full transition-[width] duration-700 ease-out-expo', side === 'right' ? 'bg-bid' : 'bg-ask', i === parts.length - 1 && (side === 'right' ? 'rounded-r-[4px]' : 'rounded-l-[4px]'))}
                            style={{ width: `${Math.max((v / reach) * 100, 0.6)}%`, opacity: o }}
                          />
                        ))}
                      </span>
                    )
                  })}
                </span>
                <span className="flex items-center justify-end gap-3">
                  <Money v={r.total} signed className={cn('text-[15px] font-medium', r.total === null ? 'text-muted-foreground' : toneOf(r.total))} />
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo', on && 'rotate-180')} />
                </span>
              </button>
              <Collapse open={on} className="px-1 pb-6 sm:px-3">
                <Detail m={r.m} />
              </Collapse>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function Detail({ m }: { m: PnlMarket }) {
  const pos = Number(m.position)
  const signed = (v: string) => (
    <span className={cn('money', toneOf(Number(v)))}>
      {Number(v) > 0 ? '+' : ''}
      {compact(v)} {m.unit}
    </span>
  )
  return (
    <div className="flex flex-wrap items-end justify-between gap-6 rounded-xl bg-foreground/[0.03] p-5">
      <dl className="grid grow grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
        <Fact k="Settled">{signed(m.realized)}</Fact>
        <Fact k="Still open">{signed(m.unrealized)}</Fact>
        <Fact k="Won and lost">{m.wins + m.losses ? `${m.wins} / ${m.losses}` : '—'}</Fact>
        <Fact k="Traded">
          <span className="money">{compact(m.volume)}</span> {m.unit}
        </Fact>
        <Fact k={m.kind === 'spot' && pos < 0 ? 'Sold from before' : 'Position'} title={m.kind === 'spot' && pos < 0 ? 'Sold more than was bought here: measured against having kept it' : undefined}>
          {pos === 0 ? '—' : <><span className="money">{fmtSize(m.position.replace('-', m.kind === 'spot' ? '' : '-'))}</span> {m.positionSymbol}</>}
        </Fact>
        <Fact k={m.kind === 'perp' ? 'Opened at' : pos < 0 ? 'Average sale' : 'Average paid'}>{m.avgCost ? fmtPrice(m.avgCost) : '—'}</Fact>
      </dl>
      <Link href={m.path} className="press inline-flex h-9 items-center gap-1.5 rounded-full border border-foreground/15 px-4 text-[13px] font-medium hover:border-foreground/40">
        Open market <ArrowUpRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  )
}

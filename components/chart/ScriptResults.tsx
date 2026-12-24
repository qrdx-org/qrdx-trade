'use client'

import { useMemo, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Disclosure } from '@/components/motion'
import { plotCss } from '@/lib/chart/theme'
import { price as fmtPrice } from '@/lib/format'
import type { Report, RunResult } from '@/lib/script/run'
import { cn } from '@/lib/utils'
import { useScripts } from './ScriptContext'

export const signed = (n: number, places = 2) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(places)}%`
export const toneOf = (n: number) => (n > 0 ? 'text-bid' : n < 0 ? 'text-ask' : '')
/** With fewer bars than this, many scripts have nothing to say yet. */
const FEW = 120
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Candles the script reads besides the chart's, and where each comes from. */
function Sources() {
  const { sources } = useScripts()
  if (!sources.length) return null
  return (
    <div className="space-y-1 rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed">
      <p className="text-muted-foreground">Also reads</p>
      {sources.map((s) => (
        <p key={s.key} className="flex items-baseline gap-2">
          <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 -translate-y-px rounded-full', s.state === 'ready' ? 'bg-bid' : s.state === 'none' ? 'bg-ask' : 'animate-pulse bg-foreground/40')} />
          <span className="num shrink-0 font-medium">{s.name}</span>
          <span className="min-w-0 text-muted-foreground">{s.state === 'loading' ? 'On its way' : s.state === 'none' ? `${s.note} What needs it is left empty.` : s.note}</span>
        </p>
      ))}
    </div>
  )
}

export function Results({ r }: { r: RunResult }) {
  const s = useScripts()
  const rep = r.report
  const last = r.signals[r.signals.length - 1]
  const drawn = [r.plots.length && plural(r.plots.length, 'line'), r.shapes.length && plural(r.shapes.length, 'shape'), r.marks.length && plural(r.marks.length, 'mark')].filter(Boolean)
  return (
    <div className="space-y-3">
      {r.warnings.map((w) => (
        <p key={w} className="flex gap-2 rounded-lg bg-warn/10 px-2.5 py-2 text-[11px] leading-relaxed">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-warn" /> {w}
        </p>
      ))}
      {rep && (
        <>
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Net result</p>
              <p className={cn('num text-2xl font-medium leading-tight tracking-tight', toneOf(rep.net))}>{signed(rep.net)}</p>
            </div>
            <p className="num text-right text-[11px] leading-snug text-muted-foreground">
              holding instead
              <br />
              <span className="text-foreground">{signed(rep.hold)}</span>
            </p>
          </div>
          <Equity report={rep} />
          <Figures
            list={[
              ['Trades', String(rep.trades)],
              ['Won', rep.trades ? `${Math.round((rep.wins / rep.trades) * 100)}%` : 'None'],
              ['Profit factor', !rep.trades ? 'None' : rep.profitFactor === null ? 'No losses' : rep.profitFactor.toFixed(2)],
              ['Worst fall', signed(-rep.maxDrawdown)],
              ['Average', signed(rep.avg)],
              ['In a trade', `${Math.round(rep.exposure)}%`],
            ]}
          />
          {last && (
            <div className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs">
              <span className="min-w-0">
                <span className={cn('font-medium', last.side === 'buy' ? 'text-bid' : last.side === 'sell' ? 'text-ask' : '')}>{last.label}</span>
                <span className="num text-muted-foreground">
                  {' '}
                  {last.waits ? 'waits at' : 'at'} {fmtPrice(String(last.price), last.price)}
                  {last.size ? `, ${Number(last.size.toFixed(1))}% of the ${last.side === 'close' ? 'position' : 'balance'}` : ''}, {plural(r.bars - 1 - last.bar, 'bar')} ago
                </span>
              </span>
              <button type="button" onClick={() => s.fill(last)} className="press h-7 shrink-0 rounded-full bg-foreground px-3 text-[11px] font-medium text-background">
                Fill ticket
              </button>
            </div>
          )}
          {rep.trades > 0 && (
            <Disclosure title="More about the test" summary={rep.halves ? `halves ${signed(rep.halves[0], 1)}, ${signed(rep.halves[1], 1)}` : undefined}>
              <Figures
                list={[
                  ['Average win', rep.avgWin === null ? 'None' : signed(rep.avgWin)],
                  ['Average loss', rep.avgLoss === null ? 'None' : signed(rep.avgLoss)],
                  ['Losses in a row', String(rep.streak)],
                  ['Best trade', signed(rep.best ?? 0)],
                  ['Worst trade', signed(rep.worst ?? 0)],
                  ['Fees paid', `${rep.fees.toFixed(2)}%`],
                  ['Long, short', `${rep.longs}, ${rep.shorts}`],
                  ['First half', rep.halves ? signed(rep.halves[0]) : 'Too short'],
                  ['Second half', rep.halves ? signed(rep.halves[1]) : 'Too short'],
                  ...(rep.sharpe === null ? [] : ([['Sharpe, a year', rep.sharpe.toFixed(2)]] as [string, string][])),
                ]}
              />
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">A rule that only made its money in one half of the bars may only suit that half.</p>
            </Disclosure>
          )}
        </>
      )}
      {r.stats.length > 0 && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg border px-2.5 py-2 text-[11px]">
          {r.stats.map((x) => (
            <div key={x.name} className="contents">
              <dt className="text-muted-foreground">{x.name}</dt>
              <dd className="num text-right font-medium" style={{ color: plotCss(x.color) }}>
                {x.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <Sources />
      {r.bars < FEW && (rep ? !rep.trades : !r.marks.length) && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          There are only {plural(r.bars, 'bar')} of {s.interval} here so far. An average of 50 needs 50 before it says anything; a shorter interval has more of them.
        </p>
      )}
      {rep ? (
        <>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Tested on the {r.bars} {s.interval} bars this chart holds{rep.trades < 30 ? `, with ${rep.trades === 0 ? 'no finished trades' : `only ${plural(rep.trades, 'trade')}`}: too few to judge it by` : ''}. Signals fill at the next bar’s open after {s.costs.fee}% fees and {s.costs.slippage}% slippage; orders that wait fill at their price{s.shorts ? '' : '; on spot a sell only closes'}. Past results do not repeat on demand.
          </p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">A script never sends an order. New signals show a note while it is on the chart, and you place the trade.</p>
        </>
      ) : (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {drawn.length ? `This script draws ${drawn.join(' and ')}. ` : 'This script draws nothing yet. '}
          Add <code className="font-mono text-foreground">buy()</code> and <code className="font-mono text-foreground">sell()</code> to test it as a strategy.
        </p>
      )}
    </div>
  )
}

function Figures({ list }: { list: [string, string][] }) {
  return (
    <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border bg-border text-[11px]">
      {list.map(([k, v]) => (
        <div key={k} className="bg-card px-2.5 py-2">
          <dt className="truncate text-muted-foreground">{k}</dt>
          <dd className="num mt-0.5 truncate text-[13px] font-medium">{v}</dd>
        </div>
      ))}
      {Array.from({ length: (3 - (list.length % 3)) % 3 }, (_, i) => (
        <div key={i} className="bg-card" />
      ))}
    </dl>
  )
}

/** The tested balance over the bars, in percent, against where it started. */
function Equity({ report }: { report: Report }) {
  const [W, H] = [300, 72]
  const [at, setAt] = useState<number | null>(null)
  const pts = report.equity
  const geo = useMemo(() => {
    if (pts.length < 2) return null
    const vs = pts.map((p) => p.v)
    const [lo, hi] = [Math.min(0, ...vs), Math.max(0, ...vs)]
    const span = hi - lo || 1
    const x = (i: number) => (i / (pts.length - 1)) * W
    const y = (v: number) => 4 + (1 - (v - lo) / span) * (H - 8)
    return { x, y, d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('') }
  }, [pts])
  if (!geo) return null
  const i = Math.min(at ?? pts.length - 1, pts.length - 1)
  return (
    <figure className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-[72px] w-full touch-none"
        role="img"
        aria-label={`Tested balance, ending ${signed(report.net)}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setAt(Math.min(pts.length - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))))
        }}
        onPointerLeave={() => setAt(null)}
      >
        <line x1={0} x2={W} y1={geo.y(0)} y2={geo.y(0)} className="stroke-foreground/20" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <path d={`${geo.d}L${W} ${geo.y(0)}L0 ${geo.y(0)}Z`} className="fill-foreground/[0.06]" />
        <path d={geo.d} fill="none" className="stroke-foreground" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {at !== null && <line x1={geo.x(i)} x2={geo.x(i)} y1={0} y2={H} className="stroke-foreground/40" vectorEffect="non-scaling-stroke" />}
      </svg>
      {at !== null && <figcaption className="num absolute right-0 top-0 rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background">{signed(pts[i].v)}</figcaption>}
    </figure>
  )
}

export function Trades({ r }: { r: RunResult }) {
  const list = r.report?.list ?? []
  if (!list.length) return <p className="text-xs text-muted-foreground">{r.report ? 'No signal has led to a trade on these bars.' : 'This script does not signal trades.'}</p>
  return (
    <table className="num w-full text-[11px]">
      <thead className="text-muted-foreground">
        <tr className="text-right">
          <th className="pb-1.5 text-left font-normal">Side</th>
          <th className="pb-1.5 font-normal">In</th>
          <th className="pb-1.5 font-normal">Out</th>
          <th className="pb-1.5 font-normal">Bars</th>
          <th className="pb-1.5 font-normal">Net</th>
        </tr>
      </thead>
      <tbody>
        {[...list].reverse().map((t, i) => (
          <tr key={i} className="border-t text-right align-top">
            <td className="py-1.5 text-left">
              <span className={t.side === 'long' ? 'text-bid' : 'text-ask'}>{t.side === 'long' ? 'Long' : 'Short'}</span>
              <span className="block max-w-24 truncate font-sans text-[10px] text-muted-foreground" title={t.reason}>
                {t.part ? `${Math.round(t.part)}%, ` : ''}
                {t.reason}
              </span>
            </td>
            <td className="py-1.5">{fmtPrice(String(t.entry), t.entry)}</td>
            <td className="py-1.5">{t.open ? <span className="text-muted-foreground">open</span> : fmtPrice(String(t.exit), t.exit)}</td>
            <td className="py-1.5 text-muted-foreground">{t.bars}</td>
            <td className={cn('py-1.5', toneOf(t.pct))}>{signed(t.pct)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** What the script wrote with print(), newest first. */
export function Console({ r }: { r: RunResult }) {
  if (!r.prints.length)
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        <code className="font-mono text-foreground">print(x)</code> writes a value here with its bar, to see what a line works out to. <code className="font-mono text-foreground">if last_bar</code> above it keeps it to the newest bar.
      </p>
    )
  const when = (t: number, bar: number) => (t > 1e9 ? new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : `Bar ${bar}`)
  return (
    <ol className="-my-1 font-mono text-[11px]">
      {[...r.prints].reverse().map((p, i) => (
        <li key={i} className="flex gap-3 border-b border-foreground/[0.06] py-1 last:border-0">
          <span className="num shrink-0 text-muted-foreground" title={`Bar ${p.bar}, line ${p.line}`}>
            {when(p.t, p.bar)}
          </span>
          <span className="min-w-0 break-words">{p.text}</span>
        </li>
      ))}
    </ol>
  )
}

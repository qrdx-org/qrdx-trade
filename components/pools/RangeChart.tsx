'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Maximize2, Minus, Plus } from 'lucide-react'
import { showPrice } from '@/components/earn/bits'
import { useWidth } from '@/components/portfolio/bits'
import { layoutLabels } from '@/lib/chart/levels'
import { compact, size as fmtSize } from '@/lib/format'
import { MAX_TICK, priceTick, tickPrice } from '@/lib/liquidity'
import { timeTicks } from '@/lib/portfolio'
import { cn } from '@/lib/utils'

/** What the pool holds between two prices, as the pair is quoted. */
export interface DepthBar {
  lo: number
  hi: number
  base: number
  quote: number
  /** Both, in the quote. */
  worth: number
}

type Range = readonly [number, number]
type Grip = 'lo' | 'hi' | 'both'

const AXIS = 76
const FOOT = 24
/** One bar and the gap after it. */
const STEP = 8
const EASE = 320

/** A window that holds the range and the price with room around both; the whole curve gets a wide look at the middle. */
function fit([lo, hi]: Range, tick: number, full: boolean): [number, number] {
  if (full) return [tick - 14_000, tick + 14_000]
  const half = Math.max(tick - lo, hi - tick, 300) * 1.45
  return [tick - half, tick + half]
}

/** Moves to `to` over a moment instead of at once. */
function useGlide([a, b]: Range): [number, number] {
  const [at, setAt] = useState<[number, number]>([a, b])
  const cur = useRef(at)
  useEffect(() => {
    const from = cur.current
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const t0 = performance.now()
    let id = 0
    const step = (t: number) => {
      const k = still ? 1 : Math.min(1, (t - t0) / EASE)
      const e = 1 - (1 - k) ** 4
      cur.current = [from[0] + (a - from[0]) * e, from[1] + (b - from[1]) * e]
      setAt(cur.current)
      if (k < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [a, b])
  return at
}

/**
 * Prices run up the page (in even ratios): on the left where the price has been, on the right what
 * the pool holds at each one, and across both the range the liquidity would earn in. Drag an end of
 * it, or all of it; with the keyboard, an end is a slider. Everything is in ticks as the pair is
 * quoted, so up is always the base going up.
 */
export function RangeChart({
  tick,
  range,
  full,
  spacing,
  depth,
  history,
  mine,
  onRange,
  base,
  quote,
}: {
  tick: number
  range: Range
  full: boolean
  spacing: number
  depth: (lo: number, hi: number, n: number) => DepthBar[]
  /** Where the price was, oldest first; null while it is read, empty when nothing is known. */
  history: { from: number; to: number; points: { t: number; tick: number }[] } | null
  /** Your positions in the pool. */
  mine: { range: Range; earning: boolean }[]
  onRange: (r: [number, number]) => void
  base: string
  quote: string
}) {
  const [box, w] = useWidth<HTMLDivElement>()
  const small = w > 0 && w < 560
  const H = small ? 340 : 520
  const axis = small ? 62 : AXIS
  const plotW = Math.max(w - axis, 1)
  const histW = Math.round(plotW * (small ? 0.52 : 0.62))
  const [view, setView] = useState<[number, number]>(() => fit(range, tick, full))
  const [held, setHeld] = useState<Grip | null>(null)
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const start = useRef<{ at: number; range: Range } | null>(null)
  const [vlo, vhi] = useGlide(view)

  // A range chosen elsewhere (a preset, a typed price) brings the window with it; a drag does not until it ends.
  const key = `${range[0]},${range[1]}`
  const seen = useRef(key)
  useEffect(() => {
    if (held || seen.current === key) return
    seen.current = key
    const [lo, hi] = view
    const roomy = full || (range[0] > lo + (hi - lo) * 0.04 && range[1] < hi - (hi - lo) * 0.04 && range[1] - range[0] > (hi - lo) * 0.14)
    if (!roomy || full) setView(fit(range, tick, full))
  }, [key, held]) // eslint-disable-line react-hooks/exhaustive-deps

  const y = (t: number) => (1 - (t - vlo) / (vhi - vlo)) * H
  const at = (py: number) => vlo + (1 - py / H) * (vhi - vlo)
  const clamp = (v: number) => Math.min(H, Math.max(0, v))

  const bars = useMemo(() => depth(vlo, vhi, Math.max(8, Math.floor(H / STEP))), [depth, vlo, vhi, H])
  const gutter = 10 + Math.min(mine.length, 6) * 6
  const barMax = plotW - histW - gutter
  const inside = (b: DepthBar) => full || ((b.lo + b.hi) / 2 >= range[0] && (b.lo + b.hi) / 2 < range[1])
  // Drawn to the scale of what is in the range: a wall far from it would flatten everything that matters
  // to it. A bar that is longer than there is room for fades out where it is cut.
  const most = Math.max(...bars.filter(inside).map((b) => b.worth), 0) || Math.max(1e-12, ...bars.map((b) => b.worth))
  const cut = bars.some((b) => b.worth > most * 1.001)

  const grid = useMemo(() => {
    const n = small ? 4 : 6
    const out = new Set<number>()
    for (let i = 0; i <= n; i++) out.add(Number(tickPrice(vlo + ((i + 0.5) / (n + 1)) * (vhi - vlo)).toPrecision(vhi - vlo > 2500 ? 2 : 3)))
    return [...out].map(priceTick)
  }, [vlo, vhi, small])

  const line = useMemo(() => {
    if (!history?.points.length) return null
    const x = (t: number) => ((t - history.from) / Math.max(1, history.to - history.from)) * (histW - 10)
    return { x, d: history.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.tick).toFixed(1)}`).join('') }
  }, [history, histW, vlo, vhi, H]) // eslint-disable-line react-hooks/exhaustive-deps

  const snap = (t: number) => Math.round(t / spacing) * spacing || 0
  const bound = Math.floor(MAX_TICK / spacing) * spacing

  const down = (g: Grip) => (e: PointerEvent<SVGElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setHeld(g)
    setHover(null)
    // The whole curve has no ends to hold: they come in from the edges of the window.
    start.current = { at: at(e.clientY - e.currentTarget.ownerSVGElement!.getBoundingClientRect().top), range: full ? [snap(vlo), snap(vhi)] : range }
  }
  const drag = (e: PointerEvent<SVGElement>) => {
    if (!held || !start.current) return
    const py = clamp(e.clientY - e.currentTarget.ownerSVGElement!.getBoundingClientRect().top)
    const [lo, hi] = start.current.range
    const moved = at(py) - start.current.at
    if (held === 'lo') onRange([Math.max(-bound, Math.min(snap(lo + moved), hi - spacing)), hi])
    else if (held === 'hi') onRange([lo, Math.min(bound, Math.max(snap(hi + moved), lo + spacing))])
    else {
      const d = snap(moved)
      onRange([Math.max(-bound, lo + d), Math.min(bound, hi + d)])
    }
  }
  const up = () => {
    if (!held) return
    setHeld(null)
    start.current = null
    seen.current = ''
  }
  const keys = (g: 'lo' | 'hi') => (e: KeyboardEvent) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key]
    if (!d) return
    e.preventDefault()
    const [lo, hi] = full ? [snap(vlo), snap(vhi)] : range
    onRange(g === 'lo' ? [Math.max(-bound, Math.min(lo + d * spacing, hi - spacing)), hi] : [lo, Math.min(bound, Math.max(hi + d * spacing, lo + spacing))])
  }

  const zoom = (k: number) => {
    const [lo, hi] = view
    const half = Math.min(60_000, Math.max(120, ((hi - lo) / 2) * k))
    setView([tick - half, tick + half])
  }

  const [ylo, yhi] = full ? [H, 0] : [clamp(y(range[0])), clamp(y(range[1]))]
  const pct = (t: number) => {
    const p = (tickPrice(t - tick) - 1) * 100
    return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p) >= 1000 ? compact(Math.abs(p)) : Math.abs(p).toFixed(Math.abs(p) < 10 ? 1 : 0)}%`
  }
  const floor = -bound
  const ends = [
    { g: 'hi' as const, y: yhi, tick: range[1], value: full ? '∞' : showPrice(tickPrice(range[1]), tickPrice(tick)) },
    { g: 'lo' as const, y: ylo, tick: range[0], value: full ? '0' : showPrice(tickPrice(range[0]), tickPrice(tick)) },
  ]
  const tags = layoutLabels([yhi, clamp(y(tick)), ylo], 30, 12, H - 12)

  const over = hover && !held ? hover : null
  const bar = over && over.x > histW ? bars.find((b) => at(over.y) >= b.lo && at(over.y) < b.hi) : null
  const past = over && over.x <= histW && line && history ? history.points.reduce((best, p) => (Math.abs(line.x(p.t) - over.x) < Math.abs(line.x(best.t) - over.x) ? p : best)) : null
  const times = history && history.points.length ? timeTicks(history.from, history.to, small ? 2 : 5) : null

  return (
    <div>
      <div ref={box} className="relative select-none" style={{ height: H + FOOT }}>
        {w > 0 && (
          <svg width={w} height={H + FOOT} className="block overflow-visible" onPointerMove={(e) => { if (held) return; const r = e.currentTarget.getBoundingClientRect(); setHover({ x: e.clientX - r.left, y: e.clientY - r.top }) }} onPointerLeave={() => setHover(null)}>
            <defs>
              <clipPath id="range-plot">
                <rect x={0} y={0} width={plotW} height={H} />
              </clipPath>
              <linearGradient id="range-cut" x1={plotW - barMax} x2={plotW} y1="0" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor="hsl(var(--foreground))" stopOpacity="0" />
                <stop offset="0.3" stopColor="hsl(var(--foreground))" />
              </linearGradient>
            </defs>
            {grid.map((t) => {
              const gy = y(t)
              const near = tags.some((x) => Math.abs(x - gy) < 20)
              return (
                <g key={t.toFixed(2)}>
                  <line x1={0} x2={plotW} y1={gy} y2={gy} className="stroke-foreground/[0.06]" />
                  {!near && gy > 8 && gy < H - 4 && (
                    <text x={w} y={gy + 3.5} textAnchor="end" className="num fill-muted-foreground text-[11px]">
                      {showPrice(tickPrice(t), tickPrice(tick))}
                    </text>
                  )}
                </g>
              )
            })}

            <g clipPath="url(#range-plot)">
              <rect
                x={0}
                y={yhi}
                width={plotW}
                height={Math.max(1, ylo - yhi)}
                onPointerDown={full ? undefined : down('both')}
                onPointerMove={drag}
                onPointerUp={up}
                onPointerCancel={up}
                className={cn('fill-foreground/[0.055] transition-[fill] duration-300', !full && 'cursor-grab touch-none hover:fill-foreground/[0.08]', held === 'both' && '!cursor-grabbing fill-foreground/10')}
              />
              {bars.map((b, i) => {
                const top = y(b.hi)
                const over = b.worth > most * 1.001
                const len = b.worth > 0 ? Math.min(barMax, Math.max(2, (b.worth / most) * barMax)) : 0
                return len ? (
                  <rect key={i} x={plotW - len} y={top + 1} width={len} height={Math.max(1, y(b.lo) - top - 2)} rx={2} fill={over ? 'url(#range-cut)' : 'hsl(var(--foreground))'} className={cn('pointer-events-none transition-opacity duration-300', bar === b ? 'opacity-60' : !inside(b) && 'opacity-25')} />
                ) : null
              })}
              {line && <path d={line.d} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="pointer-events-none stroke-foreground" />}
              {mine.slice(0, 6).map((m, i) => (
                <line key={i} x1={histW + 4 + i * 6} x2={histW + 4 + i * 6} y1={clamp(y(m.range[1]))} y2={clamp(y(m.range[0]))} strokeWidth={2} strokeLinecap="round" className={cn('pointer-events-none', m.earning ? 'stroke-bid' : 'stroke-foreground/35')} />
              ))}
              <line x1={0} x2={plotW} y1={y(tick)} y2={y(tick)} strokeDasharray="2 5" strokeLinecap="round" className="pointer-events-none stroke-foreground/50" />
            </g>
            {line && <circle cx={line.x(history!.to)} cy={y(tick)} r={5} strokeWidth={2.5} className="pointer-events-none fill-foreground stroke-card" />}
            {past && line && (
              <g className="pointer-events-none">
                <line x1={line.x(past.t)} x2={line.x(past.t)} y1={0} y2={H} className="stroke-foreground/30" />
                {y(past.tick) >= 0 && y(past.tick) <= H && <circle cx={line.x(past.t)} cy={y(past.tick)} r={4} strokeWidth={2} className="fill-foreground stroke-card" />}
              </g>
            )}

            {ends.map((e, i) => (
              <g
                key={e.g}
                role="slider"
                tabIndex={0}
                aria-label={e.g === 'hi' ? 'Highest price of the range' : 'Lowest price of the range'}
                aria-orientation="vertical"
                aria-valuemin={floor}
                aria-valuemax={bound}
                aria-valuenow={e.tick}
                aria-valuetext={full ? (e.g === 'hi' ? 'no limit' : 'zero') : `${e.value} ${quote} per ${base}, ${pct(e.tick)} from now`}
                onPointerDown={down(e.g)}
                onPointerMove={drag}
                onPointerUp={up}
                onPointerCancel={up}
                onKeyDown={keys(e.g)}
                className="group cursor-ns-resize touch-none outline-none"
              >
                <rect x={0} y={e.y - 16} width={w} height={32} fill="transparent" />
                <line x1={0} x2={plotW} y1={e.y} y2={e.y} strokeWidth={held === e.g ? 2.5 : 1.5} className="stroke-foreground" />
                <g transform={`translate(${small ? 26 : 34},${Math.min(H - 9, Math.max(9, e.y))})`}>
                  <rect x={-17} y={-9} width={34} height={18} rx={9} className={cn('fill-foreground transition-[scale] duration-300 ease-out-expo group-hover:scale-110 group-focus-visible:stroke-[3px]', held === e.g && 'scale-115')} stroke="hsl(var(--signal) / 0.5)" strokeWidth={0} />
                  <path d="M-5,-2H5M-5,2H5" strokeWidth={1.5} strokeLinecap="round" className="stroke-background" />
                </g>
                <text x={w} y={tags[i * 2] - 1} textAnchor="end" className="num fill-foreground text-[12px] font-medium">
                  {e.value}
                </text>
                <text x={w} y={tags[i * 2] + 12} textAnchor="end" className="num fill-muted-foreground text-[10.5px]">
                  {full ? 'no limit' : pct(e.tick)}
                </text>
              </g>
            ))}
            <g className="pointer-events-none" transform={`translate(${plotW + 6},${tags[1]})`}>
              <rect x={0} y={-10} width={axis - 6} height={20} rx={6} className="fill-foreground" />
              <text x={axis - 12} y={4} textAnchor="end" className="num fill-background text-[12px] font-medium">
                {showPrice(tickPrice(tick))}
              </text>
            </g>
            {times?.at.map((t) => {
              const x = line!.x(t)
              return x < 20 || x > histW - 30 ? null : (
                <text key={t} x={x} y={H + 17} textAnchor="middle" className="num fill-muted-foreground text-[11px]">
                  {new Date(t * 1000).toLocaleString([], times.step >= 86_400 || new Date(t * 1000).getHours() + new Date(t * 1000).getMinutes() === 0 ? { month: 'short', day: 'numeric' } : { hour: 'numeric', minute: '2-digit' })}
                </text>
              )
            })}
            <text x={plotW} y={H + 17} textAnchor="end" className="fill-muted-foreground text-[11px]">
              In the pool
            </text>
          </svg>
        )}
        {history && !history.points.length && <p className="pointer-events-none absolute left-16 top-4 text-xs text-muted-foreground">No price history yet.</p>}
        {(bar || past) && over && (
          <div className="menu pointer-events-none absolute z-10 w-[208px] rounded-lg p-3 text-xs" style={{ top: Math.min(H - 84, Math.max(0, over.y - 40)), left: bar ? Math.max(0, histW - 216 + (small ? 40 : 0)) : over.x + 224 > plotW ? Math.max(0, over.x - 220) : over.x + 14 }}>
            {bar ? (
              <>
                <p className="num text-muted-foreground">
                  {showPrice(tickPrice(bar.lo), tickPrice(tick))} to {showPrice(tickPrice(bar.hi), tickPrice(tick))}
                </p>
                <p className="num mt-1 text-sm font-medium">
                  {bar.base > 0 && `${fmtSize(bar.base.toFixed(8))} ${base}`}
                  {bar.base > 0 && bar.quote > 0 && ' and '}
                  {bar.quote > 0 && `${fmtSize(bar.quote.toFixed(8))} ${quote}`}
                  {!bar.base && !bar.quote && 'Nothing here'}
                </p>
                {bar.base > 0 && (
                  <p className="num mt-0.5 text-muted-foreground">
                    worth {compact(bar.worth)} {quote}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="num text-sm font-medium">
                  {showPrice(tickPrice(past!.tick))} {quote}
                </p>
                <p className="num mt-0.5 text-muted-foreground">{new Date(past!.t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
              </>
            )}
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
          <li className="flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-[3px] bg-foreground" /> In your range
          </li>
          <li className="flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-[3px] bg-foreground/25" /> Outside it
          </li>
          {mine.length > 0 && (
            <li className="flex items-center gap-2">
              <span className="h-3.5 w-0.5 rounded-full bg-bid" /> Yours, earning
              {mine.some((m) => !m.earning) && (
                <>
                  <span className="ml-1.5 h-3.5 w-0.5 rounded-full bg-foreground/35" /> not earning
                </>
              )}
            </li>
          )}
          {cut && (
            <li className="flex items-center gap-2">
              <span className="h-2.5 w-6 rounded-[3px] bg-gradient-to-r from-transparent to-foreground/40" /> More than fits
            </li>
          )}
        </ul>
        <div className="flex items-center gap-1">
          {(
            [
              ['Zoom out', Minus, () => zoom(1.6)],
              ['Zoom in', Plus, () => zoom(1 / 1.6)],
              ['Fit to the range', Maximize2, () => setView(fit(range, tick, full))],
            ] as const
          ).map(([label, Icon, go]) => (
            <button key={label} type="button" onClick={go} aria-label={label} title={label} className="press grid h-9 w-9 place-items-center rounded-full border border-foreground/12 text-muted-foreground hover:border-foreground/40 hover:text-foreground">
              <Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

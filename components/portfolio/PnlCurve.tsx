'use client'

import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useWidth, toneOf } from '@/components/portfolio/bits'
import { price as fmtPrice, size as fmtSize } from '@/lib/format'
import { dollars, niceTicks, timeTicks, type Curve } from '@/lib/portfolio'
import { cn } from '@/lib/utils'

/** The trades under the line, and the axis's labels under those. */
const RUG = 26
const AXIS = 24
const TOP = 14
const SIDE = 62

const when = (t: number, step: number) =>
  new Date(t * 1000).toLocaleString([], step >= 86_400 ? { month: 'short', day: 'numeric' } : new Date(t * 1000).getHours() === 0 && new Date(t * 1000).getMinutes() === 0 ? { month: 'short', day: 'numeric' } : { hour: 'numeric', minute: '2-digit' })

/** A point of the line as pointed at: its moment, and what the range had made or lost by then. */
export interface CurvePoint {
  t: number
  v: number
  now: boolean
}

/**
 * Profit and loss over time, on a true time axis: a step after each trade, green over zero and red
 * under it, then dashed to now with open positions at today's price. Every trade is a tick below
 * (up for a buy, down for a sell). Point, drag a finger or use the arrow keys to read any moment.
 * With `even`, each trade gets the same room instead of each hour, so a burst of trades stays legible.
 */
export function PnlCurve({ curve, onPoint, even = false, className }: { curve: Curve; onPoint: (p: CurvePoint | null) => void; even?: boolean; className?: string }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const [at, setAt] = useState<number | null>(null)
  const id = useId()
  const small = w > 0 && w < 560
  const h = small ? 280 : 400
  const side = small ? 48 : SIDE
  const plot = { w: Math.max(w - side, 1), h: h - TOP - RUG - AXIS }

  const stops = useMemo<CurvePoint[]>(() => [...curve.points.map((p) => ({ ...p, now: false })), { t: curve.to, v: curve.end, now: true }], [curve])
  const g = useMemo(() => {
    const vs = stops.map((s) => s.v)
    let [lo, hi] = [Math.min(0, ...vs), Math.max(0, ...vs)]
    if (hi === lo) [lo, hi] = [-1, 1]
    const room = (hi - lo) * 0.08
    if (lo < 0) lo -= room
    if (hi > 0) hi += room
    const order = new Map<number, number>()
    if (even) for (const s of stops) if (!order.has(s.t)) order.set(s.t, order.size)
    const moments = [...order.keys()]
    const place = (t: number) => order.get(t) ?? Math.max(0, moments.findIndex((m) => m > t) - 1)
    const x = (t: number) => (even ? place(t) / Math.max(moments.length - 1, 1) : (t - curve.from) / Math.max(curve.to - curve.from, 1)) * plot.w
    const y = (v: number) => TOP + (1 - (v - lo) / (hi - lo)) * plot.h
    const pts = curve.points
    let line = `M${x(pts[0].t).toFixed(1)},${y(pts[0].v).toFixed(1)}`
    for (let i = 1; i < pts.length; i++) line += `H${x(pts[i].t).toFixed(1)}V${y(pts[i].v).toFixed(1)}`
    const last = pts[pts.length - 1]
    const zero = y(0)
    return { x, y, line, last, zero, area: `${line}V${zero.toFixed(1)}H0Z`, ticks: niceTicks(lo, hi, small ? 3 : 4), times: even ? evenTicks(moments, small ? 2 : 4) : timeTicks(curve.from, curve.to, small ? 3 : 6) }
  }, [stops, curve, even, plot.w, plot.h, small])

  const go = (i: number | null) => {
    setAt(i)
    onPoint(i === null ? null : stops[i])
  }
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    let best = 0
    for (let i = 1; i < stops.length; i++) if (Math.abs(g.x(stops[i].t) - px) <= Math.abs(g.x(stops[best].t) - px)) best = i
    go(best)
  }
  const key = (e: KeyboardEvent) => {
    const from = at ?? stops.length - 1
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: stops.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    go(Math.max(0, Math.min(stops.length - 1, to)))
  }

  const cur = at === null ? null : stops[Math.min(at, stops.length - 1)]
  const here = cur && !cur.now ? curve.trades.filter((t) => t.time === cur.t) : []
  const shown = cur ?? stops[stops.length - 1]
  // Beside the line it reads, on whichever side has room, so it never covers the point.
  const tip = cur ? (g.x(cur.t) + 236 <= w ? g.x(cur.t) + 16 : Math.max(0, g.x(cur.t) - 236)) : 0

  return (
    <div ref={box} className={cn('relative select-none', className)} style={{ height: h }}>
      {w > 0 && (
        <svg
          width={w}
          height={h}
          role="slider"
          tabIndex={0}
          aria-label="Profit and loss over time"
          aria-valuemin={0}
          aria-valuemax={stops.length - 1}
          aria-valuenow={at ?? stops.length - 1}
          aria-valuetext={`${dollars(shown.v, true)}, ${shown.now ? 'now' : new Date(shown.t * 1000).toLocaleString()}`}
          className="block cursor-crosshair touch-pan-y rounded-lg"
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => go(null)}
          onKeyDown={key}
          onBlur={() => go(null)}
        >
          <defs>
            <clipPath id={`${id}t`}>
              <rect x={-4} y={0} width={w + 8} height={Math.max(g.zero - 1.5, 0)} />
            </clipPath>
            <clipPath id={`${id}b`}>
              <rect x={-4} y={g.zero + 1.5} width={w + 8} height={h} />
            </clipPath>
            {(['bid', 'ask'] as const).map((c) => (
              <linearGradient key={c} id={`${id}${c}`} x1="0" x2="0" y1={c === 'bid' ? TOP : g.zero} y2={c === 'bid' ? g.zero : TOP + plot.h} gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor={`hsl(var(--${c}))`} stopOpacity={c === 'bid' ? 0.22 : 0} />
                <stop offset="1" stopColor={`hsl(var(--${c}))`} stopOpacity={c === 'bid' ? 0 : 0.22} />
              </linearGradient>
            ))}
          </defs>
          {g.ticks.map((v) => (
            <g key={v}>
              <line x1={0} x2={plot.w} y1={g.y(v)} y2={g.y(v)} className={v === 0 ? 'stroke-foreground/30' : 'stroke-foreground/[0.07]'} />
              <text x={w} y={g.y(v) + 3.5} textAnchor="end" className="num money fill-muted-foreground text-[11px]">
                {short(v)}
              </text>
            </g>
          ))}
          {g.times.at.map((t) => {
            const x = g.x(t)
            if (x < 16 || x > plot.w - 16) return null
            return (
              <text key={t} x={x} y={h - 4} textAnchor="middle" className="num fill-muted-foreground text-[11px]">
                {when(t, g.times.step)}
              </text>
            )
          })}
          <g className="curve-in">
            {/* At zero the line is neither gain nor loss: ink, with the colours over it on either side. */}
            <path d={g.line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-foreground/60" />
            {(['t', 'b'] as const).map((s) => (
              <g key={s} clipPath={`url(#${id}${s})`}>
                <path d={g.area} fill={`url(#${id}${s === 't' ? 'bid' : 'ask'})`} />
                <path d={g.line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={s === 't' ? 'stroke-bid' : 'stroke-ask'} />
              </g>
            ))}
            <line x1={g.x(g.last.t)} y1={g.y(g.last.v)} x2={plot.w} y2={g.y(curve.end)} strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" className="stroke-foreground/60" />
            {curve.trades.map((t, i) => {
              const buy = t.side === 'buy'
              const y = TOP + plot.h + RUG / 2 + 4
              return <line key={i} x1={g.x(t.time)} x2={g.x(t.time)} y1={y} y2={buy ? y - 9 : y + 9} strokeWidth={2} strokeLinecap="round" className={buy ? 'stroke-bid/70' : 'stroke-ask/70'} />
            })}
            {curve.trades.length > 0 && <line x1={0} x2={plot.w} y1={TOP + plot.h + RUG / 2 + 4} y2={TOP + plot.h + RUG / 2 + 4} className="stroke-foreground/15" />}
          </g>
          {cur && <line x1={g.x(cur.t)} x2={g.x(cur.t)} y1={TOP} y2={TOP + plot.h + RUG} className="stroke-foreground/45" />}
          <circle cx={g.x(shown.t)} cy={g.y(shown.v)} r={5} strokeWidth={2.5} className="fill-foreground stroke-background" />
        </svg>
      )}
      {cur && (
        <div className="menu pointer-events-none absolute top-1 z-10 w-[220px] rounded-lg p-3 text-xs" style={{ transform: `translateX(${tip}px)` }}>
          <p className="flex items-baseline justify-between gap-3">
            <span className={cn('num money text-sm font-medium', toneOf(cur.v))}>{dollars(cur.v, true)}</span>
            <span className="num text-muted-foreground">{cur.now ? 'now' : new Date(cur.t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
          </p>
          {here.slice(0, 3).map((t, i) => (
            <p key={i} className="num mt-1.5 text-muted-foreground">
              <span className="text-foreground">{t.side === 'buy' ? 'Bought' : 'Sold'}</span> {fmtSize(t.amount)} {t.base} at {fmtPrice(t.price)} {t.quote}
            </p>
          ))}
          {here.length > 3 && <p className="mt-1.5 text-muted-foreground">and {here.length - 3} more in the same block</p>}
          {cur.now && <p className="mt-1.5 text-muted-foreground">Open positions at today’s price</p>}
        </div>
      )}
    </div>
  )
}

/** Trades to name along an even axis, spread across it, by day when they span more than two. */
function evenTicks(moments: number[], count: number): { at: number[]; step: number } {
  const traded = moments.slice(1, -1)
  const n = Math.min(count, traded.length)
  const at = Array.from({ length: n }, (_, i) => traded[Math.floor(((i + 0.5) * traded.length) / n)])
  return { at, step: traded.length > 1 && traded[traded.length - 1] - traded[0] > 2 * 86_400 ? 86_400 : 60 }
}

/** An axis's dollars: as few digits as say it. */
function short(v: number): string {
  const a = Math.abs(v)
  const s = v < 0 ? '-$' : '$'
  if (a >= 1e6) return `${s}${+(a / 1e6).toFixed(2)}M`
  if (a >= 1e4) return `${s}${+(a / 1e3).toFixed(1)}K`
  return `${s}${a < 1 && a > 0 ? +a.toPrecision(2) : +a.toFixed(2)}`
}

'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts'
import { Bell, Eye, EyeOff, Magnet, Minus, MousePointer2, MoveUpRight, Ruler, Square, SquarePen, Trash2, TrendingDown, TrendingUp, X } from 'lucide-react'
import { toast } from '@/components/notify/toast'
import { iconButton, Menu, MenuItem, Tip } from '@/components/motion'
import { addAlert } from '@/lib/alerts'
import { FIB, logicalOf, planRatio, readDrawings, timeOf, type Drawing, type Point, type Tool } from '@/lib/chart/drawings'
import type { Bar } from '@/lib/chart/indicators'
import { price as fmtPrice } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { FillTicket } from './types'
import { useChartFrame } from './useChartFrame'

export interface AlertTarget {
  path: string
  label: string
  slot: string
}

/** Drawings kept in this browser per market and unit (a level in QRDX is not a level in USD). */
export function useDrawings(storageKey: string) {
  const key = `qrdx-trade:drawings:${storageKey}`
  const [state, setState] = useState<{ key: string; list: Drawing[] }>({ key: '', list: [] })
  useEffect(() => setState({ key, list: readDrawings(localStorage.getItem(key)) }), [key])
  const save = useCallback(
    (list: Drawing[]) => {
      setState({ key, list })
      try {
        localStorage.setItem(key, JSON.stringify(list))
      } catch {
        /* storage unavailable: this visit only */
      }
    },
    [key]
  )
  return { list: state.key === key ? state.list : [], save }
}

type Part = 'a' | 'b' | 'all' | 'tp' | 'sl' | 'entry'

export function Drawings({
  chart,
  series,
  bars,
  interval,
  last,
  drawings,
  save,
  tool,
  setTool,
  magnet,
  hidden,
  unit,
  patch,
  alert,
}: {
  chart: IChartApi | null
  series: ISeriesApi<SeriesType> | null
  bars: Bar[]
  /** The bar length, in the units of the bars' times. */
  interval: number
  last: number | null
  drawings: Drawing[]
  save: (d: Drawing[]) => void
  tool: Tool
  setTool: (t: Tool) => void
  /** Points settle on a bar's open, high, low or close when near one. */
  magnet: boolean
  hidden: boolean
  unit: string
  patch?: FillTicket
  alert?: AlertTarget
}) {
  useChartFrame(chart, series)
  const box = useRef<SVGSVGElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [draft, setDraft] = useState<Drawing | null>(null)
  const [moved, setMoved] = useState<Drawing | null>(null)
  const [ruler, setRuler] = useState<{ a: Point; b: Point; done: boolean } | null>(null)
  const times = useMemo(() => bars.map((b) => b.t), [bars])
  const grab = useRef<{ part: Part; from: Point; was: Drawing } | null>(null)

  const height = chart?.panes()[0]?.getHeight() ?? 0
  const width = Math.max(0, (box.current?.clientWidth ?? 0) - (chart?.priceScale('right').width() ?? 0))
  const x = (t: number) => chart?.timeScale().logicalToCoordinate(logicalOf(times, interval, t) as never) ?? null
  const y = (p: number) => series?.priceToCoordinate(p) ?? null
  const pointAt = (e: { clientX: number; clientY: number }): Point | null => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return null
    const [cx, cy] = [e.clientX - r.left, e.clientY - r.top]
    const logical = chart?.timeScale().coordinateToLogical(cx)
    const p = series?.coordinateToPrice(cy)
    if (logical == null || p == null) return null
    let price = Number(p)
    const bar = magnet ? bars[Math.round(logical)] : undefined
    if (bar) {
      const near = [bar.o, bar.h, bar.l, bar.c].map((v) => ({ v, d: Math.abs((y(v) ?? Infinity) - cy) })).sort((m, n) => m.d - n.d)[0]
      if (near.d < 10) price = near.v
    }
    return { t: Math.round(timeOf(times, interval, logical)), p: price }
  }

  useEffect(() => {
    if (tool !== 'measure') setRuler(null)
    if (tool !== 'cursor') setSelected(null)
  }, [tool])

  const onDown = (e: React.PointerEvent) => {
    if (tool === 'cursor' || e.button !== 0) return
    const pt = pointAt(e)
    if (!pt) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const id = `${Date.now()}`
    if (tool === 'measure') setRuler({ a: pt, b: pt, done: false })
    else if (tool === 'hline') {
      save([...drawings, { id, kind: 'hline', a: pt }])
      setSelected(id)
      setTool('cursor')
    } else if (tool === 'long' || tool === 'short') {
      // A plan opens at twice the reward for the risk, sized to what is on screen.
      const [top, bottom] = [series!.coordinateToPrice(0), series!.coordinateToPrice(height)]
      const risk = (Number(top) - Number(bottom)) * 0.1
      const dir = tool === 'long' ? 1 : -1
      save([...drawings, { id, kind: tool, a: pt, b: { t: pt.t + interval * 24, p: pt.p }, tp: pt.p + dir * risk * 2, sl: pt.p - dir * risk }])
      setSelected(id)
      setTool('cursor')
    } else setDraft({ id, kind: tool, a: pt, b: pt })
  }
  const onMove = (e: React.PointerEvent) => {
    if (!draft && !(ruler && !ruler.done)) return
    const pt = pointAt(e)
    if (!pt) return
    if (draft) setDraft({ ...draft, b: pt })
    else setRuler((r) => r && { ...r, b: pt })
  }
  const onUp = () => {
    if (draft) {
      if (draft.b && (draft.b.t !== draft.a.t || draft.b.p !== draft.a.p)) {
        save([...drawings, draft])
        setSelected(draft.id)
        setTool('cursor')
      }
      setDraft(null)
    }
    if (ruler) setRuler({ ...ruler, done: true })
  }

  /** Move a drawing, or one end of it. */
  const take = (e: React.PointerEvent, d: Drawing, part: Part) => {
    if (tool !== 'cursor' || e.button !== 0) return
    const from = pointAt(e)
    if (!from) return
    e.preventDefault()
    e.stopPropagation()
    setSelected(d.id)
    grab.current = { part, from, was: d }
    let now = d
    const move = (ev: PointerEvent) => {
      const pt = pointAt(ev)
      const g = grab.current
      if (!pt || !g) return
      const w = g.was
      if (g.part === 'a') now = { ...w, a: pt }
      else if (g.part === 'b') now = { ...w, b: w.kind === 'long' || w.kind === 'short' ? { t: Math.max(pt.t, w.a.t + interval), p: w.a.p } : pt }
      else if (g.part === 'tp' || g.part === 'sl') {
        // Each side of a plan stays on its side of the entry.
        const over = (w.kind === 'long') === (g.part === 'tp')
        if (over ? pt.p > w.a.p : pt.p < w.a.p) now = { ...now, [g.part]: pt.p }
      } else if (w.kind === 'hline') now = { ...w, a: { ...w.a, p: pt.p } }
      else {
        const [dt, dp] = [pt.t - g.from.t, pt.p - g.from.p]
        now = { ...w, a: { t: w.a.t + dt, p: w.a.p + dp }, b: { t: w.b!.t + dt, p: w.b!.p + dp }, ...(w.tp !== undefined && w.sl !== undefined ? { tp: w.tp + dp, sl: w.sl + dp } : {}) }
      }
      setMoved(now)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      grab.current = null
      setMoved(null)
      if (now !== d) save(drawings.map((o) => (o.id === d.id ? now : o)))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const remove = useCallback(
    (id: string) => {
      save(drawings.filter((d) => d.id !== id))
      setSelected(null)
    },
    [drawings, save]
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')) return
      if (e.key === 'Escape') {
        setTool('cursor')
        setDraft(null)
        setRuler(null)
        setSelected(null)
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) remove(selected)
    }
    // A click that no drawing took lets go of the chosen one.
    const away = (e: PointerEvent) => !(e.target as HTMLElement).closest?.('[data-drawing], [data-drawing-bar]') && setSelected(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', away)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', away)
    }
  }, [selected, remove, setTool])

  const shown = (hidden ? [] : draft ? [...drawings, draft] : drawings).map((d) => (moved?.id === d.id ? moved : d))
  const sel = shown.find((d) => d.id === selected) ?? null
  const text = (p: number) => fmtPrice(String(p), last ?? p)
  const pct = (from: number, to: number) => `${to >= from ? '+' : '−'}${Math.abs(((to - from) / from) * 100).toFixed(2)}%`
  const order = (d: Drawing) => (d.kind === 'long' || d.kind === 'short' ? { side: d.kind === 'long' ? ('buy' as const) : ('sell' as const), price: clean(d.a.p), tp: clean(d.tp!), sl: clean(d.sl!) } : null)

  return (
    <>
      <svg
        ref={box}
        className={cn('absolute inset-x-0 top-0 z-[5] w-full', tool === 'cursor' ? 'pointer-events-none' : 'cursor-crosshair touch-none')}
        style={{ height: height || '100%' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
      >
        <defs>
          <clipPath id="plot-area">
            <rect x={0} y={0} width={width} height={height} />
          </clipPath>
        </defs>
        <g clipPath="url(#plot-area)">
          {shown.map((d) => (
            <Shape key={d.id} d={d} selected={d.id === selected} x={x} y={y} width={width} height={height} text={text} pct={pct} take={take} />
          ))}
          {ruler && <Measure a={ruler.a} b={ruler.b} x={x} y={y} text={text} pct={pct} bars={Math.round(logicalOf(times, interval, ruler.b.t) - logicalOf(times, interval, ruler.a.t))} />}
        </g>
      </svg>

      {sel && !draft && (
        <div data-drawing-bar className="menu pop absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-0.5 p-1 text-[11px]">
          <span className="px-2 font-medium">{NAME[sel.kind]}</span>
          {patch && (sel.kind === 'long' || sel.kind === 'short') && (
            <button type="button" onClick={() => patch({ kind: 'limit', ...order(sel)! })} className="press h-6 rounded-md bg-foreground px-2 font-medium text-background">
              Fill ticket
            </button>
          )}
          {patch && sel.kind === 'hline' && (
            <button type="button" onClick={() => patch({ kind: 'limit', price: clean(sel.a.p) })} className="press h-6 rounded-md px-2 hover:bg-foreground/[0.07]">
              Use as price
            </button>
          )}
          {alert && last !== null && sel.kind === 'hline' && (
            <button type="button" onClick={() => setAlert(alert, sel.a.p, last, unit)} className="press flex h-6 items-center gap-1 rounded-md px-2 hover:bg-foreground/[0.07]">
              <Bell className="h-3 w-3" /> Alert
            </button>
          )}
          <button type="button" onClick={() => remove(sel.id)} className="press flex h-6 w-6 items-center justify-center rounded-md text-ask hover:bg-ask/10" aria-label="Delete drawing">
            <Trash2 className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => setSelected(null)} className="press flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.07]" aria-label="Deselect">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </>
  )
}

const NAME: Record<Drawing['kind'], string> = { trend: 'Trend line', ray: 'Ray', hline: 'Level', rect: 'Zone', fib: 'Retracement', long: 'Long plan', short: 'Short plan' }
/** A drawn price as a plain decimal, without the noise of a pixel's fraction. */
const clean = (p: number) => String(Number(p.toPrecision(7)))

/** Tell me when the market gets there. A note, not an order. */
export function setAlert(a: AlertTarget, p: number, last: number, unit: string) {
  addAlert({ path: a.path, label: a.label, slot: a.slot as never, direction: p >= last ? 'above' : 'below', price: clean(p) })
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission().catch(() => undefined)
  toast({ icon: <Bell className="h-3.5 w-3.5" />, title: `Alert at ${fmtPrice(clean(p), last)} ${unit}`, body: 'You are told when the market gets there, while this site is open. It places no order.', ttl: 5_000 })
}

interface ShapeProps {
  d: Drawing
  selected: boolean
  x: (t: number) => number | null
  y: (p: number) => number | null
  width: number
  height: number
  text: (p: number) => string
  pct: (a: number, b: number) => string
  take: (e: React.PointerEvent, d: Drawing, part: Part) => void
}

function Shape({ d, selected, x, y, width, height, text, pct, take }: ShapeProps) {
  const ink = 'hsl(var(--foreground))'
  const hit = 'pointer-events-auto touch-none'
  const [x1, y1] = [x(d.a.t), y(d.a.p)]
  const [x2, y2] = d.b ? [x(d.b.t), y(d.b.p)] : [null, null]
  const knob = (part: Part, cx: number, cy: number, cursor = 'cursor-grab') => (
    <circle key={part} cx={cx} cy={cy} r={5} fill="hsl(var(--background))" stroke={ink} strokeWidth={1.5} className={cn(hit, cursor)} onPointerDown={(e) => take(e, d, part)} />
  )
  if (d.kind === 'hline') {
    if (y1 === null) return null
    return (
      <g data-drawing>
        <line x1={0} x2={width} y1={y1} y2={y1} stroke={ink} strokeOpacity={selected ? 0.9 : 0.5} strokeWidth={selected ? 1.5 : 1} />
        <line x1={0} x2={width} y1={y1} y2={y1} stroke="transparent" strokeWidth={12} className={cn(hit, 'cursor-ns-resize')} onPointerDown={(e) => take(e, d, 'all')} />
        <text x={width - 8} y={y1 - 5} fontSize={10} textAnchor="end" fill={ink} fillOpacity={0.7} className="num">
          {text(d.a.p)}
        </text>
      </g>
    )
  }
  if (x1 === null || y1 === null || x2 === null || y2 === null) return null
  if (d.kind === 'trend' || d.kind === 'ray') {
    // A ray runs on past its second point to the edge of the chart.
    const k = d.kind === 'ray' && x2 !== x1 ? Math.max(1, ((x2 > x1 ? width : 0) - x1) / (x2 - x1)) : 1
    const [ex, ey] = [x1 + (x2 - x1) * k, y1 + (y2 - y1) * k]
    return (
      <g data-drawing>
        <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={ink} strokeOpacity={0.9} strokeWidth={selected ? 2 : 1.5} />
        <line x1={x1} y1={y1} x2={ex} y2={ey} stroke="transparent" strokeWidth={12} className={cn(hit, 'cursor-move')} onPointerDown={(e) => take(e, d, 'all')} />
        {selected && [knob('a', x1, y1), knob('b', x2, y2)]}
      </g>
    )
  }
  const [left, right] = [Math.min(x1, x2), Math.max(x1, x2)]
  if (d.kind === 'rect') {
    return (
      <g data-drawing>
        <rect x={left} y={Math.min(y1, y2)} width={right - left} height={Math.abs(y2 - y1)} fill={ink} fillOpacity={0.06} stroke={ink} strokeOpacity={selected ? 0.8 : 0.35} className={cn(hit, 'cursor-move')} onPointerDown={(e) => take(e, d, 'all')} />
        {selected && [knob('a', x1, y1), knob('b', x2, y2)]}
      </g>
    )
  }
  if (d.kind === 'fib') {
    return (
      <g data-drawing>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ink} strokeOpacity={0.35} strokeDasharray="3 3" />
        {FIB.map((f, i) => {
          const p = d.b!.p + (d.a.p - d.b!.p) * f
          const yy = y(p)
          const next = FIB[i + 1] === undefined ? null : y(d.b!.p + (d.a.p - d.b!.p) * FIB[i + 1])
          if (yy === null) return null
          return (
            <g key={f}>
              {next !== null && <rect x={left} y={Math.min(yy, next)} width={Math.max(0, right - left)} height={Math.abs(next - yy)} fill={ink} fillOpacity={i % 2 ? 0.02 : 0.05} />}
              <line x1={left} x2={right} y1={yy} y2={yy} stroke={ink} strokeOpacity={f === 0.5 || f === 0.618 ? 0.8 : 0.4} />
              <text x={left + 5} y={yy - 4} fontSize={10} fill={ink} fillOpacity={0.75} className="num">
                {f} · {text(p)}
              </text>
            </g>
          )
        })}
        <rect x={left} y={Math.min(y1, y2)} width={right - left} height={Math.abs(y2 - y1)} fill="transparent" className={cn(hit, 'cursor-move')} onPointerDown={(e) => take(e, d, 'all')} />
        {selected && [knob('a', x1, y1), knob('b', x2, y2)]}
      </g>
    )
  }
  // A trade plan: what is hoped for, what is risked, and the ratio of the two.
  const [yt, ys] = [y(d.tp!), y(d.sl!)]
  if (yt === null || ys === null) return null
  const w = Math.max(40, right - left)
  const ratio = planRatio(d)
  return (
    <g data-drawing>
      <rect x={left} y={Math.min(yt, y1)} width={w} height={Math.abs(yt - y1)} fill="hsl(var(--bid))" fillOpacity={0.14} className={cn(hit, 'cursor-move')} onPointerDown={(e) => take(e, d, 'all')} />
      <rect x={left} y={Math.min(ys, y1)} width={w} height={Math.abs(ys - y1)} fill="hsl(var(--ask))" fillOpacity={0.14} className={cn(hit, 'cursor-move')} onPointerDown={(e) => take(e, d, 'all')} />
      <line x1={left} x2={left + w} y1={y1} y2={y1} stroke={ink} />
      <g fontSize={10} className="num">
        <text x={left + 6} y={yt + (yt < y1 ? 13 : -6)} fill="hsl(var(--bid))">
          {text(d.tp!)} · {pct(d.a.p, d.tp!)}
        </text>
        <text x={left + 6} y={ys + (ys < y1 ? 13 : -6)} fill="hsl(var(--ask))">
          {text(d.sl!)} · {pct(d.a.p, d.sl!)}
        </text>
        <text x={left + 6} y={y1 - 5} fill={ink}>
          {text(d.a.p)}
          {ratio !== null && ` · ${ratio.toFixed(2)} to 1`}
        </text>
      </g>
      {selected && [knob('tp', left + w / 2, yt, 'cursor-ns-resize'), knob('sl', left + w / 2, ys, 'cursor-ns-resize'), knob('b', left + w, y1, 'cursor-ew-resize')]}
      {selected && height > 0 && <circle cx={left} cy={y1} r={3} fill={ink} />}
    </g>
  )
}

function Measure({ a, b, x, y, text, pct, bars }: Pick<ShapeProps, 'x' | 'y' | 'text' | 'pct'> & { a: Point; b: Point; bars: number }) {
  const [x1, y1, x2, y2] = [x(a.t), y(a.p), x(b.t), y(b.p)]
  if (x1 === null || y1 === null || x2 === null || y2 === null) return null
  const up = b.p >= a.p
  const tone = up ? 'hsl(var(--bid))' : 'hsl(var(--ask))'
  const label = `${up ? '+' : '−'}${text(Math.abs(b.p - a.p))}  ${pct(a.p, b.p)}  ${Math.abs(bars)} bar${Math.abs(bars) === 1 ? '' : 's'}`
  const w = label.length * 6 + 16
  const cx = (x1 + x2) / 2
  const ly = y2 + (up ? -26 : 8)
  return (
    <g pointerEvents="none">
      <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} fill={tone} fillOpacity={0.12} stroke={tone} strokeOpacity={0.5} />
      <rect x={cx - w / 2} y={ly} width={w} height={18} rx={9} fill={tone} />
      <text x={cx} y={ly + 12.5} fontSize={10.5} textAnchor="middle" fill="#fff" className="num" fontWeight={500} style={{ whiteSpace: 'pre' }}>
        {label}
      </text>
    </g>
  )
}

const TOOLS: { id: Tool; icon: typeof Minus; label: string }[] = [
  { id: 'cursor', icon: MousePointer2, label: 'Pointer' },
  { id: 'trend', icon: TrendingUp, label: 'Trend line: press and drag' },
  { id: 'ray', icon: MoveUpRight, label: 'Ray: a line that runs on' },
  { id: 'hline', icon: Minus, label: 'Level: click a price' },
  { id: 'rect', icon: Square, label: 'Zone: press and drag' },
  { id: 'fib', icon: FibIcon as unknown as typeof Minus, label: 'Retracement: drag from the start of a move to its end' },
  { id: 'measure', icon: Ruler, label: 'Measure: press and drag' },
]

function FibIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden>
      <path d="M4 5h16M4 10h16M4 14h16M4 19h16M6 19 18 5" strokeWidth={1.7} />
    </svg>
  )
}

/** The drawing tools: a rail down the chart's left edge, or one button on a phone. */
export function ToolRail({
  tool,
  setTool,
  magnet,
  setMagnet,
  hidden,
  setHidden,
  count,
  onClear,
}: {
  tool: Tool
  setTool: (t: Tool) => void
  magnet: boolean
  setMagnet: (v: boolean) => void
  hidden: boolean
  setHidden: (v: boolean) => void
  count: number
  onClear: () => void
}) {
  const plans = (
    <>
      {(
        [
          ['long', TrendingUp, 'Long plan', 'Entry, target and stop, and their ratio'],
          ['short', TrendingDown, 'Short plan', 'The same, for a fall'],
        ] as const
      ).map(([id, Icon, label, about]) => (
        <Tip key={id} side="right" text={`${label}: ${about.toLowerCase()}. Click where you would enter.`}>
          <button type="button" aria-label={label} aria-pressed={tool === id} onClick={() => setTool(tool === id ? 'cursor' : id)} className={cn(iconButton(tool === id), tool !== id && (id === 'long' ? 'text-bid' : 'text-ask'))}>
            <Icon />
          </button>
        </Tip>
      ))}
    </>
  )
  return (
    <>
      <div role="toolbar" aria-label="Drawing tools" aria-orientation="vertical" className="hidden w-10 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-border/70 py-1.5 no-bar sm:flex">
        {TOOLS.map((t) => (
          <Tip key={t.id} side="right" text={t.label}>
            <button type="button" aria-label={t.label} aria-pressed={tool === t.id} onClick={() => setTool(tool === t.id ? 'cursor' : t.id)} className={iconButton(tool === t.id)}>
              <t.icon />
            </button>
          </Tip>
        ))}
        <span className="my-1 h-px w-5 shrink-0 bg-border" />
        {plans}
        <span className="my-1 h-px w-5 shrink-0 bg-border" />
        <Tip side="right" text="Magnet: points settle on a bar’s open, high, low or close">
          <button type="button" aria-label="Magnet" aria-pressed={magnet} onClick={() => setMagnet(!magnet)} className={cn(iconButton(), magnet && 'bg-foreground/10 text-foreground')}>
            <Magnet />
          </button>
        </Tip>
        {count > 0 && (
          <>
            <Tip side="right" text={hidden ? 'Show drawings' : 'Hide drawings'}>
              <button type="button" aria-label={hidden ? 'Show drawings' : 'Hide drawings'} onClick={() => setHidden(!hidden)} className={iconButton()}>
                {hidden ? <EyeOff /> : <Eye />}
              </button>
            </Tip>
            <Tip side="right" text={`Remove ${count === 1 ? 'the drawing' : `all ${count} drawings`}`}>
              <button type="button" aria-label="Remove all drawings" onClick={onClear} className={cn(iconButton(), 'hover:text-ask')}>
                <Trash2 />
              </button>
            </Tip>
          </>
        )}
      </div>
      <div className="absolute bottom-9 left-2 z-20 sm:hidden">
        <Menu
          side="top"
          label="Drawing tools"
          trigger={
            <button type="button" aria-label="Drawing tools" className={cn('menu press flex h-9 w-9 items-center justify-center', tool !== 'cursor' && 'bg-foreground text-background')}>
              <SquarePen className="h-4 w-4" />
            </button>
          }
        >
          {(close) => (
            <div className="w-56">
              {[...TOOLS, { id: 'long' as Tool, icon: TrendingUp, label: 'Long plan' }, { id: 'short' as Tool, icon: TrendingDown, label: 'Short plan' }].map((t) => (
                <MenuItem key={t.id} icon={<t.icon />} active={tool === t.id} onClick={() => (setTool(t.id), close())}>
                  {t.label.split(':')[0]}
                </MenuItem>
              ))}
              {count > 0 && (
                <MenuItem icon={<Trash2 />} tone="ask" onClick={() => (onClear(), close())}>
                  Remove all
                </MenuItem>
              )}
            </div>
          )}
        </Menu>
      </div>
    </>
  )
}

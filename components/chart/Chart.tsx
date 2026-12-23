'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type AutoscaleInfo,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import { useTheme } from 'next-themes'
import { Bell, ChevronsRight, Copy, Crosshair, Minus, Plus } from 'lucide-react'
import { MenuItem, Shimmer } from '@/components/motion'
import { useTicket, useTicketDraft } from '@/components/trade/ticket/store'
import { checkedParams, heikinAshi, indicatorDef, type Bar, type IndicatorInstance, type PaneLevel, type Plot } from '@/lib/chart/indicators'
import type { Tool } from '@/lib/chart/drawings'
import { withoutSpikes } from '@/lib/chart/levels'
import { cssColor, plotColor } from '@/lib/chart/theme'
import { priceDecimals, price as fmtPrice, size as fmtSize } from '@/lib/format'
import { INTERVALS, SECONDS, useCandles, type ChartInterval } from '@/lib/hooks/useCandles'
import { isTickInterval } from '@/lib/live-candles'
import type { Candle } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ChartToolbar, type ChartKind } from './ChartToolbar'
import { Drawings, setAlert, ToolRail, useDrawings, type AlertTarget } from './Drawings'
import { Legend } from './Legend'
import { useScripts } from './ScriptContext'
import { TradeLines } from './TradeLines'
import type { ChartTrading } from './types'

const clock = (at: number) => new Date(at * 1000).toLocaleTimeString([], { hour12: false })
const PREFS = 'qrdx-trade:chart'

interface Prefs {
  interval: ChartInterval
  kind: ChartKind
  unit: 'quote' | 'usd'
  scale: 'normal' | 'log' | 'percent'
  magnet: boolean
  volume: boolean
  indicators: IndicatorInstance[]
}
const DEFAULTS: Prefs = { interval: '1h', kind: 'candles', unit: 'quote', scale: 'normal', magnet: false, volume: true, indicators: [] }
const KINDS: ChartKind[] = ['candles', 'hollow', 'bars', 'line', 'area', 'baseline', 'heikin']

function readPrefs(): Prefs {
  try {
    const s = JSON.parse(localStorage.getItem(PREFS) ?? 'null') as Partial<Prefs> | null
    if (!s) return DEFAULTS
    return {
      interval: typeof s.interval === 'string' && ((INTERVALS as readonly string[]).includes(s.interval) || isTickInterval(s.interval)) ? s.interval : '1h',
      kind: KINDS.includes(s.kind as ChartKind) ? (s.kind as ChartKind) : 'candles',
      unit: s.unit === 'usd' ? 'usd' : 'quote',
      scale: s.scale === 'log' || s.scale === 'percent' ? s.scale : 'normal',
      magnet: s.magnet === true,
      volume: s.volume !== false,
      indicators: (Array.isArray(s.indicators) ? s.indicators : []).flatMap((i) => {
        const def = i && typeof i.id === 'string' ? indicatorDef(i.type) : undefined
        return def ? [{ id: i.id, type: i.type, hidden: i.hidden === true, params: checkedParams(def, i.params), ...(typeof i.color === 'string' ? { color: i.color } : {}) }] : []
      }),
    }
  } catch {
    return DEFAULTS
  }
}

/** The axis writes prices as the rest of the page does, and leaves the space under zero unlabelled. */
const axisPrices = (ref: number, dp: number) => ({ type: 'custom' as const, minMove: Math.pow(10, -dp), formatter: (p: number) => (p < 0 ? '' : fmtPrice(p.toFixed(dp), ref)) })

const toBar = (r: Candle): Bar => ({ t: r.t, o: +r.o, h: +r.h, l: +r.l, c: +r.c, v: +r.v, ...(r.at !== undefined ? { at: r.at } : {}) })

/** One indicator or script drawn on the chart. */
export interface Study {
  id: string
  name: string
  plots: Plot[]
  levels: PaneLevel[]
  hidden?: boolean
}

/**
 * The market's chart: live candles (lib/hooks/useCandles) in seven styles, indicators and a script's
 * plots in their own panes, drawings, and the account's trading at its prices (TradeLines). The view
 * is fitted only when the market, interval or unit changes, so a reader's zoom and scroll stay put.
 */
export function Chart({
  basePath,
  market,
  name,
  quoteSymbol,
  unit,
  trading,
  alert,
  storageId,
  markIs,
  onScripts,
  focus,
  setFocus,
}: {
  basePath: string
  /** The node's market (spot pair or perps id), which its stream reports trades on. */
  market?: string | null
  name: string
  /** A spot market's quote: the chart can show prices in it or in dollars. Omitted for USD markets. */
  quoteSymbol?: string
  unit: string
  trading: ChartTrading | null
  alert?: AlertTarget
  storageId: string
  /** What the last candle is not: perps are judged on the mark. */
  markIs?: string | null
  onScripts: () => void
  focus: boolean
  setFocus: (v: boolean) => void
}) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    setPrefs(readPrefs())
    setReady(true)
  }, [])
  const pref = useCallback(
    (p: Partial<Prefs>) =>
      setPrefs((s) => {
        const next = { ...s, ...p }
        try {
          localStorage.setItem(PREFS, JSON.stringify(next))
        } catch {}
        return next
      }),
    []
  )
  const { interval, kind } = prefs
  const tickMode = isTickInterval(interval)
  const usd = !!quoteSymbol && prefs.unit === 'usd'
  const { resolvedTheme } = useTheme()
  const scripts = useScripts()
  const ticket = useTicket()
  const draft = useTicketDraft()

  const wrap = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null)
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const lastLine = useRef<IPriceLine | null>(null)
  const kindRef = useRef(kind)
  kindRef.current = kind
  const [api, setApi] = useState<{ chart: IChartApi; series: ISeriesApi<SeriesType> } | null>(null)
  const byTime = useRef(new Map<number, Candle>())
  const [hover, setHover] = useState<{ t: number; x: number; y: number } | null>(null)
  const [away, setAway] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; price: number } | null>(null)
  const [tool, setTool] = useState<Tool>('cursor')
  const [hideDrawings, setHideDrawings] = useState(false)
  const [legendHeight, setLegendHeight] = useState(48)
  const [manual, setManual] = useState(false)

  // ── Drawing the candles ──
  const drawnTo = useRef(-1)
  const paint = useCallback((rows: Candle[], from: number | null, fresh: boolean) => {
    const main = mainRef.current
    const vol = volumeRef.current
    const chart = chartRef.current
    byTime.current = new Map(rows.map((r) => [r.t, r]))
    barsRef.current = rows.map(toBar)
    if (!main || !vol || !chart) return
    const k = kindRef.current
    const line = k === 'line' || k === 'area' || k === 'baseline'
    const bars = barsRef.current
    const shown = k === 'heikin' ? heikinAshi(bars) : bars
    const point = (b: Bar) => (line ? { time: b.t as UTCTimestamp, value: b.c } : { time: b.t as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c })
    const volume = (b: Bar) => ({ time: b.t as UTCTimestamp, value: b.v, color: b.c >= b.o ? cssColor('--bid', 0.28) : cssColor('--ask', 0.28) })
    const end = bars[bars.length - 1]
    if (from !== null && from >= rows.length - 3 && from > 0 && drawnTo.current >= 0) {
      for (let i = from; i < rows.length; i++) {
        // A candle before the last one drawn is a historical update to the series.
        const old = bars[i].t < drawnTo.current
        main.update(point(shown[i]) as never, old)
        vol.update(volume(bars[i]), old)
      }
    } else {
      const dp = priceDecimals(end?.c ?? 1)
      main.applyOptions({ priceFormat: axisPrices(end?.c ?? 1, dp), ...(k === 'baseline' ? { baseValue: { type: 'price', price: bars[0]?.o ?? 0 } } : {}) } as never)
      main.setData(shown.map(point) as never)
      vol.setData(bars.map(volume))
    }
    drawnTo.current = end?.t ?? -1
    // An averaged candle's close is not the price: mark the real one.
    if (end) lastLine.current?.applyOptions({ price: end.c, color: end.c >= end.o ? cssColor('--bid') : cssColor('--ask') })
    if (fresh) {
      setManual(false)
      keepInView.current.wicks = false
      // Few candles: keep a normal bar width at the right edge rather than stretching them.
      const ts = chart.timeScale()
      if (rows.length >= 60) {
        ts.setVisibleLogicalRange({ from: rows.length - Math.min(rows.length, Math.max(60, Math.floor(ts.width() / 7))), to: rows.length + 6 })
      } else {
        ts.applyOptions({ barSpacing: 10 })
        ts.scrollToRealTime()
      }
      chart.priceScale('right').applyOptions({ autoScale: true })
    }
  }, [])

  const { data, error, rows, shown, live, seconds, perBar } = useCandles({ basePath, market, interval, usd, onPaint: paint })

  /** Levels to keep in view when they are near enough not to flatten the candles, or all when asked. */
  const keepInView = useRef<{ levels: number[]; all: boolean; wicks: boolean; reach: { lo: number; hi: number } | null }>({ levels: [], all: false, wicks: false, reach: null })
  const barsRef = useRef<Bar[]>([])
  const cutRef = useRef(0)
  /** Bars on screen whose wicks run off the scale. */
  const [cut, setCut] = useState(0)

  useEffect(() => {
    if (!box.current || !ready) return
    const c = createChart(box.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: cssColor('--muted-foreground'),
        // The mono face: at this size on a canvas the sans one loses its decimal point. A canvas cannot
        // resolve CSS variables, so it gets the resolved family.
        fontSize: 10.5,
        fontFamily: `${getComputedStyle(document.body).getPropertyValue('--font-geist-mono').trim() || 'ui-monospace'}, ui-monospace, monospace`,
        attributionLogo: false,
        panes: { separatorColor: cssColor('--border'), separatorHoverColor: cssColor('--foreground', 0.12), enableResize: true },
      },
      grid: { vertLines: { color: cssColor('--foreground', 0.035) }, horzLines: { color: cssColor('--foreground', 0.05) } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: cssColor('--foreground', 0.35), style: LineStyle.Dashed, labelBackgroundColor: cssColor('--foreground') },
        horzLine: { color: cssColor('--foreground', 0.35), style: LineStyle.Dashed, labelBackgroundColor: cssColor('--foreground') },
      },
      rightPriceScale: { borderColor: cssColor('--border'), minimumWidth: 66, scaleMargins: { top: 0.12, bottom: 0.2 } },
      timeScale: {
        borderColor: cssColor('--border'),
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        // Tick bars: a bar's time is a trade seq; label it with the trade's block time.
        ...(tickMode && { tickMarkFormatter: (t: unknown) => (byTime.current.get(t as number)?.at ? clock(byTime.current.get(t as number)!.at!) : '') }),
      },
      ...(tickMode && {
        localization: {
          timeFormatter: (t: unknown) => {
            const r = byTime.current.get(t as number)
            return r?.at ? `${new Date(r.at * 1000).toLocaleDateString()} ${clock(r.at)}` : ''
          },
        },
      }),
    })
    const [up, down, ink] = [cssColor('--bid'), cssColor('--ask'), cssColor('--foreground')]
    const autoscaleInfoProvider = (original: () => AutoscaleInfo | null): AutoscaleInfo | null => {
      const r = original()
      if (!r?.priceRange) return r
      let { minValue, maxValue } = r.priceRange
      const seen = c.timeScale().getVisibleLogicalRange()
      const tame = seen && !keepInView.current.wicks ? withoutSpikes(barsRef.current.slice(Math.max(0, Math.floor(seen.from)), Math.ceil(seen.to) + 1)) : null
      if (tame) [minValue, maxValue] = [tame.lo, tame.hi]
      if ((tame?.cut ?? 0) !== cutRef.current) {
        cutRef.current = tame?.cut ?? 0
        queueMicrotask(() => setCut(cutRef.current))
      }
      const span = maxValue - minValue || maxValue * 0.01
      const { levels, all, reach } = keepInView.current
      const [lo, hi] = [minValue - span * 1.1, maxValue + span * 1.1]
      for (const p of levels)
        if (p > 0 && (all || (p > lo && p < hi))) {
          minValue = Math.min(minValue, p)
          maxValue = Math.max(maxValue, p)
        }
      if (reach) {
        minValue = Math.min(minValue, reach.lo)
        maxValue = Math.max(maxValue, reach.hi)
      }
      return { ...r, priceRange: { minValue, maxValue } }
    }
    const common = { autoscaleInfoProvider, lastValueVisible: kind !== 'heikin', priceLineVisible: kind !== 'heikin', priceLineStyle: LineStyle.Dotted }
    const main = (
      kind === 'line'
        ? c.addSeries(LineSeries, { ...common, color: ink, lineWidth: 2 })
        : kind === 'area'
          ? c.addSeries(AreaSeries, { ...common, lineColor: ink, topColor: cssColor('--foreground', 0.2), bottomColor: cssColor('--foreground', 0), lineWidth: 2 })
          : kind === 'baseline'
            ? c.addSeries(BaselineSeries, { ...common, topLineColor: up, topFillColor1: cssColor('--bid', 0.22), topFillColor2: cssColor('--bid', 0.02), bottomLineColor: down, bottomFillColor1: cssColor('--ask', 0.02), bottomFillColor2: cssColor('--ask', 0.22), lineWidth: 2 })
            : kind === 'bars'
              ? c.addSeries(BarSeries, { ...common, upColor: up, downColor: down, thinBars: false })
              : c.addSeries(CandlestickSeries, {
                  ...common,
                  upColor: kind === 'hollow' ? 'rgba(0,0,0,0)' : up,
                  downColor: down,
                  wickUpColor: up,
                  wickDownColor: down,
                  borderVisible: kind === 'hollow',
                  borderUpColor: up,
                  borderDownColor: down,
                })
    ) as ISeriesApi<SeriesType>
    const volume = c.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false })
    c.priceScale('vol').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } })
    lastLine.current = kind === 'heikin' ? main.createPriceLine({ price: 0, lineStyle: LineStyle.Dotted, axisLabelVisible: true, lineWidth: 1 }) : null
    c.subscribeCrosshairMove((p) => setHover(p.point && typeof p.time === 'number' ? { t: p.time, x: p.point.x, y: p.point.y } : null))
    const range = () => setAway(c.timeScale().scrollPosition() < -4)
    c.timeScale().subscribeVisibleLogicalRangeChange(range)
    chartRef.current = c
    mainRef.current = main
    volumeRef.current = volume
    drawnTo.current = -1
    // The same series in a new theme or style keeps the reader's place.
    if (shown.current.length) paint(shown.current, null, !view.current)
    if (view.current) c.timeScale().setVisibleLogicalRange(view.current)
    setApi({ chart: c, series: main })
    return () => {
      view.current = c.timeScale().getVisibleLogicalRange()
      setApi(null)
      chartRef.current = mainRef.current = volumeRef.current = lastLine.current = null
      c.remove()
    }
  }, [resolvedTheme, tickMode, kind, ready, paint, shown])
  const view = useRef<ReturnType<ReturnType<IChartApi['timeScale']>['getVisibleLogicalRange']>>(null)
  // Switching between clock and tick bars is a different axis: nothing to keep.
  useEffect(() => {
    view.current = null
  }, [interval, basePath, usd])

  useEffect(() => {
    api?.chart.priceScale('right').applyOptions({ mode: prefs.scale === 'log' ? PriceScaleMode.Logarithmic : prefs.scale === 'percent' ? PriceScaleMode.Percentage : PriceScaleMode.Normal })
  }, [api, prefs.scale])
  useEffect(() => {
    volumeRef.current?.applyOptions({ visible: prefs.volume })
  }, [api, prefs.volume])

  // ── Indicators and the script ──
  const bars = useMemo(() => rows.map(toBar), [rows])
  const { publish } = scripts
  const newest = bars[bars.length - 1]?.t
  const settledAt = useRef<string>('')
  useEffect(() => {
    if (!bars.length) return
    // A new bar or series goes over at once; a move of the last one waits its turn.
    const key = `${basePath}|${interval}|${usd}|${newest}`
    const settled = settledAt.current !== key
    settledAt.current = key
    publish(bars, interval, data?.kind === 'market' && !!data.live ? true : seconds > 0 && bars[bars.length - 1].t + seconds > Date.now() / 1000, settled)
  }, [bars, publish]) // eslint-disable-line react-hooks/exhaustive-deps

  const studies = useMemo<Study[]>(
    () =>
      prefs.indicators.flatMap((ind) => {
        const def = indicatorDef(ind.type)
        if (!def) return []
        const built = def.build(bars, ind.params)
        const own = (pane: string) => (pane === 'price' ? 'price' : `${ind.id}:${pane}`)
        return [
          {
            id: ind.id,
            name: `${def.short}${def.params.length ? ` ${def.params.map((p) => ind.params[p.key]).join(' ')}` : ''}`,
            hidden: ind.hidden,
            plots: built.plots.map((p, i) => ({ ...p, id: `${ind.id}:${i}`, pane: own(p.pane), ...(ind.color && i === 0 ? { color: ind.color } : {}) })),
            levels: (built.levels ?? []).map((l) => ({ ...l, pane: own(l.pane) })),
          },
        ]
      }),
    [bars, prefs.indicators]
  )
  const scriptOut = scripts.onChart && scripts.out?.result.ok ? scripts.out : null
  const scriptStudy = useMemo<Study | null>(() => {
    if (!scriptOut) return null
    // The script saw slightly older bars: line its values up by time.
    const index = new Map(scriptOut.bars.map((b, i) => [b.t, i]))
    const own = (pane: string) => (pane === 'price' ? 'price' : `script:${pane}`)
    return {
      id: 'script',
      name: scripts.current.name,
      plots: scriptOut.result.plots.map((p) => ({
        ...p,
        id: `script:${p.id}`,
        pane: own(p.pane),
        values: bars.map((b) => (index.has(b.t) ? p.values[index.get(b.t)!] : null)),
        ...(p.colors ? { colors: bars.map((b) => (index.has(b.t) ? p.colors![index.get(b.t)!] : null)) } : {}),
      })),
      levels: scriptOut.result.levels.map((l) => ({ ...l, pane: own(l.pane) })),
    }
  }, [scriptOut, bars, scripts.current.name])
  const all = useMemo(() => [...studies, ...(scriptStudy ? [scriptStudy] : [])].filter((s) => !s.hidden), [studies, scriptStudy])

  const drawn = useRef<{ api: unknown; shape: string; series: Map<string, ISeriesApi<SeriesType>>; lines: { s: ISeriesApi<SeriesType>; l: IPriceLine }[] }>({ api: null, shape: '', series: new Map(), lines: [] })
  useEffect(() => {
    if (!api) return
    const plots = all.flatMap((s) => s.plots)
    const levels = all.flatMap((s) => s.levels)
    const shape = JSON.stringify([plots.map((p) => [p.id, p.kind, p.pane, p.color, p.width, p.dash]), levels])
    const d = drawn.current
    const { chart, series: main } = api
    if (d.api !== api || d.shape !== shape) {
      if (d.api === api) {
        for (const { s, l } of d.lines) if (s === main) main.removePriceLine(l)
        d.series.forEach((s) => chart.removeSeries(s))
      }
      drawn.current = { api, shape, series: new Map(), lines: [] }
      const panes = new Map<string, number>([['price', 0]])
      const first = new Map<string, ISeriesApi<SeriesType>>([['price', main]])
      for (const p of plots) {
        if (!panes.has(p.pane)) panes.set(p.pane, panes.size)
        const pane = panes.get(p.pane)!
        const label = pane > 0
        const s = (
          p.kind === 'histogram'
            ? chart.addSeries(HistogramSeries, { color: plotColor(p.color, 0.5), lastValueVisible: false, priceLineVisible: false, priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } }, pane)
            : chart.addSeries(LineSeries, { color: plotColor(p.color), lineWidth: (p.width ?? 1) as 1 | 2 | 3, lineStyle: p.dash ? LineStyle.Dashed : LineStyle.Solid, lastValueVisible: label, priceLineVisible: false, crosshairMarkerVisible: label, ...(label ? { priceFormat: { type: 'price', precision: 2, minMove: 0.01 } } : {}) }, pane)
        ) as ISeriesApi<SeriesType>
        if (!first.has(p.pane)) first.set(p.pane, s)
        drawn.current.series.set(p.id, s)
      }
      for (const l of levels) {
        const s = first.get(l.pane)
        if (s) drawn.current.lines.push({ s, l: s.createPriceLine({ price: l.value, color: plotColor(l.color, 0.6), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: l.title ?? '' }) })
      }
      chart.panes().forEach((pane, i) => pane.setStretchFactor(i === 0 ? Math.max(3, chart.panes().length * 1.4) : 1))
    }
    for (const p of plots) {
      const s = drawn.current.series.get(p.id)
      if (!s) continue
      s.setData(
        p.values.map((v, i) => {
          const time = bars[i].t as UTCTimestamp
          if (v === null || !Number.isFinite(v)) return { time }
          const c = p.colors?.[i]
          // The library joins a line across a gap: the last point before one ends it.
          const ends = p.kind === 'line' && i < p.values.length - 1 && p.values[i + 1] === null
          return { time, value: v, ...(ends ? { color: 'rgba(0,0,0,0)' } : c ? { color: plotColor(c, p.kind === 'histogram' ? 0.5 : 1) } : {}) }
        }) as never
      )
    }
  }, [api, all, bars])

  // ── Marks: the account's own fills, and what the script marked ──
  const marksApi = useRef<ISeriesMarkersPluginApi<Time> | null>(null)
  useEffect(() => {
    if (!api) return
    const m = createSeriesMarkers(api.series, [])
    marksApi.current = m
    return () => {
      marksApi.current = null
    }
  }, [api])
  const barOf = useCallback(
    (time: number): number | null => {
      if (!bars.length) return null
      const at = (b: Bar) => b.at ?? b.t
      if (time < at(bars[0])) return null
      let [lo, hi] = [0, bars.length - 1]
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (at(bars[mid]) <= time) lo = mid
        else hi = mid - 1
      }
      return bars[lo].t
    },
    [bars]
  )
  const fills = useMemo(() => {
    const out = new Map<string, { t: number; side: 'buy' | 'sell'; amount: number; cost: number; n: number }>()
    if (usd) return out
    for (const f of trading?.fills ?? []) {
      const t = barOf(f.time)
      if (t === null) continue
      const key = `${t}:${f.side}`
      const x = out.get(key) ?? { t, side: f.side, amount: 0, cost: 0, n: 0 }
      x.amount += Number(f.amount)
      x.cost += Number(f.amount) * Number(f.price)
      x.n++
      out.set(key, x)
    }
    return out
  }, [trading?.fills, barOf, usd])
  useEffect(() => {
    const marks: SeriesMarker<Time>[] = []
    for (const f of fills.values()) marks.push({ time: f.t as UTCTimestamp, position: f.side === 'buy' ? 'belowBar' : 'aboveBar', shape: 'circle', color: cssColor(f.side === 'buy' ? '--bid' : '--ask'), size: 0.7 })
    if (scriptOut) {
      const times = new Set(bars.map((b) => b.t))
      for (const s of scriptOut.result.signals) if (times.has(s.t)) marks.push({ time: s.t as UTCTimestamp, position: s.side === 'buy' ? 'belowBar' : 'aboveBar', shape: s.side === 'buy' ? 'arrowUp' : s.side === 'sell' ? 'arrowDown' : 'square', color: cssColor(s.side === 'buy' ? '--bid' : s.side === 'sell' ? '--ask' : '--foreground'), text: s.label })
      for (const m of scriptOut.result.marks) if (times.has(m.t)) marks.push({ time: m.t as UTCTimestamp, position: m.above ? 'aboveBar' : 'belowBar', shape: 'circle', color: plotColor(m.color), text: m.text, size: 0.6 })
    }
    marksApi.current?.setMarkers(marks.sort((a, b) => Number(a.time) - Number(b.time)))
  }, [api, fills, scriptOut, bars.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── The account's levels in view ──
  const levels = usd
    ? []
    : [
        ...(trading?.position ? [trading.position.entry] : []),
        ...(trading?.orders ?? []).map((o) => o.price),
        ...(draft && (Number(draft.size) > 0 || draft.tp || draft.sl) ? [draft.entry, draft.tp, draft.sl] : []),
      ]
        .map(Number)
        .filter((p) => p > 0)
  const levelsKey = levels.join()
  const rescale = useCallback(() => {
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true })
    mainRef.current?.applyOptions({})
  }, [])
  useEffect(() => {
    keepInView.current.levels = levels
    keepInView.current.reach = null
    if (!manual) mainRef.current?.applyOptions({})
  }, [levelsKey, api]) // eslint-disable-line react-hooks/exhaustive-deps
  const fit = () => {
    keepInView.current.all = true
    setManual(false)
    rescale()
  }
  const extend = useCallback((dir: 'up' | 'down') => {
    const s = mainRef.current
    const h = chartRef.current?.panes()[0]?.getHeight() ?? 0
    const [top, bottom] = [Number(s?.coordinateToPrice(0) ?? 0), Number(s?.coordinateToPrice(h) ?? 0)]
    const by = (top - bottom) * 0.04
    const r = keepInView.current.reach ?? { lo: bottom, hi: top }
    keepInView.current.reach = dir === 'up' ? { ...r, hi: Math.max(r.hi, top) + by } : { ...r, lo: Math.max(bottom * 0.2, Math.min(r.lo, bottom) - by) }
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true })
    s?.applyOptions({})
  }, [])

  // ── Drawings ──
  // Tick bars are placed by trade seq, not time: their drawings are kept apart.
  const drawings = useDrawings(`${storageId}:${usd ? 'usd' : 'quote'}${tickMode ? ':ticks' : ''}`)
  const step = isTickInterval(interval) ? (bars.length > 1 ? (bars[bars.length - 1].t - bars[0].t) / (bars.length - 1) : 1) : SECONDS[interval]

  const last = rows[rows.length - 1] ?? null
  const lastPrice = last ? Number(last.c) : null
  const shownRow = (hover && byTime.current.get(hover.t)) || last
  const hoverIndex = hover ? bars.findIndex((b) => b.t === hover.t) : bars.length - 1
  const fillsHere = hover ? [...fills.values()].filter((f) => f.t === hover.t) : []
  const none = data?.kind === 'none'

  const openMenu = (x: number, y: number) => {
    const p = api?.series.coordinateToPrice(y)
    if (p == null || Number(p) <= 0 || y > (api?.chart.panes()[0]?.getHeight() ?? 0)) return
    setMenu({ x, y, price: Number(trading ? trading.snap(Number(p)) : p) })
  }
  useEffect(() => {
    if (!menu) return
    const away = (e: PointerEvent) => !(e.target as HTMLElement).closest?.('[data-chart-menu]') && setMenu(null)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null)
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', esc)
    }
  }, [menu])
  useEffect(() => {
    if (!focus) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target as HTMLElement)?.closest?.('input, textarea') && setFocus(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [focus, setFocus])

  const screenshot = () => {
    const shot = api?.chart.takeScreenshot(true, false)
    if (!shot) return
    const scale = window.devicePixelRatio || 1
    const head = 34 * scale
    const out = document.createElement('canvas')
    out.width = shot.width
    out.height = shot.height + head
    const g = out.getContext('2d')!
    g.fillStyle = cssColor('--background')
    g.fillRect(0, 0, out.width, out.height)
    g.drawImage(shot, 0, head)
    g.fillStyle = cssColor('--foreground')
    g.font = `600 ${13 * scale}px ${getComputedStyle(document.body).fontFamily}`
    g.fillText(`${name} · ${isTickInterval(interval) ? `${perBar} trades` : interval}`, 14 * scale, 22 * scale)
    g.fillStyle = cssColor('--muted-foreground')
    g.font = `400 ${11 * scale}px ${getComputedStyle(document.body).fontFamily}`
    g.textAlign = 'right'
    g.fillText(`QRDX Trade · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, out.width - 14 * scale, 22 * scale)
    out.toBlob((b) => {
      if (!b) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b)
      a.download = `${name.replace(/[^a-z0-9]+/gi, '-')}-${interval}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1_000)
    })
  }

  const plotHeight = api?.chart.panes()[0]?.getHeight() ?? 0
  const axis = api?.chart.priceScale('right').width() ?? 0
  const patch = ticket.patch
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ChartToolbar
        interval={interval}
        setInterval={(i) => pref({ interval: i })}
        kind={kind}
        setKind={(k) => pref({ kind: k })}
        indicators={prefs.indicators}
        setIndicators={(indicators) => pref({ indicators })}
        volume={prefs.volume}
        setVolume={(volume) => pref({ volume })}
        unit={quoteSymbol && quoteSymbol.toUpperCase() !== 'USD' ? { value: prefs.unit, quote: quoteSymbol, set: (u) => pref({ unit: u }) } : null}
        scriptOn={scripts.onChart}
        onScripts={onScripts}
        onShot={screenshot}
        focus={focus}
        setFocus={setFocus}
      />
      <div className="relative flex min-h-0 flex-1">
        <ToolRail
          tool={tool}
          setTool={setTool}
          magnet={prefs.magnet}
          setMagnet={(magnet) => pref({ magnet })}
          hidden={hideDrawings}
          setHidden={setHideDrawings}
          count={drawings.list.length}
          onClear={() => drawings.save([])}
        />
        <div
          ref={wrap}
          className="@container relative min-w-0 flex-1"
          onContextMenu={(e) => {
            if (none || usd) return
            e.preventDefault()
            const r = wrap.current!.getBoundingClientRect()
            openMenu(e.clientX - r.left, e.clientY - r.top)
          }}
          onDoubleClick={() => setManual(false)}
          onPointerDown={(e) => {
            // Dragging the price axis takes the scale over by hand.
            const r = wrap.current!.getBoundingClientRect()
            if (e.clientX > r.right - axis) setManual(true)
          }}
        >
          <div ref={box} className={cn('absolute inset-0 transition-opacity duration-500', !data && 'opacity-0')} />
          {!none && data && (
            <>
              <Drawings
                chart={api?.chart ?? null}
                series={api?.series ?? null}
                bars={bars}
                interval={step}
                last={lastPrice}
                drawings={drawings.list}
                save={drawings.save}
                tool={tool}
                setTool={setTool}
                magnet={prefs.magnet}
                hidden={hideDrawings}
                unit={usd ? 'USD' : unit}
                // Converted (USD) prices are not the market's: no orders or alerts from them.
                patch={usd ? undefined : patch}
                alert={usd ? undefined : alert}
              />
              {!usd && <TradeLines chart={api?.chart ?? null} series={api?.series ?? null} trading={trading} draft={draft} patch={patch} unit={unit} topInset={legendHeight} last={lastPrice} counts={live && seconds > 0} onFit={fit} extend={extend} />}
            </>
          )}
          {!none && shownRow && (
            <Legend
              row={shownRow}
              previous={hoverIndex > 0 ? rows[hoverIndex - 1] : null}
              index={hoverIndex}
              perBar={perBar}
              studies={studies}
              script={scriptStudy}
              source={data?.kind === 'index' ? data.label + (data.exact ? '' : ' · derived') : data?.kind === 'market' ? data.label + (usd && !data.exact ? ' · approximate' : '') : ''}
              sourceTitle={data?.exact === false ? 'High and low are bounds derived from two USD series' : undefined}
              live={live}
              averaged={kind === 'heikin'}
              onRemove={(id) => (id === 'script' ? scripts.setOnChart(false) : pref({ indicators: prefs.indicators.filter((i) => i.id !== id) }))}
              onToggle={(id) => pref({ indicators: prefs.indicators.map((i) => (i.id === id ? { ...i, hidden: !i.hidden } : i)) })}
              onHeight={setLegendHeight}
              fills={fillsHere.map((f) => `You ${f.side === 'buy' ? 'bought' : 'sold'} ${fmtSize(String(f.amount))} at ${fmtPrice(String(f.cost / f.amount), f.cost / f.amount)}${f.n > 1 ? ` over ${f.n} fills` : ''}`)}
            />
          )}

          {/* The price under the pointer: what can be done there. */}
          {hover && tool === 'cursor' && !usd && !menu && hover.y < plotHeight && (
            <button
              type="button"
              aria-label="Orders and alerts at this price"
              data-chart-menu
              onPointerDown={(e) => {
                e.stopPropagation()
                openMenu((wrap.current?.clientWidth ?? 0) - axis - 8, hover.y)
              }}
              className="absolute z-[7] hidden h-[18px] w-[18px] items-center justify-center rounded-[4px] bg-foreground text-background sm:flex"
              style={{ top: hover.y - 9, right: axis + 1 }}
            >
              <Plus className="h-3 w-3" strokeWidth={2.5} />
            </button>
          )}
          {menu && (
            <div
              data-chart-menu
              className="menu pop pop-up absolute z-30 w-56 p-1.5"
              style={{ left: Math.max(4, Math.min(menu.x, (wrap.current?.clientWidth ?? 0) - 232)), top: Math.max(4, Math.min(menu.y, (wrap.current?.clientHeight ?? 0) - 236)) }}
            >
              <p className="num px-2.5 pb-1.5 pt-1 text-[11px] text-muted-foreground">
                At {fmtPrice(String(menu.price), menu.price)} {unit}
              </p>
              {trading &&
                (['buy', 'sell'] as const).map((side) => {
                  // Behind the price an order rests; past it, it would only be a stop.
                  const rests = lastPrice === null || (side === 'buy' ? menu.price <= lastPrice : menu.price >= lastPrice)
                  return (
                    <MenuItem
                      key={side}
                      tone={side === 'buy' ? 'bid' : 'ask'}
                      icon={<Crosshair />}
                      onClick={() => (patch(rests ? { side, kind: 'limit', price: String(menu.price) } : { side, kind: 'stop', trigger: String(menu.price) }), setMenu(null))}
                    >
                      {side === 'buy' ? 'Buy' : 'Sell'} {rests ? 'limit' : 'stop'} here
                    </MenuItem>
                  )
                })}
              {alert && lastPrice !== null && (
                <MenuItem icon={<Bell />} onClick={() => (setAlert(alert, menu.price, lastPrice, unit), setMenu(null))}>
                  Alert me here
                </MenuItem>
              )}
              <MenuItem icon={<Minus />} onClick={() => (drawings.save([...drawings.list, { id: `${Date.now()}`, kind: 'hline', a: { t: last?.t ?? 0, p: menu.price } }]), setMenu(null))}>
                Draw a level
              </MenuItem>
              <MenuItem icon={<Copy />} onClick={() => (void navigator.clipboard?.writeText(String(menu.price)), setMenu(null))}>
                Copy price
              </MenuItem>
            </div>
          )}

          {live && seconds > 0 && lastPrice !== null && !usd && <Countdown y={api?.series.priceToCoordinate(lastPrice) ?? null} height={plotHeight} axis={axis} seconds={seconds} open={last!.t} />}

          <div className="absolute bottom-8 z-[7] flex items-center gap-1" style={{ right: axis + 8 }}>
            {cut > 0 && !manual && !none && (
              <button
                type="button"
                title="A few trades were priced far from the rest. The scale fits the candles; this fits everything."
                onClick={() => ((keepInView.current.wicks = true), rescale())}
                className="menu press pop num flex h-7 items-center px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                {cut === 1 ? '1 wick' : `${cut} wicks`} off the scale. Show
              </button>
            )}
            {away && (
              <button type="button" onClick={() => api?.chart.timeScale().scrollToRealTime()} aria-label="Go to the latest bar" className="menu press pop flex h-7 items-center gap-1 px-2 text-[11px] font-medium">
                Latest <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            )}
            <div className="flex h-6 items-center rounded-md bg-background/70 text-[10px] font-medium text-muted-foreground backdrop-blur-sm" role="group" aria-label="Price scale">
              {(
                [
                  ['auto', 'Auto', !manual, 'Fit the price scale to what is on screen'],
                  ['log', 'Log', prefs.scale === 'log', 'Equal steps are equal percentages'],
                  ['percent', '%', prefs.scale === 'percent', 'Change from the first bar on screen'],
                ] as const
              ).map(([id, label, on, title]) => (
                <button
                  key={id}
                  type="button"
                  title={title}
                  aria-pressed={on}
                  onClick={() => (id === 'auto' ? ((keepInView.current.reach = null), (keepInView.current.all = keepInView.current.wicks = false), setManual(false), rescale()) : pref({ scale: prefs.scale === id ? 'normal' : id }))}
                  className={cn('h-full rounded-md px-1.5 transition-colors hover:text-foreground', on && 'text-foreground')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {usd && (trading?.position || !!trading?.orders.length) && (
            <button type="button" onClick={() => pref({ unit: 'quote' })} className="menu press absolute bottom-8 left-3 z-[7] px-3 py-1.5 text-[11px] text-muted-foreground">
              Your orders are priced in {quoteSymbol}. <span className="font-medium text-foreground">Show in {quoteSymbol}</span>
            </button>
          )}
          {markIs && trading?.position && Number(markIs) > 0 && !usd && <MarkTag y={api?.series.priceToCoordinate(Number(markIs)) ?? null} height={plotHeight} axis={axis} />}

          {none && <Overlay title={tickMode ? 'No trades yet for tick bars' : 'No price history yet'} text={tickMode ? 'Tick bars are built from this market’s own trades.' : 'This market has no trades, and no public exchange prices it.'} />}
          {error && !data && <Overlay title="Chart unavailable" text="The market’s candles did not load. Trying again." />}
          {!data && !error && <ChartSkeleton />}
        </div>
      </div>
    </div>
  )
}

/** Time left in the bar being drawn, under its price on the axis. */
function Countdown({ y, height, axis, seconds, open }: { y: number | null; height: number; axis: number; seconds: number; open: number }) {
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 1_000)
    return () => clearInterval(id)
  }, [])
  const left = Math.max(0, Math.ceil(open + seconds - now))
  if (y === null || y < 0 || y > height - 26 || left > seconds) return null
  const two = (n: number) => String(n).padStart(2, '0')
  return (
    <span aria-hidden className="num pointer-events-none absolute right-0 z-[5] flex h-[15px] items-center justify-end pr-1.5 text-[10px] text-muted-foreground" style={{ top: y + 10, width: axis - 1 }}>
      {left >= 3600 ? `${Math.floor(left / 3600)}:${two(Math.floor((left % 3600) / 60))}:${two(left % 60)}` : `${two(Math.floor(left / 60))}:${two(left % 60)}`}
    </span>
  )
}

/** Perps are judged on the mark, which is not the last trade: a small tag shows where it is. */
function MarkTag({ y, height, axis }: { y: number | null; height: number; axis: number }) {
  if (y === null || y < 0 || y > height) return null
  return (
    <span title="Mark price: what positions, stops and take profits are judged on" className="absolute z-[5] h-0 w-0 border-y-[5px] border-r-[7px] border-y-transparent border-r-foreground" style={{ top: y - 5, right: axis - 1 }} />
  )
}

function Overlay({ title, text }: { title: string; text: string }) {
  return (
    <div className="rise-in absolute inset-0 flex flex-col items-center justify-center gap-1 p-6 text-center">
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-xs text-xs text-muted-foreground">{text}</p>
    </div>
  )
}

/** The chart's shape while it loads. The bars are all one height: they are not prices. */
function ChartSkeleton() {
  return (
    <div className="absolute inset-0 flex flex-col justify-end gap-3 p-4 pb-8" aria-label="Loading the chart">
      <Shimmer className="h-3 w-48" />
      <Shimmer className="min-h-0 w-full flex-1 rounded-lg" />
      <Shimmer className="h-3 w-full" />
    </div>
  )
}

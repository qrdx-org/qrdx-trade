'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  IChartApi,
  ISeriesApi,
  LineStyle,
  UTCTimestamp,
  createChart,
  createTextWatermark,
} from 'lightweight-charts'
import { useTheme } from 'next-themes'
import { CandlestickChart, LineChart } from 'lucide-react'
import { useApi } from '@/lib/hooks/useApi'
import { useNodeTrades, useStreamLive } from '@/lib/hooks/useNodeStream'
import { compact, priceDecimals } from '@/lib/format'
import { extendCandles, extendTicks, isTickInterval, rollCandles, TICKS, type StreamTrade, type TickInterval } from '@/lib/live-candles'
import type { Candle, CandleSeries } from '@/lib/types'
import { useNet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { ChartDrawings, DrawingTools, type ChartLevel, type ChartPosition, type Tool } from '@/components/trade/ChartDrawings'

const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const
const SECONDS: Record<(typeof INTERVALS)[number], number> = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }
/** Tick bars: a bar every N trades, placed by trade rather than by clock. */
const TICK_INTERVALS = Object.keys(TICKS) as TickInterval[]
type ChartInterval = (typeof INTERVALS)[number] | TickInterval
const clock = (at: number) => new Date(at * 1000).toLocaleTimeString([], { hour12: false })
type Kind = 'candles' | 'area'
const KIND_KEY = 'qrdx-trade:chart-kind'
const UNIT_KEY = 'qrdx-trade:chart-unit'

/** A theme variable ("158 64% 36%") as rgba(), which the chart's colour parser accepts. */
export function cssColor(name: string, alpha = 1): string {
  if (typeof window === 'undefined') return 'rgba(136,136,136,1)'
  const m = /([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/.exec(getComputedStyle(document.documentElement).getPropertyValue(name))
  if (!m) return `rgba(136,136,136,${alpha})`
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100]
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))))
  return `rgba(${f(0)},${f(8)},${f(4)},${alpha})`
}

/** Trades kept for re-applying after a read of the candles (a busy market streams a few a second). */
const BUFFER = 2_000

/**
 * Candles from `/candles`: the market's own trades or recorded pool prices when
 * it has them, otherwise the reference index from public exchanges, labelled as
 * such. Candles or an area line; hovering shows the bar's OHLC.
 *
 * Live: when the candles are the node's own (`live` in the response), every trade the node
 * streams on the market moves the last candle, or opens the next, as it commits
 * (lib/live-candles.ts), and a read of the candles every minute keeps them honest. Other
 * series are read again when the market trades. The view is fitted only when the market,
 * interval or unit changes, so a reader's zoom and scroll stay put.
 *
 * Tick bars (10t, 50t, 100t) hold N trades each, from the node's last 1,000 on the market,
 * and fill from the stream the same way. Several trades share a block time, so bars sit by
 * trade (each bar's time is its first trade's seq) and the axis shows their block times.
 */
export function PriceChart({
  basePath,
  watermark,
  className,
  quoteSymbol,
  market,
  drawing,
}: {
  basePath: string
  /** The node's market (spot pair or perps id), to re-read the candles when it trades. */
  market?: string | null
  watermark?: string
  className?: string
  /** A spot market's quote: the chart can show prices in it or in dollars. Omitted for USD markets. */
  quoteSymbol?: string
  /** Drawings: where to keep them, and what their levels can do in this market. */
  drawing?: {
    id: string
    usePrice?: (price: string) => void
    useTrigger?: (price: string) => void
    placeTrigger?: (kind: 'tp' | 'sl', price: string) => Promise<string>
    alert?: { path: string; label: string; slot: string }
    position?: ChartPosition | null
    /** The account's open orders and triggers here, as lines. */
    levels?: ChartLevel[]
    /** The quote unit prices are in ("USDC", "USD"). */
    unit: string
  }
}) {
  const [interval, setInterval_] = useState<ChartInterval>('1h')
  const ticks = isTickInterval(interval) ? TICKS[interval] : null
  const tickMode = ticks !== null
  const [kind, setKind] = useState<Kind>('candles')
  const [unit, setUnit] = useState<'quote' | 'usd'>('quote')
  const usd = !!quoteSymbol && unit === 'usd'
  const { network } = useNet()
  const streaming = useStreamLive(network.nodeUrl)
  const path = `${basePath}/candles?interval=${interval}&limit=300${usd ? '&unit=usd' : ''}`
  const [live, setLive] = useState(false)
  // Extended by each trade: a read a minute keeps it honest. Otherwise the stream asks for reads.
  // Tick bars are not read again while the stream fills them: a new read regroups the trades.
  // A failed node read upstream falls back to another series (or none): hold the node's own
  // candles through it rather than blank the chart.
  const { data, error, refresh } = useApi<CandleSeries>(path, live && streaming ? (ticks ? 0 : 60_000) : streaming ? 30_000 : 5_000, {
    keep: (a, b) => a.candles.length > 0 && ((a.source === 'node' && b.source !== 'node') || !b.candles.length),
  })
  const seconds = isTickInterval(interval) ? 0 : SECONDS[interval]
  /** What the chart shows: the last read, extended by the trades streamed since. */
  const [rows, setRows] = useState<Candle[]>([])
  const shownRows = useRef<Candle[]>([])
  const seen = useRef(0)
  const recent = useRef<StreamTrade[]>([])
  const fitted = useRef('')
  const lastRead = useRef(0)
  const dataRef = useRef<CandleSeries | null>(null)
  dataRef.current = data
  const painted = useRef<CandleSeries | null>(null)
  /** The read on screen when the market, interval or unit changed: not drawn again. */
  const stale = useRef<CandleSeries | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const candles = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const area = useRef<ISeriesApi<'Area'> | null>(null)
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null)
  const rowsByTime = useRef(new Map<number, Candle>())
  const [hover, setHover] = useState<Candle | null>(null)
  const [tool, setTool] = useState<Tool>('cursor')
  const [clearToken, setClearToken] = useState(0)
  const [drawCount, setDrawCount] = useState(0)
  const [ready, setReady] = useState<IChartApi | null>(null)
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    try {
      const k = localStorage.getItem(KIND_KEY)
      if (k === 'candles' || k === 'area') setKind(k)
      if (localStorage.getItem(UNIT_KEY) === 'usd') setUnit('usd')
    } catch {}
  }, [])
  const pickUnit = (u: 'quote' | 'usd') => {
    setUnit(u)
    try {
      localStorage.setItem(UNIT_KEY, u)
    } catch {}
  }
  const pickKind = (k: Kind) => {
    setKind(k)
    try {
      localStorage.setItem(KIND_KEY, k)
    } catch {}
  }

  useEffect(() => {
    if (!box.current) return
    const c = createChart(box.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: cssColor('--muted-foreground'),
        fontSize: 11,
        // A canvas cannot resolve CSS variables: hand it the page's resolved font stack.
        fontFamily: getComputedStyle(document.body).fontFamily,
        attributionLogo: false,
      },
      grid: { vertLines: { color: cssColor('--border', 0.45) }, horzLines: { color: cssColor('--border', 0.45) } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: cssColor('--muted-foreground', 0.5), style: LineStyle.Dashed, labelBackgroundColor: cssColor('--foreground') },
        horzLine: { color: cssColor('--muted-foreground', 0.5), style: LineStyle.Dashed, labelBackgroundColor: cssColor('--foreground') },
      },
      rightPriceScale: { borderColor: cssColor('--border') },
      timeScale: {
        borderColor: cssColor('--border'),
        timeVisible: true,
        secondsVisible: false,
        // Tick bars: a bar's time is a trade seq; label it with the trade's block time.
        ...(tickMode && { tickMarkFormatter: (t: unknown) => (rowsByTime.current.get(t as number)?.at ? clock(rowsByTime.current.get(t as number)!.at!) : '') }),
      },
      ...(tickMode && {
        localization: {
          timeFormatter: (t: unknown) => {
            const r = rowsByTime.current.get(t as number)
            return r?.at ? `${new Date(r.at * 1000).toLocaleDateString()} ${clock(r.at)}` : ''
          },
        },
      }),
    })
    candles.current = c.addSeries(CandlestickSeries, {
      upColor: cssColor('--bid'),
      downColor: cssColor('--ask'),
      wickUpColor: cssColor('--bid'),
      wickDownColor: cssColor('--ask'),
      borderVisible: false,
    })
    area.current = c.addSeries(AreaSeries, {
      lineColor: cssColor('--primary'),
      topColor: cssColor('--primary', 0.28),
      bottomColor: cssColor('--primary', 0),
      lineWidth: 2,
      visible: false,
    })
    volume.current = c.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false })
    c.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } })
    if (watermark) {
      createTextWatermark(c.panes()[0], {
        horzAlign: 'center',
        vertAlign: 'center',
        lines: [{ text: watermark, color: cssColor('--muted-foreground', 0.09), fontSize: 44, fontStyle: '600' }],
      })
    }
    c.subscribeCrosshairMove((p) => {
      const t = typeof p.time === 'number' ? p.time : null
      setHover(t !== null ? rowsByTime.current.get(t) ?? null : null)
    })
    chart.current = c
    fitted.current = ''
    setReady(c)
    return () => {
      c.remove()
      chart.current = null
      setReady(null)
    }
  }, [resolvedTheme, watermark, tickMode])

  useEffect(() => {
    candles.current?.applyOptions({ visible: kind === 'candles' })
    area.current?.applyOptions({ visible: kind === 'area' })
  }, [kind, resolvedTheme, watermark])

  /** Draw `next`: from candle `from` on when only the tail changed, otherwise all of it. */
  const paint = useCallback((next: Candle[], from: number | null) => {
    const drawnTo = shownRows.current[shownRows.current.length - 1]?.t ?? -1
    shownRows.current = next
    rowsByTime.current = new Map(next.map((r) => [r.t, r]))
    setRows(next)
    const c = candles.current
    const a = area.current
    const v = volume.current
    if (!c || !a || !v) return
    const bar = (r: Candle) => ({ time: r.t as UTCTimestamp, open: +r.o, high: +r.h, low: +r.l, close: +r.c })
    const line = (r: Candle) => ({ time: r.t as UTCTimestamp, value: +r.c })
    const vol = (r: Candle) => ({ time: r.t as UTCTimestamp, value: +r.v, color: +r.c >= +r.o ? cssColor('--bid', 0.3) : cssColor('--ask', 0.3) })
    if (from !== null && from >= next.length - 3 && from > 0) {
      for (const r of next.slice(from)) {
        // A candle before the last one drawn is a historical update to the series.
        const old = r.t < drawnTo
        c.update(bar(r), old)
        a.update(line(r), old)
        v.update(vol(r), old)
      }
      return
    }
    const last = Number(next[next.length - 1]?.c ?? 1)
    const dp = priceDecimals(last)
    const fmt = { type: 'price' as const, precision: dp, minMove: Math.pow(10, -dp) }
    c.applyOptions({ priceFormat: fmt })
    a.applyOptions({ priceFormat: fmt })
    c.setData(next.map(bar))
    a.setData(next.map(line))
    v.setData(next.map(vol))
  }, [])

  // A new market, interval or unit: forget the last one's trades.
  useEffect(() => {
    stale.current = dataRef.current
    recent.current = []
    seen.current = 0
    setLive(false)
  }, [market, path])

  // A read: the node's candles through `throughSeq`, then the trades streamed since.
  useEffect(() => {
    // The same read again (a new interval or unit, before its own read arrives) is not drawn.
    if (!data || data === stale.current || (data === painted.current && fitted.current)) return
    painted.current = data
    lastRead.current = Date.now()
    let next = data.candles
    setLive(!!data.live)
    if (data.live && data.ticks) {
      const ext = extendTicks(next, recent.current, data.live, data.ticks, data.live.throughSeq)
      seen.current = ext.seen
      next = ext.rows
    } else if (data.live && seconds) {
      const ext = extendCandles(next, recent.current, data.live, seconds, data.live.throughSeq)
      seen.current = ext.seen
      next = rollCandles(ext.rows, Math.floor(Date.now() / 1000), seconds).rows
    }
    paint(next, null)
    if (fitted.current === path) return
    fitted.current = path
    // Few candles: keep a normal bar width at the right edge rather than stretching them.
    const ts = chart.current?.timeScale()
    if (next.length >= 60) ts?.fitContent()
    else {
      ts?.applyOptions({ barSpacing: 10 })
      ts?.scrollToRealTime()
    }
  }, [data, path, seconds, paint, resolvedTheme, watermark])

  // Each trade the node commits on the market, as it streams.
  useNodeTrades(network.nodeUrl, data?.live?.market ?? market, (trades) => {
    recent.current = [...recent.current, ...trades].slice(-BUFFER)
    const d = dataRef.current
    if (d?.live && (d.ticks || seconds)) {
      const ext = d.ticks
        ? extendTicks(shownRows.current, trades, d.live, d.ticks, seen.current)
        : extendCandles(shownRows.current, trades, d.live, seconds, seen.current)
      seen.current = ext.seen
      if (ext.from !== null) paint(ext.rows, ext.from)
    } else if (d && Date.now() - lastRead.current > 1_000) {
      // Not the node's own candles (pool history, indexer): read them again.
      lastRead.current = Date.now()
      refresh()
    }
  })

  // The clock: a quiet market still opens the next candle when its interval starts.
  useEffect(() => {
    if (!live || !seconds) return
    const id = setInterval(() => {
      const r = rollCandles(shownRows.current, Math.floor(Date.now() / 1000), seconds)
      if (r.from !== null) paint(r.rows, r.from)
    }, 1_000)
    return () => clearInterval(id)
  }, [live, seconds, paint])

  const shown = hover ?? rows[rows.length - 1] ?? null
  const up = shown ? +shown.c >= +shown.o : true
  const dp = priceDecimals(Number(shown?.c ?? 1))
  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)}>
      <div className="flex h-10 shrink-0 items-center gap-0.5 border-b px-2">
        {INTERVALS.map((i) => (
          <button
            key={i}
            onClick={() => setInterval_(i)}
            className={cn(
              'rounded-md px-2 py-1 text-xs font-medium transition-colors',
              i === interval ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {i}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-border" />
        {TICK_INTERVALS.map((i) => (
          <button
            key={i}
            onClick={() => setInterval_(i)}
            title={`A bar every ${TICKS[i]} trades`}
            className={cn(
              'rounded-md px-1.5 py-1 text-xs font-medium transition-colors',
              i === interval ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {TICKS[i]}T
          </button>
        ))}
        <span className="mx-1.5 h-4 w-px bg-border" />
        {(
          [
            ['candles', CandlestickChart, 'Candles'],
            ['area', LineChart, 'Line'],
          ] as const
        ).map(([k, Icon, label]) => (
          <button
            key={k}
            onClick={() => pickKind(k)}
            aria-label={label}
            title={label}
            className={cn('rounded-md p-1.5 transition-colors', kind === k ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
        {quoteSymbol && quoteSymbol.toUpperCase() !== 'USD' && (
          <>
            <span className="mx-1.5 h-4 w-px bg-border" />
            <div className="flex rounded-md bg-muted p-0.5 text-[11px]" role="group" aria-label="Price in">
              {(
                [
                  ['quote', quoteSymbol],
                  ['usd', 'USD'],
                ] as const
              ).map(([u, label]) => (
                <button
                  key={u}
                  onClick={() => pickUnit(u)}
                  aria-pressed={unit === u}
                  title={u === 'usd' ? 'Prices in dollars: each candle at its quote’s USD price' : `Prices in ${quoteSymbol}, as the market trades`}
                  className={cn('rounded px-1.5 py-0.5 font-medium', unit === u ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground')}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        {drawing && (
          <>
            <span className="mx-1.5 h-4 w-px bg-border" />
            <DrawingTools tool={tool} setTool={setTool} count={drawCount} onClear={() => setClearToken((n) => n + 1)} />
          </>
        )}
        <span
          className="ml-auto truncate pl-2 text-[11px] text-muted-foreground"
          title={data?.exact === false ? 'High and low are bounds derived from two USD series' : undefined}
        >
          {data?.kind === 'index' ? data.label + (data.exact ? '' : ' · derived') : data?.kind === 'market' ? data.label + (usd && !data.exact ? ' · approximate' : '') : ''}
        </span>
      </div>
      <div className="relative min-h-[280px] flex-1">
        <div ref={box} className="absolute inset-0" />
        {drawing && data && data.kind !== 'none' && (
          <ChartDrawings
            chart={ready}
            series={kind === 'candles' ? candles.current : area.current}
            times={rows.map((c) => c.t)}
            interval={
              isTickInterval(interval)
                ? rows.length > 1
                  ? (rows[rows.length - 1].t - rows[0].t) / (rows.length - 1)
                  : 1
                : SECONDS[interval]
            }
            last={rows.length ? Number(rows[rows.length - 1].c) : null}
            // Tick bars are placed by trade seq, not time: their drawings are kept apart.
            storageKey={`${drawing.id}:${usd ? 'usd' : 'quote'}${tickMode ? ':ticks' : ''}`}
            tool={tool}
            setTool={setTool}
            // Converted (USD) prices are not the market's: no order prices or alerts from them.
            actions={usd ? undefined : { usePrice: drawing.usePrice, useTrigger: drawing.useTrigger, placeTrigger: drawing.placeTrigger, alert: drawing.alert }}
            position={usd ? null : drawing.position}
            levels={usd ? undefined : drawing.levels}
            unit={usd ? 'USD' : drawing.unit}
            clearToken={clearToken}
            onCount={setDrawCount}
          />
        )}
        {shown && data?.kind !== 'none' && (
          <div className="num pointer-events-none absolute left-3 top-2 z-10 flex gap-3 text-[11px] text-muted-foreground">
            {(['o', 'h', 'l', 'c'] as const).map((k) => (
              <span key={k}>
                {k.toUpperCase()} <span className={up ? 'text-bid' : 'text-ask'}>{Number(shown[k]).toFixed(dp)}</span>
              </span>
            ))}
            {shown.n !== undefined && ticks !== null && (
              <span>
                T <span className="text-foreground/80">{shown.n}/{ticks}</span>
              </span>
            )}
            {+shown.v > 0 && (
              <span>
                V <span className="text-foreground/80">{compact(shown.v)}</span>
              </span>
            )}
          </div>
        )}
        {data?.kind === 'none' && (
          <Overlay text={tickMode ? 'No trades on the node yet for tick bars.' : 'No price history yet: this market has no trades and no public index price.'} />
        )}
        {error && !data && <Overlay text="Chart unavailable." />}
        {!data && !error && <Overlay text="Loading chart…" />}
      </div>
    </div>
  )
}

function Overlay({ text }: { text: string }) {
  return <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-muted-foreground">{text}</div>
}

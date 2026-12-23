'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useApi } from './useApi'
import { useNodeTrades, useStreamLive } from './useNodeStream'
import { extendCandles, extendTicks, isTickInterval, rollCandles, TICKS, type StreamTrade, type TickInterval } from '../live-candles'
import type { Candle, CandleSeries } from '../types'
import { useNet } from '../wallet/WalletContext'

export const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const
export type ClockInterval = (typeof INTERVALS)[number]
export type ChartInterval = ClockInterval | TickInterval
export const SECONDS: Record<ClockInterval, number> = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }

/** Trades kept for re-applying after a read of the candles (a busy market streams a few a second). */
const BUFFER = 2_000

/** Rows to draw: from candle `from` on when only the tail changed, otherwise all of them; `fresh` for a new series. */
export type Paint = (rows: Candle[], from: number | null, fresh: boolean) => void

/**
 * A market's candles from `/candles`, kept live. When they are the node's own (`live` in the
 * response), every trade the node streams on the market moves the last candle, or opens the next,
 * as it commits (lib/live-candles.ts), and a read a minute keeps them honest. Other series (a
 * reference index, pool history) are read again when the market trades.
 *
 * Tick bars (10t, 50t, 100t) hold N trades each and fill from the stream the same way; they are not
 * read again while it fills them, since a new read regroups the trades.
 */
export function useCandles({ basePath, market, interval, usd, onPaint }: { basePath: string; market?: string | null; interval: ChartInterval; usd: boolean; onPaint: Paint }) {
  const { network } = useNet()
  const streaming = useStreamLive(network.nodeUrl)
  const path = `${basePath}/candles?interval=${interval}&limit=300${usd ? '&unit=usd' : ''}`
  const seconds = isTickInterval(interval) ? 0 : SECONDS[interval]
  const perBar = isTickInterval(interval) ? TICKS[interval] : null
  const [live, setLive] = useState(false)
  // A failed node read upstream falls back to another series (or none): hold the node's own
  // candles through it rather than blank the chart.
  const { data, error, refresh } = useApi<CandleSeries>(path, live && streaming ? (perBar ? 0 : 60_000) : streaming ? 30_000 : 5_000, {
    keep: (a, b) => a.candles.length > 0 && ((a.source === 'node' && b.source !== 'node') || !b.candles.length),
  })
  const [rows, setRows] = useState<Candle[]>([])
  const shown = useRef<Candle[]>([])
  const seen = useRef(0)
  const recent = useRef<StreamTrade[]>([])
  const shownPath = useRef('')
  const lastRead = useRef(0)
  const dataRef = useRef<CandleSeries | null>(null)
  dataRef.current = data
  const painted = useRef<CandleSeries | null>(null)
  /** The read on screen when the market, interval or unit changed: not drawn again. */
  const stale = useRef<CandleSeries | null>(null)
  const draw = useRef(onPaint)
  draw.current = onPaint
  const show = useCallback((next: Candle[], from: number | null, fresh = false) => {
    shown.current = next
    setRows(next)
    draw.current(next, from, fresh)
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
    if (!data || data === stale.current || data === painted.current) return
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
    const fresh = shownPath.current !== path
    shownPath.current = path
    show(next, null, fresh)
  }, [data, path, seconds, show])

  // Each trade the node commits on the market, as it streams.
  useNodeTrades(network.nodeUrl, data?.live?.market ?? market, (trades) => {
    recent.current = [...recent.current, ...trades].slice(-BUFFER)
    const d = dataRef.current
    if (d?.live && d !== stale.current && (d.ticks || seconds)) {
      const ext = d.ticks
        ? extendTicks(shown.current, trades, d.live, d.ticks, seen.current)
        : extendCandles(shown.current, trades, d.live, seconds, seen.current)
      seen.current = ext.seen
      if (ext.from !== null) show(ext.rows, ext.from)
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
      const r = rollCandles(shown.current, Math.floor(Date.now() / 1000), seconds)
      if (r.from !== null) show(r.rows, r.from)
    }, 1_000)
    return () => clearInterval(id)
  }, [live, seconds, show])

  return { data, error, rows, shown, live: live && streaming, seconds, perBar }
}

/**
 * Candles kept live from the node's stream: each trade the node commits on a market
 * (`trades:<market>`, qrdx-node qrdx/exchange/stream.py) extends the series the candles API
 * returned, the way the node builds its own candles (qrdx-node exchange/market_data.py
 * record_trade), so what a page shows between reads is what the next read returns.
 */

import { S, dec, str } from './decimal'
import type { Candle, LiveCandles } from './types'

/** A trade as the node streams it (market_data.py record_trade). */
export interface StreamTrade {
  seq: number
  market: string
  price: string
  amount: string
  quote_amount: string
  block_time: number
}

/** The node writes up to 78 decimal places; the API, and so the chart, 18. */
const n18 = (x: string) => str(dec(x))

/** A quiet interval: the last close again, nothing traded (as the API fills them). */
const flat = (t: number, close: string): Candle => ({ t, o: close, h: close, l: close, c: close, v: str(0n) })

export interface Extended {
  rows: Candle[]
  /** The last trade counted. */
  seen: number
  /** The first candle that changed, or null when none did. */
  from: number | null
}

/**
 * `rows` extended by `trades`. A trade belongs to the candle starting at its block time less
 * that time's remainder of the interval. It opens that candle, or moves its high, low and close
 * and adds to its volume; a filler candle (no volume) is replaced as if it were new. Intervals
 * skipped since the last candle are filled with its close. Trades up to `seen`, and trades
 * before the first candle, are already counted or out of view, and are skipped.
 * `rows` is not changed; when nothing changes the same array comes back.
 */
export function extendCandles(rows: Candle[], trades: StreamTrade[], live: LiveCandles, seconds: number, seen: number): Extended {
  let out = rows
  let last = seen
  let from: number | null = null
  for (const t of [...trades].sort((a, b) => a.seq - b.seq)) {
    if (t.seq <= last) continue
    last = t.seq
    const price = live.inverted ? S.inv(n18(t.price)) : n18(t.price)
    if (!price || dec(price) <= 0n) continue
    const size = n18(live.inverted ? t.quote_amount : t.amount)
    const time = Math.floor(t.block_time)
    const start = time - (time % seconds)
    if (out.length && start < out[0].t) continue
    if (out === rows) out = rows.slice()
    let i = out.length - 1
    while (i >= 0 && out[i].t > start) i--
    if (i >= 0 && out[i].t === start) {
      const c = out[i]
      out[i] =
        dec(c.v) === 0n
          ? { t: start, o: price, h: price, l: price, c: price, v: size }
          : { t: start, o: c.o, h: S.cmp(price, c.h) > 0 ? price : c.h, l: S.cmp(price, c.l) < 0 ? price : c.l, c: price, v: S.add(c.v, size) }
    } else if (i === out.length - 1) {
      const tail = out[i]
      i = out.length // the first candle added: fillers, if any, then the trade's
      if (tail) for (let g = tail.t + seconds; g < start; g += seconds) out.push(flat(g, tail.c))
      out.push({ t: start, o: price, h: price, l: price, c: price, v: size })
    } else {
      continue // off the interval's grid: not one of the node's candles
    }
    from = from === null ? i : Math.min(from, i)
  }
  return { rows: out, seen: last, from }
}

/** `rows` with quiet intervals up to the one containing `now` filled with the last close. */
export function rollCandles(rows: Candle[], now: number, seconds: number): { rows: Candle[]; from: number | null } {
  const tail = rows[rows.length - 1]
  const current = now - (now % seconds)
  if (!tail || tail.t >= current) return { rows, from: null }
  const out = rows.slice()
  for (let g = tail.t + seconds; g <= current; g += seconds) out.push(flat(g, tail.c))
  return { rows: out, from: rows.length }
}

/** Tick bars: trades per bar, by interval name. */
export const TICKS = { '10t': 10, '50t': 50, '100t': 100 } as const
export type TickInterval = keyof typeof TICKS
export const isTickInterval = (s: string): s is TickInterval => s in TICKS

/**
 * `rows` extended by `trades` as tick bars of `per` trades each, in trade order. A bar's `t` is
 * its first trade's seq (unique and rising, so the chart places bars by trade, not by clock:
 * several trades share a block time), `at` that trade's block time and `n` its trade count. A
 * trade fills the last bar until it holds `per`, then opens the next. Trades up to `seen` are
 * skipped. Built from no rows, the bars start at the oldest trade given.
 */
export function extendTicks(rows: Candle[], trades: StreamTrade[], live: LiveCandles, per: number, seen: number): Extended {
  let out = rows
  let last = seen
  let from: number | null = null
  for (const t of [...trades].sort((a, b) => a.seq - b.seq)) {
    if (t.seq <= last) continue
    last = t.seq
    const price = live.inverted ? S.inv(n18(t.price)) : n18(t.price)
    if (!price || dec(price) <= 0n) continue
    const size = n18(live.inverted ? t.quote_amount : t.amount)
    if (out === rows) out = rows.slice()
    const i = out.length - 1
    const c = out[i]
    if (c && (c.n ?? per) < per) {
      out[i] = { ...c, h: S.cmp(price, c.h) > 0 ? price : c.h, l: S.cmp(price, c.l) < 0 ? price : c.l, c: price, v: S.add(c.v, size), n: (c.n ?? 0) + 1 }
      from = from === null ? i : Math.min(from, i)
    } else {
      out.push({ t: t.seq, at: Math.floor(t.block_time), o: price, h: price, l: price, c: price, v: size, n: 1 })
      from = from === null ? out.length - 1 : from
    }
  }
  return { rows: out, seen: last, from }
}

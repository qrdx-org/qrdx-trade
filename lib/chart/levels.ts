/**
 * The arithmetic of prices drawn on the chart: what a level is worth to a position, how it reads,
 * and where its label goes. Pure; amounts are decimal strings (lib/decimal.ts).
 */

import { dec, div, mul, round, str } from '../decimal'
import { fixed, priceDecimals } from '../format'

/** What closing at `price` makes on `size` (signed: positive long, negative short) opened at `entry`, before fees. */
export function pnlAt(price: string, entry: string, size: string): string {
  return str(mul(dec(price) - dec(entry), dec(size)))
}

/** The move from `entry` to `price` in the position's favour, in percent. */
export function moveAt(price: string, entry: string, long: boolean): string | null {
  if (dec(entry) <= 0n) return null
  const m = div((dec(price) - dec(entry)) * 100n, dec(entry))
  return str(long ? m : -m)
}

/** "+85.20 USDC", "−$12.00": always signed, so a glance says which way. Tiny amounts keep their digits. */
export function signedMoney(value: string, unit: string): string {
  const n = Math.abs(Number(value))
  const places = n === 0 ? 2 : n < 1 ? Math.min(8, Math.max(2, -Math.floor(Math.log10(n)) + 1)) : n >= 100_000 ? 0 : 2
  const r = round(value, places)
  const zero = dec(r) === 0n
  const body = fixed(r.replace('-', ''), places)
  const sign = zero ? '' : r.startsWith('-') ? '−' : '+'
  return unit === 'USD' ? `${sign}$${body}` : `${sign}${body} ${unit}`
}

export function signedPercent(value: string | null, places = 2): string {
  if (value === null) return ''
  const r = round(value, places)
  return `${dec(r) === 0n ? '' : r.startsWith('-') ? '−' : '+'}${fixed(r.replace('-', ''), places)}%`
}

/** A spot price dragged on the chart, rounded to the places the market is shown in. */
export function tidyPrice(p: number, ref: number): string {
  return round(String(Number(p.toPrecision(12))), Math.min(12, priceDecimals(ref)))
}

/**
 * Where labels of height `gap` go so that none covers another: each as near to its line as it can
 * be, in the lines' order, all between `lo` and `hi`. Overlapping labels gather into a stack centred
 * on their lines.
 */
export function layoutLabels(ys: number[], gap: number, lo: number, hi: number): number[] {
  const order = ys.map((y, i) => ({ y: Math.min(hi, Math.max(lo, y)), i })).sort((a, b) => a.y - b.y || a.i - b.i)
  const stacks: { top: number; ys: number[]; items: number[] }[] = []
  const place = (s: (typeof stacks)[number]) => {
    const mean = s.ys.reduce((a, y, k) => a + y - k * gap, 0) / s.ys.length
    s.top = Math.max(lo, Math.min(hi - (s.ys.length - 1) * gap, mean))
  }
  for (const { y, i } of order) {
    let s = { top: y, ys: [y], items: [i] }
    place(s)
    let prev = stacks[stacks.length - 1]
    while (prev && prev.top + prev.ys.length * gap > s.top) {
      s = { top: 0, ys: [...prev.ys, ...s.ys], items: [...prev.items, ...s.items] }
      place(s)
      stacks.pop()
      prev = stacks[stacks.length - 1]
    }
    stacks.push(s)
  }
  const out = Array<number>(ys.length)
  for (const s of stacks) s.items.forEach((i, k) => (out[i] = s.top + k * gap))
  return out
}

/**
 * A wick many times taller than the candles around it (one stray trade on a thin market) would press
 * all of them flat. The span to fit instead: the bodies and a little beyond; null when nothing sticks out.
 */
export function withoutSpikes(rows: readonly { o: number; h: number; l: number; c: number }[]): { lo: number; hi: number; cut: number } | null {
  if (rows.length < 3) return null
  let [lo, hi, low, high] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const b of rows) {
    lo = Math.min(lo, b.o, b.c)
    hi = Math.max(hi, b.o, b.c)
    low = Math.min(low, b.l)
    high = Math.max(high, b.h)
  }
  const span = Math.max(hi - lo, hi * 0.002)
  if (high - low < span * 6) return null
  const [to, from] = [Math.min(high, hi + span * 0.6), Math.max(low, lo - span * 0.6)]
  return { lo: from, hi: to, cut: rows.filter((b) => b.h > to || b.l < from).length }
}

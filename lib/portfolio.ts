/**
 * The portfolio page's sums: what the account's parts are worth, its days, and where a price sits
 * on a rail. USD figures here are for reading (numbers, at today's prices); nothing in this file is
 * ever signed.
 */

import type { PnlResponse, PnlTrade } from './types'

/** Dollars in full where a person would read them in full, short from a million. */
export function dollars(v: number, signed = false): string {
  if (!Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  const sign = v < 0 ? '-' : signed && v > 0 ? '+' : ''
  if (a >= 1e15) return `${sign}$${a.toExponential(2)}`
  if (a >= 1e6) {
    const [d, s] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : [1e6, 'M']
    return `${sign}$${(a / d).toFixed(2)}${s}`
  }
  // Under a cent, say so rather than round it to nothing.
  if (a > 0 && a < 0.01) return `${sign}<$0.01`
  return `${sign}$${a.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** A share of a whole, never rounded to nothing (or to everything) when it is not. */
export function share(part: number, whole: number): string {
  if (!(whole > 0)) return '—'
  const p = (100 * part) / whole
  if (p > 0 && p < 0.1) return '<0.1%'
  if (p < 100 && p > 99.9) return '>99.9%'
  return `${p.toFixed(1)}%`
}

/**
 * `dots` shared out by value, largest remainder first, so they always add up. A part too small for
 * a dot gets none: the list beside the dots says what it is.
 */
export function dotShares(values: readonly number[], dots: number): number[] {
  const total = values.reduce((s, v) => s + Math.max(v, 0), 0)
  if (!(total > 0)) return values.map(() => 0)
  const exact = values.map((v) => (Math.max(v, 0) / total) * dots)
  const out = exact.map(Math.floor)
  const left = dots - out.reduce((s, n) => s + n, 0)
  exact
    .map((e, i) => ({ i, rest: e - Math.floor(e) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => out[i]++)
  return out
}

/** A moment's day where the reader is, YYYY-MM-DD. */
export function dayKey(sec: number): string {
  const d = new Date(sec * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export interface Day {
  day: string
  /** Realized that day, in USD at today's prices. */
  realized: number
  /** Something was traded or realized. */
  active: boolean
  /** Spot trades that day; null when it is older than the trades the server lists. */
  trades: number | null
}

/** How many trades /pnl lists at most (lib/server/pnl.ts MARKER_TRADES): with fewer, it lists them all. */
export const LISTED_TRADES = 300

/** The account's days, from the cumulative series: what each one realized, and how often it traded. */
export function dailyPnl(pnl: Pick<PnlResponse, 'series' | 'trades'>): Map<string, Day> {
  const days = new Map<string, Day>()
  let before = 0
  for (const p of pnl.series) {
    const day = dayKey(p.time)
    const now = Number(p.realizedUsd)
    const d = days.get(day) ?? { day, realized: 0, active: true, trades: 0 }
    d.realized += now - before
    before = now
    days.set(day, d)
  }
  const trades = pnl.trades ?? []
  const partialUntil = trades.length >= LISTED_TRADES ? dayKey(trades[0].time) : null
  for (const t of trades) {
    const day = dayKey(t.time)
    const d = days.get(day) ?? { day, realized: 0, active: true, trades: 0 }
    d.trades = (d.trades ?? 0) + 1
    days.set(day, d)
  }
  if (partialUntil) for (const d of days.values()) if (d.day <= partialUntil) d.trades = null
  return days
}

/** The weeks of a month, Monday first; null outside it. `month` counts from 0. */
export function monthWeeks(year: number, month: number): (string | null)[][] {
  const first = (new Date(year, month, 1).getDay() + 6) % 7
  const count = new Date(year, month + 1, 0).getDate()
  const cells: (string | null)[] = [
    ...Array<null>(first).fill(null),
    ...Array.from({ length: count }, (_, i) => `${year}-${String(month + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`),
  ]
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
}

/**
 * Where prices sit along a rail, 0–1: the marks spread over the middle of it, evenly in ratio, so a
 * stop 10% down is as far from the price as a target 10% up looks. Null for a price that is not one.
 */
export function railAt(prices: readonly (number | null)[], pad = 0.08): (number | null)[] {
  const logs = prices.map((p) => (p !== null && Number.isFinite(p) && p > 0 ? Math.log(p) : null))
  const known = logs.filter((x): x is number => x !== null)
  if (!known.length) return prices.map(() => null)
  const [lo, hi] = [Math.min(...known), Math.max(...known)]
  if (hi - lo < 1e-12) return logs.map((x) => (x === null ? null : 0.5))
  return logs.map((x) => (x === null ? null : pad + ((x - lo) / (hi - lo)) * (1 - 2 * pad)))
}

/** The account's trading in a sentence. `who` is "You" or "This account". */
export function pnlSentence(pnl: PnlResponse, own: boolean): string {
  const t = pnl.totals
  if (!t.trades) return own ? 'No trades yet. Make one and how it went shows up here.' : 'This account has not traded yet.'
  const total = Number(t.pnlUsd)
  const [realized, open] = [Number(t.realizedUsd), Number(t.unrealizedUsd)]
  const over = `across ${t.trades.toLocaleString('en-US')} trade${t.trades === 1 ? '' : 's'} on ${pnl.markets.length} market${pnl.markets.length === 1 ? '' : 's'}`
  const lead = Math.abs(total) < 0.005 ? `${own ? 'You’re' : 'This account is'} even ${over}.` : `${own ? 'You’re' : 'This account is'} ${total > 0 ? 'up' : 'down'} ${dollars(Math.abs(total))} ${over}.`
  if (Math.abs(open) < 0.005) return `${lead} All of it is settled.`
  if (Math.abs(realized) < 0.005) return `${lead} None of it is settled yet, so it moves with the price.`
  return `${lead} ${dollars(realized, true)} is settled; ${dollars(open, true)} is still open and moves with the price.`
}

export const RANGES = [
  { id: '24h', label: '1D', words: 'over the last day', seconds: 86_400 },
  { id: '7d', label: '1W', words: 'over the last week', seconds: 7 * 86_400 },
  { id: '30d', label: '1M', words: 'over the last month', seconds: 30 * 86_400 },
  { id: 'all', label: 'All', words: 'since the first trade', seconds: Infinity },
] as const
export type RangeId = (typeof RANGES)[number]['id']

export interface Curve {
  from: number
  /** Now. */
  to: number
  /** PnL as it stood after each trade or realization, counted from the start of the range. */
  points: { t: number; v: number }[]
  /** Now, with every open position at today's price. */
  end: number
  trades: PnlTrade[]
}

/**
 * The PnL line over a range, counted from where it stood when the range opened, so the line starts
 * at zero and its last value is what the range made or lost. Between trades nothing is known, so
 * nothing is drawn but a level; the step from the last trade to now is `end`.
 */
export function pnlCurve(pnl: Pick<PnlResponse, 'series' | 'trades' | 'totals'>, range: RangeId, now = Math.floor(Date.now() / 1000)): Curve {
  const span = RANGES.find((r) => r.id === range)!.seconds
  const first = pnl.series[0]?.time ?? now
  // "All" opens a little before the first trade, so the line has a level to leave.
  const from = Number.isFinite(span) ? now - span : Math.min(first, now) - Math.max(60, (now - first) * 0.02)
  let start = 0
  const points = [{ t: from, v: 0 }]
  for (const p of pnl.series) {
    if (p.time < from) start = Number(p.pnlUsd)
    else points.push({ t: Math.min(p.time, now), v: Number(p.pnlUsd) - start })
  }
  return { from, to: now, points, end: Number(pnl.totals.pnlUsd) - start, trades: (pnl.trades ?? []).filter((t) => t.time >= from) }
}

/** Round values across `lo`–`hi`, about `count` of them. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (!(hi > lo)) return [lo]
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!
  const out: number[] = []
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9; i++) out.push(i * step || 0)
  return out
}

const STEPS = [60, 300, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400, 2 * 86_400, 7 * 86_400, 14 * 86_400, 30 * 86_400, 90 * 86_400, 365 * 86_400]

/** Moments to name along a time axis, on round local times, at most `count`. */
export function timeTicks(from: number, to: number, count = 5): { at: number[]; step: number } {
  const step = STEPS.find((s) => (to - from) / s <= count) ?? STEPS[STEPS.length - 1]
  const shift = new Date(from * 1000).getTimezoneOffset() * 60
  const out: number[] = []
  for (let t = Math.ceil((from - shift) / step) * step + shift; t <= to; t += step) out.push(t)
  return { at: out, step }
}

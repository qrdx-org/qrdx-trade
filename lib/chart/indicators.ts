/**
 * Indicators, computed from the candles the chart holds and nothing else: a value that needs more
 * bars than there are is null (a gap in the line), never padded or guessed.
 *
 * Definitions follow the ones traders compare against: EMA seeded with the SMA of its first
 * window, RSI / ATR with Wilder smoothing, VWAP restarting each UTC day.
 */

export interface Bar {
  /** The chart's time (seconds, or a trade seq for tick bars). */
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
  /** Tick bars: block time in seconds. */
  at?: number
}

export type Line = (number | null)[]

/** Values a line cannot have: a window is the last `n` non-null values in a row. */
export function sma(x: Line, n: number): Line {
  const out: Line = []
  let sum = 0
  let run = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]
    if (v === null) {
      sum = run = 0
      out.push(null)
      continue
    }
    sum += v
    run++
    if (run > n) sum -= x[i - n]!
    out.push(run >= n ? sum / n : null)
  }
  return out
}

/** Exponential smoothing with factor `a`, seeded with the mean of the first `n` values. */
function smooth(x: Line, n: number, a: number): Line {
  const out: Line = []
  let prev: number | null = null
  let seed = 0
  let run = 0
  for (const v of x) {
    if (v === null) {
      out.push(null)
      prev = null
      seed = run = 0
      continue
    }
    if (prev === null) {
      seed += v
      run++
      prev = run >= n ? seed / n : null
    } else prev = prev + a * (v - prev)
    out.push(prev)
  }
  return out
}

export const ema = (x: Line, n: number): Line => smooth(x, n, 2 / (n + 1))
/** Wilder's moving average (RSI, ATR). */
export const rma = (x: Line, n: number): Line => smooth(x, n, 1 / n)

export function wma(x: Line, n: number): Line {
  const norm = (n * (n + 1)) / 2
  return x.map((_, i) => {
    let s = 0
    for (let k = 0; k < n; k++) {
      const v = x[i - k]
      if (v === null || v === undefined) return null
      s += v * (n - k)
    }
    return s / norm
  })
}

export function stdev(x: Line, n: number): Line {
  const mean = sma(x, n)
  return x.map((_, i) => {
    const m = mean[i]
    if (m === null) return null
    let s = 0
    for (let k = 0; k < n; k++) s += (x[i - k]! - m) ** 2
    return Math.sqrt(s / n)
  })
}

const extreme = (x: Line, n: number, pick: (a: number, b: number) => number): Line =>
  x.map((_, i) => {
    let best: number | null = null
    for (let k = 0; k < n; k++) {
      const v = x[i - k]
      if (v === null || v === undefined) return null
      best = best === null ? v : pick(best, v)
    }
    return best
  })
export const highest = (x: Line, n: number): Line => extreme(x, n, Math.max)
export const lowest = (x: Line, n: number): Line => extreme(x, n, Math.min)

export function trueRange(bars: Bar[]): Line {
  return bars.map((b, i) => (i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c))))
}
export const atr = (bars: Bar[], n: number): Line => rma(trueRange(bars), n)

export function rsi(x: Line, n: number): Line {
  const up: Line = []
  const down: Line = []
  x.forEach((v, i) => {
    const p = x[i - 1]
    const d = i === 0 || v === null || p === null || p === undefined ? null : v - p
    up.push(d === null ? null : Math.max(0, d))
    down.push(d === null ? null : Math.max(0, -d))
  })
  const u = rma(up, n)
  const d = rma(down, n)
  // A market that has not moved is neither overbought nor oversold.
  return u.map((g, i) => (g === null || d[i] === null ? null : g + d[i]! === 0 ? 50 : (100 * g) / (g + d[i]!)))
}

const minus = (a: Line, b: Line): Line => a.map((v, i) => (v === null || b[i] === null ? null : v - b[i]!))

export function macd(x: Line, fast: number, slow: number, signal: number) {
  const line = minus(ema(x, fast), ema(x, slow))
  const sig = ema(line, signal)
  return { line, signal: sig, hist: minus(line, sig) }
}

export function bollinger(x: Line, n: number, k: number) {
  const mid = sma(x, n)
  const sd = stdev(x, n)
  const at = (s: number) => mid.map((m, i) => (m === null || sd[i] === null ? null : m + s * k * sd[i]!))
  return { mid, upper: at(1), lower: at(-1) }
}

/** The day's volume-weighted average price, restarting at 00:00 UTC. Bars that traded nothing carry it on. */
export function vwap(bars: Bar[]): Line {
  let day = -1
  let pv = 0
  let vol = 0
  return bars.map((b) => {
    const d = Math.floor((b.at ?? b.t) / 86_400)
    if (d !== day) {
      day = d
      pv = vol = 0
    }
    pv += ((b.h + b.l + b.c) / 3) * b.v
    vol += b.v
    return vol > 0 ? pv / vol : null
  })
}

export function stochastic(bars: Bar[], n: number, smoothK: number, d: number) {
  const hi = highest(bars.map((b) => b.h), n)
  const lo = lowest(bars.map((b) => b.l), n)
  const raw: Line = bars.map((b, i) => (hi[i] === null || lo[i] === null ? null : hi[i] === lo[i] ? 50 : (100 * (b.c - lo[i]!)) / (hi[i]! - lo[i]!)))
  const k = sma(raw, smoothK)
  return { k, d: sma(k, d) }
}

export function obv(bars: Bar[]): Line {
  let s = 0
  return bars.map((b, i) => (s += i === 0 ? 0 : Math.sign(b.c - bars[i - 1].c) * b.v))
}

/** Supertrend: an ATR band that trails the price and flips when a close crosses it. */
export function supertrend(bars: Bar[], n: number, k: number): { line: Line; dir: Line } {
  const a = atr(bars, n)
  const line: Line = []
  const dir: Line = []
  let up = NaN
  let lo = NaN
  let d = 1
  bars.forEach((b, i) => {
    if (a[i] === null) {
      line.push(null)
      dir.push(null)
      return
    }
    const mid = (b.h + b.l) / 2
    const prev = bars[i - 1]?.c ?? b.c
    const nextLo = mid - k * a[i]!
    const nextUp = mid + k * a[i]!
    lo = Number.isNaN(lo) || prev < lo ? nextLo : Math.max(lo, nextLo)
    up = Number.isNaN(up) || prev > up ? nextUp : Math.min(up, nextUp)
    if (b.c > up) d = 1
    else if (b.c < lo) d = -1
    line.push(d > 0 ? lo : up)
    dir.push(d)
  })
  return { line, dir }
}

/** Heikin-Ashi: each candle averaged with the last. A view of the trend; its prices did not trade. */
export function heikinAshi(bars: Bar[]): Bar[] {
  const out: Bar[] = []
  for (const b of bars) {
    const p = out[out.length - 1]
    const c = (b.o + b.h + b.l + b.c) / 4
    const o = p ? (p.o + p.c) / 2 : (b.o + b.c) / 2
    out.push({ ...b, o, c, h: Math.max(b.h, o, c), l: Math.min(b.l, o, c) })
  }
  return out
}

// ─── What the chart draws ───────────────────────────────────────────────────────

export interface Plot {
  id: string
  title: string
  /** `step` holds each value to the next; `area` is filled down to zero, or to the foot of the price pane; `dots` joins nothing. */
  kind: 'line' | 'histogram' | 'step' | 'area' | 'dots'
  /** The price pane, or a pane of its own (plots with the same name share it). */
  pane: string
  /** A theme colour name (`fg`, `bid`, `ask`, `warn`, `muted`) or a CSS colour. */
  color: string
  width?: 1 | 2 | 3
  dash?: boolean
  values: Line
  /** Per-bar colours, for a histogram that changes sign. */
  colors?: (string | null)[]
}

/** The space between two lines (a script's fill). */
export interface Band {
  id: string
  pane: string
  a: Line
  b: Line
  opacity: number
  /** Per bar; null draws nothing there. */
  colors: (string | null)[]
}

/** Bars whose background a script colours. */
export interface Shade {
  id: string
  /** One pane, or null for the whole height. */
  pane: string | null
  opacity: number
  colors: (string | null)[]
}

/** A line, box or label a script put somewhere, by bar number and price. */
export interface Shape {
  id: string
  kind: 'line' | 'box' | 'label'
  pane: string
  from: { bar: number; v: number }
  to: { bar: number; v: number }
  text: string
  color: string
  width: 1 | 2 | 3
  dash: boolean
  opacity: number
  /** Carries on to the right edge. */
  extend: boolean
  /** Labels: over the point rather than under it. */
  above: boolean
}

/** A level across a pane (RSI 70, a script's hline). */
export interface PaneLevel {
  pane: string
  value: number
  color: string
  title?: string
}

export interface IndicatorParam {
  key: string
  label: string
  min: number
  max: number
  step?: number
  default: number
}

export interface IndicatorDef {
  type: string
  name: string
  short: string
  about: string
  group: 'On price' | 'Below the chart'
  params: IndicatorParam[]
  build: (bars: Bar[], p: Record<string, number>) => { plots: Omit<Plot, 'id'>[]; levels?: PaneLevel[] }
}

const len = (d: number, label = 'Length'): IndicatorParam => ({ key: 'n', label, min: 1, max: 500, default: d })
const close = (bars: Bar[]): Line => bars.map((b) => b.c)

export const INDICATORS: IndicatorDef[] = [
  {
    type: 'ema', name: 'Exponential moving average', short: 'EMA', group: 'On price', params: [len(21)],
    about: 'The average price, recent bars weighing more.',
    build: (b, p) => ({ plots: [{ title: `EMA ${p.n}`, kind: 'line', pane: 'price', color: 'fg', values: ema(close(b), p.n) }] }),
  },
  {
    type: 'sma', name: 'Simple moving average', short: 'SMA', group: 'On price', params: [len(50)],
    about: 'The average price of the last bars, all weighing the same.',
    build: (b, p) => ({ plots: [{ title: `SMA ${p.n}`, kind: 'line', pane: 'price', color: 'fg', values: sma(close(b), p.n) }] }),
  },
  {
    type: 'vwap', name: 'Volume-weighted average price', short: 'VWAP', group: 'On price', params: [],
    about: 'What the day’s volume paid on average, from 00:00 UTC.',
    build: (b) => ({ plots: [{ title: 'VWAP', kind: 'line', pane: 'price', color: 'warn', width: 2, values: vwap(b) }] }),
  },
  {
    type: 'bb', name: 'Bollinger bands', short: 'BB', group: 'On price',
    params: [len(20), { key: 'k', label: 'Deviations', min: 0.5, max: 6, step: 0.5, default: 2 }],
    about: 'A moving average with bands that widen as the price gets restless.',
    build: (b, p) => {
      const x = bollinger(close(b), p.n, p.k)
      return {
        plots: [
          { title: 'BB upper', kind: 'line', pane: 'price', color: 'muted', values: x.upper },
          { title: 'BB mid', kind: 'line', pane: 'price', color: 'muted', dash: true, values: x.mid },
          { title: 'BB lower', kind: 'line', pane: 'price', color: 'muted', values: x.lower },
        ],
      }
    },
  },
  {
    type: 'supertrend', name: 'Supertrend', short: 'ST', group: 'On price',
    params: [len(10), { key: 'k', label: 'ATR multiple', min: 0.5, max: 10, step: 0.5, default: 3 }],
    about: 'A volatility stop that trails the trend and flips when it breaks.',
    build: (b, p) => {
      const s = supertrend(b, p.n, p.k)
      const side = (d: number) => s.line.map((v, i) => (s.dir[i] === d ? v : null))
      return {
        plots: [
          { title: 'Supertrend up', kind: 'line', pane: 'price', color: 'bid', width: 2, values: side(1) },
          { title: 'Supertrend down', kind: 'line', pane: 'price', color: 'ask', width: 2, values: side(-1) },
        ],
      }
    },
  },
  {
    type: 'donchian', name: 'Donchian channel', short: 'DC', group: 'On price', params: [len(20)],
    about: 'The highest high and lowest low of the last bars.',
    build: (b, p) => ({
      plots: [
        { title: 'DC high', kind: 'line', pane: 'price', color: 'muted', values: highest(b.map((x) => x.h), p.n) },
        { title: 'DC low', kind: 'line', pane: 'price', color: 'muted', values: lowest(b.map((x) => x.l), p.n) },
      ],
    }),
  },
  {
    type: 'rsi', name: 'Relative strength index', short: 'RSI', group: 'Below the chart', params: [len(14)],
    about: 'How one-sided the recent moves are, 0 to 100.',
    build: (b, p) => ({
      plots: [{ title: `RSI ${p.n}`, kind: 'line', pane: 'rsi', color: 'fg', values: rsi(close(b), p.n) }],
      levels: [
        { pane: 'rsi', value: 70, color: 'muted' },
        { pane: 'rsi', value: 30, color: 'muted' },
      ],
    }),
  },
  {
    type: 'macd', name: 'MACD', short: 'MACD', group: 'Below the chart',
    params: [
      { key: 'fast', label: 'Fast', min: 1, max: 200, default: 12 },
      { key: 'slow', label: 'Slow', min: 2, max: 400, default: 26 },
      { key: 'signal', label: 'Signal', min: 1, max: 100, default: 9 },
    ],
    about: 'The gap between two averages, and that gap’s own average.',
    build: (b, p) => {
      const m = macd(close(b), p.fast, p.slow, p.signal)
      return {
        plots: [
          { title: 'Histogram', kind: 'histogram', pane: 'macd', color: 'muted', values: m.hist, colors: m.hist.map((v) => (v === null ? null : v >= 0 ? 'bid' : 'ask')) },
          { title: 'MACD', kind: 'line', pane: 'macd', color: 'fg', values: m.line },
          { title: 'Signal', kind: 'line', pane: 'macd', color: 'warn', values: m.signal },
        ],
      }
    },
  },
  {
    type: 'stoch', name: 'Stochastic', short: 'Stoch', group: 'Below the chart',
    params: [len(14), { key: 'k', label: 'Smooth %K', min: 1, max: 50, default: 3 }, { key: 'd', label: '%D', min: 1, max: 50, default: 3 }],
    about: 'Where the close sits inside the recent range.',
    build: (b, p) => {
      const s = stochastic(b, p.n, p.k, p.d)
      return {
        plots: [
          { title: '%K', kind: 'line', pane: 'stoch', color: 'fg', values: s.k },
          { title: '%D', kind: 'line', pane: 'stoch', color: 'warn', values: s.d },
        ],
        levels: [
          { pane: 'stoch', value: 80, color: 'muted' },
          { pane: 'stoch', value: 20, color: 'muted' },
        ],
      }
    },
  },
  {
    type: 'atr', name: 'Average true range', short: 'ATR', group: 'Below the chart', params: [len(14)],
    about: 'How far the price usually travels in a bar.',
    build: (b, p) => ({ plots: [{ title: `ATR ${p.n}`, kind: 'line', pane: 'atr', color: 'fg', values: atr(b, p.n) }] }),
  },
  {
    type: 'obv', name: 'On-balance volume', short: 'OBV', group: 'Below the chart', params: [],
    about: 'Volume added on up bars and taken off on down bars.',
    build: (b) => ({ plots: [{ title: 'OBV', kind: 'line', pane: 'obv', color: 'fg', values: obv(b) }] }),
  },
]

export interface IndicatorInstance {
  id: string
  type: string
  params: Record<string, number>
  hidden?: boolean
  /** A theme colour name for its first line, so two of a kind can be told apart. */
  color?: string
}

export const indicatorDef = (type: string) => INDICATORS.find((d) => d.type === type)

/** An instance's values within its definition's limits (they are read back from storage). */
export function checkedParams(def: IndicatorDef, params: Record<string, unknown> | undefined): Record<string, number> {
  return Object.fromEntries(
    def.params.map((p) => {
      const v = Number(params?.[p.key])
      return [p.key, Number.isFinite(v) && params?.[p.key] !== '' ? Math.min(p.max, Math.max(p.min, p.step && p.step < 1 ? v : Math.round(v))) : p.default]
    })
  )
}

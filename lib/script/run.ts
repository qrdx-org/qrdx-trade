/**
 * Runs a QRDX Script (lib/script/lang.ts) over a chart's candles, bar by bar, and keeps the score
 * of the trades it signals.
 *
 * Fills are simulated the cautious way: a signal is known only when its bar closes, so it fills at
 * the next bar's open, moved against the trade by the slippage; a stop or target fills when a bar
 * reaches it, at the open if the price gapped past, and a bar that reaches both counts as the
 * stop. Every fill pays the fee. The bar still forming draws but never signals: its signal could
 * vanish before the close.
 *
 * Nothing here can place an order. A signal is a record the page shows, and may offer to copy into
 * the order form for the trader to check, send and sign.
 */

import { parse, ScriptError, type Expr, type Stmt } from './lang'
import type { Bar, PaneLevel, Plot } from '../chart/indicators'

export interface ScriptInput {
  name: string
  value: number | boolean
  default: number | boolean
  min?: number
  max?: number
}

export interface Signal {
  t: number
  bar: number
  side: 'buy' | 'sell' | 'close'
  label: string
  price: number
  stop: number | null
  target: number | null
  /** What a `close` closes: a long is sold, a short is bought back. */
  closes?: 'long' | 'short'
}

export interface Mark {
  t: number
  text: string
  above: boolean
  color: string
}

export interface SimTrade {
  side: 'long' | 'short'
  entryT: number
  entry: number
  exitT: number
  exit: number
  /** Net of fees, in percent of the entry. */
  pct: number
  bars: number
  reason: string
  open?: boolean
}

export interface Report {
  /** Percent, net of fees, compounding the whole stake each trade. */
  net: number
  /** What holding from the first bar to the last would have made, before fees. */
  hold: number
  trades: number
  wins: number
  /** Sum of the wins over the sum of the losses; null without a loss. */
  profitFactor: number | null
  maxDrawdown: number
  avg: number
  /** Share of the bars spent in a trade, percent. */
  exposure: number
  equity: { t: number; v: number }[]
  list: SimTrade[]
}

export interface RunOptions {
  /** Values set by the user, by input name. */
  inputs?: Record<string, number | boolean>
  /** Taker fee per fill as a fraction (0.0005), and slippage in basis points. */
  fee?: number
  slippageBps?: number
  /** Whether `sell` may open a short (perps) or only closes a long (spot). */
  shorts?: boolean
  /** The last bar is still forming. */
  forming?: boolean
}

export interface RunResult {
  ok: boolean
  error?: { message: string; line: number }
  warnings: string[]
  inputs: ScriptInput[]
  plots: Plot[]
  levels: PaneLevel[]
  marks: Mark[]
  signals: Signal[]
  /** Alerts on the last closed bar. */
  alerts: { t: number; text: string }[]
  /** Null when the script never signals. */
  report: Report | null
  bars: number
}

type Val = number | boolean | string | null

/** Work a run may do: expression evaluations and window steps. Around a second of it. */
const MAX_WORK = 12_000_000
const MAX_PLOTS = 24
const MAX_MARKS = 1_000

export interface FnDoc {
  name: string
  sig: string
  about: string
  group: 'Averages' | 'Momentum' | 'Range' | 'Events' | 'Maths' | 'Drawing' | 'Trading'
}

export const FUNCTIONS: FnDoc[] = [
  { name: 'sma', sig: 'sma(x, bars)', about: 'Simple moving average', group: 'Averages' },
  { name: 'ema', sig: 'ema(x, bars)', about: 'Exponential moving average', group: 'Averages' },
  { name: 'rma', sig: 'rma(x, bars)', about: 'Wilder’s moving average', group: 'Averages' },
  { name: 'wma', sig: 'wma(x, bars)', about: 'Weighted moving average', group: 'Averages' },
  { name: 'vwap', sig: 'vwap()', about: 'Volume-weighted average price since 00:00 UTC', group: 'Averages' },
  { name: 'supertrend', sig: 'supertrend(mult, bars)', about: 'Trailing volatility stop; below the price in an uptrend', group: 'Averages' },
  { name: 'rsi', sig: 'rsi(x, bars)', about: 'Relative strength index, 0 to 100', group: 'Momentum' },
  { name: 'macd', sig: 'macd(x, fast, slow)', about: 'Gap between two EMAs', group: 'Momentum' },
  { name: 'stoch', sig: 'stoch(bars)', about: 'Where the close sits in the range, 0 to 100', group: 'Momentum' },
  { name: 'change', sig: 'change(x, bars = 1)', about: 'x less what it was', group: 'Momentum' },
  { name: 'roc', sig: 'roc(x, bars)', about: 'Change in percent', group: 'Momentum' },
  { name: 'atr', sig: 'atr(bars)', about: 'Average true range', group: 'Range' },
  { name: 'stdev', sig: 'stdev(x, bars)', about: 'Standard deviation', group: 'Range' },
  { name: 'highest', sig: 'highest(x, bars)', about: 'Highest of the last bars', group: 'Range' },
  { name: 'lowest', sig: 'lowest(x, bars)', about: 'Lowest of the last bars', group: 'Range' },
  { name: 'sum', sig: 'sum(x, bars)', about: 'Sum of the last bars', group: 'Range' },
  { name: 'crossover', sig: 'crossover(a, b)', about: 'a has just crossed above b', group: 'Events' },
  { name: 'crossunder', sig: 'crossunder(a, b)', about: 'a has just crossed below b', group: 'Events' },
  { name: 'rising', sig: 'rising(x, bars)', about: 'x rose on every one of the last bars', group: 'Events' },
  { name: 'falling', sig: 'falling(x, bars)', about: 'x fell on every one of the last bars', group: 'Events' },
  { name: 'barssince', sig: 'barssince(cond)', about: 'Bars since cond was last true', group: 'Events' },
  { name: 'valuewhen', sig: 'valuewhen(cond, x)', about: 'x when cond was last true', group: 'Events' },
  { name: 'na', sig: 'na(x)', about: 'Whether x has no value yet', group: 'Maths' },
  { name: 'nz', sig: 'nz(x, or = 0)', about: 'x, or this when it has no value', group: 'Maths' },
  { name: 'abs', sig: 'abs(x)', about: 'Without its sign', group: 'Maths' },
  { name: 'min', sig: 'min(a, b, …)', about: 'The smallest', group: 'Maths' },
  { name: 'max', sig: 'max(a, b, …)', about: 'The largest', group: 'Maths' },
  { name: 'round', sig: 'round(x, places = 0)', about: 'Rounded', group: 'Maths' },
  { name: 'floor', sig: 'floor(x)', about: 'Rounded down', group: 'Maths' },
  { name: 'ceil', sig: 'ceil(x)', about: 'Rounded up', group: 'Maths' },
  { name: 'sqrt', sig: 'sqrt(x)', about: 'Square root', group: 'Maths' },
  { name: 'pow', sig: 'pow(x, y)', about: 'x to the power y', group: 'Maths' },
  { name: 'log', sig: 'log(x)', about: 'Natural logarithm', group: 'Maths' },
  { name: 'exp', sig: 'exp(x)', about: 'e to the power x', group: 'Maths' },
  { name: 'input', sig: 'input("Name", default, min:, max:)', about: 'A setting you can change without editing', group: 'Drawing' },
  { name: 'plot', sig: 'plot(x, "Title", color:, width:, style:, pane:)', about: 'Draws a line; style: "line", "dash" or "histogram"', group: 'Drawing' },
  { name: 'hline', sig: 'hline(value, "Title", color:, pane:)', about: 'A fixed level', group: 'Drawing' },
  { name: 'mark', sig: 'mark(cond, "Text", above:, color:)', about: 'A marker on bars where cond is true', group: 'Drawing' },
  { name: 'alert', sig: 'alert(cond, "Text")', about: 'Tells you when a bar closes with cond true', group: 'Drawing' },
  { name: 'buy', sig: 'buy("Label", stop:, target:)', about: 'Signals a long, with an optional stop and target', group: 'Trading' },
  { name: 'sell', sig: 'sell("Label", stop:, target:)', about: 'Signals a short on perps; on spot, closes the long', group: 'Trading' },
  { name: 'exit', sig: 'exit("Label")', about: 'Closes whatever is open', group: 'Trading' },
  { name: 'protect', sig: 'protect(stop:, target:)', about: 'Moves the open trade’s stop or target', group: 'Trading' },
]
const FN = new Set(FUNCTIONS.map((f) => f.name))
/** Functions that remember earlier bars: skipped on some bars, they would remember wrongly. */
const STATEFUL = new Set(['sma', 'ema', 'rma', 'wma', 'vwap', 'supertrend', 'rsi', 'macd', 'stoch', 'change', 'roc', 'atr', 'stdev', 'highest', 'lowest', 'sum', 'crossover', 'crossunder', 'rising', 'falling', 'barssince', 'valuewhen'])

export const VARIABLES: { name: string; about: string }[] = [
  { name: 'open', about: 'The bar’s first price' },
  { name: 'high', about: 'Its highest' },
  { name: 'low', about: 'Its lowest' },
  { name: 'close', about: 'Its last' },
  { name: 'volume', about: 'What it traded' },
  { name: 'hl2', about: '(high + low) / 2' },
  { name: 'hlc3', about: '(high + low + close) / 3' },
  { name: 'ohlc4', about: 'The four averaged' },
  { name: 'bar_index', about: 'The bar’s number, from 0' },
  { name: 'time', about: 'When it opened, in seconds' },
  { name: 'hour', about: 'The hour it opened, UTC' },
  { name: 'weekday', about: '1 Monday to 7 Sunday, UTC' },
  { name: 'position', about: '1 long, −1 short, 0 none' },
  { name: 'entry_price', about: 'What the open trade paid' },
]
const VARS = new Set(VARIABLES.map((v) => v.name))

/** The nearest known name to a mistyped one. */
function nearest(name: string, known: Iterable<string>): string | null {
  let best: string | null = null
  let score = 3
  for (const k of known) {
    const row = Array.from({ length: k.length + 1 }, (_, j) => j)
    for (let a = 1; a <= name.length; a++) {
      let prev = row[0]
      row[0] = a
      for (let b = 1; b <= k.length; b++) {
        const was = row[b]
        row[b] = Math.min(row[b] + 1, row[b - 1] + 1, prev + (name[a - 1] === k[b - 1] ? 0 : 1))
        prev = was
      }
    }
    if (row[k.length] < score) {
      score = row[k.length]
      best = k
    }
  }
  return best
}

const truthy = (v: Val): boolean => (typeof v === 'number' ? v !== 0 : !!v)
const number = (v: Val): number | null => (typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'boolean' ? Number(v) : null)

interface OpenTrade {
  side: 1 | -1
  entry: number
  bar: number
  stop: number | null
  target: number | null
}

export function run(source: string, bars: Bar[], opts: RunOptions = {}): RunResult {
  const result: RunResult = { ok: true, warnings: [], inputs: [], plots: [], levels: [], marks: [], signals: [], alerts: [], report: null, bars: bars.length }
  try {
    execute(parse(source), bars, opts, result)
  } catch (e) {
    if (!(e instanceof ScriptError)) throw e
    return { ...result, ok: false, error: { message: e.message, line: e.line }, plots: [], levels: [], marks: [], signals: [], alerts: [], report: null }
  }
  return result
}

function execute(program: Stmt[], bars: Bar[], opts: RunOptions, out: RunResult) {
  const fee = opts.fee ?? 0
  const slip = (opts.slippageBps ?? 0) / 10_000
  const fns = new Map<string, Extract<Stmt, { k: 'fn' }>>()
  const vars = new Map<string, Val>()
  const past = new Map<string, Val[]>() // each variable's value at the end of every bar so far
  const state = new Map<string, unknown>()
  const plots = new Map<string, Plot>()
  const inputs = new Map<string, ScriptInput>()
  let work = 0
  let i = 0
  let bar = bars[0]
  let depth = 0
  const last = bars.length - 1

  const fail = (message: string, line: number): never => {
    throw new ScriptError(message, line)
  }
  const spend = (n: number, line: number) => {
    if ((work += n) > MAX_WORK) fail('This script does too much work for this many bars. Shorten its loops or windows.', line)
  }

  // ── the simulated position ──
  let trade: OpenTrade | null = null
  let pending: { side: 1 | -1 | 0; label: string; stop: number | null; target: number | null } | null = null
  const sims: SimTrade[] = []
  const equity: { t: number; v: number }[] = []
  let stake = 1
  let peak = 1
  let drawdown = 0
  let inTrade = 0
  let signals = false
  const net = (t: OpenTrade, exit: number) => {
    // Paid on the way in and on the way out, on what changes hands.
    const gross = t.side > 0 ? exit / t.entry : 2 - exit / t.entry
    return gross * (1 - fee) - fee
  }
  const closeTrade = (raw: number, reason: string, slipped = true) => {
    const t = trade!
    const exit = slipped ? raw * (1 - t.side * slip) : raw
    const m = net(t, exit)
    stake *= Math.max(0, m)
    sims.push({ side: t.side > 0 ? 'long' : 'short', entryT: bars[t.bar].t, entry: t.entry, exitT: bar.t, exit, pct: (m - 1) * 100, bars: i - t.bar, reason })
    trade = null
  }
  const openTrade = (side: 1 | -1, raw: number, stop: number | null, target: number | null) => {
    trade = { side, entry: raw * (1 + side * slip), bar: i, stop, target }
  }
  /** Before the script sees bar i: last bar's signal fills at the open, then stops and targets. */
  const settle = () => {
    if (pending) {
      const p = pending
      pending = null
      if (trade && (p.side === 0 || p.side !== trade.side)) closeTrade(bar.o, p.label || 'Signal')
      if (!trade && p.side !== 0 && (p.side > 0 || opts.shorts)) openTrade(p.side, bar.o, p.stop, p.target)
    }
    if (!trade) return
    const t: OpenTrade = trade
    const long = t.side > 0
    if (t.stop !== null && (long ? bar.l <= t.stop : bar.h >= t.stop)) {
      closeTrade(long ? Math.min(bar.o, t.stop) : Math.max(bar.o, t.stop), 'Stop')
    } else if (t.target !== null && (long ? bar.h >= t.target : bar.l <= t.target)) {
      // A target is a resting order: it fills at its price or better, without slippage.
      closeTrade(long ? Math.max(bar.o, t.target) : Math.min(bar.o, t.target), 'Target', false)
    }
  }

  const price = (b: Bar, name: string, at: number): Val => {
    switch (name) {
      case 'open': return b.o
      case 'high': return b.h
      case 'low': return b.l
      case 'close': return b.c
      case 'volume': return b.v
      case 'hl2': return (b.h + b.l) / 2
      case 'hlc3': return (b.h + b.l + b.c) / 3
      case 'ohlc4': return (b.o + b.h + b.l + b.c) / 4
      case 'bar_index': return at
      case 'time': return b.at ?? b.t
      case 'hour': return new Date((b.at ?? b.t) * 1000).getUTCHours()
      case 'weekday': return new Date((b.at ?? b.t) * 1000).getUTCDay() || 7
      default: return null
    }
  }
  const lookup = (name: string, line: number, scope: Map<string, Val> | null): Val => {
    if (scope?.has(name)) return scope.get(name)!
    if (name === 'position') return trade ? trade.side : 0
    if (name === 'entry_price') return trade ? trade.entry : null
    if (VARS.has(name)) return price(bar, name, i)
    if (vars.has(name)) return vars.get(name)!
    if (past.has(name)) return null
    const guess = nearest(name, [...VARS, ...vars.keys(), ...fns.keys(), ...FN])
    return fail(`“${name}” is not defined${guess ? `. Did you mean “${guess}”?` : '.'}`, line)
  }

  /** What a function remembers, per place it is written (and per caller, inside your own functions). */
  const memory = <T,>(key: string, make: () => T): T => {
    let s = state.get(key) as T | undefined
    if (s === undefined) state.set(key, (s = make()))
    return s
  }
  const keep = (key: string, v: Val): Val[] => {
    const h = memory<Val[]>(key, () => [])
    h.push(v)
    return h
  }

  const evaluate = (e: Expr, scope: Map<string, Val> | null, path: string): Val => {
    spend(1, e.line)
    switch (e.k) {
      case 'num': return e.v
      case 'str': return e.v
      case 'bool': return e.v
      case 'na': return null
      case 'name': return lookup(e.name, e.line, scope)
      case 'un': {
        const a = evaluate(e.a, scope, path)
        if (e.op === 'not') return !truthy(a)
        const n = number(a)
        return n === null ? null : -n
      }
      case 'cond': {
        // Both sides run, so what they remember stays right; one is returned.
        const [c, a, b] = [evaluate(e.c, scope, path), evaluate(e.a, scope, path), evaluate(e.b, scope, path)]
        return truthy(c) ? a : b
      }
      case 'bin': {
        const a = evaluate(e.a, scope, path)
        const b = evaluate(e.b, scope, path)
        if (e.op === 'and') return truthy(a) && truthy(b)
        if (e.op === 'or') return truthy(a) || truthy(b)
        if (e.op === '+' && (typeof a === 'string' || typeof b === 'string')) return `${a ?? 'na'}${b ?? 'na'}`
        if ((e.op === '==' || e.op === '!=') && (typeof a === 'string' || typeof b === 'string')) return (a === b) === (e.op === '==')
        const [x, y] = [number(a), number(b)]
        const arithmetic = '+-*/%'.includes(e.op)
        if (x === null || y === null) return arithmetic ? null : false
        switch (e.op) {
          case '+': return x + y
          case '-': return x - y
          case '*': return x * y
          case '/': return y === 0 ? null : x / y
          case '%': return y === 0 ? null : x % y
          case '<': return x < y
          case '>': return x > y
          case '<=': return x <= y
          case '>=': return x >= y
          case '==': return x === y
          default: return x !== y
        }
      }
      case 'hist': {
        const n = number(evaluate(e.n, scope, path))
        if (n !== null && (n < 0 || !Number.isInteger(n))) fail('The number of bars back must be 0 or a whole number above it.', e.line)
        if (e.a.k === 'name' && !scope?.has(e.a.name)) {
          const name = e.a.name
          if (VARS.has(name) && name !== 'position' && name !== 'entry_price') return n === null || i - n < 0 ? null : price(bars[i - n], name, i - n)
          if (!VARS.has(name)) {
            const now = n === 0 ? lookup(name, e.line, scope) : null
            if (n === 0) return now
            const h = past.get(name)
            // Used before the bar that first sets it: no value yet, unless nothing ever sets it.
            if (!h) return known.has(name) ? null : lookup(name, e.line, scope)
            return n === null ? null : (h[i - n] ?? null)
          }
        }
        const h = keep(`${path}h${e.id}`, evaluate(e.a, scope, path))
        return n === null ? null : (h[h.length - 1 - n] ?? null)
      }
      case 'call': return call(e, scope, path)
    }
  }

  const call = (e: Extract<Expr, { k: 'call' }>, scope: Map<string, Val> | null, path: string): Val => {
    const { fn, line } = e
    const own = fns.get(fn)
    if (own) {
      if (e.args.length !== own.params.length) fail(`${fn} takes ${own.params.length} argument${own.params.length === 1 ? '' : 's'}.`, line)
      if (++depth > 30) fail(`${fn} calls itself without end.`, line)
      const inner = new Map(own.params.map((p, k) => [p, evaluate(e.args[k], scope, path)] as const))
      const v = evaluate(own.e, inner, `${path}${e.id}/`)
      depth--
      return v
    }
    if (!FN.has(fn)) {
      const guess = nearest(fn, [...FN, ...fns.keys()])
      fail(`There is no function “${fn}”${guess ? `. Did you mean “${guess}”?` : '.'}`, line)
    }
    const doc = () => FUNCTIONS.find((f) => f.name === fn)!.sig
    const arg = (k: number): Val => {
      if (!e.args[k]) fail(`${fn} is missing an argument: ${doc()}.`, line)
      return evaluate(e.args[k], scope, path)
    }
    const num = (k: number) => number(arg(k))
    const opt = (name: string, k?: number): Val | undefined => {
      const x = e.named[name] ?? (k !== undefined ? e.args[k] : undefined)
      return x ? evaluate(x, scope, path) : undefined
    }
    const text = (v: Val | undefined, d = '') => (v === undefined || v === null ? d : String(v).slice(0, 60))
    const window = (k: number) => {
      const n = num(k)
      if (n === null || !Number.isInteger(n) || n < 1 || n > 1_000) fail(`${fn} needs a whole number of bars from 1 to 1,000: ${doc()}.`, line)
      return n!
    }
    const key = `${path}c${e.id}`
    const tail = (k: number, n: number): number[] | null => {
      const h = keep(`${key}:${k}`, num(k))
      if (h.length < n) return null
      spend(n / 4, line)
      const w = h.slice(-n)
      return w.some((v) => v === null) ? null : (w as number[])
    }
    /** An average that carries on from its last value, seeded with the mean of the first `n`. */
    const carry = (sub: string, v: number | null, n: number, a: number): number | null => {
      const s = memory(`${key}:${sub}`, () => ({ seed: 0, run: 0, v: null as number | null }))
      if (v === null) return s.v
      if (s.v !== null) return (s.v += a * (v - s.v))
      s.seed += v
      return ++s.run >= n ? (s.v = s.seed / n) : null
    }
    const range = () => {
      const p = bars[i - 1]
      return p ? Math.max(bar.h - bar.l, Math.abs(bar.h - p.c), Math.abs(bar.l - p.c)) : bar.h - bar.l
    }
    /** a and b on this bar and the last. */
    const pair = () => {
      const [a, b] = [num(0), num(1)]
      const [ha, hb] = [keep(`${key}:a`, a), keep(`${key}:b`, b)]
      return [a, b, (ha[ha.length - 2] ?? null) as number | null, (hb[hb.length - 2] ?? null) as number | null] as const
    }

    switch (fn) {
      case 'sma': { const n = window(1); const w = tail(0, n); return w && w.reduce((a, b) => a + b, 0) / n }
      case 'sum': { const n = window(1); const w = tail(0, n); return w && w.reduce((a, b) => a + b, 0) }
      case 'wma': { const n = window(1); const w = tail(0, n); return w && w.reduce((a, b, k) => a + b * (k + 1), 0) / ((n * (n + 1)) / 2) }
      case 'stdev': {
        const n = window(1)
        const w = tail(0, n)
        if (!w) return null
        const m = w.reduce((a, b) => a + b, 0) / n
        return Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n)
      }
      case 'highest': { const w = tail(0, window(1)); return w && Math.max(...w) }
      case 'lowest': { const w = tail(0, window(1)); return w && Math.min(...w) }
      case 'ema': { const n = window(1); return carry('v', num(0), n, 2 / (n + 1)) }
      case 'rma': { const n = window(1); return carry('v', num(0), n, 1 / n) }
      case 'atr': { const n = window(0); return carry('v', range(), n, 1 / n) }
      case 'macd': {
        const [x, f, s] = [num(0), window(1), window(2)]
        const [a, b] = [carry('f', x, f, 2 / (f + 1)), carry('s', x, s, 2 / (s + 1))]
        return a === null || b === null ? null : a - b
      }
      case 'rsi': {
        const [x, n] = [num(0), window(1)]
        const h = keep(`${key}:x`, x)
        const p = (h[h.length - 2] ?? null) as number | null
        const d = x === null || p === null ? null : x - p
        const [u, w] = [carry('u', d === null ? null : Math.max(0, d), n, 1 / n), carry('d', d === null ? null : Math.max(0, -d), n, 1 / n)]
        return u === null || w === null ? null : u + w === 0 ? 50 : (100 * u) / (u + w)
      }
      case 'stoch': {
        const n = window(0)
        if (i + 1 < n) return null
        spend(n / 4, line)
        const w = bars.slice(i + 1 - n, i + 1)
        const [hi, lo] = [Math.max(...w.map((b) => b.h)), Math.min(...w.map((b) => b.l))]
        return hi === lo ? 50 : (100 * (bar.c - lo)) / (hi - lo)
      }
      case 'vwap': {
        const s = memory(key, () => ({ day: -1, pv: 0, v: 0 }))
        const day = Math.floor((bar.at ?? bar.t) / 86_400)
        if (day !== s.day) Object.assign(s, { day, pv: 0, v: 0 })
        s.pv += ((bar.h + bar.l + bar.c) / 3) * bar.v
        s.v += bar.v
        return s.v > 0 ? s.pv / s.v : null
      }
      case 'supertrend': {
        const m = num(0)
        const n = window(1)
        const a = carry('a', range(), n, 1 / n)
        const s = memory(key, () => ({ up: NaN, lo: NaN, d: 1 }))
        if (a === null || m === null) return null
        const mid = (bar.h + bar.l) / 2
        const p = bars[i - 1]?.c ?? bar.c
        s.lo = Number.isNaN(s.lo) || p < s.lo ? mid - m * a : Math.max(s.lo, mid - m * a)
        s.up = Number.isNaN(s.up) || p > s.up ? mid + m * a : Math.min(s.up, mid + m * a)
        if (bar.c > s.up) s.d = 1
        else if (bar.c < s.lo) s.d = -1
        return s.d > 0 ? s.lo : s.up
      }
      case 'change':
      case 'roc': {
        const x = num(0)
        const n = fn === 'change' && !e.args[1] ? 1 : window(1)
        const h = keep(`${key}:x`, x)
        const p = (h[h.length - 1 - n] ?? null) as number | null
        return x === null || p === null ? null : fn === 'change' ? x - p : p === 0 ? null : (100 * (x - p)) / p
      }
      case 'crossover': { const [a, b, pa, pb] = pair(); return a !== null && b !== null && pa !== null && pb !== null && a > b && pa <= pb }
      case 'crossunder': { const [a, b, pa, pb] = pair(); return a !== null && b !== null && pa !== null && pb !== null && a < b && pa >= pb }
      case 'rising':
      case 'falling': {
        const w = tail(0, window(1) + 1)
        return !!w && w.every((v, k) => k === 0 || (fn === 'rising' ? v > w[k - 1] : v < w[k - 1]))
      }
      case 'barssince': {
        const s = memory(key, () => ({ at: -1 }))
        if (truthy(arg(0))) s.at = i
        return s.at < 0 ? null : i - s.at
      }
      case 'valuewhen': {
        const s = memory(key, () => ({ v: null as Val }))
        const [c, v] = [arg(0), arg(1)]
        if (truthy(c)) s.v = v
        return s.v
      }
      case 'na': return arg(0) === null
      case 'nz': return arg(0) ?? (e.args[1] ? arg(1) : 0)
      case 'abs': { const x = num(0); return x === null ? null : Math.abs(x) }
      case 'sqrt': { const x = num(0); return x === null || x < 0 ? null : Math.sqrt(x) }
      case 'log': { const x = num(0); return x === null || x <= 0 ? null : Math.log(x) }
      case 'exp': { const x = num(0); return x === null ? null : number(Math.exp(x)) }
      case 'floor': { const x = num(0); return x === null ? null : Math.floor(x) }
      case 'ceil': { const x = num(0); return x === null ? null : Math.ceil(x) }
      case 'pow': { const [x, y] = [num(0), num(1)]; return x === null || y === null ? null : number(x ** y) }
      case 'round': {
        const x = num(0)
        const m = 10 ** Math.min(12, Math.max(0, e.args[1] ? (num(1) ?? 0) : 0))
        return x === null ? null : Math.round(x * m) / m
      }
      case 'min':
      case 'max': {
        if (!e.args.length) fail(`${fn} needs values: ${doc()}.`, line)
        const xs = e.args.map((_, k) => num(k))
        return xs.some((x) => x === null) ? null : Math[fn](...(xs as number[]))
      }
      case 'input': {
        const name = text(arg(0))
        const d = arg(1)
        if (!name || (typeof d !== 'number' && typeof d !== 'boolean')) return fail('An input needs a name and a number, true or false: input("Length", 14).', line)
        if (i === 0 && !inputs.has(name)) {
          const [min, max] = [number(opt('min') ?? null), number(opt('max') ?? null)]
          const set = opts.inputs?.[name]
          let value = typeof set === typeof d ? set! : d
          if (typeof value === 'number') value = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value))
          inputs.set(name, { name, default: d, value, ...(min !== null ? { min } : {}), ...(max !== null ? { max } : {}) })
        }
        return inputs.get(name)?.value ?? d
      }
      case 'plot': {
        const v = num(0)
        let p = plots.get(key)
        if (!p) {
          if (plots.size >= MAX_PLOTS) fail(`A script draws at most ${MAX_PLOTS} lines.`, line)
          const style = text(opt('style'), 'line')
          const width = number(opt('width') ?? null)
          p = {
            id: key,
            title: text(opt('title', 1), `Plot ${plots.size + 1}`),
            kind: style === 'histogram' ? 'histogram' : 'line',
            pane: text(opt('pane'), 'price'),
            color: colour(text(opt('color'), 'fg')),
            width: (width ? Math.min(3, Math.max(1, Math.round(width))) : 1) as 1 | 2 | 3,
            dash: style === 'dash',
            values: Array(bars.length).fill(null),
            colors: undefined,
          }
          plots.set(key, p)
        }
        p.values[i] = v
        if (e.named.color) (p.colors ??= Array(bars.length).fill(null))[i] = colour(text(opt('color'), 'fg'))
        return v
      }
      case 'hline': {
        const v = num(0)
        if (i === last && v !== null) out.levels.push({ value: v, title: text(opt('title', 1)) || undefined, color: colour(text(opt('color'), 'muted')), pane: text(opt('pane'), 'price') })
        return v
      }
      case 'mark': {
        const on = truthy(arg(0))
        if (on && out.marks.length < MAX_MARKS) out.marks.push({ t: bar.t, text: text(opt('text', 1)), above: truthy(opt('above') ?? false), color: colour(text(opt('color'), 'fg')) })
        return on
      }
      case 'alert': {
        const on = truthy(arg(0))
        const closed = opts.forming ? last - 1 : last
        if (on && i === closed) out.alerts.push({ t: bar.t, text: text(opt('text', 1), 'Alert') })
        return on
      }
      case 'buy':
      case 'sell':
      case 'exit': {
        signals = true
        const side = fn === 'buy' ? 1 : fn === 'sell' ? -1 : 0
        const label = text(e.args[0] ? arg(0) : opt('label'), fn === 'buy' ? 'Buy' : fn === 'sell' ? 'Sell' : 'Exit')
        const [stop, target] = [number(opt('stop') ?? null), number(opt('target') ?? null)]
        if (opts.forming && i === last) return true
        // Already there: a repeated signal is not a new one, though it may move the stop and target.
        const now = pending ? pending.side : trade ? trade.side : 0
        if (now === side || (side === -1 && !opts.shorts && now === 0)) {
          if (trade && side !== 0) {
            if (e.named.stop) trade.stop = stop
            if (e.named.target) trade.target = target
          }
          return false
        }
        pending = { side, label, stop, target }
        out.signals.push({ t: bar.t, bar: i, side: side === 0 || (side < 0 && !opts.shorts) ? 'close' : fn === 'buy' ? 'buy' : 'sell', label, price: bar.c, stop, target, ...(side === 0 || (side < 0 && !opts.shorts) ? { closes: now < 0 ? 'short' : 'long' } : {}) })
        return true
      }
      case 'protect': {
        const [stop, target] = [opt('stop'), opt('target')]
        if (!trade) return false
        if (stop !== undefined) trade.stop = number(stop)
        if (target !== undefined) trade.target = number(target)
        return true
      }
    }
    return null
  }

  const known = new Set<string>()
  const exec = (list: Stmt[]) => {
    for (const s of list) {
      switch (s.k) {
        case 'set': {
          const v = evaluate(s.e, null, '')
          if (VARS.has(s.name)) fail(`“${s.name}” is the market’s: pick another name.`, s.line)
          if (s.op === '=') vars.set(s.name, v)
          else {
            const [a, b] = [number(lookup(s.name, s.line, null)), number(v)]
            vars.set(s.name, a === null || b === null ? null : s.op === '+=' ? a + b : a - b)
          }
          break
        }
        case 'var':
          if (VARS.has(s.name)) fail(`“${s.name}” is the market’s: pick another name.`, s.line)
          if (!state.has(`var:${s.name}`)) {
            state.set(`var:${s.name}`, true)
            vars.set(s.name, evaluate(s.e, null, ''))
          }
          break
        case 'if': exec(truthy(evaluate(s.c, null, '')) ? s.then : s.other); break
        case 'for': {
          const [a, b] = [number(evaluate(s.from, null, '')), number(evaluate(s.to, null, ''))]
          if (a === null || b === null) break
          for (let x = a; a <= b ? x <= b : x >= b; x += a <= b ? 1 : -1) {
            spend(1, s.line)
            vars.set(s.name, x)
            exec(s.body)
          }
          break
        }
        case 'expr': evaluate(s.e, null, ''); break
      }
    }
  }

  // Before the first bar: names, functions, and calls that would remember only some bars.
  const warned = new Set<number>()
  const scan = (list: Stmt[], inside: boolean) => {
    const walk = (e: Expr) => {
      if (e.k === 'call') {
        if (inside && STATEFUL.has(e.fn) && !warned.has(e.line)) {
          warned.add(e.line)
          out.warnings.push(`Line ${e.line}: ${e.fn} runs only when its block does, so it misses bars. Compute it above the block and use the result inside.`)
        }
        e.args.forEach(walk)
        Object.values(e.named).forEach(walk)
      } else if (e.k === 'bin') (walk(e.a), walk(e.b))
      else if (e.k === 'un') walk(e.a)
      else if (e.k === 'cond') (walk(e.c), walk(e.a), walk(e.b))
      else if (e.k === 'hist') (walk(e.a), walk(e.n))
    }
    for (const s of list) {
      if (s.k === 'fn') {
        if (inside) fail('A function is defined outside any block.', s.line)
        if (FN.has(s.name) || fns.has(s.name)) fail(`There is already a function “${s.name}”.`, s.line)
        fns.set(s.name, s)
      } else if (s.k === 'if') (walk(s.c), scan(s.then, true), scan(s.other, true))
      else if (s.k === 'for') (known.add(s.name), walk(s.from), walk(s.to), scan(s.body, true))
      else {
        if (s.k !== 'expr') known.add(s.name)
        walk(s.e)
      }
    }
  }
  scan(program, false)
  const body = program.filter((s) => s.k !== 'fn')

  const finished = opts.forming ? last - 1 : last
  for (i = 0; i < bars.length; i++) {
    bar = bars[i]
    settle()
    exec(body)
    for (const name of known) {
      const h = past.get(name) ?? Array(i).fill(null)
      h.push(vars.get(name) ?? null)
      past.set(name, h)
    }
    if (i > finished) continue
    const worth = trade ? stake * Math.max(0, net(trade, bar.c)) : stake
    if (trade) inTrade++
    peak = Math.max(peak, worth)
    drawdown = Math.max(drawdown, 1 - worth / peak)
    equity.push({ t: bar.t, v: (worth - 1) * 100 })
  }

  out.inputs = [...inputs.values()]
  out.plots = [...plots.values()]
  if (!signals || !bars.length) return
  const closed = [...sims]
  const open = trade as OpenTrade | null
  const end = bars[last]
  const list: SimTrade[] = open
    ? [...closed, { side: open.side > 0 ? 'long' : 'short', entryT: bars[open.bar].t, entry: open.entry, exitT: end.t, exit: end.c, pct: (net(open, end.c) - 1) * 100, bars: last - open.bar, reason: 'Still open', open: true }]
    : closed
  const wins = closed.filter((t) => t.pct > 0)
  const lost = closed.filter((t) => t.pct <= 0).reduce((s, t) => s - t.pct, 0)
  out.report = {
    net: equity.length ? equity[equity.length - 1].v : 0,
    hold: bars[0].o > 0 ? (bars[Math.max(0, finished)].c / bars[0].o - 1) * 100 : 0,
    trades: closed.length,
    wins: wins.length,
    profitFactor: lost > 0 ? wins.reduce((s, t) => s + t.pct, 0) / lost : null,
    maxDrawdown: drawdown * 100,
    avg: closed.length ? closed.reduce((s, t) => s + t.pct, 0) / closed.length : 0,
    exposure: finished >= 0 ? (100 * inTrade) / (finished + 1) : 0,
    equity,
    list,
  }
}

const NAMED: Record<string, string> = { white: 'fg', black: 'fg', ink: 'fg', fg: 'fg', green: 'bid', bid: 'bid', red: 'ask', ask: 'ask', orange: 'warn', yellow: 'warn', warn: 'warn', gray: 'muted', grey: 'muted', muted: 'muted' }
/** A colour a script may use: one of the site's, by meaning or by name, or a hex code. */
const colour = (c: string) => NAMED[c.toLowerCase()] ?? (/^#[0-9a-f]{6}$/i.test(c) ? c : 'fg')

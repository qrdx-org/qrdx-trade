/**
 * What every built-in of QRDX Script is made of. A built-in is one entry: its name, the pattern its
 * arguments follow, a line on what it does, and the code. The runner, the reference in the editor, the
 * completion, the highlighter and the docs' checks all read that entry, so adding a function is adding
 * one object to a file in lib/script/fn (docs/ARCHITECTURE.md, "Adding a function to QRDX Script").
 */
import { ScriptError, type Expr, type Param, type Stmt } from './lang'
import type { Band, Bar, PaneLevel, Plot, Shade, Shape } from '../chart/indicators'

export type List = Val[]
/** A function held as a value: `ma = ema`, `map(lengths, average)`. */
export interface FnRef {
  name: string
  own: Decl | null
}
export type Val = number | boolean | string | null | List | FnRef

export const GROUPS = ['Averages', 'Trend', 'Momentum', 'Range', 'Volume', 'Statistics', 'Events', 'Patterns', 'Time', 'Data', 'Maths', 'Text', 'Lists', 'Drawing', 'Trading'] as const
export type Group = (typeof GROUPS)[number]

/** One built-in function. */
export interface FnDef {
  name: string
  /** How it is called. Options end in `:`; those with `=` can be left out. The runner checks calls against it. */
  sig: string
  about: string
  group: Group
  /** Remembers earlier bars: skipped on some, it would remember wrongly. */
  keeps?: boolean
  run: (c: Call) => Val
}

/** A function written in a script. */
export interface Decl {
  name: string
  params: Param[]
  body: Stmt[]
  mod: Module
  /** Names it sets, its arguments among them. */
  names: Set<string>
  /** Names it looks back through with `[n]`. */
  past: Set<string>
  /** Names it keeps from call to call. */
  vars: Set<string>
  keeps: boolean | null
  line: number
}

/** The script, or a library it uses: its functions and the names it sets. */
export interface Module {
  /** Null for the script itself. */
  name: string | null
  body: Stmt[]
  fns: Map<string, Decl>
  /** Functions of libraries used without `as`. */
  taken: Map<string, Decl>
  /** Libraries used `as` something. */
  libraries: Map<string, Module>
  names: Set<string>
  past: Set<string>
  scope: Scope
}

/** What one place in a script remembers: a call, a loop's turn, or the script itself. */
export class Memory {
  readonly slots: (Record<string, unknown> | undefined)[] = []
  private readonly kids: (Map<unknown, Memory> | undefined)[] = []
  vars: Map<string, Val> | null = null
  past: Map<string, Val[]> | null = null
  slot(id: number): Record<string, unknown> {
    return (this.slots[id] ??= {})
  }
  /** The memory of a call written at `id`; `key` tells apart what the same place may call. */
  kid(id: number, key: unknown): Memory {
    const all = (this.kids[id] ??= new Map())
    let m = all.get(key)
    if (!m) all.set(key, (m = new Memory()))
    return m
  }
}

export interface Scope {
  vars: Map<string, Val>
  /** Where names are kept from bar to bar, or call to call. */
  home: Memory
  /** Where calls keep what they need: a turn of a loop has its own. */
  memory: Memory
  mod: Module
  decl: Decl | null
  /** Inside `higher` or `market`: names are looked back through as they were on those bars. */
  sampled: boolean
}

/** The bars being read: the chart's, or inside `higher` and `market`, others. */
export interface Context {
  bars: Bar[]
  i: number
  bar: Bar
  /** Seconds a bar lasts; 0 for bars of so many trades. */
  step: number
  /** The market they are of; '' for the chart's own. */
  market: string
}

/** Candles the page fetched for a script (lib/script/feeds.ts), and when, in seconds. */
export interface Feed {
  bars: Bar[]
  asOf: number
}
/** Candles a script asked for: a market ('' for the chart's own) and how many seconds a bar lasts. */
export interface Need {
  market: string
  seconds: number
}
export const feedKey = (n: Need) => `${n.market}|${n.seconds}`

export interface ScriptInput {
  name: string
  value: number | boolean | string
  default: number | boolean | string
  min?: number
  max?: number
  step?: number
  /** The texts it may be. */
  options?: string[]
  group?: string
  about?: string
}

export interface Signal {
  t: number
  bar: number
  side: 'buy' | 'sell' | 'close'
  label: string
  /** The close it was made on, or the price its order waits at. */
  price: number
  stop: number | null
  target: number | null
  /** What a `close` closes: a long is sold, a short is bought back. */
  closes?: 'long' | 'short'
  /** An order that waits for its price; a market order without. */
  waits?: 'limit' | 'trigger'
  /** Percent: of the balance for an entry, of the position for a close. */
  size?: number
}

export interface Mark {
  t: number
  text: string
  above: boolean
  color: string
  shape: 'dot' | 'up' | 'down' | 'square'
}

export interface Stat {
  name: string
  value: string
  color: string
}
export interface Print {
  t: number
  bar: number
  line: number
  text: string
}

export interface RunOptions {
  /** Values set by the user, by input name. */
  inputs?: Record<string, number | boolean | string>
  /** Taker fee per fill as a fraction (0.0005), and slippage in basis points. */
  fee?: number
  slippageBps?: number
  /** Whether `sell` may open a short (perps) or only closes a long (spot). */
  shorts?: boolean
  /** The last bar is still forming. */
  forming?: boolean
  /** The text of libraries the script may use, by name in lower case, before the built-in ones. */
  libraries?: Record<string, string>
  /** Candles fetched for it, by feedKey. */
  feeds?: Record<string, Feed>
}

export interface Drawn {
  plots: Plot[]
  levels: PaneLevel[]
  marks: Mark[]
  bands: Band[]
  shades: Shade[]
  shapes: Shape[]
  /** A colour for each candle it paints. */
  paint: (string | null)[] | null
  stats: Stat[]
  prints: Print[]
}

/** The run, as a built-in sees it (lib/script/run.ts). */
export interface Machine {
  readonly opts: RunOptions
  readonly bars: Bar[]
  /** The chart's bar being worked on, and the last one. */
  readonly i: number
  readonly last: number
  /** The last bar that has closed. */
  readonly closed: number
  readonly cx: Context
  readonly out: Drawn & { inputs: ScriptInput[]; alerts: { t: number; text: string }[]; signals: Signal[] }
  readonly account: import('./sim').Account
  evaluate: (e: Expr, s: Scope) => Val
  spend: (n: number, line: number) => void
  warn: (line: number, text: string) => void
  /** Runs `f` with other bars in view. */
  within: <T>(cx: Context, f: () => T) => T
  /** Bars of `seconds` of a market, oldest first; closed ones only when longer than the chart's. */
  series: (market: string, seconds: number) => Bar[]
  invoke: (f: FnRef, args: Val[], s: Scope, id: number, key: unknown, line: number) => Val
  readonly plotKeys: Map<unknown, Plot>
  /** A number not given before in this run. */
  serial: () => number
}

/** Whether an object has a key of its own: script texts are used as keys, and “constructor” is one. */
export const owns = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

export const truthy = (v: Val): boolean => (typeof v === 'number' ? v !== 0 : Array.isArray(v) ? v.length > 0 : !!v)
export const number = (v: Val | undefined): number | null => (typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'boolean' ? Number(v) : null)
export const isFn = (v: Val | undefined): v is FnRef => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A number as a person would write it. */
export const plain = (n: number): string => (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(Math.abs(n) >= 1000 ? 8 : 6))))
export function text(v: Val | undefined): string {
  if (v === null || v === undefined) return 'na'
  if (typeof v === 'number') return Number.isFinite(v) ? plain(v) : 'na'
  if (Array.isArray(v)) return `[${v.slice(0, 50).map((x) => text(x)).join(', ')}${v.length > 50 ? ', …' : ''}]`
  if (isFn(v)) return v.name
  return String(v)
}

const NAMED: Record<string, string> = {
  white: 'fg', black: 'fg', ink: 'fg', fg: 'fg',
  green: 'bid', bid: 'bid', red: 'ask', ask: 'ask',
  orange: 'warn', yellow: 'warn', warn: 'warn',
  gray: 'muted', grey: 'muted', muted: 'muted',
  blue: '#3b82f6', purple: '#8b5cf6', teal: '#14b8a6', pink: '#ec4899',
}
export const COLOURS = Object.keys(NAMED)
/** A colour a script may use: one of the site's by meaning or by name, a hex code, or a blend of two. */
export const colour = (c: string): string => (owns(NAMED, c.toLowerCase()) ? NAMED[c.toLowerCase()] : /^#[0-9a-f]{6}$/i.test(c) || /^mix:[^:]+:[^:]+:[\d.]+$/.test(c) ? c : 'fg')

export const MAX_TEXT = 1_000
export const MAX_LIST = 10_000
const LABEL = 60

type CallExpr = Extract<Expr, { k: 'call' }>

/** One call of a built-in: its arguments, and what this place in the script remembers. */
export class Call {
  /** `given`: values instead of expressions, when a function is called by another (map, filter…). */
  constructor(
    readonly m: Machine,
    readonly def: FnDef,
    readonly s: Scope,
    readonly id: number,
    readonly line: number,
    readonly e: CallExpr | null,
    readonly given: Val[] | null
  ) {}
  run(): Val {
    return this.def.run(this)
  }
  get cx() {
    return this.m.cx
  }
  get bar() {
    return this.m.cx.bar
  }
  get count() {
    return this.given ? this.given.length : this.e!.args.length
  }
  fail(why: string): never {
    throw new ScriptError(why, this.line)
  }
  /** The value of argument `k`, which must be there. */
  arg(k: number): Val {
    if (k >= this.count) this.fail(`${this.def.name} is missing an argument: ${this.def.sig}.`)
    return this.given ? this.given[k] : this.m.evaluate(this.e!.args[k], this.s)
  }
  num(k: number, or?: number): number | null {
    return or !== undefined && k >= this.count ? or : number(this.arg(k))
  }
  /** An option by name, or by place when it may be given either way; undefined when it is not there. */
  opt(name: string, k?: number): Val | undefined {
    const x = this.e?.named.get(name)
    if (x) return this.m.evaluate(x, this.s)
    return k !== undefined && k < this.count ? this.arg(k) : undefined
  }
  has(name: string): boolean {
    return !!this.e?.named.has(name)
  }
  optNum(name: string): number | null {
    return number(this.opt(name) ?? null)
  }
  label(v: Val | undefined, or = ''): string {
    return v === undefined || v === null ? or : text(v).slice(0, LABEL)
  }
  colour(or: string): string {
    return colour(this.label(this.opt('color'), or))
  }
  opacity(or: number): number {
    const v = this.optNum('opacity')
    return v === null ? or : Math.min(1, Math.max(0, v))
  }
  words(k: number): string {
    const v = this.arg(k)
    return typeof v === 'string' ? v : this.fail(`${this.def.name} needs a text in quotes: ${this.def.sig}.`)
  }
  /** A length in bars. */
  span(k: number, or?: number): number {
    const n = this.num(k, or)
    if (n === null || !Number.isInteger(n) || n < 1 || n > 1_000) this.fail(`${this.def.name} needs a whole number of bars from 1 to 1,000: ${this.def.sig}.`)
    return n!
  }
  list(k: number): List {
    const v = this.arg(k)
    return Array.isArray(v) ? v : this.fail(`${this.def.name} needs a list: ${this.def.sig}.`)
  }
  fn(k: number): FnRef {
    const v = this.arg(k)
    return isFn(v) ? v : this.fail(`${this.def.name} needs a function’s name, without brackets: ${this.def.sig}.`)
  }
  /** Something kept from bar to bar, made on the first. */
  keep<T>(name: string, make: () => T): T {
    const slot = this.s.memory.slot(this.id)
    return (slot[name] ??= make()) as T
  }
  /** Every value `v` has had here, this one last. */
  trail(name: string, v: number | null): (number | null)[] {
    const h = this.keep<(number | null)[]>(name, () => [])
    h.push(v)
    return h
  }
  /** What `v` was `n` bars ago. */
  ago(name: string, v: number | null, n = 1): number | null {
    const h = this.trail(name, v)
    return h[h.length - 1 - n] ?? null
  }
  /** The last `n` values, oldest first; null until there are that many without a gap. */
  tail(name: string, v: number | null, n: number): number[] | null {
    const h = this.trail(name, v)
    if (h.length < n) return null
    this.m.spend(n / 4, this.line)
    const w = h.slice(-n)
    return w.includes(null) ? null : (w as number[])
  }
  /** An average that carries on from its last value, seeded with the mean of the first `n`. */
  carry(name: string, v: number | null, n: number, a: number): number | null {
    const s = this.keep(name, () => ({ seed: 0, run: 0, v: null as number | null }))
    if (v === null) return s.v
    if (s.v !== null) return (s.v += a * (v - s.v))
    s.seed += v
    return ++s.run >= n ? (s.v = s.seed / n) : null
  }
  ema(name: string, v: number | null, n: number) {
    return this.carry(name, v, n, 2 / (n + 1))
  }
  rma(name: string, v: number | null, n: number) {
    return this.carry(name, v, n, 1 / n)
  }
  /** The bar `n` before this one. */
  back(n = 1): Bar | undefined {
    return this.cx.bars[this.cx.i - n]
  }
  /** The last `n` bars, or null while there are fewer. */
  recent(n: number): Bar[] | null {
    if (this.cx.i + 1 < n) return null
    this.m.spend(n / 4, this.line)
    return this.cx.bars.slice(this.cx.i + 1 - n, this.cx.i + 1)
  }
  range(): number {
    const [b, p] = [this.bar, this.back()]
    return p ? Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c)) : b.h - b.l
  }
}

// ── sums over a window ──
export const total = (w: number[]) => w.reduce((a, b) => a + b, 0)
export const mean = (w: number[]) => total(w) / w.length
export const weighted = (w: number[]) => w.reduce((a, b, k) => a + b * (k + 1), 0) / ((w.length * (w.length + 1)) / 2)
export const variance = (w: number[]) => {
  const m = mean(w)
  return w.reduce((a, b) => a + (b - m) ** 2, 0) / w.length
}
export const most = (w: number[]) => w.reduce((a, b) => (b > a ? b : a), -Infinity)
export const least = (w: number[]) => w.reduce((a, b) => (b < a ? b : a), Infinity)
/** The value `p` percent of the way up a sorted window, between its neighbours when it falls between. */
export function percentile(w: number[], p: number): number {
  const s = [...w].sort((a, b) => a - b)
  const at = (Math.min(100, Math.max(0, p)) / 100) * (s.length - 1)
  const lo = Math.floor(at)
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (at - lo)
}
/** The straight line that fits a window best: its height at the newest value, and its slope a bar. */
export function fitted(w: number[]): { end: number; slope: number } {
  const n = w.length
  if (n === 1) return { end: w[0], slope: 0 }
  const [mx, my] = [(n - 1) / 2, mean(w)]
  let [sxy, sxx] = [0, 0]
  for (let k = 0; k < n; k++) {
    sxy += (k - mx) * (w[k] - my)
    sxx += (k - mx) ** 2
  }
  const slope = sxy / sxx
  return { end: my + slope * (n - 1 - mx), slope }
}

/** Entries with `keeps` for a whole file of functions that remember. */
export const define = (group: Group, keeps: boolean, defs: Omit<FnDef, 'group'>[]): FnDef[] => defs.map((d) => ({ keeps, ...d, group }))
export type { Expr, PaneLevel }

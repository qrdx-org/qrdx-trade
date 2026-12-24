/**
 * Runs a QRDX Script (lib/script/lang.ts) over a chart's candles, bar by bar, and tests the trades it
 * signals (lib/script/sim.ts). The functions it can call are in lib/script/fn.
 *
 * Before the first bar every name and call is settled: what it is, whether it exists, and whether it
 * would miss bars where it is written. Then the lines run once for each bar, oldest first. The bar still
 * forming draws but never signals: its signal could vanish before the close.
 *
 * Nothing here can place an order. A signal is a record the page shows, and may offer to copy into the
 * order form for the trader to check, send and sign.
 */
import type { Bar, Plot } from '../chart/indicators'
import {
  Call, feedKey, GROUPS, isFn, MAX_TEXT, Memory, number, owns, text, truthy,
  type Context, type Decl, type Drawn, type FnRef, type Machine, type Module, type Need, type RunOptions, type Scope, type ScriptInput, type Signal, type Val,
} from './core'
import { group } from './feeds'
import { BUILT_IN, FUNCTIONS, shapeOf } from './fn/index'
import { parse, ScriptError, type Expr, type Stmt } from './lang'
import { LIBRARIES } from './library'
import { Account, type Report } from './sim'

export { FUNCTIONS, GROUPS }
export type { FnDef, Group, Mark, Need, Feed, Print, RunOptions, ScriptInput, Signal, Stat } from './core'
export type { Report, SimTrade } from './sim'

export interface RunResult extends Drawn {
  ok: boolean
  /** `library`: the library the line is in, when it is not the script itself. */
  error?: { message: string; line: number; library?: string }
  warnings: string[]
  inputs: ScriptInput[]
  signals: Signal[]
  /** Alerts on the last closed bar. */
  alerts: { t: number; text: string }[]
  /** Null when the script never signals. */
  report: Report | null
  /** Candles it asked for beyond the chart's. Those missing from `feeds` were left out, not guessed. */
  needs: Need[]
  bars: number
}

/** Work a run may do: expression evaluations and window steps. Around a second of it. */
const MAX_WORK = 12_000_000
const MAX_DEPTH = 60
const MAX_LIBRARIES = 12
const MAX_NEEDS = 8

export interface Variable {
  name: string
  about: string
}
/** The bar's own names. A script cannot use these for something else. */
const FIXED: Variable[] = [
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
/** Names added since. A script that sets one keeps its own, so old scripts go on working. */
const SOFT: Variable[] = [
  { name: 'minute', about: 'The minute it opened' },
  { name: 'day', about: 'The day of the month, UTC' },
  { name: 'month', about: 'The month, 1 to 12' },
  { name: 'year', about: 'The year' },
  { name: 'interval', about: 'Seconds a bar lasts; 0 on tick bars' },
  { name: 'last_bar', about: 'True on the newest bar' },
  { name: 'position_size', about: 'The open trade, in percent of the balance' },
  { name: 'open_profit', about: 'What it is up or down, percent of its entry' },
  { name: 'bars_held', about: 'Bars since it opened' },
  { name: 'balance', about: 'What the tested balance is worth; it starts at 100' },
  { name: 'trade_count', about: 'Finished trades so far' },
  { name: 'win_count', about: 'Those that ended above zero' },
  { name: 'last_result', about: 'What the last finished trade made, percent' },
  { name: 'can_short', about: 'True where a sell can open a short: perps' },
  { name: 'pi', about: '3.14159…' },
]
export const VARIABLES: Variable[] = [...FIXED, ...SOFT]
const FIXED_NAMES = new Set(FIXED.map((v) => v.name))
const BAR_NAMES = new Set(VARIABLES.map((v) => v.name))
/** Those that can be read off any earlier bar, without having been there. */
const OF_THE_BAR = new Set(['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'bar_index', 'time', 'hour', 'minute', 'day', 'month', 'year', 'weekday', 'interval', 'pi'])

/** The nearest known name to a mistyped one. */
export function nearest(name: string, known: Iterable<string>): string | null {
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
const meant = (name: string, known: Iterable<string>) => {
  const g = nearest(name, known)
  return g ? `. Did you mean “${g}”?` : '.'
}

type CallExpr = Extract<Expr, { k: 'call' }>
/** What a pattern says a value is when it is left out, as an expression. */
const literal = (v: number | boolean | string | undefined, line: number): Expr | null =>
  v === undefined ? null : typeof v === 'number' ? { k: 'num', v, line } : typeof v === 'string' ? { k: 'str', v, line } : { k: 'bool', v, line }
type Loop = Extract<Stmt, { k: 'for' | 'each' | 'while' }>
/** Groups whose functions only work with what they are given, so nothing is kept for them. */
const PLAIN = new Set(['Maths', 'Text', 'Patterns', 'Time', 'Trading'])
/** How a block ended: carry on, leave the loop, take its next turn, or give a value back. */
const enum Next { On, Break, Turn, Return }

const empty = (bars: number): RunResult => ({ ok: true, warnings: [], inputs: [], plots: [], levels: [], marks: [], bands: [], shades: [], shapes: [], paint: null, stats: [], prints: [], signals: [], alerts: [], report: null, needs: [], bars })

export function run(source: string, bars: Bar[], opts: RunOptions = {}): RunResult {
  const out = empty(bars.length)
  let runner: Runner | null = null
  try {
    runner = new Runner(bars, opts, out)
    runner.run(source)
    return out
  } catch (e) {
    const known = e instanceof ScriptError
    // The stack ran out, or something no message foresaw: the script stops, the page does not.
    const message = known ? e.message : e instanceof RangeError ? 'This is nested too deeply to work out. Give the inner parts names.' : `This line could not be worked out (${(e as Error).message}).`
    const library = known ? e.library : undefined
    return { ...empty(bars.length), ok: false, needs: out.needs, prints: out.prints, error: { message, line: known ? e.line : (runner?.line ?? 1), ...(library ? { library } : {}) } }
  }
}

class Runner implements Machine {
  readonly account: Account
  readonly plotKeys = new Map<unknown, Plot>()
  readonly last: number
  readonly closed: number
  cx: Context
  i = 0
  line = 1
  private work = 0
  private depth = 0
  private ids = 0
  private given: Val = null
  private readonly main: Context
  private readonly libraries = new Map<string, Module>()
  private readonly order: Module[] = []
  private readonly kept = new Map<string, Bar[]>()
  private readonly said = new Set<string>()
  /** Loops whose lines remember something. */
  private readonly minds = new Map<Loop, boolean>()

  constructor(
    readonly bars: Bar[],
    readonly opts: RunOptions,
    readonly out: RunResult
  ) {
    this.last = bars.length - 1
    this.closed = opts.forming ? this.last - 1 : this.last
    this.main = { bars, i: 0, bar: bars[0], step: spacing(bars), market: '' }
    this.cx = this.main
    this.account = new Account(bars, opts.fee ?? 0, (opts.slippageBps ?? 0) / 10_000, !!opts.shorts)
  }

  run(source: string) {
    const script = this.load(null, source, [])
    this.settleNames(script)
    const body = script.body.filter((s) => s.k !== 'fn' && s.k !== 'use')
    for (this.i = 0; this.i < this.bars.length; this.i++) {
      this.main.i = this.i
      this.main.bar = this.bars[this.i]
      this.account.settle(this.i)
      for (const m of this.order) if (m !== script) this.inside(m, () => this.exec(m.body, m.scope))
      this.exec(body, script.scope)
      for (const m of this.order) remember(m.scope, m.past)
      this.account.close(this.i, this.i <= this.closed)
    }
    if (this.account.used && this.bars.length) this.out.report = this.account.report(this.main.step)
  }

  // ── what the built-ins may ask ──

  spend(n: number, line: number) {
    if ((this.work += n) > MAX_WORK) throw new ScriptError('This script does too much work for this many bars. Shorten its loops or windows.', line)
  }
  warn(line: number, words: string) {
    const w = `Line ${line}: ${words}`
    if (this.said.has(w) || this.said.size >= 20) return
    this.said.add(w)
    this.out.warnings.push(w)
  }
  serial() {
    return ++this.ids
  }
  within<T>(cx: Context, f: () => T): T {
    const was = this.cx
    this.cx = cx
    try {
      return f()
    } finally {
      this.cx = was
    }
  }

  series(market: string, seconds: number): Bar[] {
    const key = feedKey({ market, seconds })
    const had = this.kept.get(key)
    if (had) return had
    if (this.out.needs.length >= MAX_NEEDS) throw new ScriptError(`A script reads at most ${MAX_NEEDS} other intervals and markets.`, this.line)
    this.out.needs.push({ market, seconds })
    const feed = this.opts.feeds && owns(this.opts.feeds, key) ? this.opts.feeds[key] : null
    const { step } = this.main
    let bars: Bar[]
    if (seconds === step) {
      // The same length: the bar still forming there counts only for the one still forming here.
      const now = this.bars[this.last]?.t
      bars = (feed?.bars ?? []).filter((b) => b.t + seconds <= feed!.asOf || (this.opts.forming && b.t === now))
    } else {
      const over = (feed?.bars ?? []).filter((b) => b.t + seconds <= feed!.asOf)
      const from = over.length ? over[over.length - 1].t : -Infinity
      // What the chart holds itself goes on where the fetched bars end.
      bars = market === '' ? [...over, ...group(this.bars, seconds, step).filter((b) => b.t > from)] : over
    }
    this.kept.set(key, bars)
    return bars
  }

  invoke(f: FnRef, args: Val[], s: Scope, id: number, key: unknown, line: number): Val {
    this.spend(1, line)
    const memory = s.memory.kid(id, key)
    if (f.own) return this.callOwn(f.own, args, null, memory, s, line)
    return new Call(this, BUILT_IN.get(f.name)!, { ...s, memory }, 0, line, null, args).run()
  }

  // ── loading, and settling what every name is ──

  private load(name: string | null, source: string, from: string[]): Module {
    let body: Stmt[]
    try {
      body = parse(source)
    } catch (e) {
      if (name && e instanceof ScriptError) e.library = name
      throw e
    }
    const m: Module = { name, body, fns: new Map(), taken: new Map(), libraries: new Map(), names: new Set(), past: new Set(), scope: null as unknown as Scope }
    const home = new Memory()
    m.scope = { vars: new Map(), home, memory: home, mod: m, decl: null, sampled: false }
    this.within(this.main, () =>
      this.inside(m, () => {
        for (const s of body) {
          if (s.k !== 'use') continue
          const lib = this.library(s.library, s.line, from)
          if (s.as) {
            if (m.libraries.has(s.as)) throw new ScriptError(`Two libraries are called “${s.as}” here.`, s.line)
            m.libraries.set(s.as, lib)
          } else
            for (const [k, d] of lib.fns) {
              const had = m.taken.get(k)
              if (had && had !== d) throw new ScriptError(`Both “${had.mod.name}” and “${lib.name}” have a function “${k}”. Give one a short name: use "${lib.name}" as x, then x.${k}(…).`, s.line)
              m.taken.set(k, d)
            }
        }
        for (const s of body)
          if (s.k === 'fn') {
            if (m.fns.has(s.name)) throw new ScriptError(`There is already a function “${s.name}”.`, s.line)
            const names = new Set(s.params.map((p) => p.name))
            const d: Decl = { name: s.name, params: s.params, body: s.body, mod: m, names, past: new Set(), vars: new Set(), keeps: null, line: s.line }
            collect(s.body, names, d.vars)
            m.fns.set(s.name, d)
          }
        collect(body, m.names, null)
      })
    )
    this.order.push(m)
    return m
  }

  private library(name: string, line: number, from: string[]): Module {
    const key = name.toLowerCase()
    if (!name) throw new ScriptError('“use” needs a library’s name: use "filters".', line)
    if (from.includes(key)) throw new ScriptError(`“${name}” uses itself, by way of ${from.length > 1 ? `“${from[from.length - 1]}”` : 'its own lines'}.`, line)
    const had = this.libraries.get(key)
    if (had) return had
    const own = this.opts.libraries && owns(this.opts.libraries, key) ? this.opts.libraries[key] : undefined
    const source = own ?? LIBRARIES.find((l) => l.name === key)?.source
    if (source === undefined) throw new ScriptError(`There is no library “${name}”${meant(key, [...LIBRARIES.map((l) => l.name), ...Object.keys(this.opts.libraries ?? {})])}`, line)
    if (this.libraries.size >= MAX_LIBRARIES) throw new ScriptError(`A script uses at most ${MAX_LIBRARIES} libraries.`, line)
    const m = this.load(name, source, [...from, key])
    this.settleNames(m)
    // Only its functions and the names it sets: what it draws or signals is its own affair.
    m.body = m.body.filter((s) => s.k === 'set' || s.k === 'var' || s.k === 'unpack')
    this.libraries.set(key, m)
    return m
  }

  /** Runs `f`; an error in it is in library `m`. */
  private inside<T>(m: Module, f: () => T): T {
    try {
      return f()
    } catch (e) {
      if (m.name && e instanceof ScriptError && !e.library) e.library = m.name
      throw e
    }
  }

  private find(m: Module, name: string): Decl | null {
    const dot = name.indexOf('.')
    if (dot > 0) return m.libraries.get(name.slice(0, dot))?.fns.get(name.slice(dot + 1)) ?? null
    return m.fns.get(name) ?? m.taken.get(name) ?? null
  }

  /** Whether a function remembers earlier bars, itself or through one it calls. */
  private keeps(d: Decl, from: Decl[] = []): boolean {
    if (d.keeps !== null) return d.keeps
    if (from.includes(d)) return false
    let yes = d.vars.size > 0
    const look = (e: Expr) => {
      if (e.k === 'hist' && (e.a.k !== 'name' || d.names.has(e.a.name))) yes = true
      if (e.k !== 'call') return
      const own = this.find(d.mod, e.fn)
      if (own ? this.keeps(own, [...from, d]) : BUILT_IN.get(e.fn)?.keeps) yes = true
    }
    walk(d.body, look)
    if (!from.length) d.keeps = yes
    return yes
  }

  /** Whether working `e` out on some bars only would leave what it remembers wrong. */
  private recalls(e: Expr, m: Module, d: Decl | null): boolean {
    let yes = false
    visit(e, (x) => {
      if (x.k === 'hist' && x.a.k !== 'name') yes = true
      if (x.k !== 'call') return
      const own = this.find(m, x.fn)
      const what = x.fn.split('.')[0]
      // A name that holds a function, or `x.f()`: what it calls is not known here.
      if (own ? this.keeps(own) : d?.names.has(what) || m.names.has(what) || BAR_NAMES.has(what) || BUILT_IN.get(x.fn)?.keeps || x.fn === 'input') yes = true
    })
    return yes
  }

  private settleNames(m: Module) {
    this.inside(m, () => {
      this.settle(m, m.body, null, false)
      for (const d of m.fns.values()) {
        for (const p of d.params) if (p.or) this.settleExpr(m, p.or, d, false)
        this.settle(m, d.body, d, false)
      }
    })
  }

  private settle(m: Module, list: Stmt[], d: Decl | null, inside: boolean) {
    const expr = (e: Expr) => this.settleExpr(m, e, d, inside)
    const own = (name: string, line: number) => {
      if (FIXED_NAMES.has(name)) throw new ScriptError(`“${name}” is the market’s: pick another name.`, line)
      if (m.libraries.has(name)) throw new ScriptError(`“${name}” is what this script calls a library: pick another name.`, line)
    }
    for (const s of list) {
      this.line = s.line
      switch (s.k) {
        case 'fn':
          if (inside) throw new ScriptError('A function is defined outside any block.', s.line)
          for (const p of s.params) own(p.name, s.line)
          break
        case 'use':
          if (inside || d) throw new ScriptError('“use” goes at the top of a script, outside any block.', s.line)
          break
        case 'set':
        case 'var':
          own(s.name, s.line)
          expr(s.e)
          break
        case 'unpack':
          for (const n of s.names) own(n, s.line)
          expr(s.e)
          break
        case 'put': (expr(s.list), expr(s.at), expr(s.e)); break
        case 'if': (expr(s.c), this.settle(m, s.then, d, true), this.settle(m, s.other, d, true)); break
        case 'for':
          own(s.name, s.line)
          expr(s.from)
          expr(s.to)
          if (s.by) expr(s.by)
          this.settle(m, s.body, d, inside)
          break
        case 'each': (own(s.name, s.line), expr(s.list), this.settle(m, s.body, d, inside)); break
        case 'while': (expr(s.c), this.settle(m, s.body, d, true)); break
        case 'return': if (s.e) expr(s.e); break
        case 'expr': expr(s.e); break
      }
    }
  }

  private settleExpr(m: Module, e: Expr, d: Decl | null, inside: boolean): void {
    const go = (x: Expr): void => this.settleExpr(m, x, d, inside)
    switch (e.k) {
      case 'name': {
        const { name } = e
        const dot = name.indexOf('.')
        if (dot > 0) {
          const lib = m.libraries.get(name.slice(0, dot))
          const part = name.slice(dot + 1)
          if (lib && !lib.names.has(part) && !lib.fns.has(part)) throw new ScriptError(`“${lib.name}” has no “${part}”${meant(part, [...lib.names, ...lib.fns.keys()])}`, e.line)
          if (!lib) throw new ScriptError(`“${name}” is not defined.`, e.line)
          e.sort = lib.names.has(part) ? 'lib' : 'fn'
          return
        }
        e.sort = d?.names.has(name) ? 'local' : m.names.has(name) ? 'global' : BAR_NAMES.has(name) ? 'bar' : this.find(m, name) || BUILT_IN.has(name) ? 'fn' : undefined
        if (!e.sort) throw new ScriptError(`“${name}” is not defined${meant(name, [...BAR_NAMES, ...(d?.names ?? []), ...m.names, ...m.fns.keys(), ...m.taken.keys(), ...BUILT_IN.keys()])}`, e.line)
        return
      }
      case 'list': return e.items.forEach(go)
      case 'un': return go(e.a)
      case 'bin':
        if (e.op === 'and' || e.op === 'or') e.skips = !this.recalls(e.b, m, d)
        return (go(e.a), go(e.b))
      case 'cond':
        e.skips = !this.recalls(e.a, m, d) && !this.recalls(e.b, m, d)
        return (go(e.c), go(e.a), go(e.b))
      case 'hist':
        if (e.a.k === 'name') (d?.names.has(e.a.name) ? d.past : m.past).add(e.a.name)
        return (go(e.a), go(e.n))
      case 'call': {
        this.line = e.line
        // `prices.push(x)` is `push(prices, x)`, unless `prices` is a library.
        const dot = e.fn.indexOf('.')
        if (dot > 0 && !m.libraries.has(e.fn.slice(0, dot))) {
          const [what, rest] = [e.fn.slice(0, dot), e.fn.slice(dot + 1)]
          if (d?.names.has(what) || m.names.has(what) || BAR_NAMES.has(what)) {
            e.fn = rest
            e.args.unshift({ k: 'name', name: what, line: e.line })
          }
        }
        const own = this.find(m, e.fn)
        const def = own ? null : BUILT_IN.get(e.fn)
        const held = d?.names.has(e.fn) || m.names.has(e.fn)
        if (!own && !def && !held) {
          const lib = dot > 0 ? m.libraries.get(e.fn.slice(0, dot)) : undefined
          const known = lib ? [...lib.fns.keys()] : [...BUILT_IN.keys(), ...m.fns.keys(), ...m.taken.keys()]
          throw new ScriptError(`There is no function “${e.fn}”${lib ? ` in “${lib.name}”` : ''}${meant(lib ? e.fn.slice(dot + 1) : e.fn, known)}`, e.line)
        }
        if (def && !held) {
          // A strategy has a report from the start, with no trades yet.
          if (def.group === 'Trading' && (d || !m.name)) this.account.used = true
          const { options, places, endless } = shapeOf(def)
          // `sma(close, bars: 20)` is `sma(close, 20)`: a value given by name goes to its place.
          for (let k = places.length - 1; k >= e.args.length; k--) {
            if (!e.named.has(places[k].name)) continue
            for (let at = e.args.length; at <= k; at++) {
              const { name, or } = places[at]
              const x = e.named.get(name) ?? literal(or, e.line)
              if (!x) throw new ScriptError(`${e.fn} is missing ${name ? `“${name}”` : 'an argument'}: ${def.sig}.`, e.line)
              e.args.push(x)
              e.named.delete(name)
            }
          }
          for (const k of e.named.keys()) if (!options.has(k)) this.warn(e.line, places.some((p) => p.name === k) ? `${e.fn} is given “${k}” twice; the first is used.` : `${e.fn} has no “${k}:”, so it is left out${meant(k, [...options, ...places.map((p) => p.name)])}`)
          if (e.args.length > places.length && !endless) this.warn(e.line, `${e.fn} takes ${places.length === 0 ? 'nothing' : `${places.length} value${places.length === 1 ? '' : 's'}`} without a name; the rest is left out: ${def.sig}.`)
        }
        if (inside && (own ? this.keeps(own) : def?.keeps)) this.warn(e.line, `${e.fn} runs only when its block does, so it misses bars. Compute it above the block and use the result inside.`)
        e.args.forEach(go)
        e.named.forEach(go)
      }
    }
  }

  // ── working it out ──

  private price(b: Bar, name: string, at: number): Val {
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
      case 'interval': return this.cx.step
      case 'pi': return Math.PI
    }
    const d = new Date((b.at ?? b.t) * 1000)
    switch (name) {
      case 'hour': return d.getUTCHours()
      case 'minute': return d.getUTCMinutes()
      case 'day': return d.getUTCDate()
      case 'month': return d.getUTCMonth() + 1
      case 'year': return d.getUTCFullYear()
      case 'weekday': return d.getUTCDay() || 7
    }
    return this.of(name)
  }
  /** What the tested account knows. */
  private of(name: string): Val {
    const a = this.account
    const { c } = this.main.bar
    switch (name) {
      case 'last_bar': return this.i === this.last
      case 'position': return a.pos?.side ?? 0
      case 'entry_price': return a.pos?.entry ?? null
      case 'position_size': return a.pos ? (100 * a.pos.qty * c) / Math.max(1e-12, a.worth(c)) : 0
      case 'open_profit': return a.profit(c)
      case 'bars_held': return a.pos ? this.i - a.pos.bar : null
      case 'balance': return 100 * a.worth(c)
      case 'trade_count': return a.trades.length
      case 'win_count': return a.trades.filter((t) => t.pct > 0).length
      case 'last_result': return a.trades.length ? a.trades[a.trades.length - 1].pct : null
      case 'can_short': return !!this.opts.shorts
    }
    return null
  }

  private lookup(e: Extract<Expr, { k: 'name' }>, s: Scope): Val {
    const { name } = e
    switch (e.sort) {
      case 'bar': return this.price(this.cx.bar, name, this.cx.i)
      case 'local':
        if (s.vars.has(name)) return s.vars.get(name)!
        return s.mod.scope.vars.get(name) ?? null
      case 'global': return s.mod.scope.vars.get(name) ?? null
      case 'lib': {
        const dot = name.indexOf('.')
        return s.mod.libraries.get(name.slice(0, dot))!.scope.vars.get(name.slice(dot + 1)) ?? null
      }
      default: return { name, own: this.find(s.mod, name) }
    }
  }

  evaluate(e: Expr, s: Scope): Val {
    if (++this.work > MAX_WORK) this.spend(0, e.line)
    switch (e.k) {
      case 'num':
      case 'str':
      case 'bool': return e.v
      case 'na': return null
      case 'name': return this.lookup(e, s)
      case 'list': {
        this.spend(e.items.length / 4, e.line)
        return e.items.map((x) => this.evaluate(x, s))
      }
      case 'un': {
        const a = this.evaluate(e.a, s)
        if (e.op === 'not') return !truthy(a)
        const n = number(a)
        return n === null ? null : -n
      }
      case 'cond': {
        const c = truthy(this.evaluate(e.c, s))
        if (e.skips) return this.evaluate(c ? e.a : e.b, s)
        // Both sides run, so what they remember stays right; one is given back.
        const [a, b] = [this.evaluate(e.a, s), this.evaluate(e.b, s)]
        return c ? a : b
      }
      case 'bin':
        if (e.skips) {
          const a = truthy(this.evaluate(e.a, s))
          return a === (e.op === 'or') ? a : truthy(this.evaluate(e.b, s))
        }
        return this.operate(e.op, this.evaluate(e.a, s), this.evaluate(e.b, s), e.line)
      case 'hist': return this.back(e, s)
      case 'call': return this.call(e, s)
    }
  }

  private operate(op: string, a: Val, b: Val, line: number): Val {
    if (op === 'and') return truthy(a) && truthy(b)
    if (op === 'or') return truthy(a) || truthy(b)
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) {
      const t = `${text(a)}${text(b)}`
      if (t.length > MAX_TEXT) throw new ScriptError(`A text is at most ${MAX_TEXT.toLocaleString('en-US')} characters.`, line)
      return t
    }
    if ((op === '==' || op === '!=') && (typeof a === 'string' || typeof b === 'string')) return (a === b) === (op === '==')
    const [x, y] = [number(a), number(b)]
    if (x === null || y === null) return '+-*/%'.includes(op) ? null : false
    switch (op) {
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

  /** `x[n]`: an item of a list, or x as it was n bars ago. */
  private back(e: Extract<Expr, { k: 'hist' }>, s: Scope): Val {
    const n = number(this.evaluate(e.n, s))
    const { a } = e
    const own = a.k === 'name' && (a.sort === 'local' || a.sort === 'global')
    const straight = a.k === 'name' && a.sort === 'bar' && OF_THE_BAR.has(a.name)
    const now = straight ? null : this.evaluate(a, s)
    if (Array.isArray(now)) {
      if (n === null) return null
      if (!Number.isInteger(n)) throw new ScriptError('A place in a list is a whole number, from 0.', e.line)
      return now[n < 0 ? now.length + n : n] ?? null
    }
    if (n !== null && (n < 0 || !Number.isInteger(n))) throw new ScriptError('The number of bars back must be 0 or a whole number above it.', e.line)
    if (straight) {
      const k = this.cx.i - (n ?? Infinity)
      return k < 0 ? null : this.price(this.cx.bars[k], a.name, k)
    }
    if (own && !s.sampled) {
      if (n === null) return null
      if (n === 0) return now
      const home = a.sort === 'local' && s.decl ? s.home : s.mod.scope.home
      const h = home.past?.get(a.name)
      return h ? (h[h.length - n] ?? null) : null
    }
    const slot = s.memory.slot(e.id) as { h?: Val[] }
    const h = (slot.h ??= [])
    h.push(now)
    return n === null ? null : (h[h.length - 1 - n] ?? null)
  }

  private call(e: CallExpr, s: Scope): Val {
    this.line = e.line
    // A name that holds a function is called as that function.
    const holds = (s.decl?.names.has(e.fn) && s.vars.has(e.fn)) || s.mod.names.has(e.fn) ? (s.vars.get(e.fn) ?? s.mod.scope.vars.get(e.fn)) : undefined
    const f: FnRef | null = isFn(holds) ? holds : null
    const own = f ? f.own : this.find(s.mod, e.fn)
    if (own) {
      const args = e.args.map((x) => this.evaluate(x, s))
      const named = e.named.size ? new Map([...e.named].map(([k, x]) => [k, this.evaluate(x, s)])) : null
      return this.callOwn(own, args, named, s.memory.kid(e.id, own), s, e.line)
    }
    const def = BUILT_IN.get(f ? f.name : e.fn)
    if (!def) throw new ScriptError(`“${e.fn}” is not a function here: it holds ${text(holds)}.`, e.line)
    if (this.cx !== this.main && (def.group === 'Drawing' || def.group === 'Trading') && def.name !== 'input' && def.name !== 'blend') throw new ScriptError(`${def.name} belongs outside “higher” and “market”: work the value out there, and use it here.`, e.line)
    return new Call(this, def, f ? { ...s, memory: s.memory.kid(e.id, def) } : s, e.id, e.line, e, null).run()
  }

  private callOwn(d: Decl, args: Val[], named: Map<string, Val> | null, home: Memory, from: Scope, line: number): Val {
    if (args.length > d.params.length) throw new ScriptError(`${d.name} takes ${d.params.length} argument${d.params.length === 1 ? '' : 's'}.`, line)
    if (++this.depth > MAX_DEPTH) throw new ScriptError(`${d.name} calls itself without end.`, line)
    const vars = new Map<string, Val>(home.vars ?? [])
    const s: Scope = { vars, home, memory: home, mod: d.mod, decl: d, sampled: false }
    const given = this.inside(d.mod === from.mod ? from.mod : d.mod, () => {
      d.params.forEach((p, k) => {
        if (k < args.length) vars.set(p.name, args[k])
        else if (named?.has(p.name)) vars.set(p.name, named.get(p.name)!)
        else if (p.or) vars.set(p.name, this.evaluate(p.or, s))
        else throw new ScriptError(d.params.some((x) => x.or) ? `${d.name} is missing “${p.name}”.` : `${d.name} takes ${d.params.length} argument${d.params.length === 1 ? '' : 's'}.`, line)
      })
      named?.forEach((_, k) => {
        if (!d.params.some((p) => p.name === k)) throw new ScriptError(`${d.name} has no “${k}”${meant(k, d.params.map((p) => p.name))}`, line)
      })
      this.given = null
      return this.exec(d.body, s) === Next.Return ? this.given : this.lastly
    })
    if (d.vars.size) {
      home.vars ??= new Map()
      for (const n of d.vars) home.vars.set(n, vars.get(n) ?? null)
    }
    remember(s, d.past)
    this.depth--
    return given
  }

  /** What the last line of a block was worth: a function without `return` gives this back. */
  private lastly: Val = null

  private assign(s: Scope, name: string, op: string, v: Val, line: number): Val {
    if (op === '=') return (s.vars.set(name, v), v)
    if (s.decl && !s.vars.has(name) && s.mod.scope.vars.has(name)) throw new ScriptError(`“${name}” belongs to the script: a function can read it, not change it. Give the new value back with “return”.`, line)
    const next = this.operate(op[0], s.vars.get(name) ?? null, v, line)
    s.vars.set(name, next)
    return next
  }

  private exec(list: Stmt[], s: Scope): Next {
    for (const x of list) {
      this.line = x.line
      switch (x.k) {
        case 'expr': this.lastly = this.evaluate(x.e, s); break
        case 'set': this.lastly = this.assign(s, x.name, x.op, this.evaluate(x.e, s), x.line); break
        case 'var':
          if (s.decl ? !s.home.vars?.has(x.name) : !s.vars.has(x.name)) {
            s.vars.set(x.name, this.evaluate(x.e, s))
            // Kept at once, for a function that returns before its end.
            if (s.decl) (s.home.vars ??= new Map()).set(x.name, s.vars.get(x.name)!)
          }
          this.lastly = s.vars.get(x.name) ?? null
          break
        case 'unpack': {
          const v = this.evaluate(x.e, s)
          if (v !== null && !Array.isArray(v)) throw new ScriptError(`[${x.names.join(', ')}] needs a list of ${x.names.length} on the right.`, x.line)
          x.names.forEach((n, k) => n !== '_' && s.vars.set(n, v?.[k] ?? null))
          this.lastly = v
          break
        }
        case 'put': {
          const [xs, at, v] = [this.evaluate(x.list, s), number(this.evaluate(x.at, s)), this.evaluate(x.e, s)]
          if (!Array.isArray(xs)) throw new ScriptError('Only an item of a list can be set this way; what a bar was cannot be changed.', x.line)
          const k = at === null ? -1 : at < 0 ? xs.length + at : at
          if (!Number.isInteger(k) || k < 0 || k >= xs.length) throw new ScriptError(`This list has ${xs.length} item${xs.length === 1 ? '' : 's'}: there is no place ${at ?? 'na'}. Use push to add one.`, x.line)
          this.lastly = xs[k] = x.op === '=' ? v : this.operate(x.op[0], xs[k], v, x.line)
          break
        }
        case 'if': {
          this.lastly = null
          const end = this.exec(truthy(this.evaluate(x.c, s)) ? x.then : x.other, s)
          if (end !== Next.On) return end
          break
        }
        case 'for':
        case 'each':
        case 'while': {
          const end = this.loop(x, s)
          if (end === Next.Return) return end
          this.lastly = null
          break
        }
        case 'break': return Next.Break
        case 'continue': return Next.Turn
        case 'return':
          this.given = x.e ? this.evaluate(x.e, s) : null
          return Next.Return
      }
    }
    return Next.On
  }

  /** Each turn has a memory of its own, so an average inside a loop follows its own length. */
  private loop(x: Loop, s: Scope): Next {
    let k = 0
    let minds = this.minds.get(x)
    if (minds === undefined) {
      minds = false
      walk(x.body, (e) => {
        if ((e.k === 'hist' && e.a.k !== 'name') || (e.k === 'call' && !(PLAIN.has(BUILT_IN.get(e.fn)?.group ?? '') && !this.find(s.mod, e.fn)))) minds = true
      })
      this.minds.set(x, minds)
    }
    const turn = (v?: Val): Next => {
      this.spend(minds ? 3 : 1, x.line)
      if (v !== undefined && 'name' in x) s.vars.set(x.name, v)
      return this.exec(x.body, minds ? { ...s, memory: s.memory.kid(x.id, k++) } : s)
    }
    if (x.k === 'each') {
      const xs = this.evaluate(x.list, s)
      if (xs === null) return Next.On
      if (!Array.isArray(xs)) throw new ScriptError('“for … in” goes through a list.', x.line)
      // As it was when the loop began, whatever its lines do to it.
      for (const v of [...xs]) {
        const end = turn(v)
        if (end === Next.Break) break
        if (end === Next.Return) return end
      }
    } else if (x.k === 'while') {
      while (truthy(this.evaluate(x.c, s))) {
        const end = turn()
        if (end === Next.Break) break
        if (end === Next.Return) return end
      }
    } else {
      const [a, b, by] = [number(this.evaluate(x.from, s)), number(this.evaluate(x.to, s)), x.by ? number(this.evaluate(x.by, s)) : null]
      if (a === null || b === null || (x.by && by === null)) return Next.On
      if (by === 0) throw new ScriptError('A loop cannot go on by 0.', x.line)
      // Without a step it goes whichever way the second number is; with one, the way the step goes.
      const step = by ?? (a <= b ? 1 : -1)
      for (let v = a; step > 0 ? v <= b + 1e-9 : v >= b - 1e-9; v += step) {
        const end = turn(v)
        if (end === Next.Break) break
        if (end === Next.Return) return end
      }
    }
    return Next.On
  }
}

/** Seconds each bar lasts: the smallest step between two; 0 for bars of so many trades. */
function spacing(bars: Bar[]): number {
  if (bars.some((b) => b.at !== undefined)) return 0
  let step = Infinity
  for (let k = 1; k < bars.length; k++) if (bars[k].t > bars[k - 1].t) step = Math.min(step, bars[k].t - bars[k - 1].t)
  return Number.isFinite(step) ? step : 0
}

/** Writes down what names were, for `x[1]` on the next bar or call. */
function remember(s: Scope, names: Set<string>) {
  if (!names.size) return
  const past = (s.home.past ??= new Map())
  for (const n of names) {
    let h = past.get(n)
    if (!h) past.set(n, (h = []))
    h.push(s.vars.get(n) ?? null)
  }
}

/** The names a block sets, and those it keeps. */
function collect(list: Stmt[], names: Set<string>, vars: Set<string> | null) {
  for (const s of list) {
    if (s.k === 'set' || s.k === 'var') names.add(s.name)
    if (s.k === 'var') vars?.add(s.name)
    if (s.k === 'unpack') s.names.forEach((n) => n !== '_' && names.add(n))
    if (s.k === 'for' || s.k === 'each') names.add(s.name)
    if (s.k === 'if') (collect(s.then, names, vars), collect(s.other, names, vars))
    if (s.k === 'for' || s.k === 'each' || s.k === 'while') collect(s.body, names, vars)
  }
}

/** An expression and every part of it. */
function visit(e: Expr | null, f: (e: Expr) => void) {
  if (!e) return
  const go = (x: Expr) => visit(x, f)
  f(e)
  if (e.k === 'list') e.items.forEach(go)
  else if (e.k === 'un') go(e.a)
  else if (e.k === 'bin') (go(e.a), go(e.b))
  else if (e.k === 'cond') (go(e.c), go(e.a), go(e.b))
  else if (e.k === 'hist') (go(e.a), go(e.n))
  else if (e.k === 'call') (e.args.forEach(go), e.named.forEach(go))
}
/** Every expression in a block, and every part of each. */
function walk(list: Stmt[], f: (e: Expr) => void) {
  const go = (e: Expr | null) => visit(e, f)
  for (const s of list) {
    if ('e' in s) go(s.e)
    if (s.k === 'put') (go(s.list), go(s.at))
    if (s.k === 'if') (go(s.c), walk(s.then, f), walk(s.other, f))
    if (s.k === 'for') (go(s.from), go(s.to), go(s.by), walk(s.body, f))
    if (s.k === 'each') (go(s.list), walk(s.body, f))
    if (s.k === 'while') (go(s.c), walk(s.body, f))
  }
}

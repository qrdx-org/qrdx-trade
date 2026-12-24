/**
 * Help while a script is being written: what could come next, what the call being typed takes, and the
 * edits an editor makes to whole lines. All of it reads the built-ins' own entries (lib/script/core.ts),
 * and works on text that does not run yet.
 */
import { COLOURS } from './core'
import { KEYWORDS } from './lang'
import type { Library } from './library'
import { FUNCTIONS, VARIABLES } from './run'
import { shapeOf } from './fn/index'

export interface Suggestion {
  label: string
  detail: string
  kind: 'function' | 'own' | 'name' | 'word' | 'option' | 'text'
  /** What is put in, and how far from its end the caret goes. */
  insert: string
  back: number
}
export interface Known {
  /** Libraries `use` finds: the built-in ones and the reader's own. */
  libraries: readonly Library[]
  /** Markets to offer, "ETH". */
  markets?: readonly string[]
}

interface Place {
  /** Inside a comment or a text. */
  in: 'code' | 'comment' | 'text'
  /** Where the text or comment began. */
  from: number
  /** The call the caret is in, innermost, and where its open argument began. */
  call: { name: string; index: number; from: number } | null
}

/** What is around the caret. */
function placeOf(src: string, at: number): Place {
  const open: { name: string; index: number; from: number }[] = []
  let k = 0
  while (k < at) {
    const c = src[k]
    if (src.startsWith('//', k) || c === '#') {
      const end = src.indexOf('\n', k)
      if (end < 0 || end >= at) return { in: 'comment', from: k, call: null }
      k = end
    } else if (c === '"' || c === "'") {
      let end = k + 1
      while (end < src.length && src[end] !== c && src[end] !== '\n') end++
      if (end >= at) return { in: 'text', from: k + 1, call: open[open.length - 1] ?? null }
      k = end + 1
    } else {
      if (c === '(' || c === '[') open.push({ name: c === '(' ? (/([A-Za-z_][\w.]*)\s*$/.exec(src.slice(0, k))?.[1] ?? '') : '', index: 0, from: k + 1 })
      else if (c === ')' || c === ']') open.pop()
      else if (c === ',' && open.length) Object.assign(open[open.length - 1], { index: open[open.length - 1].index + 1, from: k + 1 })
      k++
    }
  }
  // Brackets that only group are not calls: look further out.
  return { in: 'code', from: at, call: open.filter((x) => x.name).pop() ?? null }
}

/** The functions a text defines, with the comment above each. */
export function functionsIn(src: string): { name: string; sig: string; about: string }[] {
  const lines = src.split('\n')
  return lines.flatMap((l, i) => {
    const m = /^fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(l)
    if (!m) return []
    const above: string[] = []
    for (let k = i - 1; k >= 0 && /^\/\//.test(lines[k]); k--) above.unshift(lines[k].replace(/^\/\/\s?/, ''))
    return [{ name: m[1], sig: `${m[1]}(${m[2].trim()})`, about: above.join(' ').replace(/`/g, '') }]
  })
}

/** Libraries a script uses: under what name, if any, and what each has. */
function used(src: string, known: Known) {
  return [...src.matchAll(/^\s*use\s+["']([^"'\n]*)["'](?:\s+as\s+(\w+))?/gm)].flatMap((m) => {
    const lib = known.libraries.find((l) => l.name === m[1].trim().toLowerCase())
    return lib ? [{ as: m[2] ?? null, name: lib.name, fns: functionsIn(lib.source) }] : []
  })
}

/** The names a script sets. */
const namesIn = (src: string) =>
  new Set(
    [
      ...[...src.matchAll(/^\s*(?:var\s+)?([A-Za-z_]\w*)\s*(?::?=)(?!=)/gm)].map((m) => m[1]),
      ...[...src.matchAll(/^\s*\[([^\]\n]*)\]\s*=(?!=)/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim())),
      ...[...src.matchAll(/^\s*for\s+([A-Za-z_]\w*)/gm)].map((m) => m[1]),
    ].filter((n) => /^[A-Za-z_]\w*$/.test(n) && n !== '_')
  )

const INTERVALS = ['5m', '15m', '1h', '4h', '1d', '1w']
const PRICES = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'volume']
const TEXTS: Record<string, string[]> = {
  style: ['line', 'dash', 'step', 'area', 'dots', 'histogram'],
  shape: ['dot', 'up', 'down', 'square'],
  color: COLOURS.filter((c) => !['fg', 'bid', 'ask', 'warn', 'ink', 'grey', 'black'].includes(c)),
  pane: ['price'],
}
const MOST = 40

/** What could come next at `at`, best first, and where what is typed of it began. `asked`: also with nothing typed. */
export function complete(src: string, at: number, known: Known, asked = false): { from: number; list: Suggestion[] } | null {
  const place = placeOf(src, at)
  if (place.in === 'comment') return null
  const line = src.slice(src.lastIndexOf('\n', at - 1) + 1, at)
  const give = (from: number, all: Suggestion[]) => {
    const typed = src.slice(from, at).toLowerCase()
    const rank = (s: Suggestion) => (s.label.toLowerCase() === typed ? -1 : s.label.toLowerCase().startsWith(typed) ? 0 : s.label.toLowerCase().includes(typed) ? 1 : 2)
    const list = all.filter((s) => rank(s) < 2 && s.insert !== src.slice(from, at)).sort((a, b) => rank(a) - rank(b))
    return list.length ? { from, list: list.slice(0, MOST) } : null
  }

  if (place.in === 'text') {
    const quoted = (list: readonly string[], detail: string | ((s: string) => string) = '') => give(place.from, list.map((t) => ({ label: t, detail: typeof detail === 'string' ? detail : detail(t), kind: 'text' as const, insert: t, back: 0 })))
    if (/^\s*use\s+["'][^"']*$/.test(line)) return quoted(known.libraries.map((l) => l.name), (n) => known.libraries.find((l) => l.name === n)!.about)
    const { call } = place
    if (!call) return null
    const option = /(\w+)\s*:\s*["'][^"']*$/.exec(src.slice(call.from, at))?.[1]
    if (option) return TEXTS[option] ? quoted(TEXTS[option]) : null
    if (call.name === 'higher' && call.index === 0) return quoted(INTERVALS)
    if (call.name === 'market' && call.index === 0) return quoted(known.markets ?? [])
    if (call.name === 'source' && call.index === 0) return quoted(PRICES)
    if (call.name === 'blend' && call.index > 2) return quoted(TEXTS.color)
    if (call.name === 'ma' && call.index === 2) return quoted(['sma', 'ema', 'rma', 'wma', 'hma', 'dema', 'tema', 'zlema', 'vwma', 'linreg'])
    return null
  }

  const word = /[A-Za-z_][\w.]*$/.exec(line)?.[0] ?? ''
  // Nothing typed, or a number, or a name being given to something new.
  if (!word && !asked) return null
  if (/\d$/.test(line.slice(0, line.length - word.length)) || /(^|\s)(fn|var|for|as)\s+\w*$/.test(line)) return null
  const libs = used(src, known)
  const paren = /^\s*\(/.test(src.slice(at, at + 4))
  const call = (name: string, detail: string, kind: Suggestion['kind'], takes: boolean): Suggestion => ({ label: name, detail, kind, insert: paren ? name : `${name}()`, back: paren || !takes ? 0 : 1 })

  const dot = word.lastIndexOf('.')
  if (dot > 0) {
    const lib = libs.find((l) => l.as === word.slice(0, dot))
    const list = lib
      ? lib.fns.map((f) => call(f.name, f.about || f.sig, 'own', !f.sig.endsWith('()')))
      : // `x.f()` is `f(x)`: what works on one value.
        FUNCTIONS.filter((f) => /^\w+\((x|xs|s)\b/.test(f.sig)).map((f) => call(f.name, f.about, 'function', /,/.test(f.sig)))
    return give(at - (word.length - dot - 1), list)
  }

  const own = functionsIn(src)
  const taken = new Set(own.map((f) => f.name))
  const def = place.call ? FUNCTIONS.find((f) => f.name === place.call!.name) : undefined
  const already = place.call ? src.slice(place.call.from, at) : ''
  const options = def && !/:/.test(already) ? [...shapeOf(def).options].map((o) => ({ label: `${o}:`, detail: `${def.name}’s ${o}`, kind: 'option' as const, insert: `${o}: `, back: 0 })) : []
  const names = namesIn(src.slice(0, at - word.length) + src.slice(at))
  return give(at - word.length, [
    ...options,
    ...[...names].map((n) => ({ label: n, detail: 'Set in this script', kind: 'name' as const, insert: n, back: 0 })),
    ...own.map((f) => call(f.name, f.about || f.sig, 'own', !f.sig.endsWith('()'))),
    ...libs.flatMap((l) => (l.as ? [{ label: l.as, detail: `The library “${l.name}”`, kind: 'name' as const, insert: `${l.as}.`, back: 0 }] : l.fns.map((f) => call(f.name, `${f.about || f.sig} (${l.name})`, 'own', !f.sig.endsWith('()'))))),
    ...FUNCTIONS.filter((f) => !taken.has(f.name)).map((f) => call(f.name, f.about, 'function', !f.sig.endsWith('()'))),
    ...VARIABLES.filter((v) => !names.has(v.name)).map((v) => ({ label: v.name, detail: v.about, kind: 'name' as const, insert: v.name, back: 0 })),
    ...KEYWORDS.map((w) => ({ label: w, detail: '', kind: 'word' as const, insert: w, back: 0 })),
  ])
}

export interface Help {
  name: string
  /** The pattern, cut into its parts; `on` is the one being written. */
  parts: { text: string; on: boolean }[]
  about: string
  builtIn: boolean
}

/** What the call around the caret takes, or what the word at it is. */
export function helpAt(src: string, at: number, known: Known): Help | null {
  const place = placeOf(src, at)
  if (place.in === 'comment') return null
  const find = (name: string) => {
    const own = functionsIn(src).find((f) => f.name === name)
    if (own) return { ...own, builtIn: false }
    for (const l of used(src, known)) {
      const f = l.fns.find((x) => (l.as ? `${l.as}.${x.name}` : x.name) === name)
      if (f) return { ...f, builtIn: false }
    }
    const def = FUNCTIONS.find((f) => f.name === name)
    return def ? { ...def, builtIn: true } : null
  }
  const { call } = place
  const f = call && find(call.name)
  if (call && f) {
    const inner = f.sig.slice(f.sig.indexOf('(') + 1, -1)
    // Commas inside a quoted example do not part two arguments.
    const args = inner.match(/(?:"[^"]*"|[^,"])+/g)?.map((a) => a.trim()) ?? []
    const option = /^\s*(\w+)\s*:/.exec(src.slice(call.from, at))?.[1]
    const on = option ? args.findIndex((a) => a === `${option}:` || a.split(/[ :]/)[0].replace(/"/g, '').toLowerCase() === option) : args[args.length - 1] === '…' ? Math.min(call.index, args.length - 1) : call.index
    const parts = [{ text: `${call.name}(`, on: false }, ...args.flatMap((a, k) => [...(k ? [{ text: ', ', on: false }] : []), { text: a, on: k === on && (!!option || !a.endsWith(':')) }]), { text: ')', on: false }]
    return { name: f.name, parts, about: f.about, builtIn: f.builtIn }
  }
  if (place.in === 'text') return null
  const word = `${/[A-Za-z_][\w.]*$/.exec(src.slice(0, at))?.[0] ?? ''}${/^[\w.]*/.exec(src.slice(at))![0]}`
  if (!word) return null
  const it = find(word)
  if (it) return { name: it.name, parts: [{ text: it.sig, on: false }], about: it.about, builtIn: it.builtIn }
  const v = VARIABLES.find((x) => x.name === word)
  return v && !namesIn(src).has(word) ? { name: v.name, parts: [{ text: v.name, on: false }], about: v.about, builtIn: false } : null
}

// ── edits to whole lines ──

/** What people look for that a function's name and description do not say, with a few names from other charts. */
const ALSO: Record<string, string> = {
  highest: 'maximum top resistance breakout', lowest: 'minimum bottom support breakdown', higher: 'timeframe multi yesterday daily weekly security', market: 'symbol coin pair compare security',
  protect: 'trailing break even move stop loss', buy: 'long enter entry order trailing stop loss take profit size risk', sell: 'short enter entry order trailing stop loss take profit', exit: 'close partial scale out take profit', cancel: 'delete order',
  stat: 'table dashboard panel', shade: 'background bgcolor highlight', paint: 'barcolor candle colour', blend: 'gradient heat color', line: 'trendline ray', box: 'zone rectangle', label: 'note text', mark: 'arrow shape signal plotshape', print: 'log debug console', input: 'setting parameter option slider',
  pivothigh: 'swing fractal', pivotlow: 'swing fractal', stdev: 'standard deviation sigma', bb: 'bollinger', atr: 'volatility', vwapsince: 'anchored', valuearea: 'volume profile poc', change: 'momentum difference', session: 'hours london new york asia killzone', newday: 'daily reset', reduce: 'fold', push: 'append array', list: 'array', total: 'sum array', str: 'format number', zscore: 'stretched', correlation: 'compare',
}
/** Whether `name` is what someone typing `q` may mean: every word of it is in the name, what it says, or the words above. */
export const means = (name: string, says: string, q: string): boolean => {
  const all = `${name} ${says} ${ALSO[name] ?? ''}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).every((w) => all.includes(w))
}

/**
 * Whether typing `key` at `at` should step over the bracket that is already there: a suggestion brings its
 * own, and one more would be one too many. The brackets of the line have to be in balance as they are.
 */
export function stepsOver(src: string, at: number, key: string): boolean {
  if ((key !== ')' && key !== ']') || src[at] !== key) return false
  const from = src.lastIndexOf('\n', at - 1) + 1
  const line = src.slice(from, (src.indexOf('\n', at) + 1 || src.length + 1) - 1).replace(/"[^"]*"|'[^']*'/g, '').replace(/(\/\/|#).*/, '')
  const count = (c: string) => line.split(c).length
  return count(key === ')' ? '(' : '[') === count(key)
}

/** What a new line after `line` starts with: the same indent, and a step in after one that opens a block. */
export function indentAfter(line: string): string {
  const had = /^\s*/.exec(line)![0]
  const code = line.replace(/\/\/.*$/, '').trimEnd()
  if (/^\s*(if|else|for|while)\b/.test(code) || (/^\s*fn\b.*\)$/.test(code) && !/\)\s*=/.test(code))) return `${had}  `
  return /^\s*(return|break|continue)\b/.test(code) ? had.slice(0, -2) : had
}

export interface Edit {
  from: number
  to: number
  text: string
  /** The selection after it. */
  select: [number, number]
}
/** The lines a selection touches, each changed by `f`, as one edit. */
function onLines(src: string, start: number, end: number, f: (lines: string[]) => string[]): Edit {
  const from = src.lastIndexOf('\n', start - 1) + 1
  const last = end > start && src[end - 1] === '\n' ? end - 1 : end
  const at = src.indexOf('\n', last)
  const to = at < 0 ? src.length : at
  const before = src.slice(from, to).split('\n')
  const text = f(before).join('\n')
  const one = start === end
  const moved = text.length - (to - from)
  return { from, to, text, select: one ? [Math.max(from, start + moved), Math.max(from, start + moved)] : [from, from + text.length] }
}
/** Puts `//` before every line selected, or takes it away when all of them have it. */
export const toggleComment = (src: string, start: number, end: number): Edit =>
  onLines(src, start, end, (lines) => {
    const full = lines.filter((l) => l.trim())
    const off = full.length > 0 && full.every((l) => /^\s*\/\//.test(l))
    const col = Math.min(...full.map((l) => /^\s*/.exec(l)![0].length))
    return lines.map((l) => (!l.trim() ? l : off ? l.replace(/^(\s*)\/\/ ?/, '$1') : `${l.slice(0, col)}// ${l.slice(col)}`))
  })
export const shiftLines = (src: string, start: number, end: number, out: boolean): Edit => onLines(src, start, end, (lines) => lines.map((l) => (out ? l.replace(/^ {1,2}/, '') : l.trim() ? `  ${l}` : l)))

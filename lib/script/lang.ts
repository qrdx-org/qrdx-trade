/**
 * QRDX Script: a small language for chart indicators and strategies, read top to bottom once per
 * bar. This file turns text into a tree; lib/script/run.ts walks it. There is no `eval` and no way
 * out of the language: a script can compute, draw and signal, and nothing else. It cannot reach the
 * page, the wallet or an order. It can name another market or a longer interval, and is handed those
 * candles by the page (lib/script/feeds.ts).
 *
 *   fast = ema(close, input("Fast", 9))
 *   slow = ema(close, input("Slow", 21))
 *   plot(fast, "Fast")
 *   if crossover(fast, slow)
 *     buy("Cross up", stop: close - 2 * atr(14))
 *
 * Blocks are indented. `x[1]` is x one bar ago, or a list's second item. `var x = 0` keeps x from bar
 * to bar. `fn` makes a function, on one line or as a block, and `use "name"` brings in a library's.
 */

export class ScriptError extends Error {
  /** The library the line is in, when it is not the script itself. */
  library?: string
  constructor(message: string, public readonly line: number) {
    super(message)
    this.name = 'ScriptError'
  }
}

/** What a name stands for, settled before the first bar (lib/script/run.ts). */
export type Sort = 'local' | 'global' | 'bar' | 'fn' | 'lib'

export type Expr =
  | { k: 'num'; v: number; line: number }
  | { k: 'str'; v: string; line: number }
  | { k: 'bool'; v: boolean; line: number }
  | { k: 'na'; line: number }
  | { k: 'name'; name: string; line: number; sort?: Sort }
  | { k: 'un'; op: '-' | 'not'; a: Expr; line: number }
  /** `skips`: a side that is not needed is not worked out; set when it would remember nothing (lib/script/run.ts). */
  | { k: 'bin'; op: string; a: Expr; b: Expr; line: number; skips?: boolean }
  | { k: 'cond'; c: Expr; a: Expr; b: Expr; line: number; skips?: boolean }
  | { k: 'hist'; a: Expr; n: Expr; id: number; line: number }
  | { k: 'list'; items: Expr[]; line: number }
  | { k: 'call'; fn: string; args: Expr[]; named: Map<string, Expr>; id: number; line: number }

export type SetOp = '=' | '+=' | '-=' | '*=' | '/='
export interface Param {
  name: string
  /** What it is when the caller leaves it out. */
  or: Expr | null
}
export type Stmt =
  | { k: 'set'; name: string; op: SetOp; e: Expr; line: number }
  | { k: 'var'; name: string; e: Expr; line: number }
  /** `[a, b] = …`: a list's items, each under a name of its own. */
  | { k: 'unpack'; names: string[]; e: Expr; line: number }
  /** `xs[2] = …`: one item of a list. */
  | { k: 'put'; list: Expr; at: Expr; op: SetOp; e: Expr; line: number }
  | { k: 'fn'; name: string; params: Param[]; body: Stmt[]; line: number }
  | { k: 'if'; c: Expr; then: Stmt[]; other: Stmt[]; line: number }
  | { k: 'for'; name: string; from: Expr; to: Expr; by: Expr | null; body: Stmt[]; id: number; line: number }
  | { k: 'each'; name: string; list: Expr; body: Stmt[]; id: number; line: number }
  | { k: 'while'; c: Expr; body: Stmt[]; id: number; line: number }
  | { k: 'break' | 'continue'; line: number }
  | { k: 'return'; e: Expr | null; line: number }
  | { k: 'use'; library: string; as: string | null; line: number }
  | { k: 'expr'; e: Expr; line: number }

interface Token {
  t: 'num' | 'str' | 'name' | 'dot' | 'op' | 'nl' | 'in' | 'out' | 'end'
  v: string
  line: number
}

const OPS = ['==', '!=', '<=', '>=', ':=', '+=', '-=', '*=', '/=', '+', '-', '*', '/', '%', '<', '>', '=', '(', ')', '[', ']', ',', '?', ':']
const WORDS = new Set(['if', 'else', 'for', 'to', 'var', 'fn', 'and', 'or', 'not', 'true', 'false', 'na'])
/** Words only where they mean something, so a script may still name something `by` or `use`. */
const PLACED = ['while', 'break', 'continue', 'return', 'by', 'in', 'use', 'as']
export const KEYWORDS = [...WORDS, ...PLACED]
const ASSIGN = ['=', ':=', '+=', '-=', '*=', '/=']

function tokenize(src: string): Token[] {
  const out: Token[] = []
  const indents = [0]
  let depth = 0 // inside brackets a line break is only a space
  src
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((raw, i) => {
      const line = i + 1
      let at = 0
      if (!depth) {
        const body = raw.replace(/^\s*/, '')
        if (!body || body.startsWith('//') || body.startsWith('#')) return
        const width = raw.slice(0, raw.length - body.length).replace(/\t/g, '    ').length
        if (width > indents[indents.length - 1]) {
          indents.push(width)
          out.push({ t: 'in', v: '', line })
        }
        while (width < indents[indents.length - 1]) {
          indents.pop()
          out.push({ t: 'out', v: '', line })
        }
        if (width !== indents[indents.length - 1]) throw new ScriptError('This line’s indentation does not match any block above it.', line)
      }
      while (at < raw.length) {
        const rest = raw.slice(at)
        const ws = /^\s+/.exec(rest)
        if (ws) {
          at += ws[0].length
          continue
        }
        if (rest.startsWith('//') || rest[0] === '#') break
        const num = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(rest)
        if (num) {
          out.push({ t: 'num', v: num[0], line })
          at += num[0].length
          continue
        }
        const name = /^[A-Za-z_][\w]*(\.[A-Za-z_]\w*)*/.exec(rest)
        if (name) {
          // Names as other chart languages write them: ta.ema, math.abs, input.int.
          out.push({ t: 'name', v: name[0].replace(/^(ta|math)\./, '').replace(/^input\.\w+$/, 'input'), line })
          at += name[0].length
          continue
        }
        // `ema(close, 9).rising(3)`: a function called on what comes before it.
        const dot = /^\.([A-Za-z_]\w*)/.exec(rest)
        if (dot) {
          out.push({ t: 'dot', v: dot[1], line })
          at += dot[0].length
          continue
        }
        if (rest[0] === '"' || rest[0] === "'") {
          const end = rest.indexOf(rest[0], 1)
          if (end < 0) throw new ScriptError('This text has no closing quote.', line)
          out.push({ t: 'str', v: rest.slice(1, end), line })
          at += end + 1
          continue
        }
        const op = OPS.find((o) => rest.startsWith(o))
        if (!op) throw new ScriptError(`“${rest[0]}” is not part of the language.`, line)
        if (op === '(' || op === '[') depth++
        if (op === ')' || op === ']') depth = Math.max(0, depth - 1)
        out.push({ t: 'op', v: op, line })
        at += op.length
      }
      if (!depth) out.push({ t: 'nl', v: '', line })
    })
  const line = out.length ? out[out.length - 1].line : 1
  if (depth) throw new ScriptError('A bracket is opened but never closed.', line)
  while (indents.length > 1) {
    indents.pop()
    out.push({ t: 'out', v: '', line })
  }
  out.push({ t: 'end', v: '', line })
  return out
}

const MAX_SOURCE = 20_000

export function parse(src: string): Stmt[] {
  if (src.length > MAX_SOURCE) throw new ScriptError(`A script is at most ${MAX_SOURCE.toLocaleString('en-US')} characters.`, 1)
  const toks = tokenize(src)
  let i = 0
  let id = 0
  let nest = 0
  let inFn = false
  let loops = 0
  const peek = () => toks[i]
  const is = (v: string) => toks[i].t !== 'str' && toks[i].t !== 'dot' && toks[i].v === v
  const take = (v: string) => (is(v) ? (i++, true) : false)
  const show = (t: Token) => (t.t === 'nl' || t.t === 'end' ? 'the end of the line' : t.t === 'dot' ? `“.${t.v}”` : t.t === 'in' ? 'an indented line' : t.t === 'out' ? 'the end of the block' : `“${t.v}”`)
  const need = (v: string, why: string) => {
    if (!take(v)) throw new ScriptError(`Expected “${v}” ${why}, found ${show(peek())}.`, peek().line)
  }
  const ident = (why: string) => {
    const t = peek()
    if (t.t !== 'name' || WORDS.has(t.v)) throw new ScriptError(`Expected a name ${why}, found ${show(t)}.`, t.line)
    i++
    return t.v
  }

  const expr = (): Expr => {
    if (++nest > 60) throw new ScriptError('This expression is nested too deeply.', peek().line)
    const line = peek().line
    const c = or()
    let e = c
    if (take('?')) {
      const a = expr()
      need(':', 'between the two results of “?”')
      e = { k: 'cond', c, a, b: expr(), line }
    }
    nest--
    return e
  }
  const left = (next: () => Expr, ops: string[]) => (): Expr => {
    let a = next()
    while (ops.some(is)) {
      const line = peek().line
      const op = toks[i++].v
      a = { k: 'bin', op, a, b: next(), line }
    }
    return a
  }
  /** What follows an opening bracket, up to its closing one. */
  const given = (name: string, first: Expr[], line: number): Expr => {
    const args = first
    const named = new Map<string, Expr>()
    const callId = id++
    while (!is(')')) {
      const [a, b] = [toks[i], toks[i + 1]]
      if (a.t === 'name' && b.t === 'op' && (b.v === ':' || b.v === '=')) {
        i += 2
        named.set(a.v, expr())
      } else {
        if (named.size) throw new ScriptError('Named arguments come after the others.', a.line)
        args.push(expr())
      }
      if (!take(',')) break
    }
    need(')', `after the arguments of ${name}`)
    return { k: 'call', fn: name, args, named, id: callId, line }
  }
  const primary = (): Expr => {
    const t = toks[i++]
    if (t.t === 'num') return { k: 'num', v: Number(t.v), line: t.line }
    if (t.t === 'str') return { k: 'str', v: t.v, line: t.line }
    if (t.v === '(' && t.t === 'op') {
      const e = expr()
      need(')', 'to close the bracket')
      return e
    }
    if (t.v === '[' && t.t === 'op') {
      const items: Expr[] = []
      while (!is(']')) {
        items.push(expr())
        if (!take(',')) break
      }
      need(']', 'to close the list')
      return { k: 'list', items, line: t.line }
    }
    if (t.t === 'name') {
      if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true', line: t.line }
      if (t.v === 'na' && !is('(')) return { k: 'na', line: t.line }
      if (WORDS.has(t.v) && t.v !== 'na') throw new ScriptError(`“${t.v}” cannot be used as a value.`, t.line)
      return take('(') ? given(t.v, [], t.line) : { k: 'name', name: t.v, line: t.line }
    }
    throw new ScriptError(`Expected a value, found ${show(t)}.`, t.line)
  }
  const postfix = (): Expr => {
    let a = primary()
    for (;;) {
      const t = peek()
      if (is('[')) {
        i++
        const n = expr()
        need(']', 'after the number of bars')
        a = { k: 'hist', a, n, id: id++, line: t.line }
      } else if (t.t === 'dot') {
        i++
        need('(', `after “.${t.v}”`)
        a = given(t.v, [a], t.line)
      } else return a
    }
  }
  const unary = (): Expr => {
    const line = peek().line
    if (take('-')) return { k: 'un', op: '-', a: unary(), line }
    take('+')
    return postfix()
  }
  const mul = left(unary, ['*', '/', '%'])
  const add = left(mul, ['+', '-'])
  const cmp = left(add, ['<=', '>=', '==', '!=', '<', '>'])
  const not = (): Expr => {
    const line = peek().line
    return take('not') ? { k: 'un', op: 'not', a: not(), line } : cmp()
  }
  const and = left(not, ['and'])
  const or = left(and, ['or'])

  const endLine = () => {
    if (peek().t === 'nl') i++
    else if (peek().t !== 'end' && peek().t !== 'out') throw new ScriptError(`Unexpected ${show(peek())}.`, peek().line)
  }
  const block = (what: string): Stmt[] => {
    endLine()
    if (peek().t !== 'in') throw new ScriptError(`Indent the lines that belong to this “${what}”.`, peek().line)
    i++
    const body: Stmt[] = []
    while (peek().t !== 'out' && peek().t !== 'end') body.push(stmt())
    if (peek().t === 'out') i++
    return body
  }
  /** A block that may be left early. */
  const loop = (what: string): Stmt[] => {
    loops++
    const body = block(what)
    loops--
    return body
  }
  /** `[a, b] =` ahead, and the names in it. */
  const unpacked = (): string[] | null => {
    const names: string[] = []
    let k = i + 1
    for (;;) {
      if (toks[k]?.t !== 'name' || WORDS.has(toks[k].v)) return null
      names.push(toks[k++].v)
      if (toks[k]?.t === 'op' && toks[k].v === ',') k++
      else break
    }
    if (toks[k]?.v !== ']' || toks[k + 1]?.t !== 'op' || !['=', ':='].includes(toks[k + 1].v)) return null
    i = k + 2
    return names
  }
  const setOp = (): SetOp => {
    const v = toks[i++].v
    return v === ':=' ? '=' : (v as SetOp)
  }
  const ifStmt = (line: number): Stmt => {
    const c = expr()
    const then = block('if')
    let other: Stmt[] = []
    if (take('else')) {
      const l = peek().line
      other = take('if') ? [ifStmt(l)] : block('else')
    }
    return { k: 'if', c, then, other, line }
  }
  const stmt = (): Stmt => {
    const t = peek()
    const line = t.line
    if (t.t === 'in') throw new ScriptError('This line is indented, but nothing above it opens a block.', line)
    if (take('if')) return ifStmt(line)
    if (is('else')) throw new ScriptError('This “else” has no “if” above it.', line)
    if (take('for')) {
      const name = ident('after “for”')
      if (take('in')) return { k: 'each', name, list: expr(), body: loop('for'), id: id++, line }
      need('=', 'after the loop’s name')
      const from = expr()
      need('to', 'between the loop’s first and last number')
      const to = expr()
      return { k: 'for', name, from, to, by: take('by') ? expr() : null, body: loop('for'), id: id++, line }
    }
    if (take('var')) {
      const name = ident('after “var”')
      need('=', 'after the name')
      const e = expr()
      endLine()
      return { k: 'var', name, e, line }
    }
    if (take('fn')) {
      const name = ident('after “fn”')
      if (name.includes('.')) throw new ScriptError(`A function’s name has no dot in it: “${name}”.`, line)
      if (inFn) throw new ScriptError('A function cannot be made inside another.', line)
      need('(', 'after the function’s name')
      const params: Param[] = []
      while (!is(')')) {
        const p = ident('for the argument')
        const or = take('=') || take(':') ? expr() : null
        if (!or && params.some((x) => x.or)) throw new ScriptError(`“${p}” needs a value to fall back on, since one before it has one.`, line)
        if (params.some((x) => x.name === p)) throw new ScriptError(`${name} has two arguments called “${p}”.`, line)
        params.push({ name: p, or })
        if (!take(',')) break
      }
      need(')', 'after the arguments')
      let body: Stmt[]
      if (take('=')) {
        body = [{ k: 'return', e: expr(), line }]
        endLine()
      } else {
        if (peek().t !== 'nl') throw new ScriptError(`Expected “=” and what ${name} gives back, or an indented block, found ${show(peek())}.`, line)
        const outer = loops
        inFn = true
        loops = 0
        body = block('fn')
        inFn = false
        loops = outer
      }
      return { k: 'fn', name, params, body, line }
    }
    const op = toks[i + 1]
    const sets = op?.t === 'op' && ASSIGN.includes(op.v)
    if (t.t === 'name' && !WORDS.has(t.v) && sets) {
      i++
      const how = setOp()
      if (t.v.includes('.')) throw new ScriptError(`“${t.v}” belongs to a library: it can be read, not set.`, line)
      const e = expr()
      endLine()
      return { k: 'set', name: t.v, op: how, e, line }
    }
    if (t.t === 'name' && !sets) {
      const alone = op?.t === 'nl' || op?.t === 'end' || op?.t === 'out'
      if (t.v === 'while') {
        i++
        return { k: 'while', c: expr(), body: loop('while'), id: id++, line }
      }
      if ((t.v === 'break' || t.v === 'continue') && alone) {
        if (!loops) throw new ScriptError(`“${t.v}” belongs inside a loop.`, line)
        i++
        endLine()
        return { k: t.v, line }
      }
      if (t.v === 'return') {
        if (!inFn) throw new ScriptError('“return” belongs inside a function.', line)
        i++
        const e = alone ? null : expr()
        endLine()
        return { k: 'return', e, line }
      }
      if (t.v === 'use' && op?.t === 'str') {
        i += 2
        const as = take('as') ? ident('after “as”') : null
        if (as?.includes('.')) throw new ScriptError(`“${as}”: a library’s short name has no dot in it.`, line)
        endLine()
        return { k: 'use', library: op.v.trim(), as, line }
      }
    }
    const names = t.t === 'op' && t.v === '[' ? unpacked() : null
    if (names) {
      const e = expr()
      endLine()
      return { k: 'unpack', names, e, line }
    }
    const e = expr()
    if (e.k === 'hist' && peek().t === 'op' && ASSIGN.includes(peek().v)) {
      const how = setOp()
      const v = expr()
      endLine()
      return { k: 'put', list: e.a, at: e.n, op: how, e: v, line }
    }
    endLine()
    return { k: 'expr', e, line }
  }
  const out: Stmt[] = []
  while (peek().t !== 'end') out.push(stmt())
  return out
}

/** The libraries a script names, without running it. */
export function librariesOf(src: string): string[] {
  return [...new Set([...src.matchAll(/^\s*use\s+(?:"([^"\n]*)"|'([^'\n]*)')/gm)].map((m) => (m[1] ?? m[2]).trim()).filter(Boolean))]
}

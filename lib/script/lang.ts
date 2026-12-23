/**
 * QRDX Script: a small language for chart indicators and strategies, read top to bottom once per
 * bar. This file turns text into a tree; lib/script/run.ts walks it. There is no `eval` and no way
 * out of the language: a script can compute, plot and signal, and nothing else. It cannot reach the
 * page, the network, the wallet or an order.
 *
 *   fast = ema(close, input("Fast", 9))
 *   slow = ema(close, input("Slow", 21))
 *   plot(fast, "Fast")
 *   if crossover(fast, slow)
 *     buy("Cross up", stop: close - 2 * atr(14))
 *
 * Blocks are indented. `x[1]` is x one bar ago. `var x = 0` keeps x from bar to bar.
 */

export class ScriptError extends Error {
  constructor(message: string, public readonly line: number) {
    super(message)
    this.name = 'ScriptError'
  }
}

export type Expr =
  | { k: 'num'; v: number; line: number }
  | { k: 'str'; v: string; line: number }
  | { k: 'bool'; v: boolean; line: number }
  | { k: 'na'; line: number }
  | { k: 'name'; name: string; line: number }
  | { k: 'un'; op: '-' | 'not'; a: Expr; line: number }
  | { k: 'bin'; op: string; a: Expr; b: Expr; line: number }
  | { k: 'cond'; c: Expr; a: Expr; b: Expr; line: number }
  | { k: 'hist'; a: Expr; n: Expr; id: number; line: number }
  | { k: 'call'; fn: string; args: Expr[]; named: Record<string, Expr>; id: number; line: number }

export type Stmt =
  | { k: 'set'; name: string; op: '=' | '+=' | '-='; e: Expr; line: number }
  | { k: 'var'; name: string; e: Expr; line: number }
  | { k: 'fn'; name: string; params: string[]; e: Expr; line: number }
  | { k: 'if'; c: Expr; then: Stmt[]; other: Stmt[]; line: number }
  | { k: 'for'; name: string; from: Expr; to: Expr; body: Stmt[]; line: number }
  | { k: 'expr'; e: Expr; line: number }

interface Token {
  t: 'num' | 'str' | 'name' | 'op' | 'nl' | 'in' | 'out' | 'end'
  v: string
  line: number
}

const OPS = ['==', '!=', '<=', '>=', ':=', '+=', '-=', '+', '-', '*', '/', '%', '<', '>', '=', '(', ')', '[', ']', ',', '?', ':']
const WORDS = new Set(['if', 'else', 'for', 'to', 'var', 'fn', 'and', 'or', 'not', 'true', 'false', 'na'])
export const KEYWORDS = [...WORDS]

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
  const peek = () => toks[i]
  const is = (v: string) => toks[i].t !== 'str' && toks[i].v === v
  const take = (v: string) => (is(v) ? (i++, true) : false)
  const show = (t: Token) => (t.t === 'nl' || t.t === 'end' ? 'the end of the line' : t.t === 'in' ? 'an indented line' : t.t === 'out' ? 'the end of the block' : `“${t.v}”`)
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
  const primary = (): Expr => {
    const t = toks[i++]
    if (t.t === 'num') return { k: 'num', v: Number(t.v), line: t.line }
    if (t.t === 'str') return { k: 'str', v: t.v, line: t.line }
    if (t.v === '(' && t.t === 'op') {
      const e = expr()
      need(')', 'to close the bracket')
      return e
    }
    if (t.t === 'name') {
      if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true', line: t.line }
      if (t.v === 'na' && !is('(')) return { k: 'na', line: t.line }
      if (WORDS.has(t.v) && t.v !== 'na') throw new ScriptError(`“${t.v}” cannot be used as a value.`, t.line)
      if (!take('(')) return { k: 'name', name: t.v, line: t.line }
      const args: Expr[] = []
      const named: Record<string, Expr> = {}
      const callId = id++
      while (!is(')')) {
        const [a, b] = [toks[i], toks[i + 1]]
        if (a.t === 'name' && b.t === 'op' && (b.v === ':' || b.v === '=')) {
          i += 2
          named[a.v] = expr()
        } else {
          if (Object.keys(named).length) throw new ScriptError('Named arguments come after the others.', a.line)
          args.push(expr())
        }
        if (!take(',')) break
      }
      need(')', `after the arguments of ${t.v}`)
      return { k: 'call', fn: t.v, args, named, id: callId, line: t.line }
    }
    throw new ScriptError(`Expected a value, found ${show(t)}.`, t.line)
  }
  const postfix = (): Expr => {
    let a = primary()
    while (is('[')) {
      const line = toks[i++].line
      const n = expr()
      need(']', 'after the number of bars')
      a = { k: 'hist', a, n, id: id++, line }
    }
    return a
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
      need('=', 'after the loop’s name')
      const from = expr()
      need('to', 'between the loop’s first and last number')
      return { k: 'for', name, from, to: expr(), body: block('for'), line }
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
      need('(', 'after the function’s name')
      const params: string[] = []
      while (!is(')')) {
        params.push(ident('for the argument'))
        if (!take(',')) break
      }
      need(')', 'after the arguments')
      need('=', 'before what the function returns')
      const e = expr()
      endLine()
      return { k: 'fn', name, params, e, line }
    }
    const op = toks[i + 1]
    if (t.t === 'name' && !WORDS.has(t.v) && op.t === 'op' && ['=', ':=', '+=', '-='].includes(op.v)) {
      i += 2
      const e = expr()
      endLine()
      return { k: 'set', name: t.v, op: op.v === ':=' ? '=' : (op.v as '=' | '+=' | '-='), e, line }
    }
    const e = expr()
    endLine()
    return { k: 'expr', e, line }
  }
  const out: Stmt[] = []
  while (peek().t !== 'end') out.push(stmt())
  return out
}

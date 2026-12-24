import { describe, expect, it } from 'vitest'
import { complete, functionsIn, helpAt, indentAfter, means, shiftLines, stepsOver, toggleComment, type Edit } from '@/lib/script/assist'
import { highlight } from '@/lib/script/highlight'
import { LIBRARIES } from '@/lib/script/library'
import { FUNCTIONS, run } from '@/lib/script/run'
import { fromHash, librariesFor, toHash } from '@/lib/script/share'
import { sweep, valuesOf } from '@/lib/script/sweep'

const known = { libraries: [...LIBRARIES, { name: 'mine', about: 'My own', source: '// Twice x.\nfn twice(x) = x * 2' }], markets: ['BTC', 'ETH'] }
/** The caret is where the bar is: `plot(em|`. */
const at = (s: string) => [s.replace('|', ''), s.indexOf('|')] as const
const offers = (s: string, asked = false) => complete(...at(s), known, asked)?.list.map((x) => x.label) ?? []
const help = (s: string) => {
  const h = helpAt(...at(s), known)
  return h && { name: h.name, on: h.parts.find((p) => p.on)?.text }
}

describe('what could come next', () => {
  it('offers functions, names and words, those that begin that way first', () => {
    expect(offers('plot(em|')[0]).toBe('ema')
    expect(offers('fast = ema(close, 9)\nplot(fa|')[0]).toBe('fast')
    expect(offers('fn mid(a, b) = (a + b) / 2\nplot(mi|')[0]).toBe('mid')
    expect(offers('clo|')).toContain('close')
    expect(offers('whi|')).toContain('while')
  })

  it('offers a call’s options while its arguments are typed', () => {
    expect(offers('buy("Up", st|')[0]).toBe('stop:')
    expect(offers('plot(close, col|')[0]).toBe('color:')
    expect(offers('buy(stop: cl|')).not.toContain('stop:')
  })

  it('offers libraries, what is in them, and texts a function knows', () => {
    expect(offers('use "|')).toEqual([...LIBRARIES.map((l) => l.name), 'mine'])
    expect(offers('use "mine" as m\nplot(m.|')).toEqual(['twice'])
    expect(offers('use "mine"\nplot(twi|')).toEqual(['twice'])
    expect(offers('plot(higher("|')).toContain('4h')
    expect(offers('plot(market("e|')).toEqual(['ETH'])
    expect(offers('plot(close, color: "gr|')).toEqual(['green', 'gray'])
  })

  it('stays out of comments, plain texts, numbers and new names', () => {
    for (const s of ['// em|', 'plot(close, "em|', 'x = 12|', 'fn em|', 'var em|', 'x = 1\n|']) expect([s, offers(s)]).toEqual([s, []])
    expect(offers('x = 1\n|', true).length).toBeGreaterThan(5)
  })

  it('puts the caret where the arguments go', () => {
    const got = (s: string) => complete(...at(s), known)!.list[0]
    expect(got('ema|')).toMatchObject({ insert: 'ema()', back: 1 })
    expect(got('vwa|')).toMatchObject({ insert: 'vwap()', back: 0 })
    expect(got('rs|(close, 14)')).toMatchObject({ insert: 'rsi' })
  })
})

describe('what a call takes', () => {
  it('follows the argument being written', () => {
    expect(help('x = ema(|')).toEqual({ name: 'ema', on: 'x' })
    expect(help('x = ema(max(1, 2), |')).toEqual({ name: 'ema', on: 'bars' })
    expect(help('buy("Up, then", stop: low - |')).toEqual({ name: 'buy', on: 'stop:' })
    expect(help('x = max(1, 2, 3, |')).toEqual({ name: 'max', on: '…' })
    expect(help('fn mid(a, b = 2) = a\nx = mid(1, |')).toEqual({ name: 'mid', on: 'b = 2' })
    expect(help('use "mine" as m\nx = m.twice(|')).toEqual({ name: 'twice', on: 'x' })
  })

  it('or what the word at the caret is', () => {
    expect(help('x = cl|ose')).toEqual({ name: 'close', on: undefined })
    expect(help('x = sm|a(close, 3)')).toEqual({ name: 'sma', on: undefined })
    expect(help('// ema(|')).toBeNull()
  })

  it('reads the functions of a text with what is written above them', () => {
    expect(functionsIn('// Halves x,\n// always.\nfn half(x)\n  x / 2')).toEqual([{ name: 'half', sig: 'half(x)', about: 'Halves x, always.' }])
    for (const l of LIBRARIES) for (const f of functionsIn(l.source)) expect([l.name, f.name, f.sig.length > 0]).toEqual([l.name, f.name, true])
  })
})

describe('edits to lines', () => {
  const apply = (s: string, e: Edit) => s.slice(0, e.from) + e.text + s.slice(e.to)

  it('step in after a line that opens a block, and back out after one that leaves it', () => {
    expect(['if a', '  else', 'for k = 1 to 3', 'while x // go', 'fn f(a)', 'fn f(a) = a', '    return a', 'x = 1', '  x = 1'].map((l) => indentAfter(l).length)).toEqual([2, 4, 2, 2, 2, 0, 2, 0, 2])
  })

  it('comment out what is selected, and bring it back', () => {
    const s = 'if a\n  b = 1\n\nc = 2'
    const off = toggleComment(s, 2, 9)
    expect(apply(s, off)).toBe('// if a\n//   b = 1\n\nc = 2')
    const t = apply(s, off)
    expect(apply(t, toggleComment(t, 0, 15))).toBe(s)
    expect(apply(s, shiftLines(s, 0, 9, false))).toBe('  if a\n    b = 1\n\nc = 2')
    expect(apply(s, shiftLines(s, 6, 6, true))).toBe('if a\nb = 1\n\nc = 2')
  })
})

describe('colours', () => {
  const kinds = (s: string) => highlight(s).filter((t) => t.text.trim()).map((t) => [t.text.trim(), t.kind])

  it('give back the text as it was, and tell a call from a name', () => {
    const src = 'use "filters" as f\nsize = 3 // three\nwhile size > 0\n  size -= 1\nplot(f.kalman(close), color: "red")'
    expect(highlight(src).map((t) => t.text).join('')).toBe(src)
    expect(kinds('size(xs)')[0]).toEqual(['size', 'function'])
    expect(kinds('size = 3')[0][1]).toBe('plain')
    expect(kinds('while true')).toEqual([['while', 'keyword'], ['true', 'keyword']])
    expect(kinds('by = 3')[0][1]).toBe('plain')
    expect(kinds('fn mine(x) = x\nmine(3)').filter(([t]) => t === 'mine')).toEqual([['mine', 'function'], ['mine', 'function']])
  })
})

describe('trying a range', () => {
  const bars = Array.from({ length: 200 }, (_, i) => {
    const f = (k: number) => 100 + 10 * Math.sin(k / 6)
    return { t: i * 3600, o: f(i - 1), h: Math.max(f(i - 1), f(i)) + 1, l: Math.min(f(i - 1), f(i)) - 1, c: f(i), v: 1 }
  })
  const src = 'n = input("Length", 10, min: 2, max: 60)\nif crossover(close, sma(close, n))\n  buy()\nif crossunder(close, sma(close, n))\n  exit()'

  it('spreads values over a setting’s range, on its steps', () => {
    const of = (x: string) => valuesOf(run(`x = input("X", ${x})\nplot(1)`, bars.slice(0, 1)).inputs[0], 5)
    expect(of('10, min: 2, max: 60')).toEqual([2, 17, 32, 47])
    expect(of('0.5, min: 0, max: 1, step: 0.25')).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(of('true')).toEqual([false, true])
    expect(of('"a", options: ["a", "b"]')).toEqual(['a', 'b'])
    expect(of('"free"')).toEqual([])
    expect(of('20').length).toBeGreaterThan(3)
  })

  it('gives what a single run gives at each', () => {
    const got = sweep(src, bars, { fee: 0.001 }, 'Length', [5, 20])!
    expect(got.map((g) => g.value)).toEqual([5, 20])
    expect(got[1].net).toBe(run(src, bars, { fee: 0.001, inputs: { Length: 20 } }).report!.net)
    expect(sweep('plot(close)', bars, {}, 'Length', [1])).toBeNull()
  })
})

describe('finding a function by what people call it', () => {
  const find = (q: string) => FUNCTIONS.filter((f) => means(f.name, f.about, q)).map((f) => f.name)
  it('knows words the reference does not use', () => {
    expect(find('yesterday')).toContain('higher')
    expect(find('trailing stop')).toEqual(expect.arrayContaining(['buy', 'protect']))
    expect(find('bollinger')).toContain('bb')
    expect(find('table')).toContain('stat')
    expect(find('nonsense')).toEqual([])
  })
})

describe('a closing bracket typed where one is already', () => {
  const over = (s: string, key = ')') => stepsOver(...at(s), key)
  it('steps over it when the line is in balance', () => {
    expect(over('x = 1\nplot(ema(close, 9|))\ny = 2')).toBe(true)
    expect(over('xs[0|]', ']')).toBe(true)
    expect(over('mark(up, "a (", color: "red"|) // done (')).toBe(true)
  })
  it('writes one where it is missing', () => {
    expect(over('plot(ema(close, 9|)')).toBe(false)
    expect(over('plot(close|')).toBe(false)
    expect(over('plot(\n  close|)')).toBe(false)
    expect(over('plot(close|)', 'x')).toBe(false)
  })
})

describe('a script in a link, with its libraries', () => {
  const own = { tools: 'use "base"\nfn a(x) = b(x)', base: 'fn b(x) = x', other: 'fn c(x) = x' }

  it('carries those it uses, and those they use', async () => {
    const source = 'use "Tools"\nuse "filters"\nplot(a(close))'
    const libs = librariesFor(source, own)
    expect(Object.keys(libs)).toEqual(['tools', 'base'])
    const got = await fromHash(await toHash({ name: 'Mine', source, libs }))
    expect(got).toEqual({ name: 'Mine', source, libs })
    expect(run(got!.source, [{ t: 0, o: 1, h: 1, l: 1, c: 1, v: 1 }], { libraries: got!.libs }).ok).toBe(true)
  })

  it('leaves out what is not a library', async () => {
    const got = await fromHash(await toHash({ name: 'Mine', source: 'plot(close)', libs: { big: 'x'.repeat(30_000), ok: 'fn a(x) = x' } }))
    expect(got!.libs).toEqual({ ok: 'fn a(x) = x' })
  })
})

import { describe, expect, it } from 'vitest'
import type { Bar } from '@/lib/chart/indicators'
import { LIBRARIES } from '@/lib/script/library'
import { run, type RunOptions } from '@/lib/script/run'

const flat = (closes: number[], step = 60): Bar[] => closes.map((c, i) => ({ t: i * step, o: closes[i - 1] ?? c, h: Math.max(c, closes[i - 1] ?? c), l: Math.min(c, closes[i - 1] ?? c), c, v: 1 }))
const five = flat([1, 2, 3, 4, 5])
const plots = (src: string, b = five, opts: RunOptions = {}) => {
  const r = run(src, b, opts)
  expect(r.error).toBeUndefined()
  return r.plots.map((p) => p.values)
}
const values = (src: string, b = five, opts: RunOptions = {}) => plots(src, b, opts)[0]
const fault = (src: string, opts: RunOptions = {}) => run(src, five, opts).error

describe('functions of several lines', () => {
  it('take defaults, arguments by name, and give back early', () => {
    const f = 'fn band(x, n = 2, up = true)\n  a = sma(x, n)\n  if na(a)\n    return 0\n  return up ? a + 1 : a - 1\n'
    expect(values(`${f}plot(band(close))`)).toEqual([0, 2.5, 3.5, 4.5, 5.5])
    expect(values(`${f}plot(band(close, up: false, n: 1))`)).toEqual([0, 1, 2, 3, 4])
  })

  it('give their last line’s value without a return', () => {
    expect(values('fn half(x)\n  y = x / 2\n  y\nplot(half(close))')).toEqual([0.5, 1, 1.5, 2, 2.5])
  })

  it('remember by where they are called from', () => {
    const f = 'fn tally(step)\n  var n = 0\n  n += step\n  return n\n'
    expect(plots(`${f}plot(tally(1))\nplot(tally(10))`)).toEqual([[1, 2, 3, 4, 5], [10, 20, 30, 40, 50]])
    expect(values('fn twice(x)\n  y = x * 2\n  return y[1]\nplot(twice(close))')).toEqual([null, 2, 4, 6, 8])
  })

  it('can call themselves, and be values', () => {
    expect(values('fn fact(n) = n <= 1 ? 1 : n * fact(n - 1)\nplot(fact(5))')[0]).toBe(120)
    expect(values('average = bar_index > 100 ? ema : sma\nplot(average(close, 2))')).toEqual([null, 1.5, 2.5, 3.5, 4.5])
  })

  it('keep their names to themselves', () => {
    expect(values('x = 5\nfn f(y)\n  x = y\n  return x\nz = f(1)\nplot(x)')[0]).toBe(5)
  })

  it('a script’s own function wins over a built-in one of the same name', () => {
    expect(values('fn zscore(x) = x + 100\nplot(zscore(close))')[0]).toBe(101)
  })

  it('built in, take their values by name too', () => {
    expect(values('plot(sma(close, bars: 2))')).toEqual([null, 1.5, 2.5, 3.5, 4.5])
    expect(values('plot(nz(close[1], or: 9) + round(x: 1.234, places: 1))')[0]).toBeCloseTo(10.2, 9)
    expect(fault('plot(sma(bars: 2))')?.message).toMatch(/missing “x”/)
    expect(run('plot(sma(close, 2, bars: 3))', five).warnings[0]).toMatch(/twice/)
  })

  it('are skipped on the side a choice does not take, unless that side has to remember', () => {
    expect(values('var xs = []\nn = close > 3 ? size(push(xs, 1)) : 0\nplot(size(xs))')).toEqual([0, 0, 0, 1, 2])
    expect(values('plot(close > 3 ? sma(close, 3) : 0)')).toEqual([0, 0, 0, 3, 4])
    expect(values('var n = 0\nfn hit(a) = a > 2\nok = close > 1 and hit(close)\nplot(ok ? 1 : 0)')).toEqual([0, 0, 1, 1, 1])
  })

  it('can be written after what they work on', () => {
    expect(values('plot(close.sma(2).round(1))')).toEqual([null, 1.5, 2.5, 3.5, 4.5])
  })
})

describe('loops and lists', () => {
  it('count up, down and by steps', () => {
    expect(values('s = 0\nfor k = 10 to 0 by -5\n  s = s * 100 + k\nplot(s)')[0]).toBe(100500)
    expect(values('s = 0\nfor k = 0 to 1 by 0.25\n  s += k\nplot(s)')[0]).toBe(2.5)
  })

  it('go through lists, with break and continue', () => {
    expect(values('s = 0\nfor x in [1, 2, 3, 4, 5]\n  if x == 2\n    continue\n  if x == 5\n    break\n  s += x\nplot(s)')[0]).toBe(8)
    expect(values('n = 0\nwhile true\n  n += 1\n  if n >= 7\n    break\nplot(n)')[0]).toBe(7)
  })

  it('give each turn its own memory', () => {
    const [a, b, c, d] = plots('for n in [2, 3]\n  plot(sma(close, n), "SMA " + n)\nplot(sma(close, 2))\nplot(sma(close, 3))')
    expect([a, b]).toEqual([c, d])
  })

  it('take lists apart, and change what is in them', () => {
    expect(values('[a, b] = [close, open]\n[b, a] = [a, b]\nplot(b - a)')).toEqual([0, 1, 1, 1, 1])
    expect(values('xs = [1, 2, 3]\nxs[1] = 10\nxs[-1] += 4\nplot(total(xs))')[0]).toBe(18)
    expect(values('g = [[1, 2], [3, 4]]\ng[1][0] = 9\nplot(g[1][0] + g[0][1])')[0]).toBe(11)
  })

  it('keep a list from bar to bar with var', () => {
    expect(values('var seen = []\npush(seen, close)\nif size(seen) > 3\n  shift(seen)\nplot(total(seen))')).toEqual([1, 3, 6, 9, 12])
  })

  it('leave words that are not reserved free to use', () => {
    expect(values('step = 2\nby = 3\nin = 4\nas = 5\nplot(step + by + in + as)')[0]).toBe(14)
  })
})

describe('libraries', () => {
  const libraries = { mine: 'fn double(x) = x * 2\nfn hidden_sum(x)\n  var s = 0\n  s += x\n  return s', other: 'use "mine"\nfn four(x) = double(double(x))' }

  it('are used by name, or behind one', () => {
    expect(values('use "mine"\nplot(double(close))', five, { libraries })[1]).toBe(4)
    expect(values('use "mine" as m\nfn double(x) = x\nplot(m.double(close) + double(close))', five, { libraries })[1]).toBe(6)
    expect(values('use "other"\nplot(four(close))', five, { libraries })[1]).toBe(8)
    expect(values('use "Mine"\nplot(hidden_sum(close))', five, { libraries })).toEqual([1, 3, 6, 10, 15])
  })

  it('that are missing, broken or go in circles say so', () => {
    expect(fault('use "filtres"')).toMatchObject({ line: 1, message: expect.stringContaining('“filters”') })
    expect(fault('x = 1\nuse "bad"\nplot(f(1))', { libraries: { bad: 'fn f(x)\n  y = x\n  return zz' } })).toMatchObject({ library: 'bad', line: 3 })
    expect(fault('use "a"', { libraries: { a: 'use "b"\nfn f(x) = x', b: 'use "a"\nfn g(x) = x' } })?.message).toMatch(/each other|itself/)
  })

  it('that come with it each run, and their functions can all be called', () => {
    const b = flat(Array.from({ length: 200 }, (_, i) => 100 + 10 * Math.sin(i / 7) + i * 0.05), 3600)
    for (const l of LIBRARIES) {
      const fns = [...l.source.matchAll(/^fn (\w+)\(([^)]*)\)/gm)]
      expect(fns.length).toBeGreaterThan(3)
      const src = `use "${l.name}" as lib\n${fns.map(([, name, params], k) => `v${k} = lib.${name}(${params.split(',').filter((p) => p.trim() && !p.includes('=')).map(() => 'close').join(', ')})\nprint(v${k}, "${name}")`).join('\n')}`
      const r = run(src, b)
      expect([l.name, r.error, r.warnings]).toEqual([l.name, undefined, []])
      for (const [, name] of fns) expect([name, r.prints.filter((p) => p.text.startsWith(name)).at(-1)?.text]).not.toEqual([name, undefined])
    }
  })
})

describe('what it draws', () => {
  it('lines, boxes and labels, each moved by its id', () => {
    const r = run('line(0, low, bar_index, high, id: "a", color: "green", width: 2, style: "dash")\nbox(bar_index - 1, high, bar_index, low, "B", id: "b" + bar_index)\nlabel(bar_index, high, "L")\nif last_bar\n  erase("b2")', five)
    expect(r.error).toBeUndefined()
    const by = (k: string) => r.shapes.filter((s) => s.kind === k)
    expect(by('line')).toHaveLength(1)
    expect(by('line')[0]).toMatchObject({ from: { bar: 0 }, to: { bar: 4, v: 5 }, color: 'bid', width: 2, dash: true })
    expect(by('box')).toHaveLength(4)
    expect(by('label')).toHaveLength(5)
  })

  it('fills, shades, paints and figures', () => {
    const r = run('fill(open, close, color: "green")\nshade(close > 3, color: "red")\npaint(close > 4, color: "blue")\nstat("Close", close, color: "green")\nmark(close == 3, "Here", shape: "up")', five)
    expect(r.bands[0].a).toHaveLength(5)
    expect(r.shades[0].colors.map((c) => c !== null)).toEqual([false, false, false, true, true])
    expect(r.paint).toEqual([null, null, null, null, '#3b82f6'])
    expect(r.stats).toEqual([{ name: 'Close', value: '5', color: 'bid' }])
    expect(r.marks).toEqual([{ t: 120, text: 'Here', above: false, color: expect.any(String), shape: 'up' }])
  })

  it('takes texts, choices and groups as settings', () => {
    const src = 'k = input("Average", "ema", options: ["sma", "ema"], group: "Lines", about: "Which")\nt = input("Note", "hi")\nplot(ma(close, 2, k))\nprint(t)'
    const r = run(src, five, { inputs: { Average: 'sma', Note: 'there' } })
    expect(r.inputs[0]).toMatchObject({ options: ['sma', 'ema'], value: 'sma', default: 'ema', group: 'Lines', about: 'Which' })
    expect(r.prints[0].text).toBe('there')
    // A value that is not one of the choices is not taken.
    expect(run(src, five, { inputs: { Average: 'nope' } }).inputs[0].value).toBe('ema')
  })

  it('writes to the console with its bar and line', () => {
    expect(run('x = 1\nprint(close, "Close")', five).prints.at(-1)).toEqual({ t: 240, bar: 4, line: 2, text: 'Close 5' })
  })
})

describe('mistakes', () => {
  it.each<[string, string, RegExp]>([
    ['an option that does not exist', 'plot(close, colour: "red")', /color/],
    ['a value too many', 'x = rsi(close, 14, 3)\nplot(x)', /rsi/],
    ['a memory function that would miss bars', 'x = 0\nif close > 2\n  x = ema(close, 3)\nplot(x)', /misses bars|Compute it above/],
  ])('warns about %s', (_, src, want) => {
    const r = run(src, five)
    expect(r.ok).toBe(true)
    expect(r.warnings.join(' ')).toMatch(want)
  })

  it.each<[string, string, RegExp]>([
    ['a missing argument', 'plot(ema(close))', /missing an argument/],
    ['break outside a loop', 'break', /loop/],
    ['return outside a function', 'return 1', /function|fn/],
    ['the same function twice', 'fn f(x) = x\nfn f(y) = y', /already/],
    ['a list used where a length goes', 'plot(sma(close, [1]))', /whole number/],
    ['a list that grows without end', 'var a = []\nwhile true\n  push(a, 1)', /10,000|too much work/],
    ['a text that doubles without end', 's = "ab"\nfor k = 1 to 60\n  s = s + s\nprint(s)', /./],
    ['a runaway while', 'while true\n  x = 1', /too much work/],
  ])('stops at %s', (_, src, want) => {
    const r = run(src, five)
    if (r.ok) expect(r.prints.every((p) => p.text.length <= 1_100)).toBe(true)
    else expect(r.error!.message).toMatch(want)
  })

  it('stays within its limits on what it draws', () => {
    const b = flat(Array.from({ length: 500 }, (_, i) => 100 + (i % 7)))
    const r = run('for k = 1 to 5\n  label(bar_index, high, "x" + k)\n  print(k)\n  mark(true, "m" + k)', b)
    expect(r.ok).toBe(true)
    expect(r.shapes.length).toBeLessThanOrEqual(300)
    expect(r.prints.length).toBeLessThanOrEqual(300)
    expect(r.marks.length).toBeLessThanOrEqual(1_000)
  })
})

import { describe, expect, it } from 'vitest'
import type { Bar } from '@/lib/chart/indicators'
import { FUNCTIONS, run, VARIABLES } from '@/lib/script/run'
import { shapeOf } from '@/lib/script/fn'

/** A repeatable market with tails and volume. */
const bars: Bar[] = Array.from({ length: 300 }, (_, i) => {
  const f = (k: number) => 100 + 12 * Math.sin(k / 9) + 3 * Math.sin(k / 2.3) + k * 0.02
  const [o, c] = [f(i - 1), f(i)]
  return { t: i * 3600, o, c, h: Math.max(o, c) + 1 + Math.sin(i / 3) ** 2, l: Math.min(o, c) - 1 - Math.cos(i / 5) ** 2, v: 10 + 6 * Math.sin(i / 4) + 3 * Math.cos(i / 1.7) }
})
const lines = (src: string, b = bars, opts = {}) => {
  const r = run(src, b, opts)
  expect([src, r.error]).toEqual([src, undefined])
  return r.plots.map((p) => p.values)
}
/** One expression's value on the last bar. */
const now = (x: string, b = bars.slice(0, 3)) => lines(`plot(${x})`, b)[0].at(-1)
const said = (x: string, b = bars.slice(0, 3)) => run(`print(${x})`, b).prints.at(-1)?.text

describe('built-in functions', () => {
  // Worked out by TA-Lib 0.8.4, and by the ta and pandas packages where it has no such function.
  it.each<[string, [number, number]]>([
    ['dema(close, 10)', [118.28563, 97.573011]],
    ['tema(close, 10)', [116.8514, 95.947812]],
    ['hma(close, 16)', [119.43838, 96.039672]],
    ['kama(close, 10)', [118.15155, 98.782188]],
    ['vwma(close, 20)', [109.57429, 105.27288]],
    ['linreg(close, 14)', [119.64045, 95.467177]],
    ['slope(close, 14)', [0.63375822, -1.6525573]],
    ['psar()', [120.72132, 104.61734]],
    ['adx(14)', [50.432272, 44.914487]],
    ['cci(20)', [35.134747, -115.90663]],
    ['willr(14)', [-37.857914, -94.292718]],
    ['mfi(14)', [73.972908, 8.719685]],
    ['trix(close, 10)', [0.79928944, -0.63220798]],
    ['ppo(close, 12, 26)', [3.7357661, -2.9199027]],
    ['uo()', [49.408824, 34.557513]],
    ['natr(14)', [3.6842597, 4.1897039]],
    ['variance(close, 20)', [35.596224, 45.633253]],
    ['correlation(high, low, 20)', [0.99110358, 0.98611715]],
    ['tsi(close, 25, 13)', [51.899892, -37.755196]],
    ['cmf(20)', [0.22284911, -0.26445824]],
    ['force(13)', [1.9273554, -13.32392]],
    ['percentile(close, 21, 75)', [117.61801, 114.45688]],
    ['median(close, 21)', [113.43173, 113.57316]],
    ['zscore(close, 20)', [0.43496939, -1.5488563]],
    ['stochrsi(close, 14, 14)', [0, 1.393506]],
    ['obv()', [63.311119, -107.36306]],
    ['adl()', [45.999166, -8.0876285]],
  ])('%s agrees with other libraries', (x, [last, before]) => {
    const v = lines(`plot(${x})`)[0]
    expect(v.at(-1)! / (last || 1)).toBeCloseTo(last ? 1 : 0, 5)
    expect(v.at(-40)! / before).toBeCloseTo(1, 5)
  })

  it.each<[string, number[]]>([
    ['macd(close, 12, 26, 9)', [4.1489909, 4.2149377, -0.065946843]],
    ['bb(close, 20, 2)', [124.19583, 112.26332, 100.3308]],
    ['aroon(14)', [71.428571, 0]],
    ['dmi(14)', [16.903906, 10.361345, 50.432272]],
    ['vortex(14)', [1.1582278, 0.8352117]],
    ['donchian(20)', [121.41671, 111.61763, 101.81855]],
  ])('%s gives a list of them', (x, want) => {
    const got = lines(`xs = ${x}\n${want.map((_, k) => `plot(xs[${k}])`).join('\n')}`).map((v) => v.at(-1)!)
    got.forEach((v, k) => expect(v).toBeCloseTo(want[k], 3))
  })

  it('gives the same whether it is run whole or bar by bar: nothing looks ahead', () => {
    const calls = FUNCTIONS.filter((f) => f.keeps && !['higher', 'market', 'map', 'filter', 'reduce', 'last', 'ma'].includes(f.name)).map((f) => {
      const args = /\((.*)\)/.exec(f.sig)![1].split(', ').filter((a) => a && !a.includes('=') && !a.endsWith(':'))
      const given = args.map((a) => ({ x: 'close', a: 'close', b: 'open', cond: 'close > open', bars: '10', fast: '5', slow: '12', long: '20', short: '8', mult: '2', left: '3', right: '3', p: '30', rsi_bars: '9' })[a] ?? 'close')
      return `${f.name}(${given.join(', ')})`
    })
    expect(calls.length).toBeGreaterThan(60)
    const src = (x: string) => `v = ${x}\nplot(size(str(v)) > 0 and contains([${'"'}bb${'"'}, "macd", "dmi", "aroon", "vortex", "donchian", "keltner", "ichimoku", "valuearea"], "${x.split('(')[0]}") ? v[0] : v)`
    for (const x of calls) {
      const whole = lines(src(x))[0]
      expect([x, whole.some((v) => v !== null)]).toEqual([x, true])
      const part = lines(src(x), bars.slice(0, 180))[0]
      expect([x, part]).toEqual([x, whole.slice(0, 180)])
    }
  })

  it('does sums on numbers, and on lists', () => {
    expect(now('min(3, 1, 2) + max(4, 9) + avg(1, 2, 3)')).toBe(12)
    expect(now('min([3, 1, 2]) + max([4, 9]) + median([5, 1, 3])')).toBe(13)
    expect(now('clamp(12, 0, 10) + round(2.345, 2) + snap(103, 25)')).toBeCloseTo(112.35, 9)
    expect(now('percent(110, 100) + pow(2, 3) + sign(-4)')).toBeCloseTo(17, 9)
    expect(now('between(5, 9, 1) ? 1 : 0')).toBe(1)
    expect(now('sqrt(-1)')).toBeNull()
    expect(now('1 / 0')).toBeNull()
  })

  it('works with texts and lists', () => {
    expect(said('str(3.14159, 2) + " " + upper("ab") + " " + join([1, 2, 3], "-")')).toBe('3.14 AB 1-2-3')
    expect(said('steps(0, 10, 5)')).toBe('[0, 5, 10]')
    expect(said('slice([1, 2, 3, 4, 5], -3)')).toBe('[3, 4, 5]')
    expect(said('sort([3, 1, 2], down: true)')).toBe('[3, 2, 1]')
    expect(said('reverse([1, 2, 3])')).toBe('[3, 2, 1]')
    expect(now('indexof([4, 5, 6], 6) + size("four") + total([1, 2, 3])')).toBe(12)
    expect(now('contains("a long text", "long") and contains([1, 2], 2) ? 1 : 0')).toBe(1)
  })

  it('changes a list in place, and copies it when asked', () => {
    expect(said('xs + ""', undefined)).toBeUndefined()
    const r = run('xs = [1, 2]\npush(xs, 3)\ninsert(xs, 0, 9)\ngone = remove(xs, 1)\nfirst = shift(xs)\nend = pop(xs)\nprint(xs)\nprint([gone, first, end])', bars.slice(0, 1))
    expect(r.prints.map((p) => p.text)).toEqual(['[2]', '[1, 9, 3]'])
  })

  it('hands functions to functions, each item with a memory of its own', () => {
    expect(said('map([1, 2, 3], sqrt)[0]')).toBe('1')
    const r = run('fn odd(x) = x % 2 == 1\nfn add(a, b) = a + b\nprint(filter([1, 2, 3, 4], odd))\nprint(reduce([1, 2, 3], add, 10))', bars.slice(0, 1))
    expect(r.prints.map((p) => p.text)).toEqual(['[1, 3]', '16'])
    const [a, b, c, d] = lines('fn avg(n) = ema(close, n)\nxs = map([5, 9], avg)\nplot(xs[0])\nplot(xs[1])\nplot(ema(close, 5))\nplot(ema(close, 9))')
    expect([a, b]).toEqual([c, d])
  })

  it('knows the time, in UTC', () => {
    const day = Date.UTC(2026, 11, 24) / 1000
    const b = Array.from({ length: 30 }, (_, i) => ({ ...bars[i], t: day + i * 3600 }))
    expect(lines('plot(year)\nplot(month)\nplot(day)\nplot(hour)\nplot(weekday)\nplot(interval)', b).map((v) => v[8])).toEqual([2026, 12, 24, 8, 4, 3600])
    expect(lines('plot(newday() ? 1 : 0)', b)[0].reduce((a, v) => a! + v!, 0)).toBe(1)
    expect(lines('plot(session("22:00-02:00") ? 1 : 0)', b)[0].slice(20)).toEqual([0, 0, 1, 1, 1, 1, 0, 0, 0, 0])
    expect(lines('plot(session("08:00-10:00", "5") ? 1 : 0)', b)[0].every((v) => v === 0)).toBe(true)
    expect(now('date("2026-12-24 08:00")')).toBe(day + 8 * 3600)
    expect(said('clock(date("2026-12-24 08:05"), show: "both")')).toBe('24 Dec 2026 08:05')
  })

  it('finds candles by their shape', () => {
    const b = (o: number, h: number, l: number, c: number): Bar => ({ t: 0, o, h, l, c, v: 1 })
    const at = (x: string, ...xs: Bar[]) => now(`${x} + 0`, xs.map((y, i) => ({ ...y, t: i * 60 })))
    expect(at('hammer()', b(10, 10.4, 7, 10.3))).toBe(1)
    expect(at('star()', b(10, 13, 9.7, 9.8))).toBe(1)
    expect(at('doji()', b(10, 11, 9, 10.05))).toBe(1)
    expect(at('engulfing()', b(10, 10.5, 8.5, 9), b(8.8, 11.2, 8.7, 11))).toBe(1)
    expect(at('harami()', b(8, 11.5, 7.8, 11), b(10.5, 10.7, 9.4, 9.5))).toBe(-1)
    expect(at('inside()', b(8, 12, 7, 11), b(9, 11, 8, 10))).toBe(1)
    expect(at('outside()', b(9, 11, 8, 10), b(8, 12, 7, 11))).toBe(1)
  })

  it('spreads volume over prices for the value area', () => {
    const b: Bar[] = Array.from({ length: 10 }, (_, i) => (i < 8 ? { t: i, o: 100, h: 101, l: 99, c: 100, v: 10 } : { t: i, o: 110, h: 111, l: 109, c: 110, v: 1 }))
    const [poc, high, low] = lines('[a, b, c] = valuearea(10, 12)\nplot(a)\nplot(b)\nplot(c)', b).map((v) => v.at(-1)!)
    expect(poc).toBeGreaterThanOrEqual(99)
    expect(poc).toBeLessThanOrEqual(101)
    expect(high).toBeLessThanOrEqual(102)
    expect(low).toBeGreaterThanOrEqual(99)
  })

  it('has one name, a pattern and a line of help for each', () => {
    const names = [...FUNCTIONS.map((f) => f.name), ...VARIABLES.map((v) => v.name)]
    expect(new Set(names).size).toBe(names.length)
    for (const f of FUNCTIONS) {
      expect(f.sig.startsWith(`${f.name}(`)).toBe(true)
      expect(f.about).toMatch(/^[^\s].{5,}[^.\s]$/)
      expect(shapeOf(f)).toBeTruthy()
    }
  })
})

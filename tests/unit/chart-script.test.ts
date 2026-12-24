import { describe, expect, it } from 'vitest'
import { INDICATORS, atr, bollinger, checkedParams, ema, heikinAshi, indicatorDef, rsi, sma, supertrend, vwap, wma, type Bar } from '@/lib/chart/indicators'
import { parse, ScriptError } from '@/lib/script/lang'
import { run } from '@/lib/script/run'
import { EXAMPLES } from '@/lib/script/examples'
import { fromHash, toHash } from '@/lib/script/share'

const bar = (t: number, o: number, h: number, l: number, c: number, v = 1): Bar => ({ t, o, h, l, c, v })
const flat = (closes: number[]) => closes.map((c, i) => bar(i * 60, closes[i - 1] ?? c, Math.max(c, closes[i - 1] ?? c), Math.min(c, closes[i - 1] ?? c), c))
/** A repeatable wavy market. */
const wavy = (n: number) => flat(Array.from({ length: n }, (_, i) => 100 + 12 * Math.sin(i / 9) + 3 * Math.sin(i / 2.3) + i * 0.02))

describe('indicators', () => {
  it('leave a gap until they have enough bars, and never fill it', () => {
    expect(sma([1, 2, 3, 4], 3)).toEqual([null, null, 2, 3])
    expect(wma([1, 2, 3], 2)).toEqual([null, 5 / 3, 8 / 3])
    // Seeded with the mean of the first window, then a = 2/(n+1).
    expect(ema([1, 2, 3, 6], 3)).toEqual([null, null, 2, 4])
    expect(sma([1, null, 3, 5], 2)).toEqual([null, null, null, 4])
  })

  it('RSI is 100 when every bar rises, 50 when nothing moves', () => {
    expect(rsi([1, 2, 3, 4, 5], 3).slice(-1)).toEqual([100])
    expect(rsi([5, 5, 5, 5, 5], 3).slice(-1)).toEqual([50])
  })

  it('ATR counts gaps between bars', () => {
    const b = [bar(0, 10, 11, 9, 10), bar(60, 14, 15, 14, 15)]
    expect(atr(b, 2)[1]).toBe((2 + 5) / 2)
  })

  it('VWAP restarts each UTC day and waits for volume', () => {
    const v = vwap([bar(0, 10, 10, 10, 10, 1), bar(60, 20, 20, 20, 20, 3), bar(86_400, 50, 50, 50, 50, 0), bar(86_460, 40, 40, 40, 40, 2)])
    expect(v).toEqual([10, 17.5, null, 40])
  })

  it('bands sit either side of their average, and Heikin-Ashi averages real candles', () => {
    const x = bollinger([1, 3, 1, 3], 2, 2)
    expect([x.lower[1], x.mid[1], x.upper[1]]).toEqual([0, 2, 4])
    const h = heikinAshi([bar(0, 10, 12, 8, 11), bar(60, 11, 14, 10, 13)])
    expect(h[1].o).toBe((h[0].o + h[0].c) / 2)
    expect(h[1].c).toBe(12)
  })

  it('supertrend flips with the trend', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i)
    const s = supertrend(flat([...up, ...up.map((x) => 129 - (x - 100) * 3)]), 5, 2)
    expect(s.dir[25]).toBe(1)
    expect(s.dir[55]).toBe(-1)
  })

  it('every indicator gives one value per bar, and stored settings are kept within limits', () => {
    const b = wavy(80)
    for (const d of INDICATORS) for (const p of d.build(b, checkedParams(d, undefined)).plots) expect(p.values).toHaveLength(80)
    expect(checkedParams(indicatorDef('ema')!, { n: 9999 })).toEqual({ n: 500 })
    expect(checkedParams(indicatorDef('ema')!, { n: 'x' })).toEqual({ n: 21 })
  })
})

describe('the script language', () => {
  const plotOf = (src: string, b = flat([1, 2, 3, 4, 5])) => {
    const r = run(src, b)
    expect(r.error).toBeUndefined()
    return r.plots[0].values
  }

  it('reads arithmetic, logic and history as written', () => {
    expect(plotOf('plot(1 + 2 * 3 - 4 / 2)')[0]).toBe(5)
    expect(plotOf('plot(close[1])')).toEqual([null, 1, 2, 3, 4])
    expect(plotOf('x = close * 2\nplot(x[2])')).toEqual([null, null, 2, 4, 6])
    expect(plotOf('plot((close + 1)[1])')).toEqual([null, 2, 3, 4, 5])
    expect(plotOf('plot(close > 2 and not (close == 4) ? 1 : 0)')).toEqual([0, 0, 1, 0, 1])
    expect(plotOf('plot(-close + 1)')).toEqual([0, -1, -2, -3, -4])
  })

  it('keeps `var` from bar to bar and runs blocks, loops and functions', () => {
    expect(plotOf('var n = 0\nif close > 2\n  n += 1\nelse\n  n = 10\nplot(n)')).toEqual([10, 10, 11, 12, 13])
    expect(plotOf('s = 0\nfor k = 1 to 3\n  s += k\nplot(s)')[0]).toBe(6)
    expect(plotOf('fn twice(x) = x * 2\nplot(twice(close))')).toEqual([2, 4, 6, 8, 10])
    // Each use of a function has its own memory.
    expect(plotOf('fn avg(x) = sma(x, 2)\nplot(avg(close) + avg(open))')).toEqual([null, 1.5 + 1, 2.5 + 1.5, 3.5 + 2.5, 4.5 + 3.5])
  })

  it('agrees with the chart’s own indicators', () => {
    const b = wavy(120)
    const close = b.map((x) => x.c)
    const same = (src: string, want: (number | null)[]) =>
      plotOf(`plot(${src})`, b).forEach((v, i) => (want[i] === null ? expect(v).toBeNull() : expect(v).toBeCloseTo(want[i]!, 8)))
    same('ema(close, 9)', ema(close, 9))
    same('sma(close, 20)', sma(close, 20))
    same('rsi(close, 14)', rsi(close, 14))
    same('atr(14)', atr(b, 14))
    same('supertrend(3, 10)', supertrend(b, 10, 3).line)
    same('ta.ema(close, 9)', ema(close, 9))
  })

  it('says what is wrong, where, and what was probably meant', () => {
    const err = (src: string) => run(src, flat([1, 2])).error
    expect(err('plot(cloze)')).toEqual({ message: '“cloze” is not defined. Did you mean “close”?', line: 1 })
    expect(err('x = 1\nplot(emaa(close, 3))')).toMatchObject({ line: 2, message: expect.stringContaining('“ema”') })
    expect(err('if close > 1\nplot(1)')).toMatchObject({ message: expect.stringContaining('Indent') })
    expect(err('plot(1')).toMatchObject({ message: expect.stringContaining('never closed') })
    expect(err('close = 3')).toMatchObject({ message: expect.stringContaining('pick another name') })
    expect(() => parse('a = @')).toThrow(ScriptError)
  })

  it('cannot reach anything outside itself, or run forever', () => {
    for (const src of ['plot(window)', 'plot(constructor)', 'fetch("x")', 'plot(close.constructor)', 'plot(__proto__)']) expect(run(src, flat([1, 2])).ok).toBe(false)
    expect(run('for a = 1 to 100000000\n  x = a', flat([1, 2])).error?.message).toMatch(/too much work/)
    expect(run('fn f(x) = f(x)\nplot(f(1))', flat([1])).error?.message).toMatch(/without end/)
  })

  it('takes settings by name and holds them to their limits', () => {
    const src = 'n = input("Length", 3, min: 1, max: 4)\nplot(n)'
    expect(run(src, flat([1])).inputs).toEqual([{ name: 'Length', default: 3, value: 3, min: 1, max: 4 }])
    expect(run(src, flat([1]), { inputs: { Length: 9 } }).plots[0].values).toEqual([4])
  })
})

describe('a script in a link', () => {
  it('comes back as it went, and only as text', async () => {
    const s = { name: 'Crosses — “été”', source: EXAMPLES[0].source }
    const hash = await toHash(s)
    expect(hash).toMatch(/^#script=[\w-]+$/)
    expect(hash.length).toBeLessThan(s.source.length)
    expect(await fromHash(hash)).toEqual(s)
    expect(await fromHash(`#tab=x&${hash.slice(1)}`)).toEqual(s)
  })

  it('refuses what is cut short, not a script, or unpacks past the limit', async () => {
    const hash = await toHash({ name: 'a', source: 'plot(close)' })
    for (const h of ['', '#', '#script=', '#script=%%%', hash.slice(0, -6), '#other=1']) expect(await fromHash(h)).toBeNull()
    expect(await fromHash(await toHash({ name: 'a', source: '   ' }))).toBeNull()
    expect(await fromHash(await toHash({ name: 'a', source: 'x'.repeat(2_000_000) }))).toBeNull()
  })
})

describe('the backtest', () => {
  const b = [bar(0, 100, 101, 99, 100), bar(60, 102, 110, 101, 108), bar(120, 109, 112, 107, 111), bar(180, 112, 113, 90, 92), bar(240, 92, 95, 91, 94)]

  it('fills a signal at the next bar’s open, never at the close it came from', () => {
    const r = run('if bar_index == 0\n  buy("In")\nif bar_index == 2\n  exit("Out")', b).report!
    expect(r.list).toHaveLength(1)
    expect(r.list[0]).toMatchObject({ side: 'long', entry: 102, exit: 112, entryT: 60, exitT: 180, reason: 'Out' })
    expect(r.net).toBeCloseTo((112 / 102 - 1) * 100, 8)
  })

  it('charges the fee on both fills and slips against the trade', () => {
    const r = run('if bar_index == 0\n  buy()\nif bar_index == 2\n  exit()', b, { fee: 0.001, slippageBps: 10 }).report!
    const [entry, exit] = [102 * 1.001, 112 * 0.999]
    expect(r.list[0].pct).toBeCloseTo(((exit / entry) * 0.999 - 0.001 - 1) * 100, 8)
  })

  it('counts a bar that reaches both the stop and the target as the stop', () => {
    const r = run('if bar_index == 2\n  buy("In", stop: 100, target: 113)', b).report!
    expect(r.list[0]).toMatchObject({ entry: 112, exit: 100, reason: 'Stop' })
  })

  it('fills at the open when the price gapped past the stop', () => {
    const gap = [bar(0, 100, 100, 100, 100), bar(60, 100, 101, 99, 100), bar(120, 80, 82, 79, 81)]
    expect(run('if bar_index == 0\n  buy(stop: 95)', gap).report!.list[0].exit).toBe(80)
  })

  it('a sell only closes on spot and opens a short on perps', () => {
    const src = 'if bar_index == 0\n  sell("Down")\nif bar_index == 3\n  exit()'
    expect(run(src, b).report!.trades).toBe(0)
    const s = run(src, b, { shorts: true }).report!.list[0]
    expect(s).toMatchObject({ side: 'short', entry: 102, exit: 92 })
    expect(s.pct).toBeCloseTo((1 - 92 / 102) * 100, 8)
  })

  it('says which way a close goes: a long is sold, a short is bought back', () => {
    const last = (src: string, shorts: boolean) => run(src, b, { shorts }).signals.at(-1)
    expect(last('if bar_index == 0\n  buy()\nif bar_index == 2\n  exit()', true)).toMatchObject({ side: 'close', closes: 'long' })
    expect(last('if bar_index == 0\n  sell()\nif bar_index == 2\n  exit()', true)).toMatchObject({ side: 'close', closes: 'short' })
    expect(last('if bar_index == 0\n  buy()\nif bar_index == 2\n  sell()', false)).toMatchObject({ side: 'close', closes: 'long' })
    expect(last('if bar_index == 0\n  buy()\nif bar_index == 2\n  sell()', true)).toMatchObject({ side: 'sell' })
  })

  it('ignores the bar still forming', () => {
    const src = 'if bar_index == 4\n  buy()'
    expect(run(src, b, { forming: true }).signals).toHaveLength(0)
    expect(run(src, b).signals).toHaveLength(1)
  })

  it('has no report for a script that never signals', () => {
    expect(run('plot(close)', b).report).toBeNull()
  })

  it('every example runs, draws, and warns about nothing', () => {
    // Strategies differ in which markets they trade. 40 days of hours, so that a daily average of 21 has a value.
    const N = 960
    const hourly = (b: Bar[]) => b.map((x, i) => ({ ...x, t: 1_785_542_400 + i * 3600, h: x.h + 0.4, l: x.l - 0.4, v: 5 + (i % 7) }))
    const market = (price: (i: number) => number) => hourly(flat(Array.from({ length: N }, (_, i) => price(i))))
    const markets = [
      hourly(wavy(N)),
      market((i) => 100 + i * 0.9 - (i % 40 > 33 ? ((i % 40) - 33) * 5 : 0)), // climbs, with sharp dips
      market((i) => 100 + 3 * Math.sin(i / 1.7) + 2 * Math.sin(i / 7.9)), // goes nowhere
      market((i) => 100 + Math.floor(i / 50) * 12 + Math.min(12, Math.max(0, (i % 50) - 34)) + 0.3 * Math.sin(i / 1.7)), // rests, then climbs a step
    ]
    const waves = wavy(N)
    const feeds = Object.fromEntries(['btc-usd', 'eth-usd'].map((m, k) => [`${m}|3600`, { bars: market((i) => waves[i].c + Math.sin(i / (5 + k)) * 4), asOf: 4e9 }]))
    for (const e of EXAMPLES) {
      const [r, ...others] = markets.map((m) => run(e.source, m, { shorts: true, fee: 0.0005, feeds }))
      expect([e.id, r.error]).toEqual([e.id, undefined])
      expect([e.id, r.warnings]).toEqual([e.id, []])
      expect([e.id, r.plots.length + r.shapes.length + r.shades.length + r.levels.length > 0]).toEqual([e.id, true])
      expect(e.source.split('\n')[0]).toMatch(/^\/\/ [A-Z\d`"].*\.$|^\/\/ [a-z]+(\(\)|:)/)
      if (e.kind === 'Strategy') expect([e.id, [r, ...others].some((x) => x.report!.list.length > 0)]).toEqual([e.id, true])
    }
  })
})

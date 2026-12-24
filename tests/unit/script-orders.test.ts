import { describe, expect, it } from 'vitest'
import type { Bar } from '@/lib/chart/indicators'
import { run, type RunOptions } from '@/lib/script/run'

const bar = (i: number, o: number, h: number, l: number, c: number): Bar => ({ t: i * 60, o, h, l, c, v: 1 })
/** Bars given as [open, high, low, close]. */
const of = (...xs: [number, number, number, number][]) => xs.map((x, i) => bar(i, ...x))
const trade = (src: string, b: Bar[], opts: RunOptions = {}) => {
  const r = run(src, b, opts)
  expect([r.error, r.warnings]).toEqual([undefined, []])
  return r
}

describe('orders that wait', () => {
  const b = of([100, 101, 99, 100], [100, 102, 97, 101], [101, 108, 100, 107], [107, 109, 104, 105], [105, 106, 90, 92])

  it('a limit fills at its price or better, without slippage', () => {
    const r = trade('if bar_index == 0\n  buy("Dip", limit: 98)', b, { slippageBps: 100 }).report!
    expect(r.list[0]).toMatchObject({ entry: 98, entryT: 60 })
    // The open is already under it: the open is the better price.
    expect(trade('if bar_index == 0\n  buy("Dip", limit: 103)', b).report!.list[0].entry).toBe(100)
  })

  it('a trigger fills when the price reaches it, slipped', () => {
    const r = trade('if bar_index == 0\n  buy("Break", trigger: 105)', b, { slippageBps: 100 })
    expect(r.report!.list[0]).toMatchObject({ entry: 105 * 1.01, entryT: 120 })
    expect(r.signals[0]).toMatchObject({ side: 'buy', price: 105, waits: 'trigger' })
  })

  it('lapses after the bars it was given, or when taken back', () => {
    expect(trade('if bar_index == 0\n  buy("Break", trigger: 105, expires: 1)', b).report!.list).toHaveLength(0)
    expect(trade('if bar_index == 0\n  buy("Break", trigger: 105)\nif bar_index == 1\n  cancel("Break")', b).report!.list).toHaveLength(0)
  })

  it('said again with the same label, it moves instead of doubling', () => {
    const r = trade('if position == 0\n  buy("Follow", limit: close - 8)', b)
    expect(r.signals).toHaveLength(1)
    // On bar 4 it waits at what bar 3’s close made it: 105 − 8.
    expect(r.report!.list[0]).toMatchObject({ entry: 97, entryT: 240 })
  })

  it('does not count a target on the bar a limit filled unless the bar closed past it', () => {
    const up = of([100, 100, 100, 100], [100, 110, 95, 101], [101, 103, 100, 102])
    expect(trade('if bar_index == 0\n  buy("Dip", limit: 96, target: 105)', up).report!.list[0]).toMatchObject({ open: true })
    expect(trade('if bar_index == 0\n  buy("Dip", limit: 96, target: 100.5)', up).report!.list[0]).toMatchObject({ exit: 100.5, exitT: 60, reason: 'Target' })
  })

  it('an exit can wait too', () => {
    const r = trade('if bar_index == 0\n  buy()\nif bar_index == 1\n  exit("Up there", limit: 106)', b)
    expect(r.report!.list[0]).toMatchObject({ entry: 100, exit: 106, reason: 'Up there', exitT: 120 })
  })
})

describe('sizes', () => {
  const b = of([100, 100, 100, 100], [100, 111, 99, 110], [110, 121, 109, 120], [120, 121, 118, 120])

  it('a part of the balance earns a part of the move', () => {
    const r = trade('if bar_index == 0\n  buy(size: 50)\nif bar_index == 2\n  exit()', b).report!
    expect(r.net).toBeCloseTo(10, 9)
    expect(r.list[0]).toMatchObject({ pct: expect.closeTo(20, 9), gain: expect.closeTo(10, 9) })
  })

  it('risk loses that much of the balance at the stop', () => {
    const down = of([100, 100, 100, 100], [100, 101, 99, 100], [100, 100, 80, 85])
    const r = trade('if bar_index == 0\n  buy(risk: 2, stop: 90)', down).report!
    expect(r.list[0].reason).toBe('Stop')
    expect(r.net).toBeCloseTo(-2, 9)
  })

  it('never holds more than it may: all of the balance on spot, five times it on perps', () => {
    const src = 'if bar_index == 0\n  buy(size: 900)\nif bar_index == 2\n  exit()'
    expect(trade(src, b).report!.net).toBeCloseTo(20, 9)
    expect(trade(src, b, { shorts: true }).report!.net).toBeCloseTo(100, 9)
  })

  it('a position that loses everything is closed there, and the balance is never below zero', () => {
    const crash = of([100, 100, 100, 100], [100, 100, 100, 100], [100, 100, 60, 70], [70, 200, 70, 200])
    const r = trade('if bar_index == 0\n  buy(size: 500)', crash, { shorts: true }).report!
    expect(r.list[0].reason).toBe('Nothing left')
    expect(r.net).toBeCloseTo(-100, 6)
    expect(r.maxDrawdown).toBeLessThanOrEqual(100)
  })

  it('adds to a trade at an averaged price, and takes parts off once each', () => {
    const r = trade('if bar_index == 0\n  buy("A", size: 50)\nif bar_index == 1\n  buy("B", size: 50, add: true)\nif bar_index >= 2\n  exit("Half", size: 50)', b)
    const [half, rest] = r.report!.list
    expect(half).toMatchObject({ reason: 'Half', part: expect.closeTo(50, 6), exit: 120 })
    expect(half.entry).toBeGreaterThan(100)
    expect(half.entry).toBeLessThan(110)
    expect(rest.open).toBe(true)
    expect(r.report!.list).toHaveLength(2)
  })

  it('names what is held', () => {
    const r = trade('if bar_index == 0\n  buy(size: 40)\nplot(position_size)\nplot(open_profit)\nplot(bars_held)\nplot(balance)', b)
    const [size, profit, held, balance] = r.plots.map((p) => p.values)
    expect(size[0] ?? 0).toBe(0)
    expect(profit[1]).toBeCloseTo(10, 9)
    expect(held.slice(1)).toEqual([0, 1, 2])
    expect(balance[1]).toBeCloseTo(104, 9)
  })
})

describe('stops that move', () => {
  it('a trailing stop follows the best price and never goes back', () => {
    const b = of([100, 100, 100, 100], [100, 110, 100, 109], [109, 120, 108, 118], [118, 119, 116, 117], [117, 117, 105, 106])
    const r = trade('if bar_index == 0\n  buy(trail: 8)', b).report!
    expect(r.list[0]).toMatchObject({ exit: 112, reason: 'Stop', exitT: 240 })
  })

  it('protect moves the stop of what is open, short trades too', () => {
    const b = of([100, 100, 100, 100], [100, 100, 90, 91], [91, 92, 85, 86], [86, 97, 85, 96])
    const r = trade('if bar_index == 0\n  sell()\nif bar_index == 1\n  protect(stop: entry_price - 5)', b, { shorts: true }).report!
    expect(r.list[0]).toMatchObject({ side: 'short', exit: 95, reason: 'Stop' })
    expect(r.net).toBeCloseTo(5, 9)
  })
})

describe('the report', () => {
  const b = Array.from({ length: 200 }, (_, i) => {
    const f = (k: number) => 100 + 10 * Math.sin(k / 6)
    return bar(i, f(i - 1), Math.max(f(i - 1), f(i)) + 0.5, Math.min(f(i - 1), f(i)) - 0.5, f(i))
  })
  const src = 'if crossover(ema(close, 3), ema(close, 8))\n  buy()\nif crossunder(ema(close, 3), ema(close, 8))\n  sell()'

  it('adds up: the balance is what the trades and fees make it', () => {
    const r = trade(src, b, { shorts: true, fee: 0.001 }).report!
    const made = r.list.reduce((m, t) => m * (1 + t.gain / 100), 1)
    expect(r.net).toBeCloseTo((made - 1) * 100, 6)
    expect(r.longs + r.shorts).toBe(r.trades)
    expect(r.equity).toHaveLength(200)
    const [first, second] = r.halves!
    expect(((1 + first / 100) * (1 + second / 100) - 1) * 100).toBeCloseTo(r.net, 6)
    expect(r.best).toBeGreaterThanOrEqual(r.avgWin!)
    expect(r.worst).toBeLessThanOrEqual(r.avg)
    expect(r.fees).toBeGreaterThan(0)
    expect(Number.isFinite(r.sharpe)).toBe(true)
  })

  it('a script reads its own results as it goes', () => {
    const r = trade(`${src}\nplot(trade_count)\nplot(win_count)\nplot(last_result)`, b, { shorts: true })
    expect(r.plots[0].values.at(-1)).toBe(r.report!.trades)
    expect(r.plots[1].values.at(-1)).toBe(r.report!.wins)
    expect(r.plots[2].values.at(-1)).toBeCloseTo(r.report!.list[r.report!.trades - 1].pct, 9)
  })

  it.each<[string, string, RegExp]>([
    ['a limit and a trigger together', 'buy(limit: 1, trigger: 2)', /not both/],
    ['a risk without a stop', 'buy(risk: 1)', /stop/],
    ['a size below zero', 'buy(size: -5)', /above 0/],
  ])('refuses %s', (_, s, want) => {
    expect(run(s, b).error?.message).toMatch(want)
  })
})

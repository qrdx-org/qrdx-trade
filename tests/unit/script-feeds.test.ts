import { describe, expect, it } from 'vitest'
import type { Bar } from '@/lib/chart/indicators'
import { group, intervalOf, marketOf, pathOf, secondsOf, servedFor, startOf } from '@/lib/script/feeds'
import { run } from '@/lib/script/run'

const make = (from: number, n: number, step: number, f = (k: number) => 100 + k): Bar[] => Array.from({ length: n }, (_, i) => ({ t: from + i * step, o: f(i), h: f(i) + 2, l: f(i) - 2, c: f(i) + 1, v: 10 }))
const HOUR = 3_600
/** Tuesday 1 December 2026, 00:00 UTC. */
const start = Date.UTC(2026, 11, 1) / 1000

describe('names of bars and markets', () => {
  it('reads intervals, and what to fetch for them', () => {
    expect(['15m', '4h', '1d', '1W'].map(secondsOf)).toEqual([900, 14_400, 86_400, 604_800])
    expect(['', 'x', '0m', '10t', '1y'].map(secondsOf)).toEqual([null, null, null, null, null])
    expect([900, 7_200, 604_800].map(intervalOf)).toEqual(['15m', '2h', '1w'])
    expect(servedFor(604_800)?.[0]).toBe('1d')
    expect(servedFor(7_200)?.[0]).toBe('1h')
    expect(servedFor(1_800)?.[0]).toBe('15m')
  })

  it('reads markets, and refuses anything else', () => {
    expect(marketOf('ETH')).toBe('eth-usd')
    expect(marketOf('eth-usd')).toBe('eth-usd')
    expect(marketOf(' QRDX/USDC ')).toBe('qrdx/usdc')
    for (const s of ['', '../x', 'a/b/c', 'eth?x=1', 'http://x', 'a b']) expect(marketOf(s)).toBeNull()
    expect(pathOf('eth-usd')).toBe('/perps/eth/usd')
    expect(pathOf('qrdx/usdc')).toBe('/markets/qrdx/usdc')
  })

  it('starts weeks on Monday', () => {
    expect(new Date(startOf(start, 604_800) * 1000).toISOString()).toBe('2026-11-30T00:00:00.000Z')
  })
})

describe('bars put together', () => {
  it('makes longer ones, and leaves out those cut short at either end', () => {
    const b = make(start + 2 * HOUR, 12, HOUR)
    const g = group(b, 4 * HOUR, HOUR)
    expect(g.map((x) => (x.t - start) / HOUR)).toEqual([4, 8])
    expect(g[0]).toEqual({ t: start + 4 * HOUR, o: 102, h: 107, l: 100, c: 106, v: 40 })
    expect(group(b, 4 * HOUR, HOUR, false)).toHaveLength(4)
  })
})

describe('higher', () => {
  const b = make(start, 48, HOUR)
  const last = (r: ReturnType<typeof run>, k = 0) => r.plots[k].values

  it('changes only when a longer bar has closed', () => {
    const v = last(run('plot(higher("4h", close))', b))
    // The 00:00 bar of 4h closes with the bar of 03:00, whose close is 104.
    expect(v.slice(0, 9)).toEqual([null, null, null, 104, 104, 104, 104, 108, 108])
  })

  it('gives the same on fewer bars: it cannot look ahead', () => {
    const src = 'plot(higher("4h", ema(close, 3)))'
    expect(last(run(src, b.slice(0, 30)))).toEqual(last(run(src, b)).slice(0, 30))
  })

  it('reads fetched bars when it has them, for a longer past', () => {
    const feed = { bars: make(start - 20 * 86_400, 22, 86_400, (k) => 1_000 + k), asOf: start + 48 * HOUR }
    const r = run('plot(higher("1d", sma(close, 5)))\nplot(higher("1d", close[1]))', b, { feeds: { '|86400': feed } })
    // On the first bar the last closed day is the 20th: its close is 1,020.
    expect(last(r)[0]).toBe(1_018)
    expect(last(r, 1)[0]).toBe(1_019)
    expect(last(r)[23]).toBe(1_019)
    expect(r.needs).toEqual([{ market: '', seconds: 86_400 }])
  })

  it('asks for what it has not got, and gives nothing for shorter bars', () => {
    expect(run('plot(higher("1w", close))', b)).toMatchObject({ ok: true, needs: [{ market: '', seconds: 604_800 }] })
    const r = run('plot(higher("5m", close))', b)
    expect(r.warnings[0]).toMatch(/longer than 5m/)
    expect(last(r).every((v) => v === null)).toBe(true)
    expect(run('plot(higher("soon", close))', b).error?.message).toMatch(/not an interval/)
  })
})

describe('market', () => {
  const b = make(start, 20, HOUR)
  const theirs = make(start, 20, HOUR, (k) => 2_000 + 10 * k).filter((_, i) => i !== 7)
  const feeds = { 'eth-usd|3600': { bars: theirs, asOf: start + 20 * HOUR } }

  it('lines up by time, and leaves a gap where that market has no bar', () => {
    const v = run('plot(market("ETH", close))', b, { feeds }).plots[0].values
    expect(v[0]).toBe(2_001)
    expect(v[7]).toBeNull()
    expect(v[8]).toBe(2_081)
  })

  it('works things out on that market’s own bars', () => {
    const v = run('plot(market("ETH", sma(close, 2)))\nplot(market("ETH", high - low))', b, { feeds }).plots
    expect(v[0].values[1]).toBe(2_006)
    expect(v[1].values[3]).toBe(4)
  })

  it('is missing until it is fetched, never made up', () => {
    const r = run('plot(market("ETH", close))', b)
    expect(r).toMatchObject({ ok: true, needs: [{ market: 'eth-usd', seconds: HOUR }] })
    expect(r.plots[0].values.every((v) => v === null)).toBe(true)
    expect(run('plot(market("not a market", close))', b).error?.message).toMatch(/not a market/)
  })

  it('can be read on longer bars', () => {
    const src = 'plot(market("ETH", higher("4h", close)))'
    expect(run(src, b, { feeds }).needs).toContainEqual({ market: 'eth-usd', seconds: 4 * HOUR })
    const r = run(src, b, { feeds: { ...feeds, 'eth-usd|14400': { bars: make(start - 4 * HOUR, 6, 4 * HOUR, (k) => 3_000 + k), asOf: start + 20 * HOUR } } })
    expect(r.plots[0].values.slice(0, 5)).toEqual([3_001, 3_001, 3_001, 3_002, 3_002])
  })
})

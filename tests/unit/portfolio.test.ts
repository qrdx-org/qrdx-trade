import { describe, expect, it } from 'vitest'
import { dailyPnl, dayKey, dollars, dotShares, LISTED_TRADES, monthWeeks, niceTicks, pnlCurve, pnlSentence, railAt, share, timeTicks } from '@/lib/portfolio'
import type { PnlResponse, PnlTrade } from '@/lib/types'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime() / 1000
const trade = (time: number): PnlTrade => ({ time, market: 'QRDX/USDC', side: 'buy', amount: '1', price: '1', base: 'QRDX', quote: 'USDC' })
const pnl = (totals: Partial<PnlResponse['totals']>, markets = 1) =>
  ({
    totals: { realizedUsd: '0', unrealizedUsd: '0', pnlUsd: '0', volumeUsd: '0', trades: 1, wins: 0, losses: 0, unpriced: [], ...totals },
    markets: Array(markets).fill({}),
  }) as unknown as PnlResponse

describe('money and shares', () => {
  it('reads in full, and short only when long', () => {
    expect(dollars(12480.5)).toBe('$12,480.50')
    expect(dollars(999_999.5)).toBe('$999,999.50')
    expect(dollars(6_842_163.15)).toBe('$6.84M')
    expect(dollars(70_170_000)).toBe('$70.17M')
    expect(dollars(-19.905, true)).toBe('-$19.91')
    expect(dollars(5, true)).toBe('+$5.00')
    expect(dollars(0)).toBe('$0.00')
  })
  it('does not round a little to nothing', () => {
    expect(dollars(0.002)).toBe('<$0.01')
    expect(share(1, 1_000_000)).toBe('<0.1%')
    expect(share(999_999, 1_000_000)).toBe('>99.9%')
    expect(share(1, 1)).toBe('100.0%')
    expect(share(1, 0)).toBe('—')
  })
})

describe('dotShares', () => {
  it('always adds up', () => {
    for (const v of [[1, 1, 1], [99.99, 0.01], [5, 3, 2, 0], [0.1, 0.2, 0.3, 0.4, 7]]) expect(dotShares(v, 400).reduce((a, b) => a + b, 0)).toBe(400)
  })
  it('gives a part too small for a dot none, and nothing for an empty account', () => {
    expect(dotShares([100_000, 1], 400)).toEqual([400, 0])
    expect(dotShares([0, 0], 400)).toEqual([0, 0])
  })
})

describe('dailyPnl', () => {
  const d1 = at(2026, 12, 20)
  const d2 = at(2026, 12, 22)
  it('takes each day’s realized from the running total', () => {
    const days = dailyPnl({
      series: [
        { time: d1, realizedUsd: '10', pnlUsd: '12' },
        { time: d1 + 60, realizedUsd: '4', pnlUsd: '4' },
        { time: d2, realizedUsd: '9', pnlUsd: '30' },
      ],
      trades: [trade(d1), trade(d1 + 60), trade(d2)],
    })
    expect(days.get(dayKey(d1))).toMatchObject({ realized: 4, trades: 2 })
    expect(days.get(dayKey(d2))).toMatchObject({ realized: 5, trades: 1 })
    expect(days.size).toBe(2)
  })
  it('does not count trades it was not given', () => {
    const many = Array.from({ length: LISTED_TRADES }, (_, i) => trade(i < 5 ? d1 : d2))
    const days = dailyPnl({ series: [{ time: d1, realizedUsd: '1', pnlUsd: '1' }], trades: many })
    expect(days.get(dayKey(d1))!.trades).toBeNull()
    expect(days.get(dayKey(d2))!.trades).toBe(LISTED_TRADES - 5)
  })
})

describe('monthWeeks', () => {
  it('starts weeks on Monday and holds every day once', () => {
    const w = monthWeeks(2026, 11) // December 2026 starts on a Tuesday
    expect(w[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(w.every((r) => r.length === 7)).toBe(true)
    expect(w.flat().filter(Boolean)).toHaveLength(31)
  })
})

describe('railAt', () => {
  it('keeps order, spaces by ratio and skips what is not a price', () => {
    const [lo, mid, hi, none] = railAt([50, 100, 200, null], 0)
    expect([lo, hi, none]).toEqual([0, 1, null])
    expect(mid).toBeCloseTo(0.5)
    expect(railAt([7, 7])).toEqual([0.5, 0.5])
    expect(railAt([0, null])).toEqual([null, null])
  })
})

describe('pnlSentence', () => {
  it('says how it went and how much of that is settled', () => {
    expect(pnlSentence(pnl({ trades: 58, pnlUsd: '-282', realizedUsd: '-19.9', unrealizedUsd: '-262.1' }), true)).toBe(
      'You’re down $282.00 across 58 trades on 1 market. -$19.90 is settled; -$262.10 is still open and moves with the price.'
    )
    expect(pnlSentence(pnl({ trades: 2, pnlUsd: '5', realizedUsd: '5' }, 2), false)).toBe('This account is up $5.00 across 2 trades on 2 markets. All of it is settled.')
    expect(pnlSentence(pnl({ trades: 0 }), true)).toMatch(/^No trades yet/)
  })
})

describe('pnlCurve', () => {
  const now = at(2026, 12, 23)
  const p = {
    series: [
      { time: now - 10 * 86_400, realizedUsd: '100', pnlUsd: '100' },
      { time: now - 3600, realizedUsd: '100', pnlUsd: '130' },
    ],
    trades: [trade(now - 10 * 86_400), trade(now - 3600)],
    totals: { pnlUsd: '125' },
  } as unknown as PnlResponse
  it('counts a range from where it opened', () => {
    const c = pnlCurve(p, '24h', now)
    expect(c.points).toEqual([{ t: now - 86_400, v: 0 }, { t: now - 3600, v: 30 }])
    expect(c.end).toBe(25)
    expect(c.trades).toHaveLength(1)
  })
  it('covers every trade, from nothing', () => {
    const c = pnlCurve(p, 'all', now)
    expect(c.points.map((x) => x.v)).toEqual([0, 100, 130])
    expect(c.from).toBeLessThan(p.series[0].time)
    expect(c.end).toBe(125)
  })
})

describe('ticks', () => {
  it('are round and inside', () => {
    expect(niceTicks(-282, 0, 4)).toEqual([-200, -100, 0])
    expect(niceTicks(0, 1, 4)).toEqual([0, 0.25, 0.5, 0.75, 1])
    const { at: ts, step } = timeTicks(at(2026, 12, 1, 7), at(2026, 12, 6, 7), 5)
    expect(step).toBe(86_400)
    expect(ts.map((t) => new Date(t * 1000).getHours())).toEqual([0, 0, 0, 0, 0])
  })
})

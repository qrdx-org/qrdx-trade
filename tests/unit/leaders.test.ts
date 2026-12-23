import { describe, expect, it, vi } from 'vitest'
import { rankSpot, swarm, symlog, type MarketWorth, type SpotFillRow } from '@/lib/leaders'

const A = '0xPQ' + 'a'.repeat(64)
const B = '0xPQ' + 'b'.repeat(64)
const POOL = '0xPOOL' + 'c'.repeat(36)
const M = 'usdc:QRDX'
// The node's order: `amount` USDC at `price` QRDX each. QRDX is at $800 now.
const worth = (m: string): MarketWorth | null => (m === M ? { usd0: 1, usd1: 800, quote: 0 } : null)
const fill = (x: Partial<SpotFillRow>): SpotFillRow => ({ time: 100, market: M, buyer: A, seller: POOL, amount: 1000, price: 1 / 1000, ...x })

describe('spot leaderboard', () => {
  it('values what trades bought and sold at today’s prices', () => {
    // A buys 1,000 USDC for 1 QRDX: sold a coin at $1,000 that is worth $800 now.
    const [a] = rankSpot([fill({})], worth, 'pnl')
    expect(a).toMatchObject({ account: A, trades: 1, volume: 1000 })
    expect(a.pnl).toBeCloseTo(200)
    // The other way round it is a loss of the same size.
    const [b] = rankSpot([fill({ buyer: POOL, seller: B })], worth, 'pnl')
    expect(b.pnl).toBeCloseTo(-200)
  })
  it('nets a round trip to the difference, whatever the price is now', () => {
    const rows = rankSpot([fill({ price: 1 / 900, amount: 900, buyer: POOL, seller: A }), fill({ price: 1 / 950, amount: 950 })], worth, 'pnl')
    expect(rows[0].pnl).toBeCloseTo(50)
    expect(rows[0].trades).toBe(2)
  })
  it('counts both sides of a book trade and never a pool', () => {
    const rows = rankSpot([fill({ seller: B })], worth, 'volume')
    expect(rows.map((r) => r.account).sort()).toEqual([A, B])
    expect(rows[0].pnl! + rows[1].pnl!).toBeCloseTo(0)
  })
  it('keeps to the window, and leaves the result out where there is no price', () => {
    expect(rankSpot([fill({ time: 10 })], worth, 'pnl', 50)).toEqual([])
    const rows = rankSpot([fill({})], () => ({ usd0: 1, usd1: null, quote: 0 }), 'pnl')
    expect(rows[0]).toMatchObject({ pnl: null, volume: 1000 })
  })
  it('ranks by result or by volume', () => {
    const fills = [fill({ buyer: A, amount: 10, price: 1 / 1000 }), fill({ buyer: B, amount: 5000, price: 1 / 700 })]
    expect(rankSpot(fills, worth, 'pnl')[0].account).toBe(A)
    expect(rankSpot(fills, worth, 'volume')[0].account).toBe(B)
  })
})

describe('the picture of a board', () => {
  it('puts nothing in the middle and the largest at the end', () => {
    expect(symlog(0, 5000)).toBe(0)
    expect(symlog(5000, 5000)).toBeCloseTo(1)
    expect(symlog(-5000, 5000)).toBeCloseTo(-1)
    expect(symlog(50, 5000)).toBeGreaterThan(0.4)
  })
  it('never lays one dot over another', () => {
    const at = [0.5, 0.5, 0.5, 0.501, 0.52, 0.1, 0.9, 0.5]
    const ys = swarm(at, 400, 10)
    for (let i = 0; i < at.length; i++) for (let k = i + 1; k < at.length; k++) expect(Math.hypot((at[i] - at[k]) * 400, ys[i] - ys[k])).toBeGreaterThanOrEqual(10 - 1e-3)
    expect(ys[5]).toBe(0)
  })
})

describe('reading the spot board', () => {
  it('pages back to the first trade, then only reads what is new', async () => {
    vi.resetModules()
    const trades = Array.from({ length: 1200 }, (_, i) => ({ block_height: 5000 - i, position: 0, block_time: 5000 - i, market: '0xaa:QRDX', venue: 'amm', kind: 'trade', price: '0.001', amount: '10', side: 'buy', buyer: i % 2 ? A : B, seller: POOL, cursor: `${5000 - i}:0` }))
    const calls: (string | null)[] = []
    vi.doMock('@/lib/server/cache', () => ({ cached: (_k: string, _t: number, load: () => Promise<unknown>) => load() }))
    vi.doMock('@/lib/server/resolve', () => ({ tokenIndex: async () => ({}), refForAddress: (a: string) => ({ address: a, quoteRank: a === 'QRDX' ? 5 : 9, segment: a, verified: true }) }))
    vi.doMock('@/lib/server/usd', () => ({ usdQuotes: async () => new Map([['0xaa', { price: '1' }], ['qrdx', { price: '800' }]]) }))
    const { spotLeaders } = await import('@/lib/server/leaders')
    const node = {
      pools: async () => [{ token0: '0xaa', token1: 'QRDX', positions: 1 }],
      historyTrades: async ({ limit, cursor }: { limit: number; cursor: string | null }) => {
        calls.push(cursor)
        const from = cursor ? trades.findIndex((t) => t.cursor === cursor) + 1 : 0
        const items = trades.slice(from, from + limit)
        return { items, next_cursor: from + limit < trades.length ? items[items.length - 1].cursor : null }
      },
    }
    const net = { node, key: (k: string) => k } as never
    const first = await spotLeaders(net, 'all', 'volume', 50)
    expect(first).toMatchObject({ traders: 2, trades: 1200, truncated: false, from: 3801 })
    expect(calls).toHaveLength(3)
    trades.unshift({ ...trades[0], block_height: 5001, block_time: 5001, cursor: '5001:0', buyer: A })
    const again = await spotLeaders(net, 'all', 'volume', 50)
    expect(again.trades).toBe(1201)
    // One page to find where it left off, or two when that fell on a page's edge.
    expect(calls.length).toBeLessThanOrEqual(5)
  })
})

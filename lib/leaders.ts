/**
 * Ranking spot traders from the trades themselves. The node ranks perps accounts only
 * (history_getLeaderboard), so the spot board is counted here from its trade history
 * (lib/server/leaders.ts reads it).
 *
 * A trader's result is what their trades made so far: everything they bought at today's price, less
 * what they paid for it, and what they were paid less what they sold is worth today. It needs nothing
 * from before the first trade counted, and liquidity they provided is not in it.
 *
 * Floats: a ranking, never signed.
 */

export interface LeaderRow {
  account: string
  /** USD (perps: collateral). Null when a token they traded has no price. */
  pnl: number | null
  volume: number
  trades: number
}

/** One fill in the node's order: `amount` of token0 at `price` token1 each, from `seller` to `buyer`. */
export interface SpotFillRow {
  time: number
  market: string
  buyer: string
  seller: string
  amount: number
  price: number
}

/** What a market's two tokens are worth in USD now, and which of them (0 or 1) it is quoted in. */
export interface MarketWorth {
  usd0: number | null
  usd1: number | null
  quote: 0 | 1
}

/** People's accounts: a pool on the other side of a swap (0xPOOL…) is not a trader. */
const isTrader = (a: string) => /^0x(PQ[0-9a-fA-F]{64}|[0-9a-fA-F]{40})$/.test(a)

export function rankSpot(fills: readonly SpotFillRow[], worth: (market: string) => MarketWorth | null, metric: 'pnl' | 'volume', since: number | null = null): LeaderRow[] {
  const board = new Map<string, LeaderRow>()
  for (const f of fills) {
    if (since !== null && f.time < since) continue
    const w = worth(f.market)
    if (!w || !(f.amount > 0) || !(f.price > 0)) continue
    const other = f.amount * f.price
    // In the quote's units, as traded, at the quote's price now: a dollar pair's volume is what changed hands.
    const [side, usd] = w.quote === 1 ? [other, w.usd1] : [f.amount, w.usd0]
    const gain = w.usd0 === null || w.usd1 === null ? null : f.amount * w.usd0 - other * w.usd1
    for (const [who, sign] of [
      [f.buyer, 1],
      [f.seller, -1],
    ] as const) {
      if (!isTrader(who)) continue
      const row = board.get(who) ?? { account: who, pnl: 0, volume: 0, trades: 0 }
      row.trades += 1
      row.volume += side * (usd ?? 0)
      row.pnl = row.pnl === null || gain === null ? null : row.pnl + sign * gain
      board.set(who, row)
    }
  }
  const by = (r: LeaderRow) => (metric === 'pnl' ? (r.pnl ?? -Infinity) : r.volume)
  return [...board.values()].sort((a, b) => by(b) - by(a) || b.volume - a.volume || a.account.localeCompare(b.account))
}

/**
 * Where a result sits on an axis that has to show pennies and fortunes at once, -1 to 1 with nothing
 * made in the middle: even steps for every tenfold.
 */
export function symlog(v: number, top: number, floor = 1): number {
  const m = Math.max(Math.abs(top), floor * 10)
  return (Math.sign(v) * Math.log10(1 + Math.abs(v) / floor)) / Math.log10(1 + m / floor)
}

/**
 * Dots along a line, none over another: each sits at its place (0 to 1), as near the line as there is
 * room. Returns pixel offsets from the line, in the order given.
 */
export function swarm(places: readonly number[], width: number, size: number): number[] {
  const out = new Array<number>(places.length).fill(0)
  const set: { x: number; y: number }[] = []
  const order = places.map((p, i) => ({ x: p * width, i })).sort((a, b) => a.x - b.x)
  for (const { x, i } of order) {
    const near = set.filter((s) => x - s.x < size)
    // The free heights touching a neighbour, nearest the line first.
    const tries = [0, ...near.flatMap((s) => { const d = Math.sqrt(Math.max(0, size * size - (x - s.x) ** 2)); return [s.y + d, s.y - d] })].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)
    const y = tries.find((t) => near.every((s) => (x - s.x) ** 2 + (t - s.y) ** 2 >= size * size - 1e-6)) ?? 0
    out[i] = y
    set.push({ x, y })
  }
  return out
}

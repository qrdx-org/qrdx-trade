/**
 * The spot leaderboard, counted from the node's trade history (history_getTrades names both sides
 * of every fill). The node answers for one market at a time, 500 trades a page, so the newest
 * MAX_PAGES pages of each pair are read once and then only what is new: a board over more trades
 * than that says so (`truncated`, `from`).
 */

import { preferredOrder } from '../assets'
import { rankSpot, type MarketWorth, type SpotFillRow } from '../leaders'
import { isInverted } from '../pairs'
import { cached } from './cache'
import { ApiError, nowSec } from './http'
import type { Net } from './net'
import type { NodeHistoryTrade } from './node'
import { refForAddress, tokenIndex } from './resolve'
import { usdQuotes } from './usd'

const PAGE = 500
const MAX_PAGES = 10
/** Pairs counted, the ones with most positions first. */
const MAX_PAIRS = 12
const SPAN: Record<string, number | null> = { day: 86_400, week: 7 * 86_400, month: 30 * 86_400, all: null }

interface Row extends SpotFillRow {
  key: string
}
interface Book {
  rows: Row[]
  /** Read back to the pair's first trade. */
  whole: boolean
}
const books = new Map<string, Book>()

const rowOf = (t: NodeHistoryTrade): Row => ({ key: t.cursor, time: t.block_time, market: t.market, buyer: t.buyer, seller: t.seller, amount: Number(t.amount), price: Number(t.price) })

/** A pair's trades, newest first. The newest page is always read again, so a reorg's trades go with it. */
async function tradesOf(net: Net, market: string): Promise<Book> {
  return cached(net.key(`spot-board:${market}`), 30_000, async () => {
    const id = net.key(market)
    const prev = books.get(id)
    const fresh: Row[] = []
    let cursor: string | null = null
    let whole = false
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await net.node.historyTrades({ market, limit: PAGE, cursor })
      if (!page) throw new ApiError('not_implemented', 'This node keeps no trading history')
      const rows = page.items.map(rowOf)
      fresh.push(...rows)
      cursor = page.next_cursor
      if (!cursor || !rows.length) {
        whole = true
        break
      }
      const last = rows[rows.length - 1].key
      const at = prev?.rows.findIndex((r) => r.key === last) ?? -1
      if (at >= 0) {
        fresh.push(...prev!.rows.slice(at + 1))
        whole = prev!.whole
        break
      }
    }
    const book = { rows: fresh.slice(0, PAGE * MAX_PAGES), whole: whole && fresh.length <= PAGE * MAX_PAGES }
    books.set(id, book)
    return book
  })
}

export async function spotLeaders(net: Net, window: string, metric: string, limit: number) {
  if (!(window in SPAN)) throw new ApiError('bad_request', 'window is day, week, month or all')
  if (metric !== 'pnl' && metric !== 'volume') throw new ApiError('bad_request', 'metric is pnl or volume')
  const [idx, pools, usd] = await Promise.all([tokenIndex(net), cached(net.key('pools'), 2_000, () => net.node.pools()), usdQuotes(net)])
  const pairs = [...new Set([...pools].sort((a, b) => b.positions - a.positions).map((p) => `${p.token0}:${p.token1}`))].slice(0, MAX_PAIRS)
  const read: Book[] = []
  for (const p of pairs) read.push(await tradesOf(net, p))
  const worth = new Map<string, MarketWorth>(
    pairs.map((p) => {
      const [t0, t1] = p.split(':')
      const [base] = preferredOrder(refForAddress(t0, idx), refForAddress(t1, idx))
      const of = (t: string) => { const q = usd.get(t) ?? usd.get(t.toLowerCase()); return q ? Number(q.price) : null }
      return [p, { usd0: of(t0), usd1: of(t1), quote: isInverted(base.address!, t0) ? 0 : 1 }]
    })
  )
  const now = nowSec()
  const span = SPAN[window]
  const since = span === null ? null : now - span
  const fills = read.flatMap((b) => b.rows)
  const counted = since === null ? fills : fills.filter((f) => f.time >= since)
  // Short only if a pair was not read back to its first trade nor to the start of the window.
  const truncated = read.some((b) => !b.whole && b.rows.length > 0 && (since === null || b.rows[b.rows.length - 1].time > since))
  const rows = rankSpot(counted, (m) => worth.get(m) ?? null, metric)
  return {
    market: 'spot' as const,
    window,
    metric,
    rows: rows.slice(0, limit),
    traders: rows.length,
    trades: counted.length,
    /** The oldest trade counted, unix seconds. */
    from: counted.length ? counted.reduce((t, f) => Math.min(t, f.time), Infinity) : null,
    truncated,
    source: 'node' as const,
    asOf: now,
  }
}

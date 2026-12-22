/**
 * Live candles (lib/live-candles.ts): the node's streamed trades extend the candles the API
 * returned the way the node builds its own (qrdx-node exchange/market_data.py record_trade).
 */
import { describe, expect, it } from 'vitest'
import { extendCandles, rollCandles, type StreamTrade } from '@/lib/live-candles'
import { dec } from '@/lib/decimal'
import type { Candle, LiveCandles } from '@/lib/types'

const LIVE: LiveCandles = { market: 'QRDX:USDC', inverted: false, throughSeq: 10 }
const same = (a: string, b: string) => expect(dec(a)).toBe(dec(b))

const candle = (t: number, o: string, h: string, l: string, c: string, v: string): Candle => ({ t, o, h, l, c, v })
const trade = (seq: number, block_time: number, price: string, amount = '1', quote_amount = '1'): StreamTrade => ({
  seq,
  market: 'QRDX:USDC',
  price,
  amount,
  quote_amount,
  block_time,
})

describe('extendCandles', () => {
  const rows = [candle(600, '10', '12', '9', '11', '5'), candle(660, '11', '11', '11', '11', '0')]

  it('moves the candle a trade falls in, by its block time less the remainder', () => {
    const r = extendCandles(rows, [trade(11, 719.75, '13', '2')], LIVE, 60, 10)
    // 719 → 660: the filler candle there is replaced as if new.
    expect(r.rows).toHaveLength(2)
    same(r.rows[1].o, '13')
    same(r.rows[1].c, '13')
    same(r.rows[1].v, '2')
    expect(r.from).toBe(1)
    expect(r.seen).toBe(11)
    expect(rows[1].v).toBe('0') // the input is not changed
  })

  it('updates high, low, close and volume of a traded candle', () => {
    const r = extendCandles(rows, [trade(12, 630, '8', '1'), trade(11, 601, '14', '2')], LIVE, 60, 10)
    const c = r.rows[0]
    same(c.o, '10')
    same(c.h, '14')
    same(c.l, '8')
    same(c.c, '8') // seq order, not arrival order
    same(c.v, '8')
    expect(r.from).toBe(0)
  })

  it('fills skipped intervals with the last close, then opens the new candle', () => {
    const r = extendCandles(rows, [trade(11, 845, '15')], LIVE, 60, 10)
    expect(r.rows.map((x) => x.t)).toEqual([600, 660, 720, 780, 840])
    same(r.rows[2].c, '11')
    same(r.rows[2].v, '0')
    same(r.rows[4].o, '15')
    expect(r.from).toBe(2)
  })

  it('skips trades already counted, and trades before the first candle', () => {
    const r = extendCandles(rows, [trade(10, 700, '99'), trade(9, 700, '99'), trade(11, 500, '99')], LIVE, 60, 10)
    expect(r.rows).toBe(rows)
    expect(r.from).toBeNull()
    expect(r.seen).toBe(11)
  })

  it('inverts price and counts the quote amount on an inverted pair', () => {
    const inv = { ...LIVE, inverted: true }
    const r = extendCandles([candle(600, '0.5', '0.5', '0.5', '0.5', '1')], [trade(11, 610, '4', '3', '12')], inv, 60, 10)
    same(r.rows[0].l, '0.25')
    same(r.rows[0].c, '0.25')
    same(r.rows[0].v, '13')
  })

  it('writes the node’s long decimals at 18 places', () => {
    const r = extendCandles(rows, [trade(11, 610, '11.0000000000000000001234')], LIVE, 60, 10)
    same(r.rows[0].c, '11')
  })

  it('starts a series from nothing', () => {
    const r = extendCandles([], [trade(11, 3_725, '2')], LIVE, 3_600, 10)
    expect(r.rows.map((x) => x.t)).toEqual([3_600])
  })
})

describe('rollCandles', () => {
  it('opens flat candles up to the interval holding now', () => {
    const rows = [candle(600, '10', '12', '9', '11', '5')]
    const r = rollCandles(rows, 790, 60)
    expect(r.rows.map((x) => x.t)).toEqual([600, 660, 720, 780])
    same(r.rows[3].o, '11')
    same(r.rows[3].v, '0')
    expect(r.from).toBe(1)
    expect(rollCandles(r.rows, 799, 60).from).toBeNull()
  })
})

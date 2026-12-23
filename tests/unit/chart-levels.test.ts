import { describe, expect, it } from 'vitest'
import { layoutLabels, moveAt, pnlAt, signedMoney, signedPercent, tidyPrice, withoutSpikes } from '@/lib/chart/levels'
import { protectiveLegError, spotProtect, spotTriggerParams } from '@/lib/orders'
import { dec, mul } from '@/lib/decimal'
import type { ApiAsset } from '@/lib/types'

const USDC = '0x2a8f3d5cbfc77e2913ca8aaf1d4009ad3bf11ca7'
const ETH = '0x5f36765059df36d522fa815429c5777105733417'
const asset = (address: string) => ({ address }) as unknown as ApiAsset
const straight = { base: asset(ETH), quote: asset(USDC), inverted: false }
const turned = { ...straight, inverted: true }

describe('what a level is worth', () => {
  it('is signed by the direction of the position', () => {
    expect(pnlAt('110', '100', '2')).toBe('20')
    expect(pnlAt('110', '100', '-2')).toBe('-20')
    expect(pnlAt('90', '100', '-0.5')).toBe('5')
    expect(moveAt('110', '100', true)).toBe('10')
    expect(moveAt('110', '100', false)).toBe('-10')
    expect(moveAt('110', '0', true)).toBeNull()
  })

  it('always reads with its sign, and keeps the digits of small amounts', () => {
    expect(signedMoney('85.2', 'USDC')).toBe('+85.20 USDC')
    expect(signedMoney('-1234.567', 'USD')).toBe('−$1,234.57')
    expect(signedMoney('0.00042', 'QRDX')).toBe('+0.00042 QRDX')
    expect(signedMoney('0', 'USDC')).toBe('0.00 USDC')
    expect(signedPercent('-3.456')).toBe('−3.46%')
    expect(tidyPrice(1234.56789, 1200)).toBe('1234.57')
  })
})

describe('labels on the chart', () => {
  it('stay on their lines when there is room', () => {
    expect(layoutLabels([200, 40, 120], 24, 0, 400)).toEqual([200, 40, 120])
  })
  it('stack in order around lines that are close together', () => {
    expect(layoutLabels([100, 102, 104], 24, 0, 400)).toEqual([78, 102, 126])
  })
  it('stay inside the chart, and never overlap', () => {
    const ys = [-50, 3, 5, 398, 900, 200, 201, 202, 203]
    const out = layoutLabels(ys, 24, 10, 390)
    const sorted = [...out].sort((a, b) => a - b)
    expect(sorted[0]).toBeGreaterThanOrEqual(10)
    expect(sorted[sorted.length - 1]).toBeLessThanOrEqual(390)
    sorted.forEach((y, i) => i && expect(y - sorted[i - 1]).toBeGreaterThanOrEqual(24 - 1e-9))
  })
})

describe('protecting a spot holding', () => {
  /** What the node locks for a trigger it reads as a buy: the amount at the highest price of any leg. */
  const locks = (p: Record<string, unknown>) => {
    const leg = (trigger: unknown, limit: unknown) => (limit ? dec(String(limit)) : mul(dec(String(trigger)), dec('1.1')))
    const prices = [leg(p.trigger_price, p.price), ...(p.tp_price ? [leg(p.tp_price, p.tp_limit)] : [])]
    return mul(dec(String(p.amount)), prices.reduce((a, b) => (a > b ? a : b)))
  }

  it('is one order: a stop, a take profit, or both over one lock', () => {
    expect(spotProtect(straight, '2', { sl: '1800' }).params).toEqual({ pair: `${ETH}:${USDC}`, side: 'sell', order_type: 'stop_loss', amount: '2', trigger_price: '1800' })
    expect(spotProtect(straight, '2', { tp: '2500' }).params).toEqual({ pair: `${ETH}:${USDC}`, side: 'sell', order_type: 'take_profit', amount: '2', trigger_price: '2500', price: '2500' })
    expect(spotProtect(straight, '2', { tp: '2500', sl: '1800' })).toEqual({
      params: { pair: `${ETH}:${USDC}`, side: 'sell', order_type: 'oco', amount: '2', trigger_price: '1800', tp_price: '2500', tp_limit: '2500' },
      sells: { tp: '2', sl: '2' },
    })
    expect(() => spotProtect(straight, '2', {})).toThrow()
  })

  it('never locks more than the holding on an inverted pair', () => {
    for (const legs of [{ sl: '1800' }, { tp: '2500' }, { tp: '2500', sl: '1800' }, { tp: '1000.7', sl: '3.33' }]) {
      const { params } = spotProtect(turned, '2', legs)
      expect(params.side).toBe('buy')
      expect(params.pair).toBe(`${USDC}:${ETH}`)
      expect(locks(params) <= dec('2')).toBe(true)
      // …and all of it but dust.
      expect(locks(params) > dec('1.99999999')).toBe(true)
    }
    // The same for a stop from the order form: "Max" used to lock 10 % more than there was.
    expect(locks(spotTriggerParams(turned, 'sell', 'stop_loss', '2000', '1.5')) <= dec('1.5')).toBe(true)
  })

  it('says how much each leg sells there', () => {
    const one = spotProtect(turned, '2', { tp: '2500' }).sells
    expect(Number(one.tp)).toBeCloseTo(2, 9)
    const both = spotProtect(turned, '2', { tp: '2500', sl: '1800' }).sells
    expect(Number(both.sl)).toBeCloseTo(2 / 1.1, 9)
    expect(Number(both.tp)).toBeCloseTo((2 / 1.1) * (1800 / 2500), 9)
  })

  it('names what the level is judged against', () => {
    expect(protectiveLegError(true, 'sl', '110', '100', 'the last price')).toBe('A long\'s stop loss goes below the last price.')
  })
})

describe('a scale that one stray trade cannot flatten', () => {
  const calm = Array.from({ length: 20 }, (_, i) => ({ o: 100 + i, h: 103 + i, l: 98 + i, c: 101 + i }))
  it('leaves ordinary candles alone', () => {
    expect(withoutSpikes(calm)).toBeNull()
    expect(withoutSpikes([])).toBeNull()
  })
  it('fits the bodies, and counts what runs off', () => {
    const r = withoutSpikes([...calm, { o: 120, h: 500_000, l: 119, c: 121 }])!
    expect(r.cut).toBe(1)
    expect(r.hi).toBeLessThan(140)
    expect(r.lo).toBe(98)
  })
  it('works on a flat market with one spike', () => {
    const flat = Array.from({ length: 5 }, () => ({ o: 847, h: 847, l: 847, c: 847 }))
    const r = withoutSpikes([{ o: 847, h: 9_000, l: 847, c: 847 }, ...flat])!
    expect(r.cut).toBe(1)
    expect(r.hi).toBeGreaterThan(847)
    expect(r.hi).toBeLessThan(860)
  })
})

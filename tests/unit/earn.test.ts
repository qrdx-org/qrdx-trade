import { describe, expect, it } from 'vitest'
import { along, delegatorBps, epochsPerYear, span, stakeAfter, vaultExit, vaultReturn, vaultRoom } from '@/lib/earn'
import { amountsAt, buckets, concentration, feeShare, fullRange, isFull, liquidityFor, MAX_TICK, orientRange, orientTick, priceTick, rangeTicks, segments, snapTick, tickPrice, tokensIn, worthIn1 } from '@/lib/liquidity'

describe('liquidity', () => {
  it('turns prices into ticks and back', () => {
    expect(tickPrice(priceTick(804.115))).toBeCloseTo(804.115, 6)
    expect(tickPrice(0)).toBe(1)
  })
  it('keeps ranges on the spacing, around the price', () => {
    expect(snapTick(-66901, 60)).toBe(-66900)
    expect(Object.is(snapTick(-3, 60), 0)).toBe(true)
    const [lo, hi] = rangeTicks(-66901, 60, 0.05)
    expect([lo % 60, hi % 60].map(Math.abs)).toEqual([0, 0])
    expect(lo).toBeLessThan(-66901)
    expect(hi).toBeGreaterThan(-66901)
    expect(rangeTicks(0, 200, null)).toEqual(fullRange(200))
    expect(isFull(fullRange(60), 60)).toBe(true)
    expect(isFull([-60, 60], 60)).toBe(false)
  })
  // A live testnet position (d853ba1b1196975c / 3fcae05235baa4ac) as the node reports it.
  it('agrees with the node on what a position holds', () => {
    const at = priceTick(0.00124360265316985231)
    const [usdc, qrdx] = amountsAt(253.624210159906997796, -72480, -65700, at)
    expect(usdc).toBeCloseTo(419.0708793, 3)
    expect(qrdx).toBeCloseTo(2.1771501, 5)
    // All of it is token1 with the price above the range.
    expect(amountsAt(3198794.821473107633848033, -72060, -69480, at)[0]).toBe(0)
    expect(amountsAt(3198794.821473107633848033, -72060, -69480, at)[1]).toBeCloseTo(12000, 3)
  })
  it('buys liquidity with either token, or none where the range does not take it', () => {
    const L = liquidityFor(0, 419.0708793, -72480, -65700, priceTick(0.00124360265316985231))!
    expect(L).toBeCloseTo(253.6242, 2)
    expect(liquidityFor(0, 100, -600, 0, 60)).toBeNull()
  })

  const ticks = [
    { tick: -600, liquidity_net: '100' },
    { tick: 0, liquidity_net: '50' },
    { tick: 300, liquidity_net: '-50' },
    { tick: 600, liquidity_net: '-100' },
  ]
  it('steps through the ticks, with no dust past the end', () => {
    expect(segments(ticks)).toEqual([
      { lo: -600, hi: 0, L: 100 },
      { lo: 0, hi: 300, L: 150 },
      { lo: 300, hi: 600, L: 100 },
    ])
    expect(segments([{ tick: 0, liquidity_net: '14209816.728089212' }, { tick: 60, liquidity_net: '-14209816.728089211' }, { tick: 120, liquidity_net: '0' }])).toHaveLength(1)
  })
  it('splits what is there into steps that add up to all of it', () => {
    const segs = segments(ticks)
    const all = tokensIn(segs, 37)
    const parts = buckets(segs, -900, 900, 25, 37)
    expect(parts.reduce((s, b) => s + b.amount0, 0)).toBeCloseTo(all[0], 9)
    expect(parts.reduce((s, b) => s + b.amount1, 0)).toBeCloseTo(all[1], 9)
    // Under the price a pool holds token1, over it token0.
    expect(parts.filter((b) => b.hi < 37).every((b) => b.amount0 === 0)).toBe(true)
    expect(parts.filter((b) => b.lo > 37).every((b) => b.amount1 === 0)).toBe(true)
  })
  it('says how much harder a narrow range works, and nothing outside it', () => {
    expect(concentration([-MAX_TICK, MAX_TICK], 0)).toBeCloseTo(1, 9)
    const [narrow, wide] = [concentration([-100, 100], 0)!, concentration([-2000, 2000], 0)!]
    expect(narrow).toBeGreaterThan(wide)
    // 1 / (1 - sqrt(lower/price)) for a range even about the price.
    expect(narrow).toBeCloseTo(1 / (1 - Math.sqrt(tickPrice(-100))), 3)
    expect(concentration([100, 200], 0)).toBeNull()
  })
  it('shares fees by liquidity', () => {
    expect(feeShare(100, 300)).toBe(0.25)
    expect(feeShare(0, 300)).toBe(0)
    expect(worthIn1([2, 5], 0)).toBe(7)
  })
  it('turns a range over with its pair', () => {
    expect(orientRange([-120, -60], true)).toEqual([60, 120])
    expect(orientRange(orientRange([-120, 60], true), true)).toEqual([-120, 60])
    expect(Object.is(orientTick(0, true), 0)).toBe(true)
  })
})

describe('vaults', () => {
  it('reads the return off the share', () => {
    expect(vaultReturn('1.25')).toBeCloseTo(0.25, 12)
    expect(vaultReturn(null)).toBeNull()
  })
  it('takes the cut from gains only, and never from the leader', () => {
    expect(vaultExit(1200, 1000, 0.1)).toEqual({ paid: 1180, cut: 20, gain: 200 })
    expect(vaultExit(800, 1000, 0.1)).toEqual({ paid: 800, cut: 0, gain: -200 })
    expect(vaultExit(1200, 1000, 0.1, true).paid).toBe(1200)
  })
  it('has room until the leader is at 5%', () => {
    // 100 of the leader's shares carry 2,000 in all: 1,000 more at a share value of 1.
    expect(vaultRoom({ nav: '1000', totalShares: '1000', leaderShares: '100' })).toBeCloseTo(1000, 9)
    expect(vaultRoom({ nav: '4000', totalShares: '2000', leaderShares: '100' })).toBeCloseTo(0, 9)
    expect(vaultRoom({ nav: '0', totalShares: '10', leaderShares: '10' })).toBeNull()
  })
})

describe('staking', () => {
  it('compounds the rate less commission', () => {
    expect(delegatorBps(500, 1000)).toBe(450)
    const n = epochsPerYear(8000)
    const year = stakeAfter(1000, 450, 1, n)
    expect(year).toBeGreaterThan(1045)
    expect(year).toBeCloseTo(1000 * Math.exp(0.045), 3)
    expect(stakeAfter(1000, 450, 0, n)).toBe(1000)
  })
  it('says spans plainly', () => {
    expect(span(32_000)).toBe('32 seconds')
    expect(span(16_384_000)).toBe('4.6 hours')
    expect(span(42_368 * 8000)).toBe('3.9 days')
  })
  it('keeps progress between its ends', () => {
    expect(along(10, 20, 15)).toBe(0.5)
    expect(along(10, 20, 30)).toBe(1)
    expect(along(10, 10, 5)).toBe(1)
  })
})

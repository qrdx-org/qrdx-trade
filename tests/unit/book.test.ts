import { describe, expect, it } from 'vitest'
import { groupLevels, groupSteps } from '@/lib/book'

describe('order book grouping', () => {
  it('offers steps to suit the price', () => {
    expect(groupSteps(912.4)).toEqual(['0.01', '0.1', '1', '10'])
    expect(groupSteps(0.0042)).toEqual(['0.0000001', '0.000001', '0.00001', '0.0001'])
    expect(groupSteps(64_000)).toEqual(['1', '10', '100', '1000'])
    expect(groupSteps(0)).toEqual([])
  })

  it('never shows a grouped price better than what rests there', () => {
    const bids: [string, string, string][] = [['100.9', '1', '1'], ['100.1', '2', '3'], ['99.95', '4', '7']]
    expect(groupLevels(bids, '1', 'bid')).toEqual([['100', '3', '3'], ['99', '4', '7']])
    const asks: [string, string, string][] = [['101.1', '1', '1'], ['102', '2', '3'], ['102.01', '4', '7']]
    expect(groupLevels(asks, '1', 'ask')).toEqual([['102', '3', '3'], ['103', '4', '7']])
  })

  it('keeps every unit of size', () => {
    const l: [string, string, string][] = Array.from({ length: 40 }, (_, i) => [String(1 - i * 0.0007), '0.1', '0'])
    const g = groupLevels(l, '0.01', 'bid')
    expect(g[g.length - 1][2]).toBe('4')
  })
})

/** indexCandles over stubbed exchanges: a refused or cut-short answer must not blank a chart for a minute. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VerifiedAsset } from '@/lib/assets'
import { indexCandles } from '@/lib/server/reference'

const START = 1_800_000_000
let coinbase: number | 'down' = 300
let kraken: number | 'down' = 'down'
let asked = { coinbase: 0, kraken: 0 }
let n = 0
// A name of its own per test: the cache lives as long as the module.
const asset = () => ({ slug: `t${++n}`, prices: { coinbase: 'BTC-USD', kraken: 'XBTUSD' } }) as unknown as VerifiedAsset
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.useFakeTimers({ now: START * 1000 })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  asked = { coinbase: 0, kraken: 0 }
  coinbase = 300
  kraken = 'down'
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const from = String(input instanceof Request ? input.url : input).includes('coinbase') ? 'coinbase' : 'kraken'
    asked[from]++
    const bars = from === 'coinbase' ? coinbase : kraken
    if (bars === 'down') return new Response('slow down', { status: 429 })
    const t = (i: number) => START - i * 3600
    return from === 'coinbase'
      ? reply(Array.from({ length: bars }, (_, i) => [t(i), 1, 3, 2, 2, 5]))
      : reply({ error: [], result: { XXBTZUSD: Array.from({ length: bars }, (_, i) => [t(bars - i), '2', '3', '1', '2', '2', '5', 9]), last: 0 } })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('indexCandles', () => {
  it('keeps a full answer for a minute', async () => {
    const a = asset()
    expect((await indexCandles(a, '1h'))?.candles).toHaveLength(300)
    vi.advanceTimersByTime(50_000)
    await indexCandles(a, '1h')
    expect(asked).toEqual({ coinbase: 1, kraken: 0 })
  })

  it('takes the fuller source when the first is cut short', async () => {
    coinbase = 4
    kraken = 280
    const got = await indexCandles(asset(), '1h')
    expect(got?.source).toBe('kraken')
    expect(got?.candles).toHaveLength(280)
  })

  it('shows the last full answer while the sources refuse, and asks again within seconds', async () => {
    const a = asset()
    await indexCandles(a, '1h')
    coinbase = 'down'
    vi.advanceTimersByTime(61_000)
    expect((await indexCandles(a, '1h'))?.candles).toHaveLength(300)
    coinbase = 299
    vi.advanceTimersByTime(4_000)
    expect((await indexCandles(a, '1h'))?.candles).toHaveLength(299)
  })

  it('does not pass ten-minute-old candles off as current', async () => {
    const a = asset()
    await indexCandles(a, '1h')
    coinbase = 'down'
    vi.advanceTimersByTime(601_000)
    expect(await indexCandles(a, '1h')).toBeNull()
  })

  it('keeps a short but honest history short of a minute, without hammering the sources', async () => {
    coinbase = 40
    kraken = 40
    const a = asset()
    expect((await indexCandles(a, '1d'))?.candles).toHaveLength(40)
    vi.advanceTimersByTime(10_000)
    await indexCandles(a, '1d')
    expect(asked.coinbase).toBe(1)
    vi.advanceTimersByTime(6_000)
    await indexCandles(a, '1d')
    expect(asked.coinbase).toBe(2)
  })
})

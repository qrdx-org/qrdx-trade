import { ApiError, handler, intParam, json, options } from '@/lib/server/http'
import { spotCandles, spotCandlesUsd } from '@/lib/server/markets'
import { isInterval } from '@/lib/server/reference'
import { isTickInterval } from '@/lib/live-candles'
import { netFromVersion } from '@/lib/server/net'

export const GET = handler(async (req, { params }: { params: Promise<{ version: string; base: string; quote: string }> }) => {
  const { version, base, quote } = await params
  const net = netFromVersion(version)
  const url = new URL(req.url)
  const interval = url.searchParams.get('interval') ?? '1h'
  if (!isInterval(interval) && !isTickInterval(interval)) throw new ApiError('bad_request', 'interval must be one of 1m 5m 15m 1h 4h 1d, or 10t 50t 100t (trades a bar)')
  const limit = intParam(url, 'limit', 300, 1, 500)
  // ?unit=usd: the same candles in dollars (spotCandlesUsd says how each was converted).
  const usd = url.searchParams.get('unit') === 'usd'
  return json(await (usd ? spotCandlesUsd : spotCandles)(net, base, quote, interval, limit), 10)
})
export const OPTIONS = options

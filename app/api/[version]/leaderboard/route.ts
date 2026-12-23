import { cached } from '@/lib/server/cache'
import { ApiError, handler, intParam, json, options } from '@/lib/server/http'
import { spotLeaders } from '@/lib/server/leaders'
import { netFromVersion } from '@/lib/server/net'
import { leaderboard } from '@/lib/server/trading'

/** Traders ranked by result or by volume over a window: perps accounts by the node, spot ones from its trade history. */
export const GET = handler(async (req, { params }: { params: Promise<{ version: string }> }) => {
  const net = netFromVersion((await params).version)
  const q = new URL(req.url).searchParams
  const window = q.get('window') ?? 'week'
  const metric = q.get('metric') ?? 'pnl'
  const market = q.get('market') ?? 'perps'
  const limit = intParam(new URL(req.url), 'limit', 50, 1, 500)
  if (market === 'spot') return json(await cached(net.key(`leaderboard:spot:${window}:${metric}:${limit}`), 30_000, () => spotLeaders(net, window, metric, limit)), 30)
  if (market !== 'perps') throw new ApiError('bad_request', 'market is perps or spot')
  return json(await cached(net.key(`leaderboard:${window}:${metric}:${limit}`), 30_000, () => leaderboard(net, window, metric, limit)), 30)
})
export const OPTIONS = options

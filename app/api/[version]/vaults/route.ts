import { cached } from '@/lib/server/cache'
import { checkTraderAddress } from '@/lib/server/accounts'
import { handler, json, options } from '@/lib/server/http'
import { netFromVersion } from '@/lib/server/net'
import { vaults } from '@/lib/server/trading'

/** User vaults (copy trading) and markets' liquidity vaults, largest first; with ?holder= that account's stake in each. */
export const GET = handler(async (req, { params }: { params: Promise<{ version: string }> }) => {
  const net = netFromVersion((await params).version)
  const holder = new URL(req.url).searchParams.get('holder')
  if (holder) {
    checkTraderAddress(holder)
    return json(await cached(net.key(`vaults:${holder}`), 5_000, () => vaults(net, holder)), 2)
  }
  return json(await cached(net.key('vaults'), 5_000, () => vaults(net)), 5)
})
export const OPTIONS = options

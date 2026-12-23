import { handler, json, options } from '@/lib/server/http'
import { checkTraderAddress } from '@/lib/server/accounts'
import { netFromVersion } from '@/lib/server/net'
import { accountPnl, PNL_CACHE_SEC } from '@/lib/server/pnl'

/** Realized and unrealized trading PnL, per market and over time (lib/server/pnl.ts). */
export const GET = handler(async (_req, { params }: { params: Promise<{ version: string; address: string }> }) => {
  const { version, address } = await params
  checkTraderAddress(address)
  return json(await accountPnl(netFromVersion(version), address), PNL_CACHE_SEC)
})
export const OPTIONS = options

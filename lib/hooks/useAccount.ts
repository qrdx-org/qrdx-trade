'use client'

import { useEffect } from 'react'
import { useApi } from '@/lib/hooks/useApi'
import { useNodeStream, useStreamLive } from '@/lib/hooks/useNodeStream'
import type { AccountResponse } from '@/lib/types'
import { onPendingChange } from '@/lib/wallet/pending'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

/**
 * The trading account (the wallet's own, or a sub-account or vault it trades as): re-read when
 * the node says its spot or perps state changed (a block filled an order, a swap settled), and
 * polled slowly as a fallback.
 */
export function useAccount(): ReturnType<typeof useApi<AccountResponse>> {
  const { apiBase, network } = useNet()
  const w = useWallet()
  const a = w.tradingAccount
  const live = useStreamLive(network.nodeUrl)
  const acct = useApi<AccountResponse>(a ? `${apiBase}/accounts/${a}` : null, live ? 20_000 : 3_000)
  const { refresh } = acct
  useEffect(() => onPendingChange(refresh), [refresh])
  useNodeStream(network.nodeUrl, [a && `spot_account:${a}`, a && `perp_account:${a}`], refresh, 750)
  return acct
}

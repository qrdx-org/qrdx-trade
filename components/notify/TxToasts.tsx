'use client'

import { useEffect, useRef } from 'react'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { dismiss, isShown, toast } from '@/components/notify/toast'
import { usePendingTxs, type PendingTx } from '@/lib/wallet/pending'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

/**
 * What you signed, followed to its block: a note appears when a transaction is sent and changes in
 * place when a block carries it out or refuses it. Only what was sent while this page was open; the
 * rest is under Transactions.
 */
export function TxToasts() {
  const w = useWallet()
  const { slot } = useNet()
  const { txs } = usePendingTxs(w.trader, slot)
  const since = useRef(Date.now() / 1000)
  const said = useRef(new Map<string, PendingTx['status']>())
  useEffect(() => {
    for (const t of txs) {
      if (t.submittedAt < since.current || said.current.get(t.txHash) === t.status) continue
      const first = !said.current.has(t.txHash)
      said.current.set(t.txHash, t.status)
      const id = `tx-${t.txHash}`
      // Dismissed while waiting: only a refusal is worth another word.
      if (!first && !isShown(id) && t.status === 'success') continue
      toast({
        id,
        status: t.status,
        title: t.label,
        body: (
          <>
            {t.status === 'pending' ? 'Sent. Waiting for a block.' : t.status === 'success' ? `Done in block ${t.blockHeight?.toLocaleString() ?? ''}` : t.error || 'Refused by the network.'} <ExplorerLink kind="tx" id={t.txHash} className="ml-1" />
          </>
        ),
        tone: t.status === 'failed' ? 'ask' : undefined,
        ttl: t.status === 'pending' ? 0 : t.status === 'failed' ? 14_000 : 5_000,
      })
    }
  }, [txs])
  useEffect(() => () => said.current.forEach((_, h) => dismiss(`tx-${h}`)), [])
  return null
}

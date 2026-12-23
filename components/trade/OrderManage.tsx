'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { Hold, Menu } from '@/components/motion'
import { Entry } from '@/components/trade/ticket/parts'
import { rowButton } from '@/components/trade/table'
import type { ExchangeRequest } from '@/lib/wallet/WalletContext'
import { useWallet } from '@/lib/wallet/WalletContext'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { cn } from '@/lib/utils'

/** The most operations one BATCH holds (qrdx-node BATCH_MAX_ACTIONS). */
export const BATCH_MAX = 20

/**
 * Several exchange operations. On a node with BATCH (docs/TRADING_FEATURES.md §5) they go
 * with one approval, up to 20 at a time, each group all or nothing. On an older node each is
 * its own signed transaction, so the wallet asks for each; consecutive nonces put them in
 * order, and a block applies them in that order.
 */
export function useSequence() {
  const w = useWallet()
  const { trading } = useFeatures()
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (requests: ExchangeRequest[], label?: string): Promise<boolean> => {
    setError(null)
    setProgress({ done: 0, total: requests.length })
    try {
      if (trading && requests.length > 1) {
        for (let i = 0; i < requests.length; i += BATCH_MAX) {
          const group = requests.slice(i, i + BATCH_MAX)
          await w.sendExchangeBatch({
            ops: group.map((r) => ({ op: r.op, params: r.params, gasLimit: r.gasLimit })),
            label: label ?? group.map((r) => r.label).join('; '),
            market: group[0].market,
          })
          setProgress({ done: Math.min(requests.length, i + BATCH_MAX), total: requests.length })
        }
        return true
      }
      for (let i = 0; i < requests.length; i++) {
        await w.sendExchange(requests[i])
        setProgress({ done: i + 1, total: requests.length })
      }
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setProgress(null)
    }
  }
  return { run, progress, error, setError }
}

/** The line over a table of orders: what went wrong, and "Cancel all", which is held to confirm. */
export function TableBar({ error, count, noun = 'orders', busy, onCancelAll }: { error: string | null; count: number; noun?: string; busy: { done: number; total: number } | null; onCancelAll: () => void }) {
  const { trading } = useFeatures()
  if (!error && count < 2) return null
  return (
    <div className="flex items-center justify-between gap-3 border-b px-4 py-2 text-xs">
      <span className={cn('min-w-0 truncate', error ? 'text-ask' : 'text-muted-foreground')}>{error ?? `${count} ${noun}`}</span>
      {count > 1 &&
        (busy ? (
          <span className="awaiting text-muted-foreground">
            Cancelling {busy.done + 1} of {busy.total}
          </span>
        ) : (
          <span className="flex items-center gap-2.5">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">Hold to cancel. {trading ? (count > BATCH_MAX ? `One approval per ${BATCH_MAX}.` : 'One approval.') : 'Your wallet asks to sign each.'}</span>
            <Hold onConfirm={onCancelAll}>Cancel all ({count})</Hold>
          </span>
        ))}
    </div>
  )
}

/**
 * Edit an open order's price and size. On a node with MODIFY_ORDER / PERP_MODIFY it changes in
 * one step: a smaller size at the same price keeps its place in the queue, anything else
 * re-places it, all or nothing. On an older node it is replaced: cancelled, then placed again
 * at the new terms, in one signing sequence; the new order joins the back of the queue, and if
 * the cancel lands but the new order is refused, no order is left.
 */
export function AmendOrder({
  price,
  size,
  unit = '',
  sizeUnit = '',
  priceLabel = 'Price',
  onSubmit,
  busy,
  noSize,
}: {
  price: string
  size: string
  unit?: string
  sizeUnit?: string
  priceLabel?: string
  onSubmit: (price: string, size: string) => void
  busy: boolean
  /** Only the price changes (a position's TP/SL, sized to the position). */
  noSize?: boolean
}) {
  const { trading } = useFeatures()
  const [p, setP] = useState(price)
  const [s, setS] = useState(size)
  const valid = /^\d*\.?\d+$/.test(p) && Number(p) > 0 && (noSize || (/^\d*\.?\d+$/.test(s) && Number(s) > 0))
  const changed = p !== price || s !== size
  return (
    <Menu
      label="Edit order"
      align="end"
      side="top"
      className="w-72 p-3"
      onOpenChange={(o) => o && (setP(price), setS(size))}
      trigger={
        <button type="button" disabled={busy} aria-label="Edit order" title="Edit price or size" className={cn(rowButton, 'w-7 justify-center px-0')}>
          <Pencil className="h-3 w-3" />
        </button>
      }
    >
      {(close) => (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!valid || !changed || busy) return
            close()
            onSubmit(p, s)
          }}
        >
          <Entry small label={priceLabel} value={p} onChange={setP} unit={unit} />
          {!noSize && <Entry small label="Size" value={s} onChange={setS} unit={sizeUnit} />}
          <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
            {trading ? 'Changes in one step. Only a smaller size at the same price keeps its place in the queue.' : 'Cancelled, then placed again at these terms (two signatures). It loses its place in the queue.'}
          </p>
          <button type="submit" disabled={!valid || !changed || busy} className="press h-9 w-full rounded-full bg-foreground text-xs font-semibold text-background disabled:opacity-40">
            {trading ? 'Change order' : 'Replace order'}
          </button>
        </form>
      )}
    </Menu>
  )
}

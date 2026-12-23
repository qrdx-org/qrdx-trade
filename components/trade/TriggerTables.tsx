'use client'

import Link from 'next/link'
import { useState } from 'react'
import { fixed, price as fmtPrice, size as fmtSize } from '@/lib/format'
import type { AccountResponse, AccountTrigger } from '@/lib/types'
import type { ExchangeRequest } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { AmendOrder, TableBar, useSequence } from '@/components/trade/OrderManage'
import { Blank, Cell, LoadingRows, rowButton, Table } from '@/components/trade/table'
import { rememberedTarget } from '@/lib/oco'

/** Seconds from now to a block time. */
const secondsUntil = (blockTime: string) => Math.max(0, Math.round(Number(blockTime) - Date.now() / 1000))

const KIND: Record<string, string> = { sl: 'Stop', tp: 'Take profit', oco: 'Stop / TP' }

/** Cancelling a trigger: PERP_CANCEL for a perps one, CANCEL_ORDER (refunding its escrow) for spot. */
export function cancelTriggerReq(t: AccountTrigger): ExchangeRequest {
  return t.kindOf === 'perp'
    ? { op: 'PERP_CANCEL', params: { market_id: t.market, order_id: t.orderId }, label: `Cancel ${KIND[t.kind] ?? t.kind} ${t.market} @ ${t.triggerPrice}`, market: t.market }
    : { op: 'CANCEL_ORDER', params: { order_id: t.orderId, pair: t.pair! }, label: `Cancel ${KIND[t.kind] ?? t.kind} ${t.market} @ ${t.triggerPrice}`, market: t.market }
}

/**
 * Waiting stop-loss / take-profit orders (perp_getTriggers): perps ones on the mark price,
 * spot ones on the pair's last trade. Shown only on a node with trigger orders.
 */
export function TriggersTable({ account, kindOf, onlyMarket }: { account: AccountResponse | null; kindOf: 'perp' | 'spot'; onlyMarket?: string }) {
  const seq = useSequence()
  const [busy, setBusy] = useState<string | null>(null)
  if (!account) return <LoadingRows />
  const rows = (account.triggers ?? []).filter((t) => t.kindOf === kindOf && (!onlyMarket || t.market === onlyMarket))
  if (!rows.length)
    return (
      <Blank title={`No take profits or stops${onlyMarket ? ' on this market' : ''}`}>
        {kindOf === 'perp' ? 'Drag TP or SL out of your position on the chart, or add them to an order as you place it.' : 'Drag TP or SL out of your holding on the chart, or add them to a market order.'}
      </Blank>
    )
  const go = async (key: string, reqs: ExchangeRequest[], label?: string) => {
    setBusy(key)
    await seq.run(reqs, label)
    setBusy(null)
  }
  // A perps trigger's price changes in place (PERP_MODIFY); the size of a position's TP/SL follows the position.
  const modify = (t: AccountTrigger, trigger: string, size: string) =>
    go(t.orderId, [
      {
        op: 'PERP_MODIFY',
        params: { market_id: t.market, order_id: t.orderId, trigger_price: trigger, ...(t.size !== 'position' && size ? { size } : {}) },
        label: `Move ${KIND[t.kind] ?? t.kind} ${t.market} to ${trigger}`,
        market: t.market,
      },
    ])
  return (
    <>
      <TableBar error={seq.error} count={rows.length} noun="triggers" busy={busy === '*' ? seq.progress : null} onCancelAll={() => void go('*', rows.map(cancelTriggerReq), `Cancel ${rows.length} triggers`)} />
      <Table head={[{ label: 'Market', left: true }, { label: 'Type', left: true }, { label: 'Side', left: true }, { label: 'Trigger' }, { label: 'Then' }, { label: 'Size' }, { label: '' }]}>
        {rows.map((t) => {
          const target = t.kind === 'oco' ? (t.tpPrice ?? rememberedTarget(t.path, t.triggerPrice)) : null
          return (
            <tr key={t.orderId}>
              <Cell left className="font-medium">{t.path ? <Link href={t.path} className="hover:underline">{t.market}</Link> : t.market}</Cell>
              <Cell left>{KIND[t.kind] ?? t.kind}</Cell>
              <Cell left className={t.side === 'buy' ? 'text-bid' : 'text-ask'}>{t.side === 'buy' ? 'Buy' : 'Sell'}</Cell>
              <Cell>
                {t.kind === 'oco' ? (
                  <>
                    {target ? <span className="text-bid">{fmtPrice(target)}</span> : <span className="text-muted-foreground" title="Set from another device, and the node does not report it">target not reported</span>} / <span className="text-ask">{fmtPrice(t.triggerPrice)}</span>
                  </>
                ) : (
                  fmtPrice(t.triggerPrice)
                )}
              </Cell>
              <Cell className="text-muted-foreground">{t.limitPrice ? `Limit ${fmtPrice(t.limitPrice)}` : 'Market'}</Cell>
              <Cell>{t.size === 'position' ? 'All of the position' : `${fmtSize(t.size)}${t.base ? ` ${t.base.symbol}` : ''}`}</Cell>
              <Cell>
                <span className="inline-flex items-center gap-1.5">
                  {t.kindOf === 'perp' && t.kind !== 'oco' && (
                    <AmendOrder price={t.triggerPrice} size={t.size === 'position' ? '' : t.size} priceLabel="Trigger price" noSize={t.size === 'position'} busy={!!busy} onSubmit={(p, sz) => void modify(t, p, sz)} />
                  )}
                  <button type="button" onClick={() => void go(t.orderId, [cancelTriggerReq(t)])} disabled={!!busy} className={cn(rowButton, 'hover:border-ask/50 hover:text-ask')}>
                    {busy === t.orderId ? 'Confirm in wallet' : 'Cancel'}
                  </button>
                </span>
              </Cell>
            </tr>
          )
        })}
      </Table>
    </>
  )
}

/** TWAPs in progress (perp_getTwaps), perps or spot. */
export function TwapsTable({ account, perp }: { account: AccountResponse | null; perp: boolean }) {
  const seq = useSequence()
  const [busy, setBusy] = useState<string | null>(null)
  if (!account) return <LoadingRows />
  const rows = (account.twaps ?? []).filter((t) => t.perp === perp)
  if (!rows.length) return <Blank title="No TWAPs running" />
  return (
    <>
      {seq.error && <p className="border-b px-4 py-2 text-xs text-ask">{seq.error}</p>}
      <Table head={[{ label: 'Market', left: true }, { label: 'Side', left: true }, { label: 'Progress', left: true }, { label: 'Done' }, { label: 'Next slice' }, { label: '' }]}>
        {rows.map((t) => {
          const next = secondsUntil(t.nextTime)
          const pct = Number(t.total) > 0 ? Math.min(100, (Number(t.done) / Number(t.total)) * 100) : 0
          return (
            <tr key={t.twapId}>
              <Cell left className="font-medium">{t.perp ? t.market : `${t.tokenIn?.symbol ?? '?'} → ${t.tokenOut?.symbol ?? '?'}`}</Cell>
              <Cell left className={t.side === 'sell' ? 'text-ask' : 'text-bid'}>
                {t.perp ? (t.side === 'buy' ? 'Buy' : 'Sell') : 'Swap'}
                {t.reduceOnly ? ' · reduce' : ''}
              </Cell>
              <Cell left>
                <span className="flex items-center gap-2.5">
                  <span className="h-1 w-24 overflow-hidden rounded-full bg-foreground/10">
                    <span className="block h-full rounded-full bg-foreground transition-[width] duration-700 ease-out-expo" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="text-muted-foreground">
                    {t.slicesDone} of {t.slices}
                  </span>
                </span>
              </Cell>
              <Cell title={!t.perp && t.tokenOut ? `Received ${fixed(t.received, 6)} ${t.tokenOut.symbol}` : undefined}>
                {fmtSize(t.done)} / {fmtSize(t.total)}
              </Cell>
              <Cell className="text-muted-foreground">{next ? `${next}s` : 'this block'}</Cell>
              <Cell>
                <button
                  type="button"
                  onClick={async () => {
                    setBusy(t.twapId)
                    await seq.run([{ op: 'TWAP_CANCEL', params: { twap_id: t.twapId }, label: `Stop TWAP ${t.market}`, market: t.market }])
                    setBusy(null)
                  }}
                  disabled={!!busy}
                  className={cn(rowButton, 'hover:border-ask/50 hover:text-ask')}
                >
                  {busy === t.twapId ? 'Confirm in wallet' : 'Stop'}
                </button>
              </Cell>
            </tr>
          )
        })}
      </Table>
    </>
  )
}

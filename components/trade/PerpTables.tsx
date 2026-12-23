'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Menu, Segment } from '@/components/motion'
import { AmendOrder, TableBar, useSequence } from '@/components/trade/OrderManage'
import { Blank, Cell, LoadingRows, rowButton, Table } from '@/components/trade/table'
import { digits, Entry } from '@/components/trade/ticket/parts'
import { closeRequest, positionLegRequest } from '@/components/trade/trading/usePerpTrading'
import { moveAt, pnlAt, signedMoney, signedPercent } from '@/lib/chart/levels'
import { dec, div, isAmount, mul, str } from '@/lib/decimal'
import { fixed, price as fmtPrice, size as fmtSize, tone } from '@/lib/format'
import type { AccountResponse } from '@/lib/types'
import { useWallet } from '@/lib/wallet/WalletContext'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { protectiveLegError } from '@/lib/orders'
import { gridPriceError } from '@/lib/perps'
import { cn } from '@/lib/utils'

/** The price grid of a market whose own is not at hand here: fits every size step the node allows by default. */
const ANY_GRID = 4
const SHARES = ['25', '50', '75', '100'] as const

export const perpPath = (marketId: string) => {
  const [base, quote] = marketId.split('-')
  return `/perps/${base.toLowerCase()}/${(quote ?? 'usd').toLowerCase()}`
}

export function PositionsTable({ account }: { account: AccountResponse | null }) {
  const { trading } = useFeatures()
  if (!account) return <LoadingRows />
  const rows = Object.entries(account.perp?.positions ?? {}).filter(([, p]) => dec(p.size) !== 0n)
  if (!rows.length) return <Blank title="No open positions">Go long or short and the position appears here and on the chart, where you can set its take profit and stop loss and close it.</Blank>
  return (
    <Table
      minWidth={880}
      head={[
        { label: 'Market', left: true },
        { label: 'Size' },
        { label: 'Entry' },
        { label: 'Mark' },
        { label: 'PnL (on margin)' },
        { label: 'Liq. price', title: 'Estimate: other positions held at their current marks' },
        ...(trading ? [{ label: 'TP / SL' }] : []),
        { label: '' },
      ]}
    >
      {rows.map(([id, p]) => {
        const long = dec(p.size) > 0n
        const margin = dec(p.leverage) > 0n ? div(mul(dec(p.entry_price), dec(p.size.replace('-', ''))), dec(p.leverage)) : 0n
        return (
          <tr key={id}>
            <Cell left>
              <span className="flex items-center gap-2.5">
                <span className={cn('h-6 w-[3px] rounded-full', long ? 'bg-bid' : 'bg-ask')} />
                <span className="leading-tight">
                  <Link href={perpPath(id)} className="font-medium hover:underline">
                    {id}
                  </Link>
                  <span className="block text-[11px] text-muted-foreground">
                    <span className={long ? 'text-bid' : 'text-ask'}>{long ? 'Long' : 'Short'}</span> {fixed(p.leverage, 1)}× {p.isolated ? 'isolated' : 'cross'}
                    {trading && p.isolated && <IsolatedMargin marketId={id} margin={p.isolated_margin} />}
                  </span>
                </span>
              </span>
            </Cell>
            <Cell>{fmtSize(p.size.replace('-', ''))}</Cell>
            <Cell>{fmtPrice(p.entry_price)}</Cell>
            <Cell>{fmtPrice(p.mark_price)}</Cell>
            <Cell className={cn('font-medium', tone(p.unrealized_pnl))}>
              {signedMoney(p.unrealized_pnl, '')}
              {margin > 0n && <span className="block text-[11px] font-normal">{signedPercent(str(div(dec(p.unrealized_pnl) * 100n, margin)))}</span>}
            </Cell>
            <Cell className="text-warn">{fmtPrice(p.liquidation_price)}</Cell>
            {trading && (
              <Cell>
                <PositionTpSl account={account} marketId={id} size={p.size} mark={p.mark_price} entry={p.entry_price} />
              </Cell>
            )}
            <Cell>
              <ClosePosition marketId={id} size={p.size} mark={p.mark_price} entry={p.entry_price} />
            </Cell>
          </tr>
        )
      })}
    </Table>
  )
}

/** Close a position, or a share of it, saying what that would realize at the mark before it is signed. */
export function ClosePosition({ marketId, size, mark, entry }: { marketId: string; size: string; mark: string; entry: string }) {
  const w = useWallet()
  const [share, setShare] = useState<(typeof SHARES)[number]>('100')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const long = dec(size) > 0n
  const part = str((dec(size) * BigInt(share)) / 100n)
  const go = async (close: () => void) => {
    setBusy(true)
    setErr(null)
    try {
      await w.sendExchange(closeRequest(marketId, size, mark, Number(share)))
      close()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Menu
      label={`Close ${marketId}`}
      align="end"
      side="top"
      className="w-72 p-3"
      onOpenChange={(o) => o && (setShare('100'), setErr(null))}
      trigger={
        <button type="button" className={rowButton}>
          Close <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      }
    >
      {(close) => (
        <div className="space-y-3 text-xs">
          <Segment label="Share to close" fill value={share} onChange={(v) => setShare(v as typeof share)} options={SHARES.map((v) => ({ value: v, label: `${v}%` }))} />
          <p className="num flex justify-between">
            <span className="text-muted-foreground">{long ? 'Sells' : 'Buys'}</span> {fmtSize(part.replace('-', ''))}
          </p>
          <p className="num flex justify-between">
            <span className="text-muted-foreground">Realizes at the mark</span> <span className={tone(pnlAt(mark, entry, part))}>{signedMoney(pnlAt(mark, entry, part), '')}</span>
          </p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">Fills against the book now, at most 2% through the mark. What does not fill stays open.</p>
          {err && <p className="text-[11px] text-ask">{err}</p>}
          <button type="button" disabled={busy} onClick={() => void go(close)} className={cn('press h-9 w-full rounded-full text-xs font-semibold text-background disabled:opacity-60', long ? 'bg-ask' : 'bg-bid', busy && 'awaiting')}>
            {busy ? 'Confirm in your wallet' : `Close ${share === '100' ? 'position' : `${share}%`}`}
          </button>
        </div>
      )}
    </Menu>
  )
}

export function PerpOrdersTable({ account }: { account: AccountResponse | null }) {
  const seq = useSequence()
  const { trading } = useFeatures()
  const [busy, setBusy] = useState<string | null>(null)
  if (!account) return <LoadingRows />
  const orders = account.perp?.orders ?? []
  if (!orders.length) return <Blank title="No open orders">A limit order that does not fill at once rests here and as a line on the chart. Drag the line to move it.</Blank>
  type Order = (typeof orders)[number]
  const cancelReq = (o: Order) => ({
    op: 'PERP_CANCEL',
    params: { market_id: o.market_id, order_id: o.order_id },
    label: `Cancel ${o.market_id} ${o.side} ${o.size} @ ${o.price}`,
    market: o.market_id,
  })
  const cancel = async (o: Order) => {
    setBusy(o.order_id)
    await seq.run([cancelReq(o)])
    setBusy(null)
  }
  const amend = async (o: Order, price: string, size: string) => {
    setBusy(o.order_id)
    // PERP_MODIFY: `size` is what should be left; a smaller size at the same price keeps the queue.
    if (trading) {
      await seq.run([
        {
          op: 'PERP_MODIFY',
          params: { market_id: o.market_id, order_id: o.order_id, size, price },
          label: `Change ${o.market_id} ${o.side} to ${size} @ ${price}`,
          market: o.market_id,
        },
      ])
      setBusy(null)
      return
    }
    await seq.run([
      cancelReq(o),
      {
        op: 'PERP_ORDER',
        params: { market_id: o.market_id, side: o.side, size, price, ...(o.reduce_only ? { reduce_only: true } : {}) },
        label: `${o.side === 'buy' ? 'Long' : 'Short'} ${size} ${o.market_id} @ ${price} (replaces ${o.order_id.slice(0, 8)})`,
        market: o.market_id,
      },
    ])
    setBusy(null)
  }
  return (
    <>
      <TableBar
        error={seq.error}
        count={orders.length}
        busy={busy === '*' ? seq.progress : null}
        onCancelAll={async () => {
          setBusy('*')
          await seq.run(orders.map(cancelReq), `Cancel ${orders.length} perps orders`)
          setBusy(null)
        }}
      />
      <Table head={[{ label: 'Market', left: true }, { label: 'Side', left: true }, { label: 'Price' }, { label: 'Size' }, { label: 'Filled' }, { label: 'Value' }, { label: '' }]}>
        {orders.map((o) => (
          <tr key={o.order_id}>
            <Cell left className="font-medium">
              <Link href={perpPath(o.market_id)} className="hover:underline">
                {o.market_id}
              </Link>
            </Cell>
            <Cell left className={o.side === 'buy' ? 'text-bid' : 'text-ask'}>
              {o.side === 'buy' ? 'Long' : 'Short'}
              {o.reduce_only && <span className="text-muted-foreground"> · reduce only</span>}
            </Cell>
            <Cell>{fmtPrice(o.price)}</Cell>
            <Cell>{fmtSize(o.size)}</Cell>
            <Cell>
              <Filled done={o.filled} of={o.size} />
            </Cell>
            <Cell className="text-muted-foreground">{fixed(str(mul(dec(o.price), dec(o.remaining))), 2)}</Cell>
            <Cell>
              <span className="inline-flex items-center gap-1.5">
                <AmendOrder price={o.price} size={o.remaining} busy={!!busy} onSubmit={(p, sz) => void amend(o, p, sz)} />
                <button type="button" onClick={() => void cancel(o)} disabled={!!busy} className={cn(rowButton, 'hover:border-ask/50 hover:text-ask')}>
                  {busy === o.order_id ? 'Confirm in wallet' : 'Cancel'}
                </button>
              </span>
            </Cell>
          </tr>
        ))}
      </Table>
    </>
  )
}

/** How much of an order has filled. */
export function Filled({ done, of }: { done: string; of: string }) {
  const pct = Number(of) > 0 ? Math.min(100, (Number(done) / Number(of)) * 100) : 0
  return (
    <span className="inline-flex items-center gap-2" title={`${fmtSize(done)} of ${fmtSize(of)}`}>
      <span className="h-1 w-12 overflow-hidden rounded-full bg-foreground/10">
        <span className="block h-full rounded-full bg-foreground transition-[width] duration-700 ease-out-expo" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-8 text-muted-foreground">{pct.toFixed(0)}%</span>
    </span>
  )
}

/**
 * A position's take profit and stop loss: PERP_TRIGGER with `position: true`, which closes the
 * whole position whatever its size when it fires, and goes once there is none. Shows the ones
 * waiting; sets either or both with one approval.
 */
export function PositionTpSl({ account, marketId, size, mark, entry, label = 'Set', plain = false }: { account: AccountResponse; marketId: string; size: string; mark: string; entry: string; /** The button while none is set; always, with `plain` (beside a rail that shows them). */ label?: string; plain?: boolean }) {
  const w = useWallet()
  const long = dec(size) > 0n
  const mine = (account.triggers ?? []).filter((t) => t.kindOf === 'perp' && t.market === marketId && t.size === 'position')
  const now = { tp: mine.find((t) => t.kind === 'tp'), sl: mine.find((t) => t.kind === 'sl') }
  const [tp, setTp] = useState('')
  const [sl, setSl] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const problem = (() => {
    if (!tp && !sl) return 'Enter a take profit, a stop loss, or both.'
    return (tp && (protectiveLegError(long, 'tp', tp, mark) || gridPriceError(tp, ANY_GRID, marketId))) || (sl && (protectiveLegError(long, 'sl', sl, mark) || gridPriceError(sl, ANY_GRID, marketId))) || null
  })()
  const submit = async (close: () => void) => {
    if (problem) return
    setBusy(true)
    setErr(null)
    // A new one replaces the waiting one of its kind: cancel that first, in the same batch.
    const ops = ([['tp', tp], ['sl', sl]] as const).flatMap(([leg, price]) =>
      price ? [...(now[leg] ? [{ op: 'PERP_CANCEL', params: { market_id: marketId, order_id: now[leg]!.orderId }, label: `Cancel ${leg} ${marketId}`, market: marketId }] : []), positionLegRequest(marketId, long, leg, price)] : []
    )
    try {
      if (ops.length === 1) await w.sendExchange(ops[0])
      else await w.sendExchangeBatch({ ops, label: `${marketId} position TP / SL`, market: marketId })
      close()
      setTp('')
      setSl('')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const result = (p: string) => isAmount(p) && dec(p) > 0n && (
    <span className={tone(pnlAt(p, entry, size))}>
      {signedMoney(pnlAt(p, entry, size), '')} · {signedPercent(moveAt(p, entry, long))}
    </span>
  )
  return (
    <Menu
      label={`${marketId} take profit and stop loss`}
      align="end"
      side="top"
      className="w-80 p-3"
      onOpenChange={(o) => !o && setErr(null)}
      trigger={
        <button type="button" className={rowButton} title="Set the position's take profit and stop loss">
          {!plain && (now.tp || now.sl) ? (
            <span className="num">
              <span className="text-bid">{now.tp ? fmtPrice(now.tp.triggerPrice) : '—'}</span> / <span className="text-ask">{now.sl ? fmtPrice(now.sl.triggerPrice) : '—'}</span>
            </span>
          ) : (
            label
          )}
        </button>
      }
    >
      {(close) => (
        <div className="space-y-2.5 text-xs">
          <p className="leading-relaxed text-muted-foreground">
            Mark <span className="num text-foreground">{fmtPrice(mark)}</span>. Each closes the whole position when the mark reaches it, at most 10% through.
          </p>
          {(['tp', 'sl'] as const).map((leg) => (
            <div key={leg}>
              <Entry small label={leg === 'tp' ? 'Take profit' : 'Stop loss'} value={leg === 'tp' ? tp : sl} onChange={(v) => (leg === 'tp' ? setTp : setSl)(digits(v))} unit="" placeholder={(leg === 'tp') === long ? 'above mark' : 'below mark'} />
              <p className="num mt-1 flex h-4 justify-between px-1 text-[11px] text-muted-foreground">
                <span>{now[leg] ? `Now ${fmtPrice(now[leg]!.triggerPrice)}` : ''}</span>
                {result(leg === 'tp' ? tp : sl)}
              </p>
            </div>
          ))}
          {((problem && (tp || sl)) || err) && <p className="text-[11px] text-ask">{err ?? problem}</p>}
          <button type="button" disabled={!!problem || busy} onClick={() => void submit(close)} className={cn('press h-9 w-full rounded-full bg-foreground text-xs font-semibold text-background disabled:opacity-40', busy && 'awaiting')}>
            {busy ? 'Confirm in your wallet' : 'Set TP / SL'}
          </button>
        </div>
      )}
    </Menu>
  )
}

/** Add margin to an isolated position, or take some back (PERP_ISOLATED_MARGIN, negative removes). */
function IsolatedMargin({ marketId, margin }: { marketId: string; margin: string }) {
  const w = useWallet()
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const go = async (sign: 1 | -1, close: () => void) => {
    if (!isAmount(amount) || dec(amount) <= 0n) return setErr('Enter an amount.')
    setBusy(true)
    setErr(null)
    try {
      await w.sendExchange({
        op: 'PERP_ISOLATED_MARGIN',
        params: { market_id: marketId, amount: sign < 0 ? `-${amount}` : amount },
        label: `${sign < 0 ? 'Remove' : 'Add'} ${amount} isolated margin ${marketId}`,
        market: marketId,
      })
      close()
      setAmount('')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Menu
      label="Isolated margin"
      className="w-64 p-3"
      trigger={
        <button type="button" className="ml-1.5 underline decoration-dotted underline-offset-4 hover:text-foreground" title="Add or remove isolated margin">
          {fixed(margin, 2)} margin
        </button>
      }
    >
      {(close) => (
        <div className="space-y-2 text-xs">
          <Entry small label="Margin" value={amount} onChange={setAmount} unit="" placeholder={fixed(margin, 2)} />
          {err && <p className="text-[11px] text-ask">{err}</p>}
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" disabled={busy} onClick={() => void go(1, close)} className={cn(rowButton, 'justify-center')}>
              Add
            </button>
            <button type="button" disabled={busy} onClick={() => void go(-1, close)} className={cn(rowButton, 'justify-center')}>
              Remove
            </button>
          </div>
        </div>
      )}
    </Menu>
  )
}

'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { CloseEditor } from '@/components/chart/LevelEditor'
import type { ChartPosition } from '@/components/chart/types'
import { LineTabs, Menu, TxMark } from '@/components/motion'
import type { DockTab } from '@/components/terminal/Terminal'
import { ExplorerLink } from '@/components/trade/ExplorerLink'
import { AmendOrder, TableBar, useSequence } from '@/components/trade/OrderManage'
import { Filled } from '@/components/trade/PerpTables'
import { Blank, Cell, LoadingRows, rowButton, Table } from '@/components/trade/table'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { moveAt, signedMoney, signedPercent } from '@/lib/chart/levels'
import { dec, mul, str } from '@/lib/decimal'
import { fixed, price as fmtPrice, size as fmtSize, timeAgo, tone } from '@/lib/format'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { orderMarket, spotLimitParams } from '@/lib/orders'
import type { AccountResponse, PnlResponse } from '@/lib/types'
import { usePendingTxs } from '@/lib/wallet/pending'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

export type AccountTab = DockTab & {
  /** Shown without a wallet (market info, scripts). */
  public?: boolean
}

/** A page's own tabs, then Transactions, then `extra`; the ones about an account ask for a wallet first. */
export function useAccountTabs(tabs: AccountTab[], extra: AccountTab[] = []): DockTab[] {
  const w = useWallet()
  const { slot } = useNet()
  const { txs, pending } = usePendingTxs(w.trader, slot)
  const all: AccountTab[] = [...tabs, { id: 'txs', label: 'Transactions', count: pending, render: () => <Transactions txs={txs} /> }, ...extra]
  return all.map((t) => (w.trader || t.public ? t : { ...t, count: undefined, render: () => <NoWallet /> }))
}

function NoWallet() {
  return (
    <Blank title="Your side of the market" action={<ConnectButton className="h-9 rounded-full px-5" />}>
      Connect the QRDX Wallet to see what you hold, your orders and what you have sent, here and on the chart.
    </Blank>
  )
}

/** Those tabs in a panel of their own (the portfolio page). */
export function AccountPanel({ tabs, extra }: { tabs: AccountTab[]; extra?: AccountTab[] }) {
  const all = useAccountTabs(tabs, extra)
  const [tab, setTab] = useState(all[0].id)
  const current = all.find((t) => t.id === tab) ?? all[0]
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="h-11 shrink-0 border-b">
        <LineTabs label="Account" tabs={all.map(({ id, label, count }) => ({ id, label, count }))} value={current.id} onChange={setTab} />
      </div>
      <div key={current.id} className="swap-in min-h-0 flex-1 overflow-auto">
        {current.render()}
      </div>
    </div>
  )
}

export function BalancesTable({ account }: { account: AccountResponse | null }) {
  if (!account) return <LoadingRows />
  if (!account.balances.length) return <Blank title="Nothing here yet">Send tokens to this account, or swap into one, and they show up here.</Blank>
  return (
    <Table minWidth={520} head={[{ label: 'Asset', left: true }, { label: 'Available' }, { label: 'In orders' }, { label: 'Total' }, { label: 'Token', left: true, className: 'hidden md:table-cell' }]}>
      {account.balances.map((b) => (
        <tr key={b.asset.segment}>
          <Cell left>
            <span className="flex items-center gap-2.5 font-medium">
              <TokenBadge asset={b.asset} size="sm" />
              {b.asset.symbol}
              {!b.asset.verified && <span className="text-[11px] font-normal text-warn">unverified</span>}
            </span>
          </Cell>
          <Cell>{fmtSize(b.balance)}</Cell>
          <Cell className="text-muted-foreground">{fmtSize(b.inOrders)}</Cell>
          <Cell className="font-medium">{fmtSize(str(dec(b.balance) + dec(b.inOrders)))}</Cell>
          <Cell left className="hidden font-mono text-muted-foreground md:table-cell">
            {b.asset.address ? b.asset.address === 'QRDX' ? 'native' : <ExplorerLink id={b.asset.address} label={`${b.asset.address.slice(0, 10)}…`} className="font-mono" /> : 'not on this network'}
          </Cell>
        </tr>
      ))}
    </Table>
  )
}

/**
 * What the account bought on spot markets and still holds, against what it paid
 * (`/accounts/{a}/pnl`: its own trades). The market on screen can be sold from here.
 */
export function HoldingsTable({ pnl, path, position, unit }: { pnl: PnlResponse | null; path: string; position: ChartPosition | null; unit: string }) {
  const rows = useMemo(
    () => (pnl?.markets ?? []).filter((m) => m.kind === 'spot' && dec(m.position) > 0n).sort((a, b) => Number(b.path === path) - Number(a.path === path) || Number(b.volumeUsd ?? 0) - Number(a.volumeUsd ?? 0)),
    [pnl, path]
  )
  if (!pnl) return <LoadingRows />
  if (!rows.length) return <Blank title="Nothing bought yet">What you buy on a spot market shows here at what you paid, and as a line on its chart you can drag a take profit and stop loss from.</Blank>
  return (
    <Table minWidth={820} head={[{ label: 'Market', left: true }, { label: 'Bought and held' }, { label: 'Avg. cost' }, { label: 'Last' }, { label: 'Value' }, { label: 'Unrealized' }, { label: 'Realized' }, { label: '' }]}>
      {rows.map((m) => {
        const here = m.path === path && position
        const size = here ? here.size : m.position
        const last = here ? here.last : m.last
        const unrealized = here ? here.pnl : m.unrealized
        return (
          <tr key={m.path}>
            <Cell left className="font-medium">
              <Link href={m.path} className="hover:underline">
                {m.market}
              </Link>
            </Cell>
            <Cell>
              {fmtSize(size)} <span className="text-muted-foreground">{m.positionSymbol}</span>
            </Cell>
            <Cell>{fmtPrice(m.avgCost)}</Cell>
            <Cell>{fmtPrice(last)}</Cell>
            <Cell>
              {last ? fixed(str(mul(dec(size), dec(last))), 2) : '—'} <span className="text-muted-foreground">{m.unit}</span>
            </Cell>
            <Cell className={cn('font-medium', tone(unrealized))}>
              {signedMoney(unrealized, '')}
              {last && m.avgCost && Number(m.avgCost) > 0 && <span className="block text-[11px] font-normal">{signedPercent(moveAt(last, m.avgCost, true))}</span>}
            </Cell>
            <Cell className={tone(m.realized)}>{signedMoney(m.realized, '')}</Cell>
            <Cell>
              {here?.close ? (
                <Menu
                  label={`Sell ${m.positionSymbol}`}
                  align="end"
                  side="top"
                  trigger={
                    <button type="button" className={rowButton}>
                      Sell <ChevronDown className="h-3 w-3 text-muted-foreground" />
                    </button>
                  }
                >
                  {(close) => <CloseEditor position={here} unit={unit} onDone={close} />}
                </Menu>
              ) : (
                <Link href={m.path} className={rowButton}>
                  Open
                </Link>
              )}
            </Cell>
          </tr>
        )
      })}
    </Table>
  )
}

export function SpotOrdersTable({ account, onlyMarket }: { account: AccountResponse | null; onlyMarket?: string }) {
  const seq = useSequence()
  const { trading } = useFeatures()
  const [busy, setBusy] = useState<string | null>(null)
  if (!account) return <LoadingRows />
  const orders = onlyMarket ? account.spotOrders.filter((o) => o.market === onlyMarket) : account.spotOrders
  if (!orders.length) return <Blank title={`No open orders${onlyMarket ? ' on this market' : ''}`}>A limit order that does not fill at once rests here and as a line on the chart. Drag the line to move it.</Blank>
  type Order = AccountResponse['spotOrders'][number]
  const cancelReq = (o: Order) => ({
    op: 'CANCEL_ORDER',
    params: { order_id: o.orderId, pair: o.pair },
    label: `Cancel ${o.side} ${o.amount} ${o.base.symbol} @ ${o.price}`,
    market: o.market ?? undefined,
  })
  const cancel = async (o: Order) => {
    setBusy(o.orderId)
    await seq.run([cancelReq(o)])
    setBusy(null)
  }
  const amend = async (o: Order, price: string, size: string) => {
    setBusy(o.orderId)
    if (trading) {
      // MODIFY_ORDER in the node's terms: `amount` (what should be left) in token0, price token1 per token0.
      const node = spotLimitParams(orderMarket(o), o.side, price, size)
      await seq.run([
        {
          op: 'MODIFY_ORDER',
          params: { pair: node.pair, order_id: o.orderId, amount: node.amount, price: node.price },
          label: `Change ${o.side} ${o.base.symbol} to ${size} @ ${price} ${o.quote.symbol}`,
          market: o.market ?? undefined,
        },
      ])
      setBusy(null)
      return
    }
    await seq.run([
      cancelReq(o),
      {
        op: 'PLACE_ORDER',
        params: spotLimitParams(orderMarket(o), o.side, price, size),
        label: `${o.side === 'buy' ? 'Buy' : 'Sell'} ${size} ${o.base.symbol} @ ${price} ${o.quote.symbol} (replaces ${o.orderId.slice(0, 8)})`,
        market: o.market ?? undefined,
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
          await seq.run(orders.map(cancelReq), `Cancel ${orders.length} spot orders`)
          setBusy(null)
        }}
      />
      <Table head={[{ label: 'Market', left: true }, { label: 'Side', left: true }, { label: 'Price' }, { label: 'Size' }, { label: 'Filled' }, { label: 'Value' }, { label: '' }]}>
        {orders.map((o) => (
          <tr key={o.orderId}>
            <Cell left className="font-medium">
              {o.path ? (
                <Link href={o.path} className="hover:underline">
                  {o.market}
                </Link>
              ) : (
                o.market
              )}
            </Cell>
            <Cell left className={o.side === 'buy' ? 'text-bid' : 'text-ask'}>{o.side === 'buy' ? 'Buy' : 'Sell'}</Cell>
            <Cell>{fmtPrice(o.price)}</Cell>
            <Cell>
              {fmtSize(o.amount)} <span className="text-muted-foreground">{o.base.symbol}</span>
            </Cell>
            <Cell>
              <Filled done={o.filled} of={o.amount} />
            </Cell>
            <Cell className="text-muted-foreground">
              {fixed(str(mul(dec(o.price), dec(o.remaining))), 2)} {o.quote.symbol}
            </Cell>
            <Cell>
              <span className="inline-flex items-center gap-1.5">
                {o.base.address && o.quote.address && <AmendOrder price={o.price} size={o.remaining} unit={o.quote.symbol} sizeUnit={o.base.symbol} busy={!!busy} onSubmit={(p, sz) => void amend(o, p, sz)} />}
                <button type="button" onClick={() => void cancel(o)} disabled={!!busy} className={cn(rowButton, 'hover:border-ask/50 hover:text-ask')}>
                  {busy === o.orderId ? 'Confirm in wallet' : 'Cancel'}
                </button>
              </span>
            </Cell>
          </tr>
        ))}
      </Table>
    </>
  )
}

function Transactions({ txs }: { txs: ReturnType<typeof usePendingTxs>['txs'] }) {
  if (!txs.length) return <Blank title="Nothing sent yet">What you sign from this browser is listed here, with the block that carried it out.</Blank>
  return (
    <ul className="text-xs">
      {txs.map((t) => (
        <li key={t.txHash} className="flex items-start gap-3 border-b border-foreground/[0.06] px-4 py-2.5 transition-colors hover:bg-foreground/[0.03]">
          <span className="mt-px">
            <TxMark status={t.status} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block break-words font-medium leading-snug">{t.label}</span>
            <span className={cn('num mt-0.5 block break-words leading-relaxed', t.status === 'failed' ? 'text-ask' : 'text-muted-foreground')}>
              {t.status === 'pending' ? 'Waiting for a block' : t.status === 'success' ? `Done in block ${t.blockHeight?.toLocaleString() ?? ''}${describeResult(t.result)}` : `Refused in block ${t.blockHeight?.toLocaleString() ?? ''}: ${t.error}`}
            </span>
          </span>
          <span className="num shrink-0 whitespace-nowrap text-muted-foreground">
            {timeAgo(t.submittedAt)}
            <ExplorerLink kind="tx" id={t.txHash} className="ml-2" />
          </span>
        </li>
      ))}
    </ul>
  )
}

function describeResult(r: Record<string, unknown> | undefined): string {
  if (!r) return ''
  if (typeof r.amount_out === 'string') return ` · received ${fixed(r.amount_out, 8)}`
  if (typeof r.filled === 'string') return ` · filled ${fmtSize(r.filled)}${r.order_id ? ` · order ${String(r.order_id).slice(0, 8)}` : ''}`
  if (Array.isArray(r.fills)) return ` · ${r.fills.length} fill${r.fills.length === 1 ? '' : 's'}${r.resting ? ', rest on book' : ''}`
  return ''
}

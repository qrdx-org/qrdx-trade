'use client'

import { useMemo } from 'react'
import type { ChartOrder, ChartTrading, Leg } from '@/components/chart/types'
import { cancelTriggerReq } from '@/components/trade/TriggerTables'
import { dec, div, mul, round, str } from '@/lib/decimal'
import { fixed, size as fmtSize } from '@/lib/format'
import { moveAt, pnlAt } from '@/lib/chart/levels'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { protectiveLegError, triggerGas } from '@/lib/orders'
import { gridPrice } from '@/lib/perps'
import type { AccountResponse, PerpMarket } from '@/lib/types'
import { useWallet, type ExchangeRequest } from '@/lib/wallet/WalletContext'

/**
 * The grid a close order's price is rounded to without the market's own: 5 significant figures
 * and 2 decimals fit a market of up to 4 size decimals, the node's default.
 */
const CLOSE_GRID = 4

/** Close a position, or part of it: a reduce-only IOC 2 % through the mark, which fills against the book and never flips it. */
export function closeRequest(marketId: string, size: string, mark: string, percent = 100, szDecimals: number | null = null): ExchangeRequest {
  const long = dec(size) > 0n
  const px = (dec(mark) * (long ? 98n : 102n)) / 100n
  const whole = size.replace('-', '')
  const part = percent >= 100 ? whole : round(str((dec(whole) * BigInt(percent)) / 100n), szDecimals ?? CLOSE_GRID, 'down')
  if (dec(part) <= 0n) throw new Error('That share is smaller than the market’s smallest size.')
  return {
    op: 'PERP_ORDER',
    params: { market_id: marketId, side: long ? 'sell' : 'buy', size: part, price: gridPrice(str(px), szDecimals ?? CLOSE_GRID, long ? 'down' : 'up'), reduce_only: true, tif: 'ioc' },
    label: `Close ${percent >= 100 ? '' : `${percent}% of `}${marketId} ${long ? 'long' : 'short'}, ${part}`,
    market: marketId,
  }
}

/** A position's own take profit or stop loss: closes all of it, whatever its size, when the mark gets there. */
export function positionLegRequest(marketId: string, long: boolean, leg: Leg, price: string): ExchangeRequest {
  return {
    op: 'PERP_TRIGGER',
    params: { market_id: marketId, side: long ? 'sell' : 'buy', kind: leg, trigger_price: price, position: true, reduce_only: true },
    gasLimit: triggerGas() + 60_000,
    label: `${leg === 'tp' ? 'Take profit' : 'Stop loss'} ${marketId} @ ${price}`,
    market: marketId,
  }
}

/** Your position and orders on a perps market, for the chart: what they are, and how to move, close and cancel them. */
export function usePerpTrading(market: PerpMarket | null, account: AccountResponse | null): ChartTrading | null {
  const w = useWallet()
  const { trading } = useFeatures()
  const { sendExchange, sendExchangeBatch, trader } = w
  return useMemo(() => {
    if (!market || !trader) return null
    const id = market.id
    const p = account?.perp?.positions?.[id]
    const open = p && dec(p.size) !== 0n ? p : null
    const long = open ? dec(open.size) > 0n : true
    const mark = market.markPrice ?? open?.mark_price ?? null
    const snap = (x: number) => gridPrice(round(String(Number(x.toPrecision(12))), 12), market.szDecimals)
    const send = async (r: ExchangeRequest) => void (await sendExchange(r))
    const triggers = (account?.triggers ?? []).filter((t) => t.kindOf === 'perp' && t.market === id)
    const sized = (size: string) => (size === 'position' ? (open?.size ?? '0') : long ? size : `-${size}`)

    const orders: ChartOrder[] = [
      ...(account?.perp?.orders ?? [])
        .filter((o) => o.market_id === id)
        .map(
          (o): ChartOrder => ({
            id: o.order_id,
            kind: 'limit',
            side: o.side,
            price: o.price,
            sizeText: `${fmtSize(o.remaining)} ${market.symbol}${o.reduce_only ? ' · reduce' : ''}`,
            ...(trading
              ? { move: (price: string) => send({ op: 'PERP_MODIFY', params: { market_id: id, order_id: o.order_id, size: o.remaining, price }, label: `Move ${id} ${o.side} to ${price}`, market: id }) }
              : { fixed: 'This network’s node cannot change an order in place. Cancel it and place it again.' }),
            cancel: () => send({ op: 'PERP_CANCEL', params: { market_id: id, order_id: o.order_id }, label: `Cancel ${id} ${o.side} ${o.size} @ ${o.price}`, market: id }),
          })
        ),
      ...triggers.map((t): ChartOrder => {
        const closes = !!open && (t.size === 'position' || t.reduceOnly) && (t.side === 'sell') === long
        return {
          id: t.orderId,
          kind: closes && (t.kind === 'tp' || t.kind === 'sl') ? t.kind : 'stop',
          side: t.side,
          price: t.triggerPrice,
          sizeText: t.size === 'position' ? 'All of it' : `${fmtSize(t.size)} ${market.symbol}`,
          closes,
          move: (price: string) => send({ op: 'PERP_MODIFY', params: { market_id: id, order_id: t.orderId, trigger_price: price }, label: `Move ${id} ${t.kind === 'tp' ? 'take profit' : 'stop'} to ${price}`, market: id }),
          cancel: () => send(cancelTriggerReq(t)),
        }
      }),
    ]

    return {
      position: open
        ? {
            label: `${long ? 'Long' : 'Short'} ${fixed(open.leverage, 1).replace(/\.0$/, '')}×`,
            long,
            size: open.size.replace('-', ''),
            symbol: market.symbol,
            entry: open.entry_price,
            last: mark ?? open.mark_price,
            lastName: 'the mark',
            pnl: mark ? pnlAt(mark, open.entry_price, open.size) : open.unrealized_pnl,
            percent: (() => {
              // On the margin behind it, as the positions table shows it.
              const margin = div(mul(dec(open.entry_price), dec(open.size.replace('-', ''))), dec(open.leverage) > 0n ? dec(open.leverage) : dec('1'))
              return margin > 0n ? str(div((mark ? dec(pnlAt(mark, open.entry_price, open.size)) : dec(open.unrealized_pnl)) * 100n, margin)) : null
            })(),
            liquidation: open.liquidation_price,
            close: (percent: number) => send(closeRequest(id, open.size, mark ?? open.mark_price, percent, market.szDecimals)),
            verb: 'Close',
            closeNote: `${long ? 'Sells' : 'Buys'} against the book now, at most 2% through the mark. What does not fill stays open.`,
          }
        : null,
      orders,
      fills: [],
      snap,
      check: (leg, price, isLong) => (mark ? protectiveLegError(isLong, leg, price, mark) : null),
      result: (leg, price) => {
        if (!open) return null
        const t = triggers.find((x) => x.kind === leg && x.size === 'position') ?? triggers.find((x) => x.kind === leg)
        const size = sized(t?.size ?? 'position')
        return { value: pnlAt(price, open.entry_price, size), percent: moveAt(price, open.entry_price, long), ...(t && t.size !== 'position' ? { size: `${fmtSize(t.size)} ${market.symbol}` } : {}) }
      },
      ...(trading && open
        ? {
            protect: async (legs) => {
              const ops = (['tp', 'sl'] as const).flatMap((leg) => (legs[leg] ? [positionLegRequest(id, long, leg, legs[leg]!)] : []))
              if (ops.length === 1) await send(ops[0])
              else if (ops.length) await sendExchangeBatch({ ops, label: `${id} take profit and stop loss`, market: id })
            },
            protectNote: 'Closes the whole position when the mark price gets there, at market and at most 10% through it.',
          }
        : {}),
    }
  }, [market, account, trading, trader, sendExchange, sendExchangeBatch])
}

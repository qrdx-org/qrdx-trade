'use client'

import { useEffect, useMemo } from 'react'
import type { ChartOrder, ChartTrading, Leg } from '@/components/chart/types'
import { cancelTriggerReq } from '@/components/trade/TriggerTables'
import { dec, mul, round, str } from '@/lib/decimal'
import { fixed, price as fmtPrice, size as fmtSize } from '@/lib/format'
import { moveAt, pnlAt, tidyPrice } from '@/lib/chart/levels'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { rememberedTarget, rememberTarget } from '@/lib/oco'
import { fillsAbout, legSizes, orderMarket, protectiveLegError, spotBuyBack, spotLimitParams, spotProtect, spotTriggerParams, spotWhose } from '@/lib/orders'
import { orderFunds, spendable } from '@/lib/reserve'
import type { AccountResponse, AccountTrigger, PnlResponse, SpotMarket } from '@/lib/types'
import { onPendingChange } from '@/lib/wallet/pending'
import { useNet, useWallet, type ExchangeRequest } from '@/lib/wallet/WalletContext'

/** What the account paid for what it holds, from its own trades (`/accounts/{a}/pnl`, cached 3 s). */
export function useCostBasis() {
  const { apiBase } = useNet()
  const w = useWallet()
  const pnl = useApi<PnlResponse>(w.tradingAccount ? `${apiBase}/accounts/${w.tradingAccount}/pnl` : null, 15_000)
  const { refresh } = pnl
  useEffect(() => {
    // Again once the server's own copy has lapsed: the fill that prompted this may be newer than it,
    // and the node's trade history may be a block behind the fill.
    let late: ReturnType<typeof setTimeout>[] = []
    const off = onPendingChange(() => {
      refresh()
      late.forEach(clearTimeout)
      late = [3_500, 8_000].map((ms) => setTimeout(refresh, ms))
    })
    return () => {
      off()
      late.forEach(clearTimeout)
    }
  }, [refresh])
  return pnl.data
}

const LEG = { tp: 'Take profit', sl: 'Stop loss' }

/**
 * What you hold on a spot market, for the chart: bought at its average cost, with a take profit and
 * a stop loss that lock the coins and sell them (one order for both, so one firing cancels the
 * other), and your resting orders. Spot triggers are judged on the pair's last trade.
 */
export function useSpotTrading(market: SpotMarket | null, account: AccountResponse | null, pnl: PnlResponse | null): ChartTrading | null {
  const w = useWallet()
  const { trading, costs } = useFeatures()
  const { sendExchange, sendExchangeBatch, trader } = w
  return useMemo(() => {
    if (!market || !trader || market.status !== 'live') return null
    const { base, quote, path } = market
    const last = market.last
    const send = async (r: ExchangeRequest) => void (await sendExchange(r))
    const snap = (x: number) => tidyPrice(x, Number(last ?? x))
    const mine = (account?.triggers ?? []).filter((t) => t.kindOf === 'spot' && t.path === path)
    // The holding's own exits: triggers that sell the base.
    const exits = mine.filter((t) => t.side === 'sell')
    const targetOf = (t: AccountTrigger) => (t.kind === 'oco' ? (t.tpPrice ?? rememberedTarget(path, t.triggerPrice)) : null)

    const balance = account?.balances.find((b) => b.asset.address === base.address)
    const free = spendable(balance?.balance ?? '0', base.address, costs.feeReserveQrdx)
    const cost = pnl?.markets.find((m) => m.kind === 'spot' && m.path === path)?.held ?? null
    const bought = dec(cost?.size)
    const owned = balance ? dec(balance.balance) + dec(balance.inOrders) : 0n
    // Coins bought here and still in the account (some may have been sent away since).
    const size = bought < owned ? bought : owned
    const holds = size > 0n && last && Number(cost?.avgCost) > 0
    const [entry, have] = [cost?.avgCost ?? '0', str(size)]

    /** Sell-side params for `legs`, over what is free plus what `freed` (an order being replaced) unlocks. */
    const place = (legs: Partial<Record<Leg, string>>, freed = 0n, only?: string): ExchangeRequest => {
      const room = dec(free) + freed
      const want = only ? dec(only) : size < room ? size : room
      const amount = round(str(want < room ? want : room), Math.min(12, base.decimals), 'down')
      if (dec(amount) <= 0n) throw new Error(`No free ${base.symbol} to lock: it is in other orders.`)
      const { params } = spotProtect(market, amount, legs)
      if (legs.tp && legs.sl) rememberTarget(path, legs.sl, legs.tp)
      const what = (['tp', 'sl'] as const).filter((l) => legs[l]).map((l) => `${LEG[l]} ${legs[l]}`)
      return { op: 'PLACE_ORDER', params, label: `${what.join(' · ')} on ${fmtSize(amount)} ${base.symbol}`, market: market.id }
    }
    /** What cancelling this trigger unlocks, in the base. */
    const locked = (t: AccountTrigger) => (market.inverted ? mul(dec(t.size), dec(t.limitPrice ? '1' : '1.1')) : dec(t.size))
    const replace = async (old: AccountTrigger[], legs: Partial<Record<Leg, string>>, label: string) => {
      const freed = old.reduce((s, t) => s + locked(t), 0n)
      // An exit already set keeps the size it was set on, which may be part of the holding.
      const next = place(legs, freed, old.length ? str(freed) : undefined)
      if (!old.length) return send(next)
      // Cancel and place in one step: both happen or neither, so the holding is never left without its stop.
      await sendExchangeBatch({ ops: [...old.map((t) => cancelTriggerReq(t)), next].map(({ op, params, gasLimit }) => ({ op, params, gasLimit })), label, market: market.id })
    }

    /** Move a level of an order waiting to buy back, over the same funds. */
    const rebuy = async (t: AccountTrigger, legs: Partial<Record<Leg, string>>, label: string) => {
      const highest = [dec(t.limitPrice || str(mul(dec(t.triggerPrice), dec('1.1')))), dec(targetOf(t))].reduce((a, b) => (a > b ? a : b))
      // Its funds are what the node locked: on an inverted pair its size, shown in the base at the trigger.
      const funds = round(str(mul(dec(t.size), market.inverted ? dec(t.triggerPrice) : highest)), Math.min(12, quote.decimals), 'down')
      const { params } = spotBuyBack(market, funds, legs)
      if (legs.tp && legs.sl) rememberTarget(path, legs.sl, legs.tp)
      await sendExchangeBatch({ ops: [cancelTriggerReq(t), { op: 'PLACE_ORDER', params }].map(({ op, params }) => ({ op, params })), label, market: market.id })
    }

    const orders: ChartOrder[] = (account?.spotOrders ?? [])
      .filter((o) => o.path === path)
      .map((o) => ({
        id: o.orderId,
        kind: 'limit' as const,
        side: o.side,
        price: o.price,
        sizeText: `${fmtSize(o.remaining)} ${base.symbol}`,
        ...(trading
          ? {
              move: (price: string) => {
                const node = spotLimitParams(orderMarket(o), o.side, price, o.remaining)
                return send({ op: 'MODIFY_ORDER', params: { pair: node.pair, order_id: o.orderId, amount: node.amount, price: node.price }, label: `Move ${o.side} ${fmtSize(o.remaining)} ${base.symbol} to ${price} ${quote.symbol}`, market: market.id })
              },
            }
          : { fixed: 'This network’s node cannot change an order in place. Cancel it and place it again.' }),
        cancel: () => send({ op: 'CANCEL_ORDER', params: { order_id: o.orderId, pair: o.pair }, label: `Cancel ${o.side} ${o.amount} ${base.symbol} @ ${o.price}`, market: market.id }),
        ...(trading ? { asMarket: { ticket: { side: o.side, kind: 'market' as const, spend: orderFunds(o, o.side === 'buy' ? quote.decimals : base.decimals), replaces: o.orderId }, fillsAt: fillsAbout(market, o.side) ?? last ?? o.price } } : {}),
      }))
    for (const t of mine) {
      const target = targetOf(t)
      const exit = t.side === 'sell'
      const cancel = () => send(cancelTriggerReq(t))
      const sizeText = `${fmtSize(t.size)} ${base.symbol}`
      const blind = t.kind === 'oco' && !target
      const both = (leg: Leg, price: string): Partial<Record<Leg, string>> => (t.kind === 'oco' ? { tp: target!, sl: t.triggerPrice, [leg]: price } : { [leg]: price })
      const leg: Leg = t.kind === 'tp' ? 'tp' : 'sl'
      const movable = !blind && (!t.limitPrice || (leg === 'tp' && t.limitPrice === t.triggerPrice) || t.kind === 'oco')
      const move = async (l: Leg, price: string) => {
        const label = `Move ${LEG[l].toLowerCase()} to ${price} ${quote.symbol}`
        if (exit) return replace([t], both(l, price), label)
        if (t.kind === 'oco' || t.limitPrice) return rebuy(t, both(l, price), label)
        const next: ExchangeRequest = { op: 'PLACE_ORDER', params: spotTriggerParams(market, t.side, t.kind === 'tp' ? 'take_profit' : 'stop_loss', price, t.size), label: '', market: market.id }
        await sendExchangeBatch({ ops: [cancelTriggerReq(t), next].map(({ op, params }) => ({ op, params })), label: `Move stop to ${price} ${quote.symbol}`, market: market.id })
      }
      const fixedWhy = blind
        ? 'This order also has a take profit, set from another device, that the node does not report. Cancel it and set both again to move it.'
        : 'This one has its own limit price. Cancel it and place it again to change it.'
      orders.push({
        id: t.kind === 'oco' ? `${t.orderId}:sl` : t.orderId,
        // Buying back after a sale has both levels; a buy stop on its own is only that.
        kind: exit || t.kind !== 'sl' ? leg : 'stop',
        side: t.side,
        price: t.triggerPrice,
        sizeText,
        closes: exit && !!holds,
        cancel,
        ...(movable ? { move: (p: string) => move(leg, p) } : { fixed: fixedWhy }),
      })
      if (target) orders.push({ id: `${t.orderId}:tp`, kind: 'tp', side: t.side, price: target, sizeText, closes: exit && !!holds, cancel, move: (p: string) => move('tp', p) })
    }

    /** How much of the holding each exit sells: on an inverted pair the node sizes them in the quote. */
    const sells = (leg: Leg, price: string): string => {
      const t = exits.find((x) => x.kind === leg || x.kind === 'oco')
      const other = t?.kind === 'oco' ? (leg === 'tp' ? t.triggerPrice : targetOf(t)) : null
      try {
        const amount = t ? str(locked(t)) : have
        return spotProtect(market, amount, { [leg]: price, ...(other ? { [leg === 'tp' ? 'sl' : 'tp']: other } : {}) }).sells[leg] ?? amount
      } catch {
        return have
      }
    }

    return {
      position: holds
        ? {
            label: 'Holding',
            long: true,
            size: have,
            symbol: base.symbol,
            entry,
            last: last!,
            lastName: 'the last trade',
            pnl: pnlAt(last!, entry, have),
            percent: moveAt(last!, entry, true),
            liquidation: null,
            verb: 'Sell',
            closeNote: 'Swaps through the better of the order book and the pools, at no worse than 1% below the price now.',
            close: async (percent: number) => {
              const part = (size * BigInt(percent)) / 100n
              const amount = round(str(part < dec(free) ? part : dec(free)), Math.min(12, base.decimals), 'down')
              if (dec(amount) <= 0n) throw new Error(`No free ${base.symbol}: it is locked in orders. Cancel them first.`)
              const min = round(str(mul(mul(dec(amount), dec(last!)), dec('0.99'))), Math.min(12, quote.decimals), 'down')
              await send({
                op: 'SWAP',
                params: { token_in: base.address, token_out: quote.address, amount_in: amount, min_amount_out: min, venue: 'auto', deadline: Math.floor(Date.now() / 1000) + 5 * 60 },
                label: `Sell ${fmtSize(amount)} ${base.symbol} for at least ${fmtPrice(min)} ${quote.symbol}`,
                market: market.id,
              })
            },
          }
        : null,
      orders,
      fills: (pnl?.trades ?? []).filter((t) => t.market === `${base.symbol}/${quote.symbol}`).map((t) => ({ time: t.time, side: t.side, price: t.price, amount: t.amount })),
      snap,
      check: (leg, price, long, fillsAt) => {
        const against = fillsAt || last
        return against ? protectiveLegError(long, leg, price, against, fillsAt ? 'the price it fills at' : 'the last price', fillsAt || !long ? spotWhose(long ? 'buy' : 'sell') : undefined) : null
      },
      covers: (side, sure, entry, legs) => legSizes(market, side, sure, entry, legs),
      result: (leg, price) => {
        if (!holds) return null
        const amount = sells(leg, price)
        const all = dec(amount) * 1000n >= size * 995n
        return { value: pnlAt(price, entry, amount), percent: moveAt(price, entry, true), ...(all ? {} : { size: `${fixed(amount, 4)} ${base.symbol}` }) }
      },
      ...(trading && holds
        ? {
            protect: async (legs) => {
              // One lock for both: a new leg joins the exit that is already waiting.
              const now = exits.find((t) => t.kind === 'oco' ? !!targetOf(t) : !t.limitPrice || t.limitPrice === t.triggerPrice)
              const joined: Partial<Record<Leg, string>> = now ? (now.kind === 'oco' ? { sl: now.triggerPrice, tp: targetOf(now)! } : { [now.kind === 'tp' ? 'tp' : 'sl']: now.triggerPrice }) : {}
              const next = { ...joined, ...legs }
              await replace(now ? [now] : [], next, (['tp', 'sl'] as const).filter((l) => next[l]).map((l) => `${LEG[l]} ${next[l]}`).join(' · '))
            },
            protectNote: `Locks the ${base.symbol} until it sells or you cancel. Judged on the pair’s last trade: the stop sells at market, at most 10% through, and the take profit at its price or better.`,
          }
        : {}),
    }
  }, [market, account, pnl, trading, costs.feeReserveQrdx, trader, sendExchange, sendExchangeBatch])
}

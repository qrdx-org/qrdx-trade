/** Order parameters in the node's terms. Pure; shared by the order form and tests. */

import { dec, div, divUp, mul, str } from './decimal'
import type { SpotMarket } from './types'

type Side = 'buy' | 'sell'

/**
 * The order to sign, in the node's terms. The node's book is keyed by the sorted
 * pair: side and amount refer to token0 and price is token1 per token0. When the
 * URL's base is token1 (`market.inverted`), a buy of the base is a sell of
 * token0 at the inverse price, sized in token0.
 */
export function spotLimitParams(market: Pick<SpotMarket, 'base' | 'quote' | 'inverted'>, side: Side, priceStr: string, sizeStr: string) {
  const base = market.base.address!
  const quote = market.quote.address!
  if (!market.inverted) {
    return { pair: `${base}:${quote}`, side, order_type: 'limit', price: priceStr, amount: sizeStr }
  }
  // 1/P is rarely exact at 18 places. Round it so the order is never worse than the
  // user's limit: buying the base is a node-side SELL of token0 (a minimum price,
  // so round up); selling the base is a node-side BUY (a maximum price, round down).
  const p = dec(priceStr)
  const one = dec('1')
  return {
    pair: `${quote}:${base}`,
    side: side === 'buy' ? 'sell' : 'buy',
    order_type: 'limit',
    price: str(side === 'buy' ? divUp(one, p) : div(one, p)),
    amount: str(mul(dec(sizeStr), p)),
  }
}

/**
 * The market an open spot order rests on, as spotLimitParams needs it: the account API shows
 * orders in the market's orientation (base/quote), and the node's pair names token0 first, so
 * the market is inverted when token0 is not the base.
 */
export function orderMarket(o: { pair: string; base: SpotMarket['base']; quote: SpotMarket['quote'] }): Pick<SpotMarket, 'base' | 'quote' | 'inverted'> {
  const token0 = o.pair.split(':')[0]?.toLowerCase() ?? ''
  return { base: o.base, quote: o.quote, inverted: token0 !== (o.base.address ?? '').toLowerCase() }
}

// ─── Trigger orders and TWAPs (qrdx-node docs/TRADING_FEATURES.md) ──────────────

export type SpotTriggerKind = 'stop_loss' | 'take_profit'

/** How far past its trigger a market trigger may fill (qrdx-node trading.py TRIGGER_SLIPPAGE, 10 %). */
const TRIGGER_BAND = dec('1.1')

/**
 * A spot stop-loss / take-profit in the node's terms (PLACE_ORDER with `order_type`). It is
 * judged on the pair's last trade (token1 per token0) and escrowed when placed. On an inverted
 * market the side flips and the prices invert; the kind does not: a stop still fires as the
 * price moves against the order, whichever token it is named in. Without `limit` it fires as
 * a market order at most 10 % through the trigger.
 */
export function spotTriggerParams(
  market: Pick<SpotMarket, 'base' | 'quote' | 'inverted'>,
  side: Side,
  kind: SpotTriggerKind,
  trigger: string,
  sizeStr: string,
  limit?: string
) {
  const base = market.base.address!
  const quote = market.quote.address!
  if (!market.inverted) {
    return { pair: `${base}:${quote}`, side, order_type: kind, trigger_price: trigger, amount: sizeStr, ...(limit ? { price: limit } : {}) }
  }
  const one = dec('1')
  const at = dec(limit || trigger)
  return {
    pair: `${quote}:${base}`,
    side: side === 'buy' ? 'sell' : 'buy',
    order_type: kind,
    trigger_price: str(div(one, dec(trigger))),
    // Sized in token0 (this market's quote) at the limit, or the trigger without one. Selling the
    // base without a limit is a node-side buy that locks the base at 10 % past the trigger: sized
    // for that, so it locks what the user is selling and not a tenth more than they have.
    amount: str(side === 'sell' && !limit ? div(mul(dec(sizeStr), at), TRIGGER_BAND) : mul(dec(sizeStr), at)),
    ...(limit ? { price: str(side === 'buy' ? divUp(one, dec(limit)) : div(one, dec(limit))) } : {}),
  }
}

export interface Protect {
  tp?: string | null
  sl?: string | null
}

/**
 * A take profit and / or a stop loss over a spot holding of `size`, as one PLACE_ORDER: with both,
 * an `oco` over a single lock, where the first to fire cancels the other. The stop sells at market
 * (at most 10 % through); the take profit sells at its price or better.
 *
 * `sells` is how much of the base each leg sells at its price. On an inverted pair the node sizes a
 * trigger in this market's quote, so a leg that fires at a better price than the one the lock was
 * sized for needs less of the base than all of it: what is not needed comes back.
 */
export function spotProtect(market: Pick<SpotMarket, 'base' | 'quote' | 'inverted'>, size: string, legs: Protect): { params: Record<string, unknown>; sells: { tp: string | null; sl: string | null } } {
  const base = market.base.address!
  const quote = market.quote.address!
  const { tp, sl } = legs
  if (!tp && !sl) throw new Error('A take profit or a stop loss needs a price.')
  const order_type = tp && sl ? 'oco' : tp ? 'take_profit' : 'stop_loss'
  if (!market.inverted) {
    return {
      params: {
        pair: `${base}:${quote}`,
        side: 'sell',
        order_type,
        amount: size,
        trigger_price: sl || tp,
        ...(tp && sl ? { tp_price: tp, tp_limit: tp } : tp ? { price: tp } : {}),
      },
      sells: { tp: tp ? size : null, sl: sl ? size : null },
    }
  }
  const one = dec('1')
  const inv = (p: string) => str(div(one, dec(p)))
  // The most base each leg may pay per token0; the lock is `amount` at the higher of them.
  const worst = [...(sl ? [mul(dec(inv(sl)), TRIGGER_BAND)] : []), ...(tp ? [dec(inv(tp))] : [])].reduce((a, b) => (a > b ? a : b))
  const amount = div(dec(size), worst)
  const sold = (p: string) => str(div(amount, dec(p)))
  return {
    params: {
      pair: `${quote}:${base}`,
      side: 'buy',
      order_type,
      amount: str(amount),
      trigger_price: inv((sl || tp)!),
      ...(tp && sl ? { tp_price: inv(tp), tp_limit: inv(tp) } : tp ? { price: inv(tp) } : {}),
    },
    sells: { tp: tp ? sold(tp) : null, sl: sl ? sold(sl) : null },
  }
}

/**
 * The way back in after a sale: a take profit that buys lower, a stop loss that buys before the
 * price runs away, or both as one `oco`, over the `funds` (in the quote) the sale brought. The stop
 * buys at market (at most 10 % through), the take profit at its price or better.
 *
 * `spends` is how much of the funds each leg uses at its price. The node locks a buy at the highest
 * price any leg may pay, so where the pair is the same way round a leg that fires lower leaves some
 * over, which comes back. An inverted pair locks the funds themselves and each leg spends them all.
 */
export function spotBuyBack(market: Pick<SpotMarket, 'base' | 'quote' | 'inverted'>, funds: string, legs: Protect): { params: Record<string, unknown>; spends: { tp: string | null; sl: string | null } } {
  const base = market.base.address!
  const quote = market.quote.address!
  const { tp, sl } = legs
  if (!tp && !sl) throw new Error('A take profit or a stop loss needs a price.')
  const order_type = tp && sl ? 'oco' : tp ? 'take_profit' : 'stop_loss'
  if (market.inverted) {
    const one = dec('1')
    // A node-side sell of token0: its limit is a minimum, so it rounds up.
    const [target, stop] = [tp ? str(divUp(one, dec(tp))) : null, sl ? str(div(one, dec(sl))) : null]
    return {
      params: {
        pair: `${quote}:${base}`,
        side: 'sell',
        order_type,
        amount: funds,
        trigger_price: stop ?? target,
        ...(target && stop ? { tp_price: target, tp_limit: target } : target ? { price: target } : {}),
      },
      spends: { tp: tp ? funds : null, sl: sl ? funds : null },
    }
  }
  const worst = [...(sl ? [mul(dec(sl), TRIGGER_BAND)] : []), ...(tp ? [dec(tp)] : [])].reduce((a, b) => (a > b ? a : b))
  const amount = div(dec(funds), worst)
  const spent = (p: string) => str(mul(amount, dec(p)))
  return {
    params: {
      pair: `${base}:${quote}`,
      side: 'buy',
      order_type,
      amount: str(amount),
      trigger_price: sl || tp,
      ...(tp && sl ? { tp_price: tp, tp_limit: tp } : tp ? { price: tp } : {}),
    },
    spends: { tp: tp ? spent(tp) : null, sl: sl ? spent(sl) : null },
  }
}

/**
 * How much of the base each leg covers, for what it makes or loses. `size` is what the market order
 * is sure to give: the base bought, or for a sale the base whose proceeds buy back at `entry`.
 */
export function legSizes(market: Pick<SpotMarket, 'base' | 'quote' | 'inverted'>, side: Side, size: string, entry: string, legs: Protect): { tp: string | null; sl: string | null } {
  if ((!legs.tp && !legs.sl) || dec(size) <= 0n || dec(entry) <= 0n) return { tp: null, sl: null }
  if (side === 'buy') return spotProtect(market, size, legs).sells
  const { spends } = spotBuyBack(market, str(mul(dec(size), dec(entry))), legs)
  const inBase = (v: string | null) => (v === null ? null : str(div(dec(v), dec(entry))))
  return { tp: inBase(spends.tp), sl: inBase(spends.sl) }
}

/**
 * A perp trigger's kind from where it sits against the mark: a buy above the mark and a sell
 * below it are stops (they fire as the price moves against a position); the others take profit.
 */
export function perpTriggerKind(side: Side, trigger: string, mark: string): 'sl' | 'tp' {
  const above = dec(trigger) > dec(mark)
  return (side === 'buy') === above ? 'sl' : 'tp'
}

/** Whose take profit or stop loss a spot order's is, for `protectiveLegError`: a buy's sells again, a sale's buys back. */
export const spotWhose = (side: Side) => (side === 'buy' ? 'A buy\'s' : 'A sale\'s')

/**
 * About what a small market order fills at now: the better of the pools' prices, with their fee, and
 * the book's best. The last trade may be long ago, or one that moved the price a long way.
 */
export function fillsAbout(market: Pick<SpotMarket, 'pools' | 'bestBid' | 'bestAsk'>, side: Side): string | null {
  const one = dec('1')
  const prices = market.pools.filter((p) => !p.paused && p.price && dec(p.price) > 0n && dec(p.liquidity) > 0n).map((p) => (side === 'buy' ? div(dec(p.price), one - dec(p.feeRate)) : mul(dec(p.price), one - dec(p.feeRate))))
  const top = side === 'buy' ? market.bestAsk : market.bestBid
  if (top && dec(top) > 0n) prices.push(dec(top))
  return prices.length ? str(prices.reduce((a, b) => (side === 'buy' ? (a < b ? a : b) : a > b ? a : b))) : null
}

/** Whether a TP or SL for a position of this direction sits on the right side of the mark. `whose` names it: "A long's", "A buy's". */
export function protectiveLegError(long: boolean, leg: 'tp' | 'sl', trigger: string, mark: string, what = 'the mark', whose = long ? 'A long\'s' : 'A short\'s'): string | null {
  if (!/^\d*\.?\d+$/.test(trigger) || dec(trigger) <= 0n) return `Enter the ${leg === 'tp' ? 'take-profit' : 'stop-loss'} price.`
  const above = dec(trigger) > dec(mark)
  const wantAbove = long === (leg === 'tp')
  if (above !== wantAbove || dec(trigger) === dec(mark)) {
    return `${whose} ${leg === 'tp' ? 'take profit' : 'stop loss'} goes ${wantAbove ? 'above' : 'below'} ${what}.`
  }
  return null
}

/** Gas a trigger prepays: 40,000 plus 10,000 for each resting order it may match when it fires. */
export const triggerGas = (maxMakers = 20) => 40_000 + maxMakers * 10_000

/** A TWAP's slices (one every 30 s, at most 60) and the gas it prepays (docs §7). */
export function twapPlan(durationSec: number, maxMakers = 5) {
  const slices = Math.max(1, Math.min(60, Math.floor(durationSec / 30)))
  return { slices, gas: 40_000 + slices * (10_000 + maxMakers * 10_000) }
}

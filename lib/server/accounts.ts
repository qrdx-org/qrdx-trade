/**
 * Per-trader reads (balances, resting orders, LP positions, perps account),
 * pools, and swap / liquidity quotes.
 */

import { VERIFIED_ASSETS, isNativeAsset, isTokenAddress, marketPath, preferredOrder } from '../assets'
import { S, dec, mul, str } from '../decimal'
import { buckets, priceTick, segments, tickPrice, tokensIn } from '../liquidity'
import { isInverted, orientPrice } from '../pairs'
import type { AccountFamily, AccountResponse, AccountSummary, AccountTrigger, AccountTwap, ApiAsset, SwapQuote } from '../types'
import { cached } from './cache'
import { poolStats } from './history'
import { ApiError, nowSec } from './http'
import { apiAsset, historyMarketStats } from './markets'
import type { Net } from './net'
import type { NodePerpPosition, NodePool, NodeSpotOrder, NodeTrigger, NodeTwap } from './node'
import { refForAddress, resolveSegment, tokenIndex } from './resolve'
import { mapLimit } from './util'

const PQ_ADDRESS_RE = /^0xPQ[0-9a-fA-F]{64}$/
/** A sub-account (0xSUBA…) or a user vault (0xUVLT…): accounts no key signs for directly. */
const PROTOCOL_ACCOUNT_RE = /^0x(SUBA|UVLT)[0-9a-fA-F]{36}$/
/** Tokens checked per account read, newest first (plus verified, requested, and in-use ones). */
const MAX_SCANNED_TOKENS = 300
const BALANCE_CONCURRENCY = 16
/** SUBACCOUNTS_PER_ACCOUNT (qrdx-node qrdx/exchange/trading.py). */
const MAX_SUBACCOUNTS = 20

export function checkTraderAddress(address: string): void {
  // Exchange operations are signed by the PQ key; accounts are keyed by the 0xPQ address.
  if (!PQ_ADDRESS_RE.test(address) && !PROTOCOL_ACCOUNT_RE.test(address) && !isTokenAddress(address)) {
    throw new ApiError('bad_request', 'Expected a 0xPQ… address (or a 0x… account, a 0xSUBA… sub-account or a 0xUVLT… vault)')
  }
}

export async function account(net: Net, address: string, extraTokens: string[]): Promise<AccountResponse> {
  checkTraderAddress(address)
  const { node } = net
  const idx = await tokenIndex(net)
  if (!idx.nodeOk) throw new ApiError('node_unavailable', 'QRDX node unreachable')

  // Every native token the node knows, so unverified coins (launches, pools against
  // them) show up too: the node has no "all balances of an address" read, and its
  // HTTP endpoint refuses JSON-RPC batches, so this is one call per token, bounded.
  const tokens = new Set<string>()
  for (const a of VERIFIED_ASSETS) {
    const t = idx.verified.get(a.slug)
    if (t) tokens.add(t.token_address.toLowerCase())
  }
  for (const t of extraTokens) if (isTokenAddress(t)) tokens.add(t.toLowerCase())
  const newest = [...idx.byAddress.values()].sort((a, b) => b.created_height - a.created_height).slice(0, MAX_SCANNED_TOKENS)
  for (const t of newest) tokens.add(t.token_address.toLowerCase())

  const [orders, positions, perp, nonce, triggers, twaps, fees, free] = await Promise.all([
    node.spotOrders(address),
    node.positions(address).catch(() => []),
    node.perpAccount(address).catch(() => null),
    node.nonce(address).catch(() => null),
    // The trading features (docs/TRADING_FEATURES.md): null on a node that predates them.
    node.triggers(address).catch(() => null),
    node.twaps(address).catch(() => null),
    node.feeSchedule(address).catch(() => null),
    node.freeActions(address).catch(() => null),
  ])
  for (const t of triggers ?? []) if (t.kind_of === 'spot') for (const a of t.market.split(':')) tokens.add(a.toLowerCase())
  for (const o of orders) for (const t of o.pair.split(':')) tokens.add(t.toLowerCase())
  for (const p of positions) for (const t of [p.token0, p.token1]) tokens.add(t.toLowerCase())

  const balances = await mapLimit([...tokens], BALANCE_CONCURRENCY, async (t) => ({
    t,
    // The node may write small balances in exponent form ("2.82E-16"); clients expect plain decimals.
    // Native QRDX is the account's own balance (eth_getBalance), not a token-ledger entry.
    balance: str(dec(await (isNativeAsset(t) ? node.nativeBalance(address) : node.tokenBalance(t, address)).catch(() => '0'))),
  }))

  // Funds escrowed by resting orders: buys hold quote (token1) at their price, sells hold base.
  const escrow = new Map<string, bigint>()
  const addEscrow = (t: string, amt: bigint) => escrow.set(t, (escrow.get(t) ?? 0n) + amt)
  for (const o of orders) {
    const [t0, t1] = o.pair.toLowerCase().split(':')
    if (o.side === 'buy') addEscrow(t1, mul(dec(o.remaining), dec(o.price)))
    else addEscrow(t0, dec(o.remaining))
  }

  return {
    address,
    balances: balances
      .map(({ t, balance }) => ({
        asset: apiAsset(refForAddress(t, idx)),
        balance,
        inOrders: str(escrow.get(t) ?? 0n),
      }))
      .filter((b) => !S.isZero(b.balance) || !S.isZero(b.inOrders) || b.asset.verified)
      .sort((a, b) => Number(b.asset.verified) - Number(a.asset.verified) || a.asset.symbol.localeCompare(b.asset.symbol)),
    spotOrders: orders.map((o) => orientOrder(o, idx)),
    lpPositions: positions,
    perp,
    exchangeNonce: nonce,
    triggers: triggers ? triggers.map((t) => orientTrigger(t, idx)) : null,
    twaps: twaps ? twaps.map((t) => twapView(t, idx)) : null,
    fees:
      fees && fees.taker !== undefined
        ? { volume: fees.volume ?? '0', taker: fees.taker, maker: fees.maker ?? '0', referrer: fees.referrer ?? null, referralCode: fees.referral_code ?? null }
        : null,
    freeActions: free ? { budget: free.budget, used: free.used, remaining: free.remaining, freeNow: free.free_now, whyNot: free.why_not } : null,
    source: 'node',
    asOf: nowSec(),
  }
}

/**
 * The wallet account and every account it signs for (its sub-accounts, the vaults it leads), each
 * with what it holds: the verified assets, the tokens of its orders, and `extraTokens` (the
 * client passes the wallet account's own tokens, so one moved to a sub-account shows there). A
 * lighter read than `account`: no scan of every token the node knows.
 */
export async function accountFamily(net: Net, master: string, extraTokens: string[]): Promise<AccountFamily> {
  if (!PQ_ADDRESS_RE.test(master)) throw new ApiError('bad_request', 'Expected the wallet account (0xPQ…): sub-accounts belong to it')
  const { node } = net
  const idx = await tokenIndex(net)
  if (!idx.nodeOk) throw new ApiError('node_unavailable', 'QRDX node unreachable')
  const [subs, vaults] = await Promise.all([node.subaccounts(master), node.userVaults(master).catch(() => null)])
  if (subs === null) throw new ApiError('not_implemented', "This network's node has no sub-accounts (qrdx-node's 2026-10 release adds them)")

  const common = new Set<string>(['qrdx'])
  for (const a of VERIFIED_ASSETS) {
    const t = idx.verified.get(a.slug)
    if (t) common.add(t.token_address.toLowerCase())
  }
  for (const t of extraTokens) if (isTokenAddress(t) || isNativeAsset(t)) common.add(t.toLowerCase())

  const members: Pick<AccountSummary, 'address' | 'kind' | 'index' | 'name'>[] = [
    { address: master, kind: 'main', index: null, name: '' },
    ...[...subs].sort((a, b) => a.index - b.index).map((s) => ({ address: s.subaccount, kind: 'sub' as const, index: s.index, name: s.name })),
    ...(vaults ?? []).filter((v) => !v.managed).map((v) => ({ address: v.vault, kind: 'vault' as const, index: null, name: v.name })),
  ]

  const accounts = await mapLimit(members, 4, async (m): Promise<AccountSummary> => {
    const [orders, perp, triggers] = await Promise.all([
      node.spotOrders(m.address).catch(() => []),
      node.perpAccount(m.address).catch(() => null),
      node.triggers(m.address).catch(() => null),
    ])
    const tokens = new Set(common)
    for (const o of orders) for (const t of o.pair.split(':')) tokens.add(t.toLowerCase())
    const held = await mapLimit([...tokens], BALANCE_CONCURRENCY, async (t) => ({
      t,
      balance: str(dec(await (isNativeAsset(t) ? node.nativeBalance(m.address) : node.tokenBalance(t, m.address)).catch(() => '0'))),
    }))
    const escrow = new Map<string, bigint>()
    for (const o of orders) {
      const [t0, t1] = o.pair.toLowerCase().split(':')
      const [t, amt] = o.side === 'buy' ? [t1, mul(dec(o.remaining), dec(o.price))] : [t0, dec(o.remaining)]
      escrow.set(t, (escrow.get(t) ?? 0n) + amt)
    }
    const balances = held
      .map(({ t, balance }) => ({ asset: apiAsset(refForAddress(t, idx)), balance, inOrders: str(escrow.get(t) ?? 0n) }))
      .filter((b) => !S.isZero(b.balance) || !S.isZero(b.inOrders))
      .sort((a, b) => Number(b.asset.verified) - Number(a.asset.verified) || a.asset.symbol.localeCompare(b.asset.symbol))
    const positions: NodePerpPosition[] = perp ? Object.values(perp.positions as Record<string, NodePerpPosition>).filter((p) => !S.isZero(p.size)) : []
    return {
      ...m,
      balances,
      qrdx: held.find((h) => isNativeAsset(h.t))?.balance ?? '0',
      perp: perp
        ? {
            collateralToken: perp.collateral_token,
            equity: perp.equity,
            collateral: perp.collateral,
            withdrawable: perp.withdrawable,
            unrealizedPnl: str(positions.reduce((s, p) => s + dec(p.unrealized_pnl), 0n)),
            positions: positions.length,
            orders: perp.orders.length,
          }
        : null,
      spotOrders: orders.length,
      triggers: triggers?.length ?? 0,
    }
  })
  return { master, accounts, maxSubaccounts: MAX_SUBACCOUNTS, source: 'node', asOf: nowSec() }
}

function orientOrder(o: NodeSpotOrder, idx: Awaited<ReturnType<typeof tokenIndex>>) {
  const [t0, t1] = o.pair.toLowerCase().split(':')
  const [base, quote] = preferredOrder(refForAddress(t0, idx), refForAddress(t1, idx))
  const inverted = isInverted(base.address!, t0)
  return {
    market: `${base.segment}/${quote.segment}`,
    path: marketPath('spot', base.segment, quote.segment),
    pair: o.pair,
    orderId: o.order_id,
    side: (inverted ? (o.side === 'buy' ? 'sell' : 'buy') : o.side) as 'buy' | 'sell',
    price: orientPrice(o.price, inverted) ?? o.price,
    amount: inverted ? str(mul(dec(o.amount), dec(o.price))) : o.amount,
    filled: inverted ? str(mul(dec(o.filled), dec(o.price))) : o.filled,
    remaining: inverted ? str(mul(dec(o.remaining), dec(o.price))) : o.remaining,
    base: apiAsset(base),
    quote: apiAsset(quote),
  }
}

/** A trigger in the market's orientation: a spot one on an inverted pair flips its side and prices. */
function orientTrigger(t: NodeTrigger, idx: Awaited<ReturnType<typeof tokenIndex>>): AccountTrigger {
  if (t.kind_of === 'perp') {
    return {
      kindOf: 'perp',
      orderId: t.order_id,
      market: t.market,
      path: null,
      pair: null,
      side: t.side,
      kind: t.kind,
      triggerPrice: t.trigger_price,
      size: t.size,
      limitPrice: t.limit_price,
      tpPrice: null,
      reduceOnly: !!t.reduce_only,
      base: null,
      quote: null,
    }
  }
  const [t0, t1] = t.market.toLowerCase().split(':')
  const [base, quote] = preferredOrder(refForAddress(t0, idx), refForAddress(t1, idx))
  const inverted = isInverted(base.address!, t0)
  const flip = (s: 'buy' | 'sell') => (inverted ? (s === 'buy' ? 'sell' : 'buy') : s)
  const price = (p: string | null) => (p ? (orientPrice(p, inverted) ?? p) : null)
  return {
    kindOf: 'spot',
    orderId: t.order_id,
    market: `${base.segment}/${quote.segment}`,
    path: marketPath('spot', base.segment, quote.segment),
    pair: t.market,
    side: flip(t.side),
    kind: t.kind,
    triggerPrice: price(t.trigger_price) ?? t.trigger_price,
    // An inverted pair's amount is in token0, the quote here: shown in the base at the trigger.
    size: inverted ? str(mul(dec(t.size), dec(t.trigger_price))) : t.size,
    limitPrice: price(t.limit_price),
    tpPrice: price(t.tp_price ?? null),
    reduceOnly: false,
    base: apiAsset(base),
    quote: apiAsset(quote),
  }
}

function twapView(t: NodeTwap, idx: Awaited<ReturnType<typeof tokenIndex>>): AccountTwap {
  const asset = (a: string | null) => (a ? apiAsset(refForAddress(a.toLowerCase(), idx)) : null)
  return {
    twapId: t.twap_id,
    perp: t.perp,
    market: t.market,
    side: t.side,
    tokenIn: asset(t.token_in),
    tokenOut: asset(t.token_out),
    total: t.total,
    done: t.done,
    received: t.received,
    slices: t.slices,
    slicesDone: t.slices_done,
    interval: t.interval,
    nextTime: t.next_time,
    reduceOnly: t.reduce_only,
  }
}

// ─── Pools ─────────────────────────────────────────────────────────────────────

/** Pools read in full for `detail`, the ones with most positions first; the rest say so with nulls. */
const DETAILED_POOLS = 24
/** The shape drawn on a pool's card: this many steps, from half the price to twice it. */
const SHAPE_STEPS = 48
const SHAPE_REACH = Math.log(2) / Math.log(1.0001)

/**
 * What one read of a pool's ticks says: the tokens in its positions, and what lies around the price
 * (each step's worth in the quote, low to high as the market is quoted).
 */
async function poolDepth(net: Net, p: NodePool, inverted: boolean): Promise<{ tokens: [string, string]; shape: number[] } | null> {
  const full = await cached(net.key(`pool-depth:${p.pool_id}`), 20_000, () => net.node.pool(p.pool_id)).catch(() => null)
  if (!full?.ticks) return null
  const at = priceTick(Number(full.price))
  const segs = segments(full.ticks)
  const [x, y] = tokensIn(segs, at)
  const price = tickPrice(at)
  const steps = buckets(segs, at - SHAPE_REACH, at + SHAPE_REACH, SHAPE_STEPS, at).map((b) => {
    const in1 = b.amount0 * price + b.amount1
    return Number((inverted ? in1 / price : in1).toPrecision(6))
  })
  return { tokens: [plain(x), plain(y)], shape: inverted ? steps.reverse() : steps }
}
const plain = (n: number) => (n > 0 ? n.toFixed(6) : '0')

export async function pools(net: Net, baseSeg?: string, quoteSeg?: string, detail = false) {
  const { node } = net
  const idx = await tokenIndex(net)
  let list
  if (baseSeg && quoteSeg) {
    const [b, q] = await Promise.all([resolveSegment(net, baseSeg), resolveSegment(net, quoteSeg)])
    if (!b.ref.address || !q.ref.address) return { pools: [], source: 'node', asOf: nowSec() }
    list = await node.pools(b.ref.address, q.ref.address)
  } else {
    list = await node.pools()
  }
  const history = detail ? await poolStats(net, list.map((p) => p.pool_id)) : {}
  const read = new Map<string, Awaited<ReturnType<typeof poolDepth>>>()
  if (detail) {
    const largest = [...list].sort((a, b) => b.positions - a.positions).slice(0, DETAILED_POOLS)
    await mapLimit(largest, 6, async (p) => {
      const [base] = preferredOrder(refForAddress(p.token0, idx), refForAddress(p.token1, idx))
      read.set(p.pool_id, await poolDepth(net, p, isInverted(base.address!, p.token0)))
    })
  }
  return {
    pools: list.map((p) => {
      const t0 = refForAddress(p.token0, idx)
      const t1 = refForAddress(p.token1, idx)
      const [base, quote] = preferredOrder(t0, t1)
      const inverted = isInverted(base.address!, p.token0)
      return {
        poolId: p.pool_id,
        token0: apiAsset(t0),
        token1: apiAsset(t1),
        market: { base: apiAsset(base), quote: apiAsset(quote), path: marketPath('spot', base.segment, quote.segment) },
        feeTier: p.fee_tier,
        feeRate: p.fee_rate,
        tickSpacing: p.tick_spacing,
        poolType: p.pool_type,
        /** token1 per token0, as the node reports. */
        price: p.price,
        /** quote per base of `market`. */
        marketPrice: orientPrice(p.price, inverted),
        tick: p.tick,
        liquidity: p.liquidity,
        positions: p.positions,
        volume: p.volume,
        protocolFees: p.protocol_fees,
        paused: p.paused,
        holderAddress: p.holder_address,
        creator: p.creator,
        ...(detail && {
          /** In open positions now, uncollected fees apart: [token0, token1]. Null: not read. */
          tokens: read.get(p.pool_id)?.tokens ?? null,
          shape: read.get(p.pool_id)?.shape ?? null,
          /** From the pool's recorded history, in the quote of `market`; null without one. */
          ...historyMarketStats(history[p.pool_id], inverted),
        }),
      }
    }),
    source: 'node' as const,
    asOf: nowSec(),
  }
}

export async function pool(net: Net, poolId: string, twap?: number) {
  const p = await net.node.pool(poolId, twap)
  if (!p) throw new ApiError('not_found', `No pool ${poolId}`)
  const idx = await tokenIndex(net)
  const [t0, t1] = [refForAddress(p.token0, idx), refForAddress(p.token1, idx)]
  const [base, quote] = preferredOrder(t0, t1)
  const inverted = isInverted(base.address!, p.token0)
  const history = await poolStats(net, [p.pool_id])
  return {
    ...p,
    /** Of the last 24 h, from the pool's recorded history, in the quote of `market`; null without one. */
    ...historyMarketStats(history[p.pool_id], inverted),
    token0Asset: apiAsset(t0),
    token1Asset: apiAsset(t1),
    /** The pair the way its market is quoted, and whether that turns the node's price around. */
    market: { base: apiAsset(base), quote: apiAsset(quote), path: marketPath('spot', base.segment, quote.segment), inverted },
    source: 'node',
    asOf: nowSec(),
  }
}

// ─── Quotes ────────────────────────────────────────────────────────────────────

export async function swapQuote(
  net: Net,
  fromSeg: string,
  toSeg: string,
  amount: string,
  sender: string,
  venue: string,
  poolId?: string
): Promise<SwapQuote> {
  if (!/^\d+(\.\d+)?$/.test(amount) || dec(amount) <= 0n) throw new ApiError('bad_request', 'amount must be a positive decimal')
  if (!['auto', 'amm', 'clob'].includes(venue)) throw new ApiError('bad_request', 'venue must be auto, amm or clob')
  const [from, to] = await Promise.all([resolveSegment(net, fromSeg), resolveSegment(net, toSeg)])
  if (!from.ref.address || !to.ref.address) {
    throw new ApiError('not_found', `${!from.ref.address ? from.ref.symbol : to.ref.symbol} has no token on this network yet`)
  }
  const q = await net.node.quoteSwap(from.ref.address, to.ref.address, amount, sender, poolId, venue)
  if (!q) throw new ApiError('not_found', 'No liquidity for this swap')
  const asset = (r: typeof from.ref): ApiAsset => apiAsset(r)
  return {
    from: asset(from.ref),
    to: asset(to.ref),
    amountIn: q.amount_in,
    amountOut: q.amount_out,
    unfilledIn: q.unfilled_in,
    fee: q.fee,
    executionPrice: q.execution_price,
    venue: q.source,
    poolId: q.pool_id,
    priceImpact: q.price_impact ?? null,
    priceBefore: q.price_before ?? null,
    priceAfter: q.price_after ?? null,
    source: 'node',
    asOf: nowSec(),
  }
}

export async function liquidityQuote(
  net: Net,
  poolId: string,
  tickLower: number,
  tickUpper: number,
  amounts: { liquidity?: string; amount0?: string; amount1?: string }
) {
  const q = await net.node.quoteLiquidity(poolId, tickLower, tickUpper, amounts)
  if (!q) throw new ApiError('not_found', `No pool ${poolId}`)
  return { ...q, source: 'node', asOf: nowSec() }
}


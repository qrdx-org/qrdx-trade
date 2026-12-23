'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, Collapse, Disclosure, Shimmer } from '@/components/motion'
import { Entry, KindTabs, Line, ProtectFields, Quick, Said, ShareSlider, SideSwitch, Submit, Summary, Term, TifPicker, type Tif } from '@/components/trade/ticket/parts'
import { useTicket, useTicketPatches, type OrderKind, type OrderSide } from '@/components/trade/ticket/store'
import { S, dec, div, isAmount, lessSlippage, mul, round, str } from '@/lib/decimal'
import { perpTriggerKind, protectiveLegError, spotLimitParams, spotProtect, spotTriggerParams, twapPlan } from '@/lib/orders'
import { rememberTarget } from '@/lib/oco'
import { spendable } from '@/lib/reserve'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { fixed, percent, price as fmtPrice, size as fmtSize } from '@/lib/format'
import { useApi, useDebounced } from '@/lib/hooks/useApi'
import type { AccountResponse, OrderBook, SpotMarket, SwapQuote } from '@/lib/types'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'

/** Exchange gas a single spot operation burns, in QRDX (docs/PERPS_API.md §1). */
const GAS_NOTE = 'A gas fee of about 0.0001 QRDX is burned whether or not it fills.'
const VERBS: [string, string] = ['Buy', 'Sell']

export function SpotOrderForm({ market, book, account }: { market: SpotMarket; book: OrderBook | null; account: AccountResponse | null }) {
  const w = useWallet()
  const { apiBase } = useNet()
  const ticket = useTicket()
  const { trading, costs } = useFeatures()
  const [side, setSide] = useState<OrderSide>('buy')
  const [kindState, setKind] = useState<OrderKind>('limit')
  // Stop and TWAP orders need a node with the trading features; fall back if it has none.
  const kind: OrderKind = !trading && (kindState === 'stop' || kindState === 'twap') ? 'limit' : kindState
  const [minutes, setMinutes] = useState('30')
  const twapMinutes = Number(minutes)
  const plan = kind === 'twap' && twapMinutes >= 1 ? twapPlan(Math.round(twapMinutes * 60)) : null
  const [tif, setTif] = useState<Tif>('gtc')
  const [hidden, setHidden] = useState(false)
  const [display, setDisplay] = useState('')
  const [withTpSl, setWithTpSl] = useState(false)
  const [tp, setTp] = useState('')
  const [sl, setSl] = useState('')
  const [trigger, setTrigger] = useState('')
  // A stop's limit (empty: a market order when it fires); apart from the limit price, which the book seeds.
  const [stopLimit, setStopLimit] = useState('')
  const [price, setPrice] = useState('')
  // What is typed in the size field, and which token it is in.
  const [sizeText, setSizeText] = useState('')
  const [sizeIn, setSizeIn] = useState<'base' | 'quote'>('base')
  const [amountIn, setAmountIn] = useState('')
  const [slippage, setSlippage] = useState('0.5')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const { base, quote } = market
  // Halfway between the best bid and ask, or the last price while one side is empty.
  const near = book?.mid ?? market.last
  const ref = Number(near ?? 1)
  const places = Math.min(12, decimalsFor(ref))

  useTicketPatches((p) => {
    if (p.side) setSide(p.side)
    if (p.kind) setKind(p.kind)
    if (p.price !== undefined) {
      setPrice(round(p.price, 12))
      if (!p.kind) setKind('limit')
    }
    if (p.trigger !== undefined) {
      setTrigger(p.trigger)
      if (!p.kind) setKind('stop')
    }
    if (p.size !== undefined) (setSizeIn('base'), setSizeText(p.size))
    if (p.tp !== undefined) setTp(p.tp)
    if (p.sl !== undefined) setSl(p.sl)
    if (p.tp || p.sl) setWithTpSl(true)
    setMsg(null)
  })

  // A new market starts clean, with its limit price seeded from the book once.
  useEffect(() => {
    setPrice('')
    setSizeText('')
    setAmountIn('')
    setTp('')
    setSl('')
    setTrigger('')
    setMsg(null)
  }, [market.id])
  useEffect(() => {
    if (!price && near) setPrice(round(near, places))
  }, [near, price, places])

  const balanceOf = (address: string | null) => (address && account?.balances.find((b) => b.asset.address === address)?.balance) || '0'
  // QRDX less the fee reserve the network keeps in every account (lib/reserve.ts).
  const availQuote = spendable(balanceOf(quote.address), quote.address, costs.feeReserveQrdx)
  const availBase = spendable(balanceOf(base.address), base.address, costs.feeReserveQrdx)
  const avail = side === 'buy' ? availQuote : availBase
  const availSym = side === 'buy' ? quote.symbol : base.symbol

  // ── The size, in the base ──
  const at = kind === 'stop' ? stopLimit || trigger : price
  const size = useMemo(() => {
    if (sizeIn === 'base') return sizeText
    if (!isAmount(sizeText) || !isAmount(at) || dec(at) <= 0n) return ''
    return round(str(div(dec(sizeText), dec(at))), base.decimals, 'down')
  }, [sizeIn, sizeText, at, base.decimals])
  const limitTotal = isAmount(at) && isAmount(size) ? str(mul(dec(at), dec(size))) : null
  const flip = () => {
    if (sizeIn === 'base') setSizeText(limitTotal ? round(limitTotal, Math.min(6, quote.decimals)) : '')
    else setSizeText(size)
    setSizeIn(sizeIn === 'base' ? 'quote' : 'base')
  }

  // ── market orders: a quoted SWAP ──
  const swapIn = useDebounced(amountIn, 350)
  const quotePath =
    kind === 'market' && isAmount(swapIn) && dec(swapIn) > 0n && base.address && quote.address
      ? `${apiBase}/quote?from=${side === 'buy' ? quote.segment : base.segment}&to=${side === 'buy' ? base.segment : quote.segment}` + `&amount=${swapIn}&venue=auto${w.tradingAccount ? `&sender=${w.tradingAccount}` : ''}`
      : null
  const q = useApi<SwapQuote>(quotePath, 10_000)
  const quoted = q.data && swapIn === amountIn ? q.data : null
  // Market-order figures, oriented to the market.
  const avgPrice = q.data && dec(q.data.amountOut) > 0n ? (side === 'buy' ? q.data.executionPrice : S.div(q.data.amountOut, q.data.amountIn)) : null
  const least = quoted && Number(slippage) > 0 ? lessSlippage(quoted.amountOut, Number(slippage)) : null

  // Spot triggers judge the pair's last order-book trade.
  const last = market.last ?? book?.mid ?? null
  const stopKind = kind === 'stop' && last && isAmount(trigger) && dec(trigger) > 0n ? (perpTriggerKind(side, trigger, last) === 'sl' ? 'stop_loss' : 'take_profit') : null
  const resting = kind === 'limit' && (tif === 'gtc' || tif === 'alo')
  /**
   * A buy's own way out. A resting buy carries it when the node's pair is the same way round (it then
   * holds exactly what the buy bought). A market buy is sent with it in one batch on any pair: the swap
   * and a sell trigger on the least the swap may return, both or neither.
   */
  const canAttach = trading && side === 'buy' && ((kind === 'limit' && !market.inverted) || kind === 'market')
  const attach = canAttach && withTpSl
  const entry = kind === 'market' ? (avgPrice ?? last ?? '') : at

  const problem = (() => {
    if (market.status === 'node_unavailable') return 'Waiting for the QRDX node'
    if (market.status !== 'live') return 'This pair has no on-chain market'
    if (kind === 'stop') {
      if (!isAmount(trigger) || dec(trigger) <= 0n) return 'Enter the trigger price'
      if (stopLimit && (!isAmount(stopLimit) || dec(stopLimit) <= 0n)) return 'Enter a limit price, or leave it empty for market'
      if (last && dec(trigger) === dec(last)) return 'The price is at the trigger already'
      if (!isAmount(size, base.decimals) || dec(size) <= 0n) return 'Enter a size'
      // Escrowed now: the base for a sell; for a buy, quote at its highest price (10 % over the trigger without a limit).
      const need = side === 'buy' ? str(mul(dec(limitTotal!), stopLimit ? dec('1') : dec('1.1'))) : size
      if (w.trader && account && dec(need) > dec(avail)) return `Not enough ${availSym}`
      return null
    }
    if (kind === 'twap') {
      const decimals = side === 'buy' ? quote.decimals : base.decimals
      if (!isAmount(amountIn, decimals) || dec(amountIn) <= 0n) return 'Enter an amount'
      if (w.trader && account && dec(amountIn) > dec(avail)) return `Not enough ${availSym}`
      if (!(twapMinutes >= 1 && twapMinutes <= 1440)) return 'A TWAP runs 1 minute to 24 hours'
      return null
    }
    const legs = (against: string, what: string) => {
      if (!attach) return null
      if (!tp && !sl) return 'Enter a take profit, a stop loss, or both'
      for (const [leg, p] of [['tp', tp], ['sl', sl]] as const) {
        if (!p) continue
        if (!isAmount(p) || dec(p) <= 0n) return `Enter a ${leg === 'tp' ? 'take profit' : 'stop loss'} price`
        const e = protectiveLegError(true, leg, p, against, what)
        if (e) return e
      }
      return null
    }
    if (kind === 'limit') {
      if (!isAmount(price) || dec(price) <= 0n) return 'Enter a price'
      if (!isAmount(size, base.decimals) || dec(size) <= 0n) return `Enter a size${isAmount(size) && dec(size) > 0n ? ` of at most ${base.decimals} decimals` : ''}`
      const need = side === 'buy' ? limitTotal! : size
      if (w.trader && account && dec(need) > dec(avail)) return `Not enough ${availSym}`
      if (resting && display && (!isAmount(display) || dec(display) <= 0n || dec(display) >= dec(size))) return 'An iceberg shows less than its size'
      return legs(price, 'the buy price')
    }
    const decimals = side === 'buy' ? quote.decimals : base.decimals
    if (!isAmount(amountIn, decimals) || dec(amountIn) <= 0n) return 'Enter an amount'
    if (w.trader && account && dec(amountIn) > dec(avail)) return `Not enough ${availSym}`
    if (q.error) return q.error.message
    if (!quoted) return QUOTING
    const slip = Number(slippage)
    if (!(slip > 0 && slip <= 50)) return 'Slippage must be between 0 and 50%'
    return last ? legs(last, 'the last price') : null
  })()

  // ── The share of what is available ──
  const per = kind === 'stop' && !stopLimit && side === 'buy' ? mul(dec(isAmount(at) ? at : '0'), dec('1.1')) : dec(isAmount(at) ? at : '0')
  const setShare = (pct: number) => {
    const part = (dec(avail) * BigInt(Math.round(pct))) / 100n
    if (kind === 'market' || kind === 'twap') return setAmountIn(round(str(part), side === 'buy' ? quote.decimals : base.decimals, 'down'))
    setSizeIn('base')
    if (side === 'sell') return setSizeText(round(str(part), base.decimals, 'down'))
    // A buy stop without a limit escrows up to 10 % over its trigger.
    if (per > 0n) setSizeText(round(str(div(part, per)), base.decimals, 'down'))
  }
  const used = kind === 'market' || kind === 'twap' ? amountIn : side === 'sell' ? size : isAmount(size) ? str(mul(dec(size), per)) : ''
  const share = isAmount(used) && dec(avail) > 0n ? (Number(used) / Number(avail)) * 100 : 0

  // ── What the chart shows of it ──
  const { publish } = ticket
  const draftSize = kind === 'market' ? (side === 'buy' ? (quoted?.amountOut ?? '') : amountIn) : kind === 'twap' ? '' : size
  const draftEntry = kind === 'stop' ? trigger : entry
  useEffect(() => {
    publish(
      kind === 'twap'
        ? null
        : {
            side,
            kind,
            size: isAmount(draftSize) ? draftSize : '',
            entry: isAmount(draftEntry) ? draftEntry : '',
            field: kind === 'limit' ? 'price' : kind === 'stop' ? 'trigger' : null,
            tp: attach && isAmount(tp) ? tp : '',
            sl: attach && isAmount(sl) ? sl : '',
            protects: canAttach,
          }
    )
  }, [publish, side, kind, draftSize, draftEntry, attach, canAttach, tp, sl])
  useEffect(() => () => publish(null), [publish])

  const submit = async () => {
    if (problem) return
    setBusy(true)
    setMsg(null)
    const legText = (['tp', 'sl'] as const).filter((k) => attach && (k === 'tp' ? tp : sl)).map((k) => `${k.toUpperCase()} ${k === 'tp' ? tp : sl}`).join(' / ')
    try {
      if (kind === 'twap') {
        const [tin, tout] = side === 'buy' ? [quote, base] : [base, quote]
        await w.sendExchange({
          op: 'TWAP_ORDER',
          params: { token_in: tin.address, token_out: tout.address, amount_in: amountIn, duration: Math.round(twapMinutes * 60), slices: plan!.slices },
          gasLimit: plan!.gas + 20_000,
          label: `TWAP: ${amountIn} ${tin.symbol} → ${tout.symbol} over ${twapMinutes} min`,
          market: market.id,
        })
      } else if (kind === 'stop') {
        await w.sendExchange({
          op: 'PLACE_ORDER',
          params: spotTriggerParams(market, side, stopKind!, trigger, size, stopLimit || undefined),
          label: `${stopKind === 'stop_loss' ? 'Stop' : 'Take profit'}: ${side} ${size} ${base.symbol} when ${base.symbol} trades at ${trigger} ${quote.symbol}${stopLimit ? `, limit ${stopLimit}` : ''}`,
          market: market.id,
        })
      } else if (kind === 'limit') {
        await w.sendExchange({
          op: 'PLACE_ORDER',
          params: {
            ...spotLimitParams(market, side, price, size),
            ...(trading && tif !== 'gtc' ? { tif } : {}),
            ...(resting && hidden ? { hidden: true } : {}),
            // display_size is in token0, which is this market's quote when it is inverted.
            ...(resting && display ? { display_size: market.inverted ? str(mul(dec(display), dec(price))) : display } : {}),
            ...(attach && tp ? { tp: { trigger_price: tp } } : {}),
            ...(attach && sl ? { sl: { trigger_price: sl } } : {}),
          },
          label: `${side === 'buy' ? 'Buy' : 'Sell'} ${size} ${base.symbol} @ ${price} ${quote.symbol}${legText ? ` · ${legText}` : ''}`,
          market: market.id,
        })
      } else {
        const [tin, tout] = side === 'buy' ? [quote, base] : [base, quote]
        const swap = {
          op: 'SWAP',
          params: {
            token_in: tin.address,
            token_out: tout.address,
            // What the user typed. The quote's amountIn is what the route consumes
            // (AMM rounding can leave dust unspent), not an amount to sign.
            amount_in: amountIn,
            min_amount_out: least!,
            venue: 'auto',
            // Block time: long enough to approve on a phone, short enough that a stale price does not fill.
            deadline: Math.floor(Date.now() / 1000) + 10 * 60,
          },
        }
        const label = `Market ${side} · ${amountIn} ${tin.symbol} → ≥ ${round(least!, 8)} ${tout.symbol}`
        if (attach) {
          const guarded = round(least!, Math.min(12, base.decimals), 'down')
          const { params } = spotProtect(market, guarded, { ...(tp ? { tp } : {}), ...(sl ? { sl } : {}) })
          await w.sendExchangeBatch({ ops: [swap, { op: 'PLACE_ORDER', params }], label: `${label} · ${legText}`, market: market.id })
          if (tp && sl) rememberTarget(market.path, sl, tp)
        } else await w.sendExchange({ ...swap, label, market: market.id })
      }
      setMsg({ ok: true, text: kind === 'market' ? 'Submitted. It fills in the next block.' : 'Submitted. It is on the chart once a block takes it.' })
      setSizeText('')
      setAmountIn('')
      setTp('')
      setSl('')
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const fromBook = (which: 'bestBid' | 'bestAsk') => {
    const v = book?.[which]
    if (v) setPrice(round(v, places))
  }
  const advanced = [tif !== 'gtc' && { alo: 'Post only', ioc: 'IOC', fok: 'FOK', gtc: '' }[tif], resting && hidden && 'Hidden', resting && display && 'Iceberg'].filter(Boolean).join(' · ')

  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      <SideSwitch value={side} onChange={(s) => (setSide(s), setMsg(null))} verbs={VERBS} />
      <KindTabs value={kind} onChange={(k) => (setKind(k), setMsg(null))} kinds={trading ? ['limit', 'market', 'stop', 'twap'] : ['limit', 'market']} />

      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">Available</span>
        <span className="num font-medium">{w.trader ? account ? `${fmtSize(avail)} ${availSym}` : <Shimmer className="h-3.5 w-20" /> : '—'}</span>
      </div>

      <div key={kind} className="swap-in space-y-2">
        {kind === 'stop' ? (
          <>
            <Entry label="Trigger" value={trigger} onChange={setTrigger} unit={quote.symbol} placeholder={last ? fmtPrice(last, ref) : ''} />
            <Entry label="Limit price" value={stopLimit} onChange={setStopLimit} unit={quote.symbol} placeholder="Market" />
          </>
        ) : kind === 'limit' ? (
          <Entry
            label="Price"
            value={price}
            onChange={setPrice}
            unit={quote.symbol}
            extra={
              book && (
                <span className="flex gap-1">
                  <Quick onClick={() => near && setPrice(round(near, places))} title={book.mid ? 'Halfway between the best bid and ask' : 'The last price'}>
                    {book.mid ? 'Mid' : 'Last'}
                  </Quick>
                  <Quick onClick={() => fromBook(side === 'buy' ? 'bestBid' : 'bestAsk')} title={side === 'buy' ? 'Join the best bid' : 'Join the best ask'}>
                    {side === 'buy' ? 'Bid' : 'Ask'}
                  </Quick>
                </span>
              )
            }
          />
        ) : null}
        {kind === 'market' || kind === 'twap' ? (
          <Entry label={side === 'buy' ? 'Spend' : 'Sell'} value={amountIn} onChange={setAmountIn} unit={side === 'buy' ? quote.symbol : base.symbol} />
        ) : (
          <Entry label="Size" value={sizeText} onChange={setSizeText} unit={sizeIn === 'base' ? base.symbol : quote.symbol} onUnit={isAmount(at) && dec(at) > 0n ? flip : undefined} />
        )}
        {kind === 'twap' && <Entry label="Over" value={minutes} onChange={setMinutes} unit="min" />}
      </div>

      <ShareSlider percent={share} onChange={setShare} disabled={!w.trader || dec(avail) === 0n} side={side} />

      {canAttach && (
        <div>
          <Check checked={withTpSl} onChange={setWithTpSl} label="Take profit / Stop loss" title="The first of the two to fire cancels the other" />
          <ProtectFields
            open={attach}
            long
            tp={tp}
            sl={sl}
            setTp={setTp}
            setSl={setSl}
            entry={entry}
            size={kind === 'market' ? (least ?? '') : size}
            unit={quote.symbol}
            against="price"
            note={kind === 'market' ? 'Sent with the buy in one step: both happen or neither. Drag the lines on the chart to move them.' : undefined}
          />
        </div>
      )}
      {trading && side === 'buy' && kind === 'limit' && market.inverted && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">Once it fills, drag a take profit and stop loss out of your holding on the chart. A market buy can carry them from the start.</p>
      )}

      {trading && kind === 'limit' && (
        <Disclosure title="Advanced" summary={advanced || 'GTC'}>
          <div className="space-y-3 pb-1">
            <TifPicker value={tif} onChange={setTif} />
            <Collapse open={resting} className="space-y-3">
              <Check checked={hidden} onChange={setHidden} label="Hidden order" title="Matches like any order but shows nothing in the book's depth (its terms are still public on chain)" />
              <Entry small label="Show at a time" value={display} onChange={setDisplay} unit={base.symbol} placeholder="all" />
            </Collapse>
          </div>
        </Disclosure>
      )}

      <Summary>
        {kind === 'twap' ? (
          <>
            <Line k="Slices" v={plan ? `${plan.slices} × ${amountIn && isAmount(amountIn) ? fmtSize(str(div(dec(amountIn), dec(String(plan.slices))))) : '—'} ${side === 'buy' ? quote.symbol : base.symbol}` : '—'} />
            <Line k="One every" v={plan ? `${Math.round((twapMinutes * 60) / plan.slices)} s, at most 3% from its price` : '—'} />
          </>
        ) : kind === 'market' ? (
          <>
            <Line k="Est. receive" v={quoted ? `${fmtSize(quoted.amountOut)} ${side === 'buy' ? base.symbol : quote.symbol}` : '—'} />
            <Line k="Avg. price" v={avgPrice ? `${fmtPrice(avgPrice, ref)} ${quote.symbol}` : '—'} />
            <Line
              k="Price impact"
              v={q.data?.priceImpact ? percent(String(Number(q.data.priceImpact) * 100), false) : q.data ? 'n/a (book)' : '—'}
              tone={Number(q.data?.priceImpact ?? 0) > 0.03 ? 'text-warn' : undefined}
            />
            <Line k="Route and fee" v={q.data ? `${q.data.venue === 'clob' ? 'Order book' : 'Pool'} · ${fmtSize(q.data.fee)} ${side === 'buy' ? quote.symbol : base.symbol}` : '—'} />
            <div className="flex items-center justify-between">
              <Term text="If the price moves further than this before your order lands, nothing happens">
                <span className="text-muted-foreground">Max slippage</span>
              </Term>
              <span className="flex items-center gap-1">
                <input aria-label="Max slippage, percent" value={slippage} onChange={(e) => setSlippage(e.target.value)} inputMode="decimal" className="num w-12 rounded-md border bg-transparent px-1.5 py-0.5 text-right outline-none focus:border-foreground/50" />%
              </span>
            </div>
            {quoted && !S.isZero(quoted.unfilledIn) && <p className="text-warn">Only {fmtSize(quoted.amountIn)} can fill now; the rest is not spent.</p>}
          </>
        ) : (
          <>
            <Line k="Total" v={limitTotal ? `${kind === 'stop' && !stopLimit ? '≈ ' : ''}${fixed(limitTotal, Math.min(4, quote.decimals))} ${quote.symbol}` : '—'} />
            {kind === 'stop' && stopKind && (
              <p className="leading-relaxed text-muted-foreground">
                {stopKind === 'stop_loss' ? 'Stop' : 'Take profit'}: {side === 'buy' ? 'buys' : 'sells'} when {base.symbol} trades {dec(trigger) > dec(last ?? '0') ? 'up' : 'down'} to {fmtPrice(trigger, ref)},{' '}
                {stopLimit ? `as a limit at ${fmtPrice(stopLimit, ref)}` : 'at market, at most 10% through it'}. Its funds are locked until then.
              </p>
            )}
          </>
        )}
      </Summary>

      <Submit side={side} problem={problem} busy={busy} onClick={() => void submit()}>
        {kind === 'stop' ? `Place ${stopKind === 'stop_loss' ? 'stop' : 'take profit'}: ${side} ${base.symbol}` : `${kind === 'twap' ? 'TWAP ' : ''}${side === 'buy' ? 'Buy' : 'Sell'} ${base.symbol}`}
      </Submit>
      <Said msg={msg} />

      <div className="mt-auto space-y-3 pt-3">
        {w.trader && account && (
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border">
            {[base, quote].map((a) => {
              const b = account.balances.find((x) => x.asset.address === a.address)
              return (
                <div key={a.segment} className="bg-card px-3 py-2.5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">{a.symbol}</dt>
                  <dd className="num mt-1 truncate text-sm font-medium">{fmtSize(b?.balance ?? '0')}</dd>
                  <dd className="num h-4 truncate text-[11px] text-muted-foreground">{b && !S.isZero(b.inOrders) ? `${fmtSize(b.inOrders)} in orders` : ''}</dd>
                </div>
              )
            })}
          </dl>
        )}
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {kind === 'limit'
            ? 'Rests on the QRDX order book, its funds locked until it fills or you cancel. '
            : kind === 'stop'
              ? 'Judged on the pair’s last trade. '
              : kind === 'twap'
                ? 'The amount is locked now; what is not spent comes back if you stop it. '
                : 'Takes the better of the order book and the pools. '}
          {account?.freeActions?.freeNow ? `No gas: trading goes in the free lane (${account.freeActions.remaining.toLocaleString('en-US')} free actions left).` : GAS_NOTE}
        </p>
      </div>
    </div>
  )
}

const QUOTING = 'Getting a quote'

function decimalsFor(ref: number) {
  const a = Math.abs(ref)
  return a >= 1000 ? 2 : a >= 1 ? 4 : Math.min(12, -Math.floor(Math.log10(a || 1)) + 5)
}

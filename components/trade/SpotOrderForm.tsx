'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Collapse, Disclosure, Shimmer } from '@/components/motion'
import { Entry, KindTabs, Line, ProtectFields, Quick, Said, ShareSlider, SideSwitch, Submit, Summary, Term, TifPicker, type Tif } from '@/components/trade/ticket/parts'
import { useTicket, useTicketPatches, type OrderKind, type OrderSide } from '@/components/trade/ticket/store'
import { S, dec, div, isAmount, lessSlippage, mul, round, str } from '@/lib/decimal'
import { fillsAbout, legSizes, perpTriggerKind, protectiveLegError, spotBuyBack, spotLimitParams, spotProtect, spotTriggerParams, spotWhose, twapPlan } from '@/lib/orders'
import { rememberTarget } from '@/lib/oco'
import { orderFunds, spendable } from '@/lib/reserve'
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
  // A take profit or stop loss made this limit order a market one; the limit is kept to go back to.
  const [turned, setTurned] = useState(false)
  // A resting limit this market order takes the place of, and what the form held before.
  const [replacing, setReplacing] = useState<{ id: string; was: { side: OrderSide; kind: OrderKind; amountIn: string; tp: string; sl: string; withTpSl: boolean } } | null>(null)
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

  // Spot triggers judge the pair's last order-book trade.
  const last = market.last ?? book?.mid ?? null
  const about = fillsAbout(market, side) ?? last
  /**
   * Whether a resting order can hold its own way out: the node lets a buy of its pair's first token
   * do that (it then holds exactly what it bought), so not a sale, nor a buy on an inverted pair.
   * Everywhere else only a market order carries them, in one batch with itself.
   */
  const limitCarries = (s: OrderSide) => s === 'buy' && !market.inverted

  /** Fill at market instead, for the same size: a buy spends what the limit would have, or less if the price is lower now. */
  const toMarket = (s: OrderSide) => {
    setKind('market')
    setTurned(true)
    if (kind !== 'limit' || !isAmount(size) || dec(size) <= 0n) return
    if (s === 'sell') return setAmountIn(size)
    if (sizeIn === 'quote') return setAmountIn(sizeText)
    const each = about && (!isAmount(price) || dec(about) < dec(price)) ? about : price
    if (isAmount(each)) setAmountIn(round(S.mul(size, each), Math.min(6, quote.decimals), 'down'))
  }

  /** The other side, whose take profit and stop loss would sit the wrong way round. */
  const turnSide = (s: OrderSide) => {
    if (s === side) return
    // A market order's amount is in what it spends: the same trade the other way, not the same number of the other coin.
    if ((kind === 'market' || kind === 'twap') && isAmount(amountIn) && dec(amountIn) > 0n) setAmountIn(about ? round(s === 'sell' ? S.div(amountIn, about) : S.mul(amountIn, about), Math.min(6, (s === 'sell' ? base : quote).decimals), 'down') : '')
    setSide(s)
    setTp('')
    setSl('')
    setWithTpSl(false)
    setTurned(false)
    setReplacing(null)
  }

  /** Leave the resting limit alone, and the form as it was. */
  const keepLimit = () => {
    if (!replacing) return
    const { was } = replacing
    setSide(was.side)
    setKind(was.kind)
    setAmountIn(was.amountIn)
    setTp(was.tp)
    setSl(was.sl)
    setWithTpSl(was.withTpSl)
    setReplacing(null)
    setMsg(null)
  }

  useTicketPatches((p) => {
    if (p.replaces === '') return keepLimit()
    const to = p.side ?? side
    const newly = !!p.replaces && p.replaces !== replacing?.id
    if (p.side) turnSide(p.side)
    if (p.price !== undefined) setPrice(round(p.price, 12))
    if (p.trigger !== undefined) setTrigger(p.trigger)
    if (p.size !== undefined) (setSizeIn('base'), setSizeText(p.size))
    if (p.tp !== undefined || p.sl !== undefined) {
      const now = withTpSl && to === side && !newly ? { tp, sl } : { tp: '', sl: '' }
      const next = { tp: p.tp ?? now.tp, sl: p.sl ?? now.sl }
      setTp(next.tp)
      setSl(next.sl)
      setWithTpSl(!!(next.tp || next.sl))
    }
    const asked = p.kind ?? (p.price !== undefined ? 'limit' : p.trigger !== undefined ? 'stop' : kind)
    if (newly) {
      setReplacing({ id: p.replaces!, was: replacing?.was ?? { side, kind, amountIn, tp, sl, withTpSl } })
      setAmountIn(p.spend ?? '')
      setTurned(false)
      setKind('market')
    }
    // With a take profit or stop loss it goes as a market order: asked for by dragging one, or because its limit could not carry them.
    else if ((p.tp || p.sl) && ((asked === 'market' && kind === 'limit') || (asked === 'limit' && !limitCarries(to)))) toMarket(to)
    else {
      setKind(asked)
      if (asked !== 'market') {
        setTurned(false)
        setReplacing(null)
      }
    }
    setMsg(null)
  })

  // A new market starts clean, with its limit price seeded from the book once.
  useEffect(() => {
    setPrice('')
    setSizeText('')
    setAmountIn('')
    setTp('')
    setSl('')
    setWithTpSl(false)
    setTurned(false)
    setReplacing(null)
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
  // What a resting order being replaced holds comes free in the same step.
  const replaced = (replacing && account?.spotOrders.find((o) => o.orderId === replacing.id)) || null
  const gone = !!replacing && !!account && !replaced
  useEffect(() => {
    // It filled or was cancelled meanwhile: there is nothing left to replace.
    if (gone) setReplacing(null)
  }, [gone])
  const free = side === 'buy' ? availQuote : availBase
  const avail = replaced && kind === 'market' ? S.add(free, orderFunds(replaced, side === 'buy' ? quote.decimals : base.decimals)) : free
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
  // Only an answer for this side: for a moment after switching, the last one is still for the other.
  const answer = q.data?.from.segment === (side === 'buy' ? quote : base).segment ? q.data : null
  const quoted = answer && swapIn === amountIn ? answer : null
  // Market-order figures, oriented to the market. The node writes its price in some 80 digits; 18 is what a price holds here.
  const avgPrice = answer && dec(answer.amountOut) > 0n ? (side === 'buy' ? str(dec(answer.executionPrice)) : S.div(answer.amountOut, answer.amountIn)) : null
  const slip = Number(slippage)
  const slipOk = slip > 0 && slip <= 50
  const least = quoted && slipOk ? lessSlippage(quoted.amountOut, slip) : null
  // While the next quote is on its way the last one's price stands in, so nothing drawn from it comes and goes as the amount is typed.
  const standing = useRef<{ of: string; price: string } | null>(null)
  const quoteOf = `${market.id}:${side}`
  if (avgPrice) standing.current = { of: quoteOf, price: avgPrice }
  const fillPrice = avgPrice ?? (quotePath && standing.current?.of === quoteOf ? standing.current.price : about) ?? ''
  const stopKind = kind === 'stop' && last && isAmount(trigger) && dec(trigger) > 0n ? (perpTriggerKind(side, trigger, last) === 'sl' ? 'stop_loss' : 'take_profit') : null
  const resting = kind === 'limit' && (tif === 'gtc' || tif === 'alo')
  /**
   * An order's own way out: a buy sells again at them, a sale buys back. A market order goes with it
   * in one batch on any pair, the swap and a trigger on the least the swap may return, both or neither.
   */
  const canProtect = trading && (kind === 'limit' || kind === 'market')
  const attach = canProtect && withTpSl && (kind === 'market' || limitCarries(side))
  const entry = kind === 'market' ? fillPrice : at

  // A market order's size in the base: what the quote says, or about that until there is one.
  const typed = isAmount(amountIn) && dec(amountIn) > 0n && isAmount(entry) && dec(entry) > 0n
  const fills = kind !== 'market' ? size : side === 'sell' ? amountIn : (quoted?.amountOut ?? (typed ? S.div(amountIn, entry) : ''))
  // …and the part of it the slippage allowed leaves for a take profit or stop loss to cover.
  const sure = kind === 'market' && isAmount(fills) && slipOk ? lessSlippage(fills, slip) : fills
  const covers = attach && isAmount(sure) && isAmount(entry) ? legSizes(market, side, sure, entry, { tp: isAmount(tp) && dec(tp) > 0n ? tp : null, sl: isAmount(sl) && dec(sl) > 0n ? sl : null }) : null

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
        const e = protectiveLegError(side === 'buy', leg, p, against, what, spotWhose(side))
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
    if (!slipOk) return 'Slippage must be between 0 and 50%'
    // The swap makes its own price the pair's last one before the node looks at the levels sent with it.
    return legs(fillPrice, 'the price it fills at')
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
  const draftEntry = kind === 'stop' ? trigger : entry
  useEffect(() => {
    publish(
      kind === 'twap'
        ? null
        : {
            side,
            kind,
            size: isAmount(fills) ? fills : '',
            entry: isAmount(draftEntry) ? draftEntry : '',
            field: kind === 'limit' ? 'price' : kind === 'stop' ? 'trigger' : null,
            tp: attach && isAmount(tp) ? tp : '',
            sl: attach && isAmount(sl) ? sl : '',
            protects: !canProtect ? null : kind === 'limit' ? 'market' : 'order',
            sure: isAmount(sure) ? sure : '',
            now: isAmount(fillPrice) ? fillPrice : '',
            replaces: replaced?.orderId,
          }
    )
  }, [publish, side, kind, fills, sure, fillPrice, replaced?.orderId, draftEntry, attach, canProtect, tp, sl])
  useEffect(() => () => publish(null), [publish])

  const submit = async () => {
    if (problem) return
    setBusy(true)
    setMsg(null)
    const legs = attach ? { ...(tp ? { tp } : {}), ...(sl ? { sl } : {}) } : {}
    const legText = `${side === 'sell' ? 'buy back at ' : ''}${Object.entries(legs).map(([k, v]) => `${k.toUpperCase()} ${v}`).join(' / ')}`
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
          label: `${side === 'buy' ? 'Buy' : 'Sell'} ${size} ${base.symbol} @ ${price} ${quote.symbol}${attach ? ` · ${legText}` : ''}`,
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
        const label = `Market ${side} · ${amountIn} ${tin.symbol} → ≥ ${round(least!, 8)} ${tout.symbol}${attach ? ` · ${legText}` : ''}${replaced ? ` · in place of the limit at ${fmtPrice(replaced.price)}` : ''}`
        // The limit it replaces first: its funds are what this spends.
        const ops: { op: string; params: Record<string, unknown> }[] = [...(replaced ? [{ op: 'CANCEL_ORDER', params: { order_id: replaced.orderId, pair: replaced.pair } }] : []), swap]
        if (attach) {
          // Over the least the swap may return, so it is there to lock whatever the price does meanwhile.
          const guarded = round(least!, Math.min(12, tout.decimals), 'down')
          const { params } = side === 'buy' ? spotProtect(market, guarded, legs) : spotBuyBack(market, guarded, legs)
          ops.push({ op: 'PLACE_ORDER', params })
        }
        if (ops.length > 1) await w.sendExchangeBatch({ ops, label, market: market.id })
        else await w.sendExchange({ ...swap, label, market: market.id })
        if (attach && tp && sl) rememberTarget(market.path, sl, tp)
      }
      setMsg({ ok: true, text: kind === 'market' ? 'Submitted. It fills in the next block.' : 'Submitted. It is on the chart once a block takes it.' })
      setSizeText('')
      setAmountIn('')
      setTp('')
      setSl('')
      setWithTpSl(false)
      setTurned(false)
      setReplacing(null)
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
      <SideSwitch value={side} onChange={(s) => (turnSide(s), setMsg(null))} verbs={VERBS} />
      <div>
        <KindTabs value={kind} onChange={(k) => (setKind(k), setTurned(false), setReplacing(null), setMsg(null))} kinds={trading ? ['limit', 'market', 'stop', 'twap'] : ['limit', 'market']} />
        <Collapse open={turned && kind === 'market'}>
          <p role="status" className="flex items-baseline justify-between gap-3 px-1 pt-2 text-[11px] leading-relaxed text-muted-foreground">
            <span>Now a market order, so your take profit and stop loss go with it.</span>
            <button type="button" onClick={() => (setKind('limit'), setTurned(false), setTp(''), setSl(''), setWithTpSl(false), setMsg(null))} className="press shrink-0 font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground">
              Back to limit
            </button>
          </p>
        </Collapse>
        <Collapse open={!!replaced && kind === 'market'}>
          <p role="status" className="flex items-baseline justify-between gap-3 px-1 pt-2 text-[11px] leading-relaxed text-muted-foreground">
            <span>
              Replaces your limit {side} of {fmtSize(replaced?.remaining)} {base.symbol} at {fmtPrice(replaced?.price ?? null)}, cancelled in the same step.
            </span>
            <button type="button" onClick={keepLimit} className="press shrink-0 font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground">
              Keep the limit
            </button>
          </p>
        </Collapse>
      </div>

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

      {canProtect && (
        <div>
          <Check
            checked={attach}
            onChange={(on) => {
              if (on && kind === 'limit' && !limitCarries(side)) toMarket(side)
              setWithTpSl(on)
            }}
            label="Take profit / Stop loss"
            title="The first of the two to fire cancels the other"
          />
          {kind === 'limit' && !attach && (
            <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-muted-foreground">{limitCarries(side) ? 'Dragging TP or SL on the chart makes this a market order.' : 'Drag TP or SL on the chart, or tick this, and it becomes a market order that carries them.'}</p>
          )}
          <ProtectFields
            open={attach}
            long={side === 'buy'}
            tp={tp}
            sl={sl}
            setTp={setTp}
            setSl={setSl}
            entry={entry}
            size={isAmount(sure) ? sure : ''}
            sizes={covers}
            unit={quote.symbol}
            against="price"
            note={
              kind === 'limit'
                ? 'They wait until it fills. Moving one on the chart makes this a market order.'
                : side === 'sell'
                  ? `Buys back with the ${quote.symbol} this sale brings: lower at the take profit, or higher at the stop loss. Sent in one step with it.`
                  : 'Sent with the buy in one step: both happen or neither. Drag the lines on the chart to move them.'
            }
          />
        </div>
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
              v={answer?.priceImpact ? percent(String(Number(answer.priceImpact) * 100), false) : answer ? 'n/a (book)' : '—'}
              tone={Number(answer?.priceImpact ?? 0) > 0.03 ? 'text-warn' : undefined}
            />
            <Line k="Route and fee" v={answer ? `${answer.venue === 'clob' ? 'Order book' : 'Pool'} · ${fmtSize(answer.fee)} ${side === 'buy' ? quote.symbol : base.symbol}` : '—'} />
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

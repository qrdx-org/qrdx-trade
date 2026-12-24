'use client'

import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Check, Collapse, Disclosure, Menu, Segment, Slider } from '@/components/motion'
import { digits, Entry, KindTabs, Line, ProtectFields, Quick, Said, ShareSlider, SideSwitch, Submit, Summary, Term, TifPicker, type Tif } from '@/components/trade/ticket/parts'
import { useTicket, useTicketPatches, type OrderKind, type OrderSide } from '@/components/trade/ticket/store'
import { dec, div, isAmount, mul, round, str } from '@/lib/decimal'
import { compact, fixed, price as fmtPrice, size as fmtSize } from '@/lib/format'
import { collateralShortfall, gridPrice, gridPriceError, gridSizeError, walletCollateral } from '@/lib/perps'
import { perpTriggerKind, protectiveLegError, triggerGas, twapPlan } from '@/lib/orders'
import { useFeatures } from '@/lib/hooks/useFeatures'
import type { AccountResponse, OrderBook, PerpMarket } from '@/lib/types'
import { useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

type Side = OrderSide
const VERBS: [string, string] = ['Long', 'Short']

/** What perps collateral is called: the node reports a token address, "QRDX", or "". */
export function collateralLabel(account: AccountResponse | null): string {
  const t = account?.perp?.collateral_token ?? ''
  if (!t) return 'collateral'
  if (t.toUpperCase() === 'QRDX') return 'QRDX'
  return account?.balances.find((b) => b.asset.address === t.toLowerCase())?.asset.symbol ?? `${t.slice(0, 8)}…`
}

/**
 * Perps orders are limit orders (docs/PERPS_API.md §1). "Market" is IOC at the
 * far side of the book plus a slippage allowance, so it fills what it can at
 * the book's prices and cancels the rest.
 */
export function marketPrice(book: OrderBook | null, side: Side, slippagePct: number, szDecimals: number | null = null): string | null {
  const best = side === 'buy' ? book?.bestAsk : book?.bestBid
  if (!best) return null
  const bps = BigInt(Math.round(slippagePct * 100))
  const p = (dec(best) * (side === 'buy' ? 10_000n + bps : 10_000n - bps)) / 10_000n
  // Onto the market's price grid, never tighter than the allowance: up for a buy, down for a sell.
  return gridPrice(str(p), szDecimals, side === 'buy' ? 'up' : 'down')
}

export function PerpOrderForm({ market, book, account }: { market: PerpMarket; book: OrderBook | null; account: AccountResponse | null }) {
  const w = useWallet()
  const ticket = useTicket()
  const { trading, costs } = useFeatures()
  const perp = account?.perp ?? null
  const current = perp?.leverage[market.id]
  const [side, setSide] = useState<Side>('buy')
  const [kindState, setKind] = useState<OrderKind>('limit')
  // Stop and TWAP orders need a node with the trading features; fall back if it has none.
  const kind: OrderKind = !trading && (kindState === 'stop' || kindState === 'twap') ? 'limit' : kindState
  const [price, setPrice] = useState('')
  // What is typed in the size field, and whether it is in the asset or in its value.
  const [sizeText, setSizeText] = useState('')
  const [sizeIn, setSizeIn] = useState<'base' | 'quote'>('base')
  const [reduceOnly, setReduceOnly] = useState(false)
  const [tif, setTif] = useState<Tif>('gtc')
  const [hidden, setHidden] = useState(false)
  const [display, setDisplay] = useState('')
  const [withTpSl, setWithTpSl] = useState(false)
  const [tp, setTp] = useState('')
  const [sl, setSl] = useState('')
  const [trigger, setTrigger] = useState('')
  const [stopLimit, setStopLimit] = useState('')
  const [minutes, setMinutes] = useState('30')
  const [slippage, setSlippage] = useState('1')
  const [lev, setLev] = useState('')
  const [mode, setMode] = useState<'cross' | 'isolated'>('cross')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const ref = Number(market.markPrice ?? market.oraclePrice ?? 1)
  const unit = collateralLabel(account)

  useTicketPatches((p) => {
    if (p.side) setSide(p.side)
    if (p.kind) setKind(p.kind)
    if (p.price !== undefined) {
      setPrice(p.price && gridPrice(p.price, market.szDecimals))
      if (!p.kind) setKind('limit')
    }
    if (p.trigger !== undefined) {
      setTrigger(p.trigger && gridPrice(p.trigger, market.szDecimals))
      if (!p.kind) setKind('stop')
    }
    if (p.size !== undefined) (setSizeIn('base'), setSizeText(p.size))
    if (p.reduceOnly !== undefined) setReduceOnly(p.reduceOnly)
    if (p.tp !== undefined || p.sl !== undefined) {
      const next = { tp: p.tp ?? (withTpSl ? tp : ''), sl: p.sl ?? (withTpSl ? sl : '') }
      setTp(next.tp)
      setSl(next.sl)
      setWithTpSl(!!(next.tp || next.sl))
      if (next.tp || next.sl) setReduceOnly(false)
    }
    setMsg(null)
  })
  useEffect(() => {
    if (!price && market.markPrice) setPrice(gridPrice(market.markPrice, market.szDecimals))
  }, [market.markPrice, market.szDecimals, price])
  // What the node actually applies: an explicit setting, else what an open position runs at.
  const position = perp?.positions[market.id]
  const effective = current?.leverage ?? (position && Number(position.size) !== 0 ? position.leverage : null)
  useEffect(() => {
    if (market.oracleSource === 'spot') setMode('isolated')
  }, [market.oracleSource])
  useEffect(() => {
    if (current) {
      setLev(current.leverage)
      setMode(current.mode)
    } else if (effective) setLev((l) => l || round(effective, 2))
  }, [current?.leverage, current?.mode, effective]) // eslint-disable-line react-hooks/exhaustive-deps

  const mark = market.markPrice ?? market.oraclePrice ?? null
  const slip = Number(slippage) > 0 && Number(slippage) <= 20 ? Number(slippage) : 1
  const execPrice =
    kind === 'market'
      ? marketPrice(book, side, slip, market.szDecimals)
      : kind === 'twap'
        ? (marketPrice(book, side, slip, market.szDecimals) ?? mark) // (for the margin estimate only)
        : kind === 'stop'
          ? stopLimit || trigger
          : price
  // Where a market order would open, before the slippage it allows.
  const entry = kind === 'market' ? ((side === 'buy' ? book?.bestAsk : book?.bestBid) ?? mark ?? '') : kind === 'stop' ? trigger : (execPrice ?? '')
  const lots = market.szDecimals ?? 4
  const size = (() => {
    if (sizeIn === 'base') return sizeText
    if (!isAmount(sizeText) || !isAmount(entry) || dec(entry) <= 0n) return ''
    return round(str(div(dec(sizeText), dec(entry))), lots, 'down')
  })()
  const stopKind = kind === 'stop' && mark && isAmount(trigger) && dec(trigger) > 0n ? perpTriggerKind(side, trigger, mark) : null
  const resting = kind === 'limit' && (tif === 'gtc' || tif === 'alo')
  const canAttach = trading && !reduceOnly && (kind === 'limit' || kind === 'market')
  const attach = canAttach && withTpSl
  const notional = execPrice && isAmount(execPrice) && isAmount(size) ? str(mul(dec(execPrice), dec(size))) : null
  const leverage = current?.leverage ?? (lev || effective || '')
  const margin = notional && isAmount(leverage) && dec(leverage) > 0n ? str(div(dec(notional), dec(leverage))) : null

  // Margin beyond the free collateral can be deposited from the wallet with the order.
  const inWallet = walletCollateral(account, costs.feeReserveQrdx)
  const topUp = perp && !reduceOnly ? collateralShortfall(margin, perp.withdrawable) : null
  const canTopUp = !!topUp && inWallet !== null && dec(inWallet) >= dec(topUp)

  const twapMinutes = Number(minutes)
  const plan = kind === 'twap' && twapMinutes >= 1 ? twapPlan(Math.round(twapMinutes * 60)) : null

  const grid = (p: string) => gridPriceError(p, market.szDecimals, market.id)
  const problem = (() => {
    if (!isAmount(size) || dec(size) <= 0n) return 'Enter a size'
    const lotError = gridSizeError(size, market.szDecimals, market.id)
    if (lotError) return lotError
    if (kind === 'stop') {
      if (isAmount(trigger) && grid(trigger)) return grid(trigger)
      if (stopLimit && isAmount(stopLimit) && grid(stopLimit)) return grid(stopLimit)
      if (!isAmount(trigger) || dec(trigger) <= 0n) return 'Enter the trigger price'
      if (stopLimit && (!isAmount(stopLimit) || dec(stopLimit) <= 0n)) return 'Enter a limit price, or leave it empty for market'
      if (mark && dec(trigger) === dec(mark)) return 'The mark is at the trigger already'
      return null
    }
    if (kind === 'twap') {
      if (!(twapMinutes >= 1 && twapMinutes <= 1440)) return 'A TWAP runs 1 minute to 24 hours'
      if (topUp && !canTopUp) return `Not enough ${unit}`
      return null
    }
    if (!execPrice) return kind === 'market' ? 'The book is empty on that side' : 'Enter a price'
    if (!isAmount(execPrice) || dec(execPrice) <= 0n) return 'Enter a price'
    if (kind === 'limit' && grid(execPrice)) return grid(execPrice)
    if (resting && display) {
      const shown = gridSizeError(display, market.szDecimals, market.id)
      if (shown) return shown
      if (!isAmount(display) || dec(display) <= 0n) return 'Enter the size shown at a time'
      if (dec(display) >= dec(size)) return 'An iceberg shows less than its size'
    }
    if (attach && mark) {
      if (!tp && !sl) return 'Enter a take profit, a stop loss, or both'
      for (const [leg, p] of [['tp', tp], ['sl', sl]] as const) {
        const e = p && (protectiveLegError(side === 'buy', leg, p, mark) ?? grid(p))
        if (e) return e
      }
    }
    if (topUp && !canTopUp) return `Not enough ${unit}`
    return null
  })()

  // ── The share of what the account can open ──
  const held = position && dec(position.size) !== 0n ? position.size.replace('-', '') : '0'
  const free = str(dec(perp?.withdrawable ?? '0') + dec(inWallet ?? '0'))
  const most = reduceOnly ? held : isAmount(leverage) && isAmount(entry) && dec(entry) > 0n ? round(str(div(mul(dec(free), dec(leverage)), dec(entry))), lots, 'down') : '0'
  const setShare = (pct: number) => (setSizeIn('base'), setSizeText(round(str((dec(most) * BigInt(Math.round(pct))) / 100n), lots, 'down')))
  const share = isAmount(size) && dec(most) > 0n ? (Number(size) / Number(most)) * 100 : 0

  // ── What the chart shows of it ──
  const { publish } = ticket
  useEffect(() => {
    publish(
      kind === 'twap'
        ? null
        : {
            side,
            kind,
            size: isAmount(size) ? size : '',
            entry: isAmount(entry) ? entry : '',
            field: kind === 'limit' ? 'price' : kind === 'stop' ? 'trigger' : null,
            tp: attach && isAmount(tp) ? tp : '',
            sl: attach && isAmount(sl) ? sl : '',
            protects: canAttach ? 'order' : null,
          }
    )
  }, [publish, side, kind, size, entry, attach, canAttach, tp, sl])
  useEffect(() => () => publish(null), [publish])

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    setMsg(null)
    try {
      await fn()
      setMsg({ ok: true, text: ok })
      return true
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
      return false
    } finally {
      setBusy(null)
    }
  }

  /** The order to sign: a PERP_ORDER, a PERP_TRIGGER (stop) or a TWAP_ORDER. */
  const orderRequest = () => {
    const dir = side === 'buy' ? 'Long' : 'Short'
    if (kind === 'stop') {
      return {
        op: 'PERP_TRIGGER',
        params: {
          market_id: market.id,
          side,
          kind: stopKind!,
          trigger_price: trigger,
          size,
          ...(stopLimit ? { limit_price: stopLimit } : {}),
          ...(reduceOnly ? { reduce_only: true } : {}),
        },
        gasLimit: triggerGas() + 60_000,
        label: `${stopKind === 'sl' ? 'Stop' : 'Take profit'}: ${dir.toLowerCase()} ${size} ${market.symbol} when the mark reaches ${trigger}${stopLimit ? `, limit ${stopLimit}` : ''}`,
        market: market.id,
      }
    }
    if (kind === 'twap') {
      return {
        op: 'TWAP_ORDER',
        params: {
          market_id: market.id,
          side,
          size,
          duration: Math.round(twapMinutes * 60),
          slices: plan!.slices,
          ...(reduceOnly ? { reduce_only: true } : {}),
        },
        gasLimit: plan!.gas + 20_000,
        label: `TWAP: ${dir.toLowerCase()} ${size} ${market.symbol} over ${twapMinutes} min`,
        market: market.id,
      }
    }
    const legs = attach ? (['tp', 'sl'] as const).filter((k) => (k === 'tp' ? tp : sl)) : []
    return {
      op: 'PERP_ORDER',
      params: {
        market_id: market.id,
        side,
        size,
        price: execPrice!,
        ...(reduceOnly ? { reduce_only: true } : {}),
        ...(kind === 'market' ? { tif: 'ioc' } : trading && tif !== 'gtc' ? { tif } : {}),
        ...(resting && hidden ? { hidden: true } : {}),
        ...(resting && display ? { display_size: display } : {}),
        ...Object.fromEntries(legs.map((k) => [k, { trigger_price: k === 'tp' ? tp : sl }])),
      },
      // Each attached TP/SL prepays a trigger's matching; the order matches with what is left.
      ...(legs.length ? { gasLimit: 1_000_000 + legs.length * triggerGas() } : {}),
      label:
        `${dir} ${size} ${market.symbol} ${kind === 'market' ? 'market' : `@ ${execPrice}`}${reduceOnly ? ' (reduce-only)' : ''}` +
        (legs.length ? ` · ${legs.map((k) => `${k.toUpperCase()} ${k === 'tp' ? tp : sl}`).join(' / ')}` : ''),
      market: market.id,
    }
  }

  const placeOrder = () =>
    run(
      'order',
      async () => {
        const order = orderRequest()
        const deposit = topUp && kind !== 'stop' ? { op: 'PERP_DEPOSIT', params: { amount: topUp }, label: `Deposit ${topUp} ${unit} perps collateral` } : null
        if (deposit && trading) {
          // One approval, and on a node with BATCH one transaction: the deposit and the order land together or not at all.
          await w.sendExchangeBatch({ ops: [deposit, order], label: `${deposit.label}, then ${order.label}`, market: market.id })
        } else {
          // Two operations in one block window: the deposit's nonce comes first, so it settles first.
          if (deposit) await w.sendExchange(deposit)
          await w.sendExchange(order)
        }
        setSizeText('')
        setTp('')
        setSl('')
      },
      kind === 'market' ? 'Submitted. It fills in the next block.' : 'Submitted. It is on the chart once a block takes it.'
    )

  const setLeverage = () =>
    run(
      'lev',
      () =>
        w.sendExchange({
          op: 'PERP_SET_LEVERAGE',
          params: { market_id: market.id, leverage: lev, mode },
          label: `Set ${market.id} leverage ${lev}× ${mode}`,
          market: market.id,
        }),
      'Submitted. The new leverage applies from the next block.'
    )

  const flip = () => {
    if (sizeIn === 'base') setSizeText(isAmount(size) && isAmount(entry) ? round(str(mul(dec(size), dec(entry))), 2) : '')
    else setSizeText(size)
    setSizeIn(sizeIn === 'base' ? 'quote' : 'base')
  }
  const fromBook = (v: string | null | undefined) => v && setPrice(gridPrice(v, market.szDecimals))
  const maxLev = Math.max(1, Number(market.maxLeverage ?? 1))
  const levChanged = isAmount(lev) && (!current || current.leverage !== lev || current.mode !== mode)
  const advanced = [reduceOnly && 'Reduce only', kind === 'limit' && tif !== 'gtc' && { alo: 'Post only', ioc: 'IOC', fok: 'FOK', gtc: '' }[tif], resting && hidden && 'Hidden', resting && display && 'Iceberg'].filter(Boolean).join(' · ')

  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      <Menu
        label="Margin and leverage"
        align="end"
        className="w-[calc(var(--radix-popover-trigger-width))] min-w-72 p-4"
        trigger={
          <button type="button" className="field press flex h-10 w-full items-center justify-between px-3 text-xs">
            <span className="text-muted-foreground">Margin and leverage</span>
            <span className="flex items-center gap-1.5 font-medium">
              <span className="capitalize">{current?.mode ?? mode}</span>
              <span className="num">{effective ? `${+round(effective, 2)}×` : 'default'}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </span>
          </button>
        }
      >
        {(close) => (
          <div className="space-y-4 text-xs">
            {/* A token perp takes isolated margin only (its spot oracle must reach no one's cross collateral). */}
            {market.oracleSource === 'spot' ? (
              <p className="leading-relaxed text-muted-foreground">This market takes isolated margin only: its price comes from the token&rsquo;s own pools.</p>
            ) : (
              <Segment
                label="Margin mode"
                fill
                value={mode}
                onChange={(m) => setMode(m as typeof mode)}
                options={[
                  { value: 'cross', label: <span title="Positions share all of your collateral">Cross</span> },
                  { value: 'isolated', label: <span title="This position can lose only the margin set aside for it">Isolated</span> },
                ]}
              />
            )}
            <div>
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-muted-foreground">Leverage</span>
                <span className="flex items-baseline">
                  <input aria-label="Leverage" value={lev} onChange={(e) => setLev(digits(e.target.value))} inputMode="decimal" placeholder="1" className="num w-16 bg-transparent text-right text-2xl font-medium tracking-tight outline-none" />
                  <span className="text-lg text-muted-foreground">×</span>
                </span>
              </div>
              <Slider label="Leverage" min={1} max={maxLev} step={1} marks={[1, Math.round(maxLev / 4), Math.round(maxLev / 2), Math.round((maxLev * 3) / 4), maxLev].filter((v, i, a) => v >= 1 && a.indexOf(v) === i)} value={Number(lev) || 1} onChange={(v) => setLev(String(v))} format={(v) => `${v}×`} />
              <p className="num mt-1.5 flex justify-between text-[11px] text-muted-foreground">
                <span>1×</span>
                <span>{maxLev}× max</span>
              </p>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              {current ? `On chain now: ${current.leverage}× ${current.mode}.` : effective ? `Not set: the network's default applies, ${round(effective, 2)}× now.` : "Not set: the network's default applies."} More leverage brings the liquidation price closer.
            </p>
            <button
              type="button"
              disabled={!w.trader || !levChanged || busy !== null}
              onClick={async () => (await setLeverage()) && close()}
              className="press h-10 w-full rounded-full bg-foreground text-xs font-semibold text-background disabled:opacity-40"
            >
              {busy === 'lev' ? 'Confirm in your wallet' : levChanged ? `Set ${lev}× ${mode}` : 'Set'}
            </button>
          </div>
        )}
      </Menu>

      <SideSwitch value={side} onChange={(s) => (setSide(s), setMsg(null))} verbs={VERBS} />
      <KindTabs value={kind} onChange={(k) => (setKind(k), setMsg(null))} kinds={trading ? ['limit', 'market', 'stop', 'twap'] : ['limit', 'market']} />

      <div className="space-y-1.5 text-xs">
        <Line k="Free collateral" v={perp ? `${fixed(perp.withdrawable, 2)} ${unit}` : '—'} />
        {inWallet !== null && dec(inWallet) > 0n && <Line k="In wallet" title="Not yet deposited. An order that needs more margin deposits it in the same step." v={`${compact(inWallet)} ${unit}`} />}
        {held !== '0' && <Line k="Position" v={`${dec(position!.size) > 0n ? 'Long' : 'Short'} ${fmtSize(held)} ${market.symbol}`} tone={dec(position!.size) > 0n ? 'text-bid' : 'text-ask'} />}
      </div>

      <div key={kind} className="swap-in space-y-2">
        {kind === 'limit' ? (
          <Entry
            label="Price"
            value={price}
            onChange={setPrice}
            unit={market.quote}
            extra={
              <span className="flex gap-1">
                <Quick onClick={() => fromBook(mark)} title="The mark price">
                  Mark
                </Quick>
                <Quick onClick={() => fromBook(side === 'buy' ? book?.bestBid : book?.bestAsk)} title={side === 'buy' ? 'Join the best bid' : 'Join the best ask'}>
                  {side === 'buy' ? 'Bid' : 'Ask'}
                </Quick>
              </span>
            }
          />
        ) : kind === 'stop' ? (
          <>
            <Entry label="Trigger (mark price)" value={trigger} onChange={setTrigger} unit={market.quote} placeholder={mark ? fmtPrice(mark, ref) : ''} />
            <Entry label="Limit price" value={stopLimit} onChange={setStopLimit} unit={market.quote} placeholder="Market" />
          </>
        ) : kind === 'twap' ? (
          <Entry label="Over" value={minutes} onChange={setMinutes} unit="min" />
        ) : null}
        <Entry label="Size" value={sizeText} onChange={setSizeText} unit={sizeIn === 'base' ? market.symbol : market.quote} onUnit={isAmount(entry) && dec(entry) > 0n ? flip : undefined} />
      </div>

      <ShareSlider percent={share} onChange={setShare} disabled={!w.trader || dec(most) === 0n} side={side} />

      {canAttach && (
        <div>
          <Check checked={withTpSl} onChange={setWithTpSl} label="Take profit / Stop loss" title="Reduce-only orders sized to this one; the first to fire cancels the other" />
          <ProtectFields open={attach} long={side === 'buy'} tp={tp} sl={sl} setTp={setTp} setSl={setSl} entry={entry} size={size} unit={market.quote} against="mark" snap={(n) => gridPrice(round(String(Number(n.toPrecision(12))), 12), market.szDecimals)} />
        </div>
      )}

      <Disclosure title="Advanced" summary={advanced || (kind === 'limit' ? 'GTC' : undefined)}>
        <div className="space-y-3 pb-1">
          <Check checked={reduceOnly} onChange={setReduceOnly} label="Reduce only" title="Only ever makes a position smaller; never opens or flips one" />
          {trading && kind === 'limit' && <TifPicker value={tif} onChange={setTif} />}
          {trading && (
            <Collapse open={resting} className="space-y-3">
              <Check checked={hidden} onChange={setHidden} label="Hidden order" title="Matches like any order but shows nothing in the book's depth (its terms are still public on chain)" />
              <Entry small label="Show at a time" value={display} onChange={setDisplay} unit={market.symbol} placeholder="all" />
            </Collapse>
          )}
        </div>
      </Disclosure>

      <Summary>
        <Line k="Order value" v={notional ? `${fixed(notional, 2)} ${market.quote}` : '—'} />
        <Line k="Margin required" v={margin ? `${fixed(margin, 2)} ${unit}` : '—'} />
        {kind === 'market' && (
          <div className="flex items-center justify-between">
            <Term text={`Fills against the book up to ${execPrice ? fmtPrice(execPrice, ref) : 'its best price'}; the rest is cancelled`}>
              <span className="text-muted-foreground">Max slippage</span>
            </Term>
            <span className="flex items-center gap-1">
              <input aria-label="Max slippage, percent" value={slippage} onChange={(e) => setSlippage(digits(e.target.value))} inputMode="decimal" className="num w-12 rounded-md border bg-transparent px-1.5 py-0.5 text-right outline-none focus:border-foreground/50" />%
            </span>
          </div>
        )}
        {account?.fees && <Line k="Fees" title="Taker and maker" v={`${(Number(account.fees.taker) * 100).toFixed(3)}% / ${(Number(account.fees.maker) * 100).toFixed(3)}%`} />}
        {kind === 'stop' && (
          <p className="leading-relaxed text-muted-foreground">
            {stopKind
              ? `${stopKind === 'sl' ? 'Stop' : 'Take profit'}: ${side === 'buy' ? 'buys' : 'sells'} when the mark ${dec(trigger) > dec(mark ?? '0') ? 'rises' : 'falls'} to ${fmtPrice(trigger, ref)}, ${stopLimit ? `as a limit at ${fmtPrice(stopLimit, ref)}` : 'at market, at most 10% through the mark'}.`
              : 'Fires when the mark price reaches the trigger. Margin is checked when it fires, not now.'}
          </p>
        )}
        {kind === 'twap' && plan && (
          <p className="leading-relaxed text-muted-foreground">
            {plan.slices} slices, one every {fixed(String((twapMinutes * 60) / plan.slices), 0)} s, each at most 3% from the mark. A slice that misses is made up later.
          </p>
        )}
      </Summary>

      <Submit side={side} problem={problem} busy={busy === 'order'} onClick={() => void placeOrder()}>
        {kind === 'stop'
          ? `Place ${stopKind === 'sl' ? 'stop' : 'take profit'}: ${side === 'buy' ? 'long' : 'short'} ${market.symbol}`
          : `${canTopUp ? `Deposit ${fixed(topUp!, 2)} ${unit} and ` : ''}${kind === 'twap' ? 'TWAP ' : ''}${side === 'buy' ? (canTopUp || kind === 'twap' ? 'long' : 'Long') : canTopUp || kind === 'twap' ? 'short' : 'Short'} ${market.symbol}`}
      </Submit>
      <Said msg={msg} />

      {w.trader && <CollateralBox account={account} unit={unit} />}
    </div>
  )
}

function CollateralBox({ account, unit }: { account: AccountResponse | null; unit: string }) {
  const w = useWallet()
  const { costs } = useFeatures()
  const perp = account?.perp
  const inWallet = walletCollateral(account, costs.feeReserveQrdx)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const go = async (op: 'PERP_DEPOSIT' | 'PERP_WITHDRAW') => {
    if (!isAmount(amount) || dec(amount) <= 0n) return setMsg('Enter an amount.')
    setBusy(true)
    setMsg(null)
    try {
      await w.sendExchange({ op, params: { amount }, label: `${op === 'PERP_DEPOSIT' ? 'Deposit' : 'Withdraw'} ${amount} ${unit} perps collateral` })
      setAmount('')
      setMsg('Submitted.')
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  // How much of the equity the open positions must keep: at 100 % they are liquidated.
  const used = perp && dec(perp.equity) > 0n ? Math.min(100, (Number(perp.maintenance_margin) / Number(perp.equity)) * 100) : 0
  return (
    <div className="mt-auto space-y-2 border-t pt-4 text-xs">
      <div className="flex items-baseline justify-between">
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Perps account</p>
        <p className="num text-base font-medium">{perp ? `${fixed(perp.equity, 2)} ${unit}` : '—'}</p>
      </div>
      {perp && dec(perp.equity) > 0n && (
        <div title="Maintenance margin as a share of equity. At 100% positions are liquidated.">
          <div className="h-1 overflow-hidden rounded-full bg-foreground/10">
            <span className={cn('block h-full rounded-full transition-[width] duration-700 ease-out-expo', used > 80 ? 'bg-ask' : used > 50 ? 'bg-warn' : 'bg-foreground')} style={{ width: `${used}%` }} />
          </div>
          <p className="num mt-1 flex justify-between text-[11px] text-muted-foreground">
            <span>Margin used</span>
            <span>{used.toFixed(1)}%</span>
          </p>
        </div>
      )}
      <Line k="Collateral" v={perp ? `${fixed(perp.collateral, 2)} ${unit}` : '—'} />
      <Line k="Maintenance margin" v={perp ? `${fixed(perp.maintenance_margin, 2)} ${unit}` : '—'} />
      <Line k="In open orders" v={perp ? `${fixed(perp.open_order_margin, 2)} ${unit}` : '—'} />
      <div className="space-y-1.5 pt-1">
        <span className="field flex h-10 items-center gap-2 px-3">
          <input aria-label={`Amount of ${unit}`} value={amount} onChange={(e) => setAmount(digits(e.target.value))} inputMode="decimal" placeholder={`Amount (${unit})`} className="num min-w-0 flex-1 bg-transparent text-xs font-medium placeholder:font-normal placeholder:text-muted-foreground" />
          {inWallet !== null && dec(inWallet) > 0n && <Quick onClick={() => setAmount(round(inWallet, 2, 'down'))}>Max</Quick>}
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className="press h-9 rounded-full border text-xs font-medium hover:border-foreground/40 disabled:opacity-50" disabled={busy} onClick={() => void go('PERP_DEPOSIT')}>
            Deposit
          </button>
          <button type="button" className="press h-9 rounded-full border text-xs font-medium hover:border-foreground/40 disabled:opacity-50" disabled={busy} onClick={() => void go('PERP_WITHDRAW')}>
            Withdraw
          </button>
        </div>
      </div>
      {msg && <p className="text-muted-foreground">{msg}</p>}
      {perp && !perp.collateral_token && <p className="text-warn">This node has no perps collateral token configured.</p>}
    </div>
  )
}

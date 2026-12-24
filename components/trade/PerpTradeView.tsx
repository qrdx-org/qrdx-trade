'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { Chart } from '@/components/chart/Chart'
import { ScriptPanel } from '@/components/chart/ScriptPanel'
import { ScriptProvider, useScripts } from '@/components/chart/ScriptContext'
import { Notice, Terminal, TerminalSkeleton } from '@/components/terminal/Terminal'
import { useAccountTabs, type AccountTab } from '@/components/trade/AccountPanel'
import { HeaderStat, MarketHeader } from '@/components/trade/MarketHeader'
import { MarketSelector } from '@/components/trade/MarketSelector'
import { PairError } from '@/components/trade/MarketStatus'
import { OrderBookPanel } from '@/components/trade/OrderBookPanel'
import { PerpOrderForm } from '@/components/trade/PerpOrderForm'
import { PerpOrdersTable, PositionsTable } from '@/components/trade/PerpTables'
import { TicketProvider, useTicket } from '@/components/trade/ticket/store'
import { TokenBadge } from '@/components/trade/TokenBadge'
import { TradeGate } from '@/components/trade/TradeGate'
import { TradesPanel } from '@/components/trade/TradesPanel'
import { TradingAccountBar } from '@/components/trade/TradingAccount'
import { TriggersTable, TwapsTable } from '@/components/trade/TriggerTables'
import { usePerpTrading } from '@/components/trade/trading/usePerpTrading'
import { compact, countdown, fixed, percent, price as fmtPrice, tone } from '@/lib/format'
import { useAccount } from '@/lib/hooks/useAccount'
import { useApi } from '@/lib/hooks/useApi'
import { useNodeStream, useStreamLive } from '@/lib/hooks/useNodeStream'
import type { AccountResponse, OrderBook, PerpMarket, TradesResponse } from '@/lib/types'
import { useNet } from '@/lib/wallet/WalletContext'

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

export function PerpTradeView({ base, quote }: { base: string; quote: string }) {
  const { apiBase, network } = useNet()
  const api = `${apiBase}/perps/${base}/${quote}`
  // A block every 250 ms: the node's stream says when this market changed; polling is the fallback.
  const live = useStreamLive(network.nodeUrl)
  const market = useApi<PerpMarket>(api, live ? 15_000 : 2_000)
  // Loaded alongside the market, not after it.
  const book = useApi<OrderBook>(`${api}/orderbook?depth=40`, live ? 15_000 : 1_500)
  const trades = useApi<TradesResponse>(`${api}/trades?limit=60`, live ? 20_000 : 3_000)
  const id = market.data?.id
  useNodeStream(network.nodeUrl, [id && `perp_book:${id}`], book.refresh, 400)
  useNodeStream(network.nodeUrl, [id && `perp_events:${id}`, id && `trades:${id}`], trades.refresh, 1_000)
  // Mark and oracle prices move with most blocks; the header need not follow faster than this.
  useNodeStream(network.nodeUrl, [id && `perp_markets:${id}`], market.refresh, 2_000)
  const account = useAccount().data

  const m = market.data
  if (market.error && !m) return <PairError error={market.error} kind="perp" />
  if (!m) return <TerminalSkeleton />
  return (
    <TicketProvider key={m.id}>
      <ScriptProvider shorts defaultFee={account?.fees ? Number(account.fees.taker) * 100 : 0.05} market={`${m.symbol}-${m.quote}`}>
        <Perp m={m} api={api} book={book} trades={trades} account={account} />
      </ScriptProvider>
    </TicketProvider>
  )
}

type Read<T> = Pick<ReturnType<typeof useApi<T>>, 'data' | 'error'>

function Perp({ m, api, book, trades, account }: { m: PerpMarket; api: string; book: Read<OrderBook>; trades: Read<TradesResponse>; account: AccountResponse | null }) {
  const { network, slot } = useNet()
  const trading = usePerpTrading(m, account)
  const { patch } = useTicket()
  const [focus, setFocus] = useState(false)
  const [tab, setTab] = useState('positions')
  const { arrived } = useScripts()
  useEffect(() => {
    if (arrived) setTab('scripts')
  }, [arrived])
  const now = useNow()
  const pick = useCallback((price: string) => patch({ price, kind: 'limit' }), [patch])
  const mine = useMemo(() => (account?.perp?.orders ?? []).filter((o) => o.market_id === m.id).map((o) => o.price), [account?.perp?.orders, m.id])

  const ref = Number(m.markPrice ?? m.oraclePrice ?? 1)
  const oracleAge = m.oracleTime ? Math.round(now - m.oracleTime) : null
  const spot = m.oracleSource === 'spot'
  const label = `${m.symbol}-${m.quote}`

  const stats: HeaderStat[] = [
    { label: '24h change', value: percent(m.change24h), className: tone(m.change24h) },
    {
      label: 'Oracle',
      value: (
        <>
          {fmtPrice(m.oraclePrice, ref)}
          {oracleAge !== null && oracleAge > 120 ? <span className="ml-1 text-warn">{oracleAge}s old</span> : null}
        </>
      ),
      title: spot ? "Time-weighted price of the token's own pools" : 'Stake-weighted median of validator votes',
    },
    ...(spot && m.spotDepth ? [{ label: 'Spot depth', value: `${compact(m.spotDepth)}`, title: 'Liquidity near the price in the pools that price this market. It caps open interest.' }] : []),
    ...(m.indexPrice ? [{ label: 'Index', value: fmtPrice(m.indexPrice, ref), title: m.indexSource ? `${m.indexSource} reference` : undefined }] : []),
    { label: '24h volume', value: `${compact(m.volume24h)} ${m.quote}` },
    { label: 'Open interest', value: m.openInterest ? `${fixed(m.openInterest, 3)} ${m.symbol}` : '—' },
    {
      label: 'Funding / next',
      title: 'Paid between longs and shorts. Positive: longs pay shorts',
      value: (
        <>
          <span className={tone(m.fundingRate)}>{m.fundingRate ? `${(Number(m.fundingRate) * 100).toFixed(4)}%` : '—'}</span>
          <span className="ml-2 text-muted-foreground">{countdown(m.nextFundingTime, now)}</span>
        </>
      ),
    },
  ]

  const positions = Object.values(account?.perp?.positions ?? {}).filter((p) => Number(p.size) !== 0).length
  const twaps = (account?.twaps ?? []).filter((t) => t.perp)
  const own: AccountTab[] = [
    { id: 'positions', label: 'Positions', count: positions, render: () => <PositionsTable account={account} /> },
    { id: 'orders', label: 'Open orders', count: account?.perp?.orders.length, render: () => <PerpOrdersTable account={account} /> },
    // Only on a node with trigger orders and TWAPs (null otherwise).
    ...(account?.triggers ? [{ id: 'triggers', label: 'TP / SL', count: account.triggers.filter((t) => t.kindOf === 'perp').length, render: () => <TriggersTable account={account} kindOf="perp" /> }] : []),
    ...(twaps.length ? [{ id: 'twaps', label: 'TWAP', count: twaps.length, render: () => <TwapsTable account={account} perp /> }] : []),
  ]
  const tabs = useAccountTabs(own, [{ id: 'scripts', label: 'Scripts', public: true, render: () => <ScriptPanel /> }])

  return (
    <Terminal
      verbs={['Long', 'Short']}
      focus={focus}
      tab={tab}
      setTab={setTab}
      tabs={tabs}
      header={
        <MarketHeader
          path={m.path}
          alertLabel={label}
          alertUnit={m.quote}
          selector={
            <MarketSelector label={label} sub={`Perpetual, up to ${m.maxLeverage ? Number(m.maxLeverage) : '—'}×`}>
              <TokenBadge asset={m.baseAsset ?? { symbol: m.symbol, color: '#64748b', verified: true }} size="lg" />
            </MarketSelector>
          }
          price={fmtPrice(m.markPrice, ref)}
          priceRaw={m.markPrice}
          priceClass={tone(m.change24h)}
          priceSub="Mark price"
          stats={stats}
          right={
            slot === 'test' ? (
              <Link href="/perps/new" className="press flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium text-muted-foreground hover:border-foreground/40 hover:text-foreground">
                <Plus className="h-3.5 w-3.5" /> New market
              </Link>
            ) : null
          }
        />
      }
      notices={
        <>
          {m.collateralToken === '' && (
            <Notice>
              Perps on {network.name} cannot take deposits yet: its nodes have no collateral asset configured (the node setting <code className="font-mono">QRDX_PERP_COLLATERAL_TOKEN</code>). Every order needs collateral, so this market
              cannot trade until it is set.
            </Notice>
          )}
          {m.settledPrice ? (
            <Notice>This market is settled at {fmtPrice(m.settledPrice, ref)}. It takes no new orders; open positions close at that price.</Notice>
          ) : !m.oraclePrice ? (
            <Notice>
              {spot
                ? `No oracle price yet: the market reads ${m.symbol}'s pools and has no reading it accepts, so it refuses new positions. It opens once the pools have the depth and price history.`
                : `No oracle price yet: validators have not voted a ${m.symbol} price, so the market refuses new positions. It opens once the committee prices it.`}
            </Notice>
          ) : spot && oracleAge !== null && oracleAge > 300 ? (
            <Notice>The {m.symbol} pools are too thin to price this market right now, so its oracle has stopped updating. Until they recover it takes only orders that reduce a position.</Notice>
          ) : null}
        </>
      }
      chart={
        <Chart
          basePath={api}
          market={m.id}
          name={`${m.symbol}-PERP`}
          unit={m.quote}
          trading={trading}
          alert={{ path: m.path, label, slot }}
          storageId={`${slot}:${m.path}`}
          markIs={m.markPrice}
          onScripts={() => (setFocus(false), setTab('scripts'))}
          focus={focus}
          setFocus={setFocus}
        />
      }
      side={[
        { id: 'book', label: 'Order book', node: <OrderBookPanel book={book.data} error={book.error} baseSymbol={m.symbol} quoteSymbol={m.quote} onPick={pick} mark={m.markPrice} mine={mine} /> },
        { id: 'trades', label: 'Trades', node: <TradesPanel data={trades.data} error={trades.error} baseSymbol={m.symbol} quoteSymbol={m.quote} /> },
      ]}
      ticket={
        <TradeGate>
          <TradingAccountBar />
          <PerpOrderForm market={m} book={book.data} account={account} />
        </TradeGate>
      }
    />
  )
}

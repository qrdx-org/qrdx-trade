'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BadgeCheck, ExternalLink } from 'lucide-react'
import { Chart } from '@/components/chart/Chart'
import { ScriptPanel } from '@/components/chart/ScriptPanel'
import { ScriptProvider, useScripts } from '@/components/chart/ScriptContext'
import { Notice, Terminal, TerminalSkeleton } from '@/components/terminal/Terminal'
import { BalancesTable, HoldingsTable, SpotOrdersTable, useAccountTabs, type AccountTab } from '@/components/trade/AccountPanel'
import { HeaderStat, MarketHeader } from '@/components/trade/MarketHeader'
import { MarketSelector } from '@/components/trade/MarketSelector'
import { PairError, UnverifiedBanner } from '@/components/trade/MarketStatus'
import { OrderBookPanel } from '@/components/trade/OrderBookPanel'
import { SpotOrderForm } from '@/components/trade/SpotOrderForm'
import { TicketProvider, useTicket } from '@/components/trade/ticket/store'
import { PairBadge } from '@/components/trade/TokenBadge'
import { MarketInfo } from '@/components/trade/TokenInfo'
import { TradeGate } from '@/components/trade/TradeGate'
import { TradesPanel } from '@/components/trade/TradesPanel'
import { TradingAccountBar } from '@/components/trade/TradingAccount'
import { TriggersTable, TwapsTable } from '@/components/trade/TriggerTables'
import { useCostBasis, useSpotTrading } from '@/components/trade/trading/useSpotTrading'
import { explorerLink } from '@/lib/config'
import { compact, percent, price as fmtPrice, tone } from '@/lib/format'
import { useAccount } from '@/lib/hooks/useAccount'
import { useApi } from '@/lib/hooks/useApi'
import { useNodeStream, useStreamLive } from '@/lib/hooks/useNodeStream'
import type { OrderBook, SpotMarket, TradesResponse } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useNet } from '@/lib/wallet/WalletContext'

export function SpotTradeView({ base, quote }: { base: string; quote: string }) {
  const { apiBase, network } = useNet()
  const router = useRouter()
  const api = `${apiBase}/markets/${base}/${quote}`
  // A block every 250 ms: the node's stream says when this market changed; polling is the fallback.
  const live = useStreamLive(network.nodeUrl)
  // One failed node read upstream says "node unavailable": hold the live market through it.
  const market = useApi<SpotMarket>(api, live ? 15_000 : 3_000, { keep: (a, b) => a.status === 'live' && b.status === 'node_unavailable' })
  const isLive = market.data?.status === 'live'
  // The book and tape load alongside the market (most pairs are live), not after it.
  const listed = !market.data || isLive
  const book = useApi<OrderBook>(listed ? `${api}/orderbook?depth=40` : null, live ? 15_000 : 1_500)
  const trades = useApi<TradesResponse>(listed ? `${api}/trades?limit=60` : null, live ? 20_000 : 3_000)
  const pair = isLive ? market.data?.pair : null
  // The book is resting orders plus the pools' depth: spot_book and each pool change only when
  // something did. (orderbook:<market> is republished every block whether or not it moved.)
  const poolChannels = (market.data?.pools ?? []).map((p) => `spot_pools:${p.poolId}`)
  useNodeStream(network.nodeUrl, [pair && `spot_book:${pair}`, ...(pair ? poolChannels : [])], book.refresh, 400)
  useNodeStream(network.nodeUrl, [pair && `trades:${pair}`, pair && `tickers:${pair}`], () => (trades.refresh(), market.refresh()), 1_000)

  // An address URL for a verified token: the API redirected; follow it in the page URL too.
  useEffect(() => {
    if (market.redirectedTo) router.replace(market.redirectedTo.replace(`${apiBase}/markets`, '/trade'))
  }, [market.redirectedTo, router, apiBase])

  const m = market.data
  if (market.error && !m) return <PairError error={market.error} kind="spot" />
  if (!m) return <TerminalSkeleton />
  // What a taker pays here: the cheapest pool's fee, as a script's test starts from.
  const fees = m.pools.map((p) => Number(p.feeRate) * 100).filter((f) => f > 0)
  return (
    <TicketProvider key={m.id}>
      <ScriptProvider shorts={false} defaultFee={fees.length ? Math.min(...fees) : 0.3} market={`${m.base.symbol}/${m.quote.symbol}`}>
        <Spot m={m} api={api} book={book} trades={trades} pair={pair ?? null} />
      </ScriptProvider>
    </TicketProvider>
  )
}

/** The price to size decimals by: the market's, unless this one is far below it and would read as zero. */
const near = (p: string | null, ref: number) => (p && Number(p) < ref / 1000 ? Number(p) : ref)

type Read<T> = Pick<ReturnType<typeof useApi<T>>, 'data' | 'error'>

function Spot({ m, api, book, trades, pair }: { m: SpotMarket; api: string; book: Read<OrderBook>; trades: Read<TradesResponse>; pair: string | null }) {
  const { network, slot } = useNet()
  const account = useAccount().data
  const pnl = useCostBasis()
  const trading = useSpotTrading(m, account, pnl)
  const { patch } = useTicket()
  const [focus, setFocus] = useState(false)
  const [tab, setTab] = useState('holdings')
  const { arrived } = useScripts()
  useEffect(() => {
    if (arrived) setTab('scripts')
  }, [arrived])
  const pick = useCallback((price: string) => patch({ price, kind: 'limit' }), [patch])

  const ref = Number(m.last ?? m.indexPrice ?? 1)
  const pairLabel = `${m.base.symbol}/${m.quote.symbol}`
  const usdQuote = m.quote.symbol.startsWith('USD')
  const route = m.baseUsd?.route ?? []
  const mine = useMemo(() => (account?.spotOrders ?? []).filter((o) => o.path === m.path).map((o) => o.price), [account?.spotOrders, m.path])

  const stats: HeaderStat[] = [
    { label: '24h change', value: percent(m.change24h), className: tone(m.change24h) },
    { label: `24h volume`, value: `${compact(m.volume24h)} ${m.quote.symbol}` },
  ]
  if (m.baseUsd && !usdQuote) {
    stats.push({
      label: `${m.base.symbol} in USD`,
      value: (
        <>
          ${fmtPrice(m.baseUsd.price, Number(m.baseUsd.price))}
          {m.baseUsd.change24h !== null && <span className={cn('ml-1.5 text-[11px]', tone(m.baseUsd.change24h))}>{percent(m.baseUsd.change24h)}</span>}
        </>
      ),
      title: m.baseUsd.source === 'route' ? `Priced through pools: ${route.join(' → ')}, then ${route[route.length - 1]} in USD` : `${m.baseUsd.source} index price`,
    })
  }
  if (m.indexPrice) stats.push({ label: 'Index price', value: fmtPrice(m.indexPrice, ref), title: `${m.baseIndex?.source ?? ''} reference, not a QRDX price` })
  stats.push(
    { label: 'Bid / Ask', value: m.bestBid || m.bestAsk ? `${fmtPrice(m.bestBid, near(m.bestBid, ref))} / ${fmtPrice(m.bestAsk, near(m.bestAsk, ref))}` : '—' },
    { label: 'Pool fees', value: m.pools.length ? m.pools.map((p) => `${+(Number(p.feeRate) * 100).toFixed(2)}%`).join(' · ') : '—' }
  )

  const stops = (account?.triggers ?? []).filter((t) => t.kindOf === 'spot')
  const twaps = (account?.twaps ?? []).filter((t) => !t.perp)
  const own: AccountTab[] = [
    { id: 'holdings', label: 'Holdings', count: pnl?.markets.filter((x) => x.held).length, render: () => <HoldingsTable pnl={pnl} path={m.path} position={trading?.position ?? null} unit={m.quote.symbol} /> },
    { id: 'orders', label: 'Open orders', count: account?.spotOrders.length, render: () => <SpotOrdersTable account={account} /> },
    // Only on a node with trigger orders and TWAPs (null otherwise).
    ...(account?.triggers ? [{ id: 'triggers', label: 'TP / SL', count: stops.length, render: () => <TriggersTable account={account} kindOf="spot" /> }] : []),
    ...(twaps.length ? [{ id: 'twaps', label: 'TWAP', count: twaps.length, render: () => <TwapsTable account={account} perp={false} /> }] : []),
    { id: 'balances', label: 'Balances', render: () => <BalancesTable account={account} /> },
  ]
  const tabs = useAccountTabs(own, [
    { id: 'scripts', label: 'Scripts', public: true, render: () => <ScriptPanel /> },
    { id: 'info', label: 'Info', public: true, render: () => <MarketInfo base={m.base} quote={m.quote} pools={m.pools} /> },
  ])

  return (
    <Terminal
      verbs={['Buy', 'Sell']}
      focus={focus}
      tab={tab}
      setTab={setTab}
      tabs={tabs}
      header={
        <MarketHeader
          path={m.path}
          alertLabel={pairLabel}
          alertUnit={m.quote.symbol}
          selector={
            <MarketSelector
              label={pairLabel}
              sub={
                <span className="flex items-center gap-1">
                  {m.base.name}
                  {m.base.verified ? <BadgeCheck className="h-3 w-3" aria-label="Verified" /> : <span className="text-warn">· unverified</span>}
                </span>
              }
            >
              <PairBadge base={m.base} quote={m.quote} size="lg" />
            </MarketSelector>
          }
          price={fmtPrice(m.last, ref)}
          priceRaw={m.last}
          priceClass={tone(m.change24h)}
          priceSub={m.baseUsd && !usdQuote ? `≈ $${fmtPrice(m.baseUsd.price, Number(m.baseUsd.price))}` : m.lastSource === 'pool' ? 'Pool price' : m.lastSource === 'trade' ? 'Last trade' : 'No price yet'}
          stats={stats}
          right={
            m.base.address && !m.base.verified ? (
              <a href={explorerLink(network, 'address', m.base.address)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                Contract <ExternalLink className="h-3 w-3" />
              </a>
            ) : null
          }
        />
      }
      notices={
        <>
          <UnverifiedBanner assets={[m.base, m.quote]} />
          {m.status !== 'live' && (
            <Notice tone={m.status === 'node_unavailable' ? 'warn' : 'plain'}>
              {m.status === 'node_unavailable'
                ? 'The QRDX node is unreachable. Showing reference prices only.'
                : m.status === 'unlisted'
                  ? `${[m.base, m.quote].filter((a) => !a.listed).map((a) => a.symbol).join(' and ')} has no token on this network yet. Showing the index price only.`
                  : `No pool exists for ${pairLabel} yet, so it has no order book. A pool creates both.`}
            </Notice>
          )}
        </>
      }
      chart={
        <Chart
          basePath={api}
          market={pair}
          name={pairLabel}
          quoteSymbol={m.quote.symbol}
          unit={m.quote.symbol}
          trading={trading}
          alert={{ path: m.path, label: pairLabel, slot }}
          storageId={`${slot}:${m.path}`}
          onScripts={() => (setFocus(false), setTab('scripts'))}
          focus={focus}
          setFocus={setFocus}
        />
      }
      side={[
        {
          id: 'book',
          label: 'Order book',
          node: <OrderBookPanel book={book.data} error={book.error} baseSymbol={m.base.symbol} quoteSymbol={m.quote.symbol} onPick={pick} poolPrice={m.lastSource === 'pool' ? m.last : null} last={m.last} mine={mine} />,
        },
        {
          id: 'trades',
          label: 'Trades',
          node: (
            <TradesPanel
              data={trades.data}
              error={trades.error}
              baseSymbol={m.base.symbol}
              quoteSymbol={m.quote.symbol}
              note={trades.data?.available === false ? "This network's node does not publish individual trades. The chart and 24h change come from pool prices recorded every minute." : undefined}
            />
          ),
        },
      ]}
      ticket={
        <TradeGate>
          <TradingAccountBar />
          <SpotOrderForm market={m} book={book.data} account={account} />
        </TradeGate>
      }
    />
  )
}

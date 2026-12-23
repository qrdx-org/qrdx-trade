'use client'

import Link from 'next/link'
import { Nothing, PageHeader, Pill, WRAP } from '@/components/motion'
import { PairBadge } from '@/components/trade/TokenBadge'
import { compact, fixed, price as fmtPrice } from '@/lib/format'
import { useNodeStream } from '@/lib/hooks/useNodeStream'
import { useApi } from '@/lib/hooks/useApi'
import type { ApiAsset } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useNet } from '@/lib/wallet/WalletContext'

export interface PoolRow {
  poolId: string
  token0: ApiAsset
  token1: ApiAsset
  market: { base: ApiAsset; quote: ApiAsset; path: string }
  feeTier: number
  feeRate: string
  tickSpacing: number
  price: string
  marketPrice: string | null
  tick: number
  liquidity: string
  positions: number
  volume: [string, string]
  paused: boolean
}

export function PoolsList() {
  const { apiBase, network } = useNet()
  const { data, error, refresh } = useApi<{ pools: PoolRow[] }>(`${apiBase}/pools`, 10_000)
  useNodeStream(network.nodeUrl, ['spot_pools'], refresh, 2_000)
  return (
    <main>
      <PageHeader
        eyebrow={`Liquidity, ${network.name}`}
        title={[{ text: 'Provide' }, { text: 'liquidity', serif: true }]}
        text="Concentrated-liquidity pools on the QRDX chain. Liquidity earns 70% of a pool’s fee while the price is inside its range."
        actions={
          <>
            <Pill href="/launch" variant="outline">
              Launch a coin
            </Pill>
            <Pill href="/pools/new" arrow>
              New pool
            </Pill>
          </>
        }
      />
      <div className={cn(WRAP, 'mt-10')}>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="num w-full text-sm">
          <thead className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
            <tr className="text-right">
              <th className="px-4 py-3 text-left font-medium">Pool</th>
              <th className="px-4 py-3 font-medium">Fee</th>
              <th className="px-4 py-3 font-medium">Price</th>
              <th className="px-4 py-3 font-medium hidden sm:table-cell">Active liquidity</th>
              <th className="px-4 py-3 font-medium hidden md:table-cell" title="Cumulative amounts swapped into the pool, per token">Swapped in (all time)</th>
              <th className="px-4 py-3 font-medium hidden md:table-cell">Positions</th>
            </tr>
          </thead>
          <tbody>
            {error && !data && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-muted-foreground">Pools unavailable: the QRDX node did not answer.</td>
              </tr>
            )}
            {data?.pools.length === 0 && (
              <tr>
                <td colSpan={6} className="px-6 py-14 text-center">
                  <Nothing title={`No pools on ${network.name} yet`} className="py-2" action={<Pill href="/pools/new">Create a pool</Pill>}>
                    A pool prices two tokens against each other and fills swaps alongside the order book. Open the first one by choosing a pair, a fee tier and a starting price.
                  </Nothing>
                </td>
              </tr>
            )}
            {data?.pools.map((p) => {
              const baseIs0 = p.market.base.segment === p.token0.segment
              return (
                <tr key={p.poolId} className="border-t text-right transition-colors hover:bg-foreground/[0.04]">
                  <td className="px-4 py-3 text-left">
                    <Link href={`/pools/${p.poolId}`} className="flex items-center gap-2">
                      <PairBadge base={p.market.base} quote={p.market.quote} size="sm" />
                      <span className="font-medium">
                        {p.market.base.symbol}/{p.market.quote.symbol}
                      </span>
                      {p.paused && <span className="text-[10px] text-warn">paused</span>}
                      {(!p.token0.verified || !p.token1.verified) && <span className="text-[10px] text-warn">unverified</span>}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{fixed(String(Number(p.feeRate) * 100), 2)}%</td>
                  <td className="px-4 py-3">
                    {fmtPrice(p.marketPrice)} <span className="text-xs text-muted-foreground">{p.market.quote.symbol}</span>
                  </td>
                  <td className="px-4 py-3 hidden sm:table-cell">{compact(p.liquidity)}</td>
                  <td className={cn('px-4 py-3 hidden md:table-cell')}>
                    {compact(baseIs0 ? p.volume[0] : p.volume[1])} {p.market.base.symbol}
                    <span className="text-muted-foreground"> · {compact(baseIs0 ? p.volume[1] : p.volume[0])} {p.market.quote.symbol}</span>
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">{p.positions}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      </div>
    </main>
  )
}

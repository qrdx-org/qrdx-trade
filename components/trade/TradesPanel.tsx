'use client'

import { useMemo } from 'react'
import { Zap } from 'lucide-react'
import { Shimmer } from '@/components/motion'
import { explorerLink } from '@/lib/config'
import { clock, price as fmtPrice, size as fmtSize } from '@/lib/format'
import type { TradesResponse } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useNet } from '@/lib/wallet/WalletContext'

/** Recent executions, newest first. The wash behind a row is its size against the largest on show. */
export function TradesPanel({ data, error, baseSymbol, quoteSymbol, note }: { data: TradesResponse | null; error: Error | null; baseSymbol: string; quoteSymbol: string; note?: string }) {
  const trades = data?.trades
  const ref = Number(trades?.[0]?.price ?? 1)
  const { network } = useNet()
  const most = useMemo(() => Math.max(...(trades ?? []).map((t) => Number(t.size)), 1e-18), [trades])
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="grid h-9 shrink-0 grid-cols-3 items-center px-3 text-right text-[11px] text-muted-foreground">
        <span className="text-left">Price ({quoteSymbol})</span>
        <span>Size ({baseSymbol})</span>
        <span>Time</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {error && !data ? (
          <p className="px-4 py-10 text-center text-xs text-muted-foreground">The QRDX node did not answer. Trying again.</p>
        ) : !trades ? (
          <div className="space-y-[5px] px-3 py-1">
            {Array.from({ length: 18 }, (_, i) => (
              <Shimmer key={i} className="h-[15px]" style={{ opacity: 1 - i * 0.045 }} />
            ))}
          </div>
        ) : trades.length === 0 ? (
          <p className="px-6 py-10 text-center text-xs leading-relaxed text-muted-foreground">{note && data!.available === false ? 'No trade feed on this network.' : 'No trades yet.'}</p>
        ) : (
          trades.map((t) => {
            const time = clock(t.time)
            return (
              // Keyed by the trade: a new one drops in at the top and pushes the rest down.
              <div key={t.id} className="print-in num relative grid h-[20px] grid-cols-3 items-center px-3 text-right text-xs transition-colors hover:bg-foreground/[0.05]">
                <span aria-hidden className={cn('absolute inset-y-px right-0 rounded-l-[2px]', t.side === 'buy' ? 'bg-bid/[0.1]' : 'bg-ask/[0.1]')} style={{ width: `${(Number(t.size) / most) * 100}%` }} />
                <span className={cn('relative flex items-center gap-1 font-medium', t.side === 'buy' ? 'text-bid' : 'text-ask')}>
                  {fmtPrice(t.price, ref)}
                  {t.liquidation && <Zap className="h-3 w-3 fill-current" aria-label="Liquidation" />}
                </span>
                <span className="relative">{fmtSize(t.size)}</span>
                {t.txHash ? (
                  <a href={explorerLink(network, 'tx', t.txHash)} target="_blank" rel="noopener noreferrer" className="relative text-muted-foreground decoration-dotted underline-offset-4 hover:text-foreground hover:underline" title="Open in the explorer">
                    {time}
                  </a>
                ) : (
                  <span className="relative text-muted-foreground">{time}</span>
                )}
              </div>
            )
          })
        )}
      </div>
      {note && <p className="shrink-0 border-t px-3 py-2 text-[11px] leading-snug text-muted-foreground">{note}</p>}
    </div>
  )
}

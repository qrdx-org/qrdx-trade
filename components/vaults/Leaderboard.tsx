'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Nothing, PageHeader, Pill, Segment } from '@/components/motion'
import { compact } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { useFeatures } from '@/lib/hooks/useFeatures'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

const WINDOWS = [
  { id: 'day', label: '24H', span: '24 hours' },
  { id: 'week', label: '7D', span: '7 days' },
  { id: 'month', label: '30D', span: '30 days' },
  { id: 'all', label: 'All time', span: '' },
] as const

const METRICS = [
  { id: 'pnl', label: 'Profit' },
  { id: 'volume', label: 'Volume' },
] as const

/** Perps accounts ranked by realized PnL net of fees, or by volume (history_getLeaderboard). */
export function Leaderboard() {
  const { apiBase, network } = useNet()
  const w = useWallet()
  const { history, known } = useFeatures()
  const [window, setWindow] = useState<(typeof WINDOWS)[number]['id']>('week')
  const [metric, setMetric] = useState<'pnl' | 'volume'>('pnl')
  const board = useApi<{ rows: { account: string; pnl: number; volume: number; trades: number }[] }>(
    history ? `${apiBase}/leaderboard?window=${window}&metric=${metric}&limit=100` : null,
    30_000
  )
  const rows = board.data?.rows ?? []
  return (
    <main>
      <PageHeader
        eyebrow={`Perpetuals, ${network.name}`}
        title={[{ text: 'Who trades it' }, { text: 'best', serif: true }]}
        text="Perps traders by realized profit net of fees, or by volume, from the node’s trading history. Open positions do not count until they close."
        actions={
          <>
            <Segment label="Window" value={window} onChange={(v) => setWindow(v as typeof window)} options={WINDOWS.map((x) => ({ value: x.id, label: x.label }))} />
            <Segment label="Rank by" value={metric} onChange={(v) => setMetric(v as typeof metric)} options={METRICS.map((x) => ({ value: x.id, label: x.label }))} />
          </>
        }
      />
      <div className="mx-auto w-full max-w-[1200px] px-4 pt-10 sm:px-8">
      {known && !history ? (
        <Empty title="No trading history on this network" text={`The ${network.name} node does not keep a trading history, so there is nothing to rank.`} />
      ) : !board.data ? (
        board.error ? (
          <Empty title="Leaderboard unavailable" text={board.error.message} />
        ) : (
          <div className="space-y-2" aria-busy>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-11 sheen rounded-lg" />
            ))}
          </div>
        )
      ) : !rows.length ? (
        <Empty
          title={`No perps trades ${window === 'all' ? 'yet' : `in the last ${WINDOWS.find((x) => x.id === window)!.span}`}`}
          text="Ranks appear with the first closed trade. Every fill on a perpetual counts, whoever makes it."
          action={{ href: '/perps', label: 'Trade perpetuals' }}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="num w-full text-sm">
            <thead className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">
              <tr className="text-right">
                <th className="w-12 px-4 py-3 text-left font-medium">#</th>
                <th className="px-4 py-3 text-left font-medium">Trader</th>
                <th className="px-4 py-3 font-medium">Profit</th>
                <th className="px-4 py-3 font-medium">Volume</th>
                <th className="px-4 py-3 font-medium">Trades</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const me = !!w.trader && r.account.toLowerCase() === w.trader.toLowerCase()
                return (
                  <tr key={r.account} className={cn('border-t text-right', me && 'bg-foreground/[0.05]')}>
                    <td className="px-4 py-3 text-left text-muted-foreground">{i + 1}</td>
                    <td className="px-4 py-3 text-left font-mono text-xs">
                      <Link href={`/portfolio?address=${r.account}`} className="hover:underline">
                        {r.account.slice(0, 10)}…{r.account.slice(-6)}
                      </Link>
                      {me && <span className="ml-2 rounded-full border px-1.5 font-sans text-[10px]">you</span>}
                    </td>
                    <td className={cn('px-4 py-3', r.pnl > 0 ? 'text-bid' : r.pnl < 0 ? 'text-ask' : '')}>{`${r.pnl > 0 ? '+' : ''}${compact(r.pnl)}`}</td>
                    <td className="px-4 py-3">{compact(r.volume)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{r.trades}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </main>
  )
}

function Empty({ title, text, action }: { title: string; text: string; action?: { href: string; label: string } }) {
  return (
    <div className="rounded-xl border bg-card">
      <Nothing title={title} action={action && <Pill href={action.href}>{action.label}</Pill>}>
        {text}
      </Nothing>
    </div>
  )
}

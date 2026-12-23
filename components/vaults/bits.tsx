'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { Ring, SplitBar, useNow } from '@/components/earn/bits'
import { spotlight } from '@/components/motion'
import { Fact, toneOf, useWidth } from '@/components/portfolio/bits'
import { along, span, vaultExit, vaultReturn } from '@/lib/earn'
import { compact, fixed, percent, timeAgo } from '@/lib/format'
import { useApi } from '@/lib/hooks/useApi'
import { pnlCurve } from '@/lib/portfolio'
import type { ApiAsset, PnlResponse } from '@/lib/types'
import { useNet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

/** A vault of GET /vaults; `holding` with ?holder=. */
export interface VaultRow {
  vault: string
  leader: string
  name: string
  profitShare: string
  created: number
  marketMakerFor: string | null
  nav: string
  totalShares: string
  shareValue: string | null
  leaderShares: string
  holders: number
  withdrawable: string
  lockupSeconds: number
  positions: Record<string, { size: string; entry_price: string }>
  holding: { shares: string; cost: string; value: string; unlock: string } | null
}
/** What vaults are in. Null: the network has no perps collateral, so nothing can go in. Absent: not known. */
export interface Collateral {
  collateral?: ApiAsset | null
}

export const shortAddr = (a: string) => `${a.slice(0, 8)}…${a.slice(-4)}`
export const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
export const vaultName = (v: Pick<VaultRow, 'vault' | 'name' | 'marketMakerFor'>) => (v.marketMakerFor ? `${v.marketMakerFor.split('-')[0]} market vault` : v.name || shortAddr(v.vault))
export const cutOf = (v: Pick<VaultRow, 'profitShare'>) => `${+(Number(v.profitShare) * 100).toFixed(1)}%`
export const returnText = (r: number | null) => (r === null ? '—' : percent(String(r * 100)))
export const holds = (v: VaultRow) => !!v.holding && Number(v.holding.shares) > 0

/** Whose shares a vault's are, in parts of one. */
export function owners(v: VaultRow, trader: string | null): { leader: number; you: number; others: number; leads: boolean } {
  const total = Number(v.totalShares)
  const leads = same(v.leader, trader)
  if (!(total > 0)) return { leader: 0, you: 0, others: 0, leads }
  const leader = Number(v.leaderShares) / total
  const you = !leads && v.holding ? Number(v.holding.shares) / total : 0
  return { leader, you, others: Math.max(0, 1 - leader - you), leads }
}
/** A part of the shares, to a tenth of a percent, and never "0%" of something. */
export const partText = (x: number) => (x > 0 && x < 0.001 ? '<0.1%' : `${+(x * 100).toFixed(1)}%`)

/**
 * What a vault's trades have made, from its first to now: a step after each, dotted from the last to
 * today's prices. A vault that has not traded is a level line, and says so.
 */
export function VaultLine({ vault, className }: { vault: string; className?: string }) {
  const { apiBase } = useNet()
  const pnl = useApi<PnlResponse>(`${apiBase}/accounts/${vault}/pnl`, 60_000)
  const [box, w] = useWidth<HTMLDivElement>()
  const curve = useMemo(() => (pnl.data ? pnlCurve(pnl.data, 'all') : null), [pnl.data])
  const traded = !!curve && (curve.points.length > 1 || curve.end !== 0)
  const H = 84
  const g = useMemo(() => {
    if (!curve || !traded || !w) return null
    const vs = [...curve.points.map((p) => p.v), curve.end, 0]
    const [lo, hi] = [Math.min(...vs), Math.max(...vs)]
    const x = (t: number) => ((t - curve.from) / Math.max(1, curve.to - curve.from)) * (w - 6)
    const y = (v: number) => 6 + (1 - (v - lo) / (hi - lo || 1)) * (H - 12)
    let line = `M0,${y(curve.points[0].v).toFixed(1)}`
    for (const p of curve.points.slice(1)) line += `H${x(p.t).toFixed(1)}V${y(p.v).toFixed(1)}`
    const last = curve.points[curve.points.length - 1]
    return { line, zero: y(0), tail: [x(last.t), y(last.v), w - 6, y(curve.end)] }
  }, [curve, traded, w])
  const good = !!curve && curve.end >= 0
  return (
    <div ref={box} className={cn('relative', className)} style={{ height: H }} role="img" aria-label={!curve ? 'Reading its trades' : traded ? `Its trades have made ${curve.end.toFixed(2)} dollars since the first` : 'No trades yet'}>
      {g ? (
        <svg width={w} height={H} aria-hidden className="block overflow-visible">
          <line x1={0} x2={w} y1={g.zero} y2={g.zero} strokeDasharray="2 5" className="stroke-foreground/25" />
          <path d={g.line} fill="none" strokeWidth={2} strokeLinejoin="round" className={good ? 'stroke-bid' : 'stroke-ask'} />
          <line x1={g.tail[0]} y1={g.tail[1]} x2={g.tail[2]} y2={g.tail[3]} strokeWidth={2} strokeDasharray="1 5" strokeLinecap="round" className={good ? 'stroke-bid' : 'stroke-ask'} />
          <circle cx={g.tail[2]} cy={g.tail[3]} r={4} strokeWidth={2} className={cn('stroke-card', good ? 'fill-bid' : 'fill-ask')} />
        </svg>
      ) : (
        <>
          <span className="absolute inset-x-0 top-1/2 h-px bg-foreground/15" />
          {curve && <span className="absolute left-0 top-1/2 -translate-y-1/2 bg-card pr-3 text-xs text-muted-foreground">No trades yet</span>}
        </>
      )}
    </div>
  )
}

/** Whose money it is: the leader's, yours and everyone else's. */
export function OwnersBar({ v, trader, className }: { v: VaultRow; trader: string | null; className?: string }) {
  const o = owners(v, trader)
  const parts = [
    { key: 'leader', label: o.leads ? 'You, leading' : 'Leader', value: o.leader, text: partText(o.leader), look: 'full' as const },
    ...(o.you > 0 ? [{ key: 'you', label: 'You', value: o.you, text: partText(o.you), look: 'line' as const }] : []),
    { key: 'others', label: v.marketMakerFor ? 'Depositors' : 'Others', value: o.others, text: partText(o.others), look: 'light' as const },
  ]
  return <SplitBar className={className} label="Who owns the shares" parts={parts.filter((p) => p.value > 0 || p.key !== 'leader' || !v.marketMakerFor)} />
}

/** A vault in a list: how it has done, what is in it, and whose it is. */
export function VaultCard({ v, trader, unit }: { v: VaultRow; trader: string | null; unit: string }) {
  const r = vaultReturn(v.shareValue)
  const open = Object.entries(v.positions).filter(([, p]) => Number(p.size) !== 0)
  return (
    <article onPointerMove={spotlight} className="spot group relative rounded-2xl border bg-card p-5 transition-colors duration-300 hover:border-foreground/25 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1 text-[17px] font-medium tracking-tight">
            <Link href={`/vaults/${v.vault}`} className="truncate after:absolute after:inset-0 after:rounded-2xl">
              {vaultName(v)}
            </Link>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </h3>
          <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
            {v.marketMakerFor ? 'Run by the protocol' : same(v.leader, trader) ? 'You lead it' : <>Led by <span className="font-mono text-xs">{shortAddr(v.leader)}</span></>}, started {timeAgo(v.created)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={cn('num text-xl font-medium tracking-[-0.02em]', r === null ? 'text-muted-foreground' : toneOf(+r.toFixed(6)))}>{returnText(r)}</p>
          <p className="text-[13px] text-muted-foreground">since it started</p>
        </div>
      </div>
      <VaultLine vault={v.vault} className="mt-5" />
      <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-foreground/[0.07] pt-5 sm:grid-cols-4">
        <Fact k="In it">
          {compact(v.nav)} {unit}
        </Fact>
        <Fact k={v.marketMakerFor ? 'Kept from you' : 'Leader’s cut'}>{cutOf(v)}</Fact>
        <Fact k="People">{v.holders}</Fact>
        <Fact k="Open now" title={open.map(([m, p]) => `${m} ${p.size}`).join(', ')}>
          {!open.length ? 'nothing' : open.length > 1 ? `${open.length} positions` : `${open[0][0].split('-')[0]} ${Number(open[0][1].size) > 0 ? 'long' : 'short'}`}
        </Fact>
      </dl>
      <OwnersBar v={v} trader={trader} className="mt-6" />
    </article>
  )
}

/** Your part of a vault: what it is worth, what it made, and when it can leave. */
export function HoldingCard({ v, trader, unit }: { v: VaultRow; trader: string | null; unit: string }) {
  const h = v.holding!
  const leads = same(v.leader, trader)
  const e = vaultExit(Number(h.value), Number(h.cost), Number(v.profitShare), leads)
  return (
    <article onPointerMove={spotlight} className="spot group relative rounded-2xl border bg-card p-5 transition-colors duration-300 hover:border-foreground/25 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1 text-[17px] font-medium tracking-tight">
            <Link href={`/vaults/${v.vault}`} className="truncate after:absolute after:inset-0 after:rounded-2xl">
              {vaultName(v)}
            </Link>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </h3>
          <p className="mt-0.5 text-[13px] text-muted-foreground">{leads ? 'You lead it' : v.marketMakerFor ? 'Run by the protocol' : `Leader keeps ${cutOf(v)} of gains`}</p>
        </div>
        <Lock v={v} leads={leads} />
      </div>
      <p className="num mt-6 text-[28px] font-medium leading-none tracking-[-0.03em]">
        {fixed(h.value, 2)} <span className="text-base text-muted-foreground">{unit}</span>
      </p>
      <p className="num mt-2 text-[13px] text-muted-foreground">
        <span className={toneOf(+e.gain.toFixed(6))}>
          {e.gain > 0 ? '+' : ''}
          {fixed(String(e.gain.toFixed(8)), 2)}
        </span>{' '}
        on {fixed(h.cost, 2)} put in{e.cut > 0 && `, ${fixed(e.cut.toFixed(8), 2)} of it ${v.marketMakerFor ? 'kept' : 'the leader’s'}`}
      </p>
    </article>
  )
}

/** When a holding's lock is over, as a ring that fills. */
export function Lock({ v, leads, size = 52 }: { v: VaultRow; leads: boolean; size?: number }) {
  const now = useNow(1000)
  const until = Number(v.holding?.unlock ?? 0) * 1000
  if (now === null || leads || until <= now)
    return (
      <Ring at={1} size={size} label="Can be withdrawn now">
        <span className="text-[11px] font-medium">Free</span>
      </Ring>
    )
  const [n, unit] = span(until - now).split(' ')
  return (
    <Ring at={along(until - v.lockupSeconds * 1000, until, now)} size={size} label={`Locked for another ${n} ${unit}`}>
      <span className="num block text-center text-[13px] font-medium leading-none">
        {n}
        <span className="block text-[9px] font-normal text-muted-foreground">{unit === 'minutes' ? 'min' : unit === 'seconds' ? 'sec' : unit}</span>
      </span>
    </Ring>
  )
}

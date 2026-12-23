'use client'

import { useMemo, useState, type PointerEvent } from 'react'
import { useWidth } from '@/components/portfolio/bits'
import { shortAddress } from '@/lib/assets'
import { swarm, symlog, type LeaderRow } from '@/lib/leaders'
import { cn } from '@/lib/utils'

const PAD = 22
/** How far from the middle a crowd may reach, up or down. */
const REACH = 130

/**
 * Every trader on the board as a dot, standing at what they made (losses to the left of the line,
 * gains to the right) or at how much they traded. Each step along the axis is ten times the last, so
 * pennies and fortunes fit on it together. Point at a dot to see whose it is, press it to open its row.
 */
export function Field({ rows, metric, money, mine, picked, onPick }: { rows: LeaderRow[]; metric: 'pnl' | 'volume'; money: (v: number, signed?: boolean) => string; mine: string | null; picked: string | null; onPick: (account: string) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [over, setOver] = useState<number | null>(null)
  const g = useMemo(() => {
    const list = rows.map((r, i) => ({ r, i, v: metric === 'pnl' ? r.pnl : r.volume })).filter((p): p is { r: LeaderRow; i: number; v: number } => p.v !== null)
    const top = Math.max(10, ...list.map((p) => Math.abs(p.v)))
    const [lo, hi] = [Math.min(0, ...list.map((p) => symlog(p.v, top))), Math.max(0, ...list.map((p) => symlog(p.v, top)))]
    const at = (v: number) => (symlog(v, top) - lo) / (hi - lo || 1)
    const plot = Math.max(1, w - 2 * PAD)
    // As large as the dots can be with the tallest crowd still inside the field.
    let size = w < 500 ? 12 : 16
    let ys = swarm(list.map((p) => at(p.v)), plot, size + 1)
    while (size > 4 && Math.max(0, ...ys.map(Math.abs)) > REACH) ys = swarm(list.map((p) => at(p.v)), plot, --size + 1)
    const reach = Math.min(REACH, Math.max(28, ...ys.map(Math.abs)))
    // Nothing, then every tenfold there is room to name.
    const tens = Array.from({ length: Math.ceil(Math.log10(top)) }, (_, k) => 10 ** (k + 1)).filter((t) => t <= top)
    const wanted = [0, ...[...tens].reverse().flatMap((t) => (metric === 'pnl' ? [t, -t] : [t]))]
    const ticks: { v: number; x: number }[] = []
    for (const v of wanted) {
      const x = PAD + at(v) * plot
      if (x >= PAD - 1 && x <= w - PAD + 1 && ticks.every((t) => Math.abs(t.x - x) > 62)) ticks.push({ v, x })
    }
    return { dots: list.map((p, k) => ({ ...p, x: PAD + at(p.v) * plot, y: Math.max(-reach, Math.min(reach, ys[k])) })), size, reach, ticks }
  }, [rows, metric, w])

  const h = g.reach * 2 + g.size + 20
  const mid = h / 2
  const find = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const [px, py] = [e.clientX - box.left, e.clientY - box.top - mid]
    let best = -1
    let d = 26 ** 2
    g.dots.forEach((p, k) => {
      const q = (p.x - px) ** 2 + (p.y - py) ** 2
      if (q < d) [best, d] = [k, q]
    })
    return best < 0 ? null : best
  }
  const cur = over === null ? null : g.dots[over]
  const up = g.dots.filter((p) => p.v > 0).length
  return (
    <div ref={ref} className="relative select-none" style={{ height: h + 30 }}>
      {w > 0 && (
        <svg
          width={w}
          height={h + 30}
          role="img"
          aria-label={metric === 'pnl' ? `${g.dots.length} traders by result: ${up} are up, ${g.dots.filter((p) => p.v < 0).length} are down. The list below names them.` : `${g.dots.length} traders by volume. The list below names them.`}
          className={cn('block touch-pan-y overflow-visible', cur && 'cursor-pointer')}
          onPointerMove={(e) => setOver(find(e))}
          onPointerLeave={() => setOver(null)}
          onClick={() => cur && onPick(cur.r.account)}
        >
          {g.ticks.map((t) => (
            <g key={t.v}>
              <line x1={t.x} x2={t.x} y1={6} y2={h} className={t.v === 0 ? 'stroke-foreground/45' : 'stroke-foreground/[0.07]'} />
              <text x={t.x} y={h + 20} textAnchor="middle" className="num fill-muted-foreground text-[11px]">
                {t.v === 0 ? (metric === 'pnl' ? 'Even' : '0') : money(t.v, metric === 'pnl').replace(/\.00(?=[A-Z]?$)/, '')}
              </text>
            </g>
          ))}
          {g.dots.map((p, k) => {
            const me = p.r.account === mine
            const on = over === k || picked === p.r.account
            return (
              <circle
                key={p.r.account}
                cx={p.x}
                cy={mid + p.y}
                r={(g.size / 2) * (on ? 1.4 : 1)}
                strokeWidth={me ? 3 : 1.5}
                className={cn('transition-[r,opacity] duration-300 ease-out-expo', me ? 'stroke-foreground' : 'stroke-background', metric === 'volume' ? 'fill-foreground' : p.v > 0 ? 'fill-bid' : p.v < 0 ? 'fill-ask' : 'fill-muted-foreground', over !== null && !on && 'opacity-45')}
              />
            )
          })}
        </svg>
      )}
      {cur && (
        <div className="menu pointer-events-none absolute z-10 w-max rounded-lg px-3 py-2 text-xs" style={{ left: Math.min(w - 170, Math.max(0, cur.x - 85)), top: Math.max(-46, mid + cur.y - 66) }}>
          <p className="num text-sm font-medium">{money(cur.v, metric === 'pnl')}</p>
          <p className="text-muted-foreground">
            {cur.i + 1}. {cur.r.account === mine ? 'You' : <span className="font-mono">{shortAddress(cur.r.account, 5)}</span>}
          </p>
        </div>
      )}
    </div>
  )
}

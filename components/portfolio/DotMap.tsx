'use client'

import { useMemo, type CSSProperties } from 'react'
import { Mark, MARKS, useWidth } from '@/components/portfolio/bits'
import { dollars, dotShares, share } from '@/lib/portfolio'
import type { Part } from '@/components/portfolio/usePortfolio'
import { cn } from '@/lib/utils'

const DOTS = 400

/** The parts as the map draws them: the largest on their own, the rest together. */
export function grouped(parts: Part[]): Part[] {
  if (parts.length <= MARKS) return parts
  const rest = parts.slice(MARKS - 1)
  return [...parts.slice(0, MARKS - 1), { key: '#rest', label: `${rest.length} others`, usd: rest.reduce((s, p) => s + p.usd, 0) }]
}

/**
 * Everything the account owns as 400 dots, each a quarter of a percent, set down column by column:
 * the largest part first. `active` lifts one part out of the rest; pointing at a dot asks for its part.
 */
export function DotMap({ parts, total, active, onActive, label = 'What the account is worth, by part' }: { parts: Part[]; total: number; active: string | null; onActive: (key: string | null) => void; label?: string }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const rows = w > 0 && w < 480 ? 20 : 10
  const cols = DOTS / rows
  const owner = useMemo(() => {
    const counts = dotShares(parts.map((p) => p.usd), DOTS)
    return counts.flatMap((n, i) => Array<number>(n).fill(i))
  }, [parts])
  const hit = (e: React.PointerEvent) => {
    const i = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part
    onActive(i === undefined ? null : parts[Number(i)].key)
  }
  return (
    <div
      ref={ref}
      role="img"
      aria-label={`${label}: ${parts.map((p) => `${p.label} ${share(p.usd, total)}`).join(', ')}`}
      className="dot-in grid grid-flow-col"
      style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      onPointerMove={hit}
      onPointerDown={hit}
      onPointerLeave={() => onActive(null)}
    >
      {owner.map((i, n) => (
        <span key={n} data-part={i} style={{ '--c': Math.floor(n / rows) } as CSSProperties}>
          <Mark i={i} className={cn('aspect-square w-full transition-[opacity,scale] duration-300 ease-out-expo', active && (parts[i].key === active ? 'scale-110' : 'opacity-15'))} />
        </span>
      ))}
    </div>
  )
}

/** The dots' key, largest first: point at a row (or tab to it) to find it on the map. */
export function PartList({ parts, total, active, onActive, onOpen }: { parts: Part[]; total: number; active: string | null; onActive: (key: string | null) => void; onOpen: (p: Part) => void }) {
  return (
    <ul className="-mx-3">
      {parts.map((p, i) => (
        <li key={p.key}>
          <button
            type="button"
            onPointerEnter={() => onActive(p.key)}
            onPointerLeave={() => onActive(null)}
            onFocus={() => onActive(p.key)}
            onBlur={() => onActive(null)}
            onClick={() => onOpen(p)}
            className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-[background-color,opacity] duration-300', active === p.key && 'bg-foreground/[0.05]', active && active !== p.key && 'opacity-45')}
          >
            <Mark i={i} className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium tracking-tight">{p.label}</span>
              {p.note && <span className="block truncate text-xs text-muted-foreground">{p.note}</span>}
            </span>
            <span className="text-right">
              <span className="num money block text-[15px] font-medium">{dollars(p.usd)}</span>
              <span className="num block text-xs text-muted-foreground">{share(p.usd, total)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

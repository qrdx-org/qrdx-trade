'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { plotCss } from '@/lib/chart/theme'
import type { Stat } from '@/lib/script/run'
import { cn } from '@/lib/utils'

/** The figures a script gives with stat(), under the chart's legend. Folds away, and starts folded where the chart is narrow. */
export function StatTable({ name, stats, top, height }: { name: string; stats: Stat[]; top: number; height: number }) {
  const [open, setOpen] = useState<boolean | null>(null)
  return (
    <section
      aria-label={`Figures from ${name}`}
      className={cn('absolute left-2.5 z-[6] max-w-[min(15rem,55%)] overflow-hidden rounded-lg border bg-card/85 text-[11px] backdrop-blur-sm', open === null && '@max-xl:[&_dl]:hidden @max-xl:[&_svg]:-rotate-90')}
      style={{ top }}
    >
      <button
        type="button"
        aria-expanded={open ?? undefined}
        onClick={(e) => setOpen(open === null ? getComputedStyle(e.currentTarget.nextElementSibling ?? e.currentTarget).display === 'none' : !open)}
        className="flex w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left text-muted-foreground transition-colors hover:text-foreground"
      >
        <span className="truncate">{name}</span>
        <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform duration-300', open === false && '-rotate-90')} />
      </button>
      {open !== false && (
        <dl className="no-bar grid grid-cols-[auto_auto] gap-x-4 gap-y-1 overflow-y-auto border-t px-2.5 py-2" style={{ maxHeight: Math.max(80, height - top - 60) }}>
          {stats.map((s) => (
            <div key={s.name} className="contents">
              <dt className="truncate text-muted-foreground">{s.name}</dt>
              <dd className="num truncate text-right font-medium" style={{ color: plotCss(s.color) }}>
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

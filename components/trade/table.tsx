'use client'

import type { ReactNode } from 'react'
import { Shimmer } from '@/components/motion'
import { cn } from '@/lib/utils'

/** The account panel's tables: one set of rules, spacing and type for all of them. */
export function Table({ head, children, minWidth = 640 }: { head: { label: ReactNode; left?: boolean; title?: string; className?: string }[]; children: ReactNode; minWidth?: number }) {
  return (
    <table className="num w-full text-xs" style={{ minWidth }}>
      <thead className="sticky top-0 z-[2] bg-card shadow-[0_1px_hsl(var(--border))]">
        <tr>
          {head.map((h, i) => (
            <th key={i} title={h.title} scope="col" className={cn('h-8 whitespace-nowrap px-4 text-[11px] font-normal text-muted-foreground', h.left ? 'text-left' : 'text-right', h.className)}>
              {h.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&>tr]:border-b [&>tr]:border-foreground/[0.06] [&>tr]:transition-colors [&>tr:hover]:bg-foreground/[0.03]">{children}</tbody>
    </table>
  )
}

export function Cell({ children, left, className, title, colSpan }: { children?: ReactNode; left?: boolean; className?: string; title?: string; colSpan?: number }) {
  return (
    <td title={title} colSpan={colSpan} className={cn('h-11 whitespace-nowrap px-4', left ? 'text-left' : 'text-right', className)}>
      {children}
    </td>
  )
}

/** Nothing here, and what would put something here. */
export function Blank({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rise-in flex h-full min-h-44 flex-col items-center justify-center px-6 py-8 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-4" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <Shimmer key={i} className="h-5 w-full" style={{ opacity: 1 - i * 0.25 }} />
      ))}
    </div>
  )
}

/** The small outlined button of a row. */
export const rowButton = 'press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium hover:border-foreground/40 disabled:pointer-events-none disabled:opacity-40'

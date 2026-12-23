'use client'

import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Eyebrow, Index, RiseText, RollingNumber, spotlight, WRAP } from './text'

const delay = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties

/** A surface that holds one thing: a table, a form, a figure. */
export const CARD = 'overflow-hidden rounded-xl border bg-card'

export type Title = { text: string; serif?: boolean }[]

/**
 * The top of a content page, as qrdx.org's: a mono line over a large headline with one word in the
 * serif, a sentence on what the page is for, and what you can do from it. `children` (its figures, its
 * chart) sit under the headline in the same band.
 */
export function PageHeader({
  eyebrow,
  title,
  text,
  actions,
  children,
  className,
  back,
  badge,
}: {
  eyebrow?: ReactNode
  title: Title
  text?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  /** Up one level: on the page of one thing (a pool, a vault), whose heading is its name and so set smaller. */
  back?: { href: string; label: string }
  badge?: ReactNode
}) {
  return (
    <header className={cn('hero-glow border-b', className)}>
      <div className={cn(WRAP, 'pb-10 pt-10 sm:pb-12 sm:pt-16')}>
        {back && (
          <Link href={back.href} className="rise-in group mb-6 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-500 ease-out-expo group-hover:-translate-x-0.5" /> {back.label}
          </Link>
        )}
        {eyebrow && (
          <Eyebrow className="rise-in mb-5 flex items-center gap-3">
            <span className="h-px w-6 shrink-0 bg-signal" />
            {eyebrow}
          </Eyebrow>
        )}
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              {badge && <span className="rise-in shrink-0">{badge}</span>}
              <h1 className={cn(back ? 'text-[2rem] sm:text-[2.6rem]' : 'text-[2.4rem] sm:text-[3.4rem]', 'text-balance font-medium leading-[1.04] tracking-[-0.045em]')}>
                <RiseText parts={title} />
              </h1>
            </div>
            {text && (
              <div className="rise-in mt-4 max-w-xl text-pretty text-[15px] leading-relaxed text-muted-foreground" style={delay(220)}>
                {text}
              </div>
            )}
          </div>
          {actions && (
            <div className="rise-in flex flex-wrap items-center gap-2.5" style={delay(300)}>
              {actions}
            </div>
          )}
        </div>
        {children && (
          <div className="rise-in mt-9" style={delay(360)}>
            {children}
          </div>
        )}
      </div>
    </header>
  )
}

export interface StatItem {
  label: ReactNode
  /** A string rolls to its new value; anything else is shown as it is. */
  value: ReactNode
  sub?: ReactNode
  title?: string
  tone?: string
}

/** Figures in a ruled grid. */
export function Stats({ items, className }: { items: StatItem[]; className?: string }) {
  const cols = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'md:grid-cols-4', 5: 'md:grid-cols-5', 6: 'md:grid-cols-3 lg:grid-cols-6' }[items.length] ?? 'md:grid-cols-4'
  return (
    <dl className={cn('grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border', cols, className)}>
      {items.map((s, i) => (
        <div key={i} title={s.title} onPointerMove={spotlight} className={cn('spot bg-card px-4 py-4 sm:px-5', items.length % 2 === 1 && i === items.length - 1 && 'col-span-2 md:col-span-1')}>
          <dt className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground">{s.label}</dt>
          <dd className={cn('num mt-2 text-xl font-medium tracking-[-0.02em] sm:text-2xl', s.tone)}>{typeof s.value === 'string' ? <RollingNumber value={s.value} className="tracking-[-0.02em]" /> : s.value}</dd>
          {s.sub && <dd className="mt-1 text-xs leading-snug text-muted-foreground">{s.sub}</dd>}
        </div>
      ))}
    </dl>
  )
}

/** A part of a page under a ruled mono label. */
export function Block({ label, right, children, className, id }: { label: ReactNode; right?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn('mt-12', className)}>
      <Index label={label} right={right} />
      {children}
    </section>
  )
}

/** The page's own way on: a pill whose arrow leans forward. */
export function Pill({ href, onClick, children, variant = 'primary', arrow = false, icon, disabled, className }: { href?: string; onClick?: () => void; children: ReactNode; variant?: 'primary' | 'outline'; arrow?: boolean; icon?: ReactNode; disabled?: boolean; className?: string }) {
  const cls = cn(
    'press group inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-sm font-medium disabled:pointer-events-none disabled:opacity-40 [&_svg]:h-4 [&_svg]:w-4',
    variant === 'primary' ? 'bg-primary text-primary-foreground hover:shadow-[0_0_0_4px_hsl(var(--signal)/0.16)]' : 'border border-foreground/15 hover:border-foreground/40',
    className
  )
  const body = (
    <>
      {icon}
      {children}
      {arrow && <ArrowRight className="transition-transform duration-500 ease-out-expo group-hover:translate-x-0.5" />}
    </>
  )
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} disabled={disabled} className={cls}>
      {body}
    </button>
  )
}

/** Nothing here yet: what would be, and how to start it. */
export function Nothing({ title, children, action, className }: { title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('rise-in flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <p className="text-[15px] font-medium tracking-tight">{title}</p>
      {children && <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** A point under a rule that draws across when pointed at. */
export function Feature({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="group relative border-t border-foreground/15 pb-2 pt-4">
      <span className="absolute -top-px left-0 h-px w-0 bg-signal transition-[width] duration-700 ease-out-expo group-hover:w-full" />
      <h3 className="text-[15px] font-medium tracking-tight">{title}</h3>
      <div className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{children}</div>
    </div>
  )
}

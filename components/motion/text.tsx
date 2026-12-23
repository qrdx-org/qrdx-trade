'use client'

import type { CSSProperties, PointerEvent, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The measure of every content page: the same column as qrdx.org. */
export const WRAP = 'mx-auto w-full max-w-[1200px] px-4 sm:px-8'

/** A small mono label over a title or a figure. */
export function Eyebrow({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <p className={cn('font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground', className)} style={style}>
      {children}
    </p>
  )
}

/**
 * A headline that arrives word by word, each lifting out of a blur (`.rise-word` in globals.css).
 * Parts marked `serif` are set in the italic serif: one or two words of a headline, never all of it.
 */
export function RiseText({ parts, className }: { parts: { text: string; serif?: boolean }[]; className?: string }) {
  let i = 0
  return (
    <span className={className}>
      {parts.map((p, pi) => (
        <span key={pi}>
          {p.text
            .split(' ')
            .filter(Boolean)
            .map((w, wi, all) => (
              <span key={wi}>
                <span className={cn('rise-word', p.serif && 'serif pr-[0.06em]')} style={{ '--i': i++ } as CSSProperties}>
                  {w}
                </span>
                {wi < all.length - 1 && ' '}
              </span>
            ))}
          {pi < parts.length - 1 && ' '}
        </span>
      ))}
    </span>
  )
}

const DIGITS = '0123456789'

/**
 * A live figure whose digits roll to their new value like a mechanical counter, so a price that
 * changes a few times a second reads as movement rather than flicker. `instant` switches the last
 * digit at once, for a figure that ticks faster than a roll lasts (the block height).
 */
export function RollingNumber({ value, instant, className }: { value: string; instant?: boolean; className?: string }) {
  return (
    <span className={cn('num inline-block whitespace-nowrap', className)} aria-label={value} role="text">
      {Array.from(value).map((ch, i) => {
        const d = DIGITS.indexOf(ch)
        // Key from the right, so a new leading digit does not reset every column after it.
        const key = value.length - i
        if (d < 0)
          return (
            <span key={`s${key}`} aria-hidden>
              {ch}
            </span>
          )
        // The hidden digit gives the column its width and the line's baseline; the strip rolls over it,
        // clipped to one row (clip-path, which unlike overflow keeps the baseline).
        return (
          <span key={key} aria-hidden className="relative inline-block [clip-path:inset(0)]">
            <span className="invisible">0</span>
            <span
              className="absolute inset-x-0 top-0 flex flex-col transition-transform duration-500 ease-out-expo motion-reduce:transition-none"
              style={{ transform: `translateY(${-d * 10}%)`, ...(instant && key === 1 ? { transitionDuration: '0ms' } : {}) }}
            >
              {DIGITS.split('').map((n) => (
                <span key={n} className="text-center">
                  {n}
                </span>
              ))}
            </span>
          </span>
        )
      })}
    </span>
  )
}

/** Pointer handler for `.spot` surfaces: moves their light to the pointer. */
export function spotlight(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
}

/** A section's mono label with a rule drawn across as it scrolls in. */
export function Index({ label, right, className }: { label: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-5 flex items-center gap-4 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground', className)}>
      <span>{label}</span>
      <span className="rule-draw h-px flex-1 bg-foreground/15" />
      {right}
    </div>
  )
}

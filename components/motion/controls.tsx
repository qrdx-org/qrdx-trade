'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import RubberSegment from '@/components/reactbits/RubberSegment'
import SquishSwitch from '@/components/reactbits/SquishSwitch'
import SpringCheck from '@/components/reactbits/SpringCheck'
import StatusMark from '@/components/reactbits/StatusMark'
import HoldButton from '@/components/reactbits/HoldButton'
import { cn } from '@/lib/utils'

/**
 * One of a few choices: a RubberSegment (React Bits) whose thumb stretches to the next choice and
 * can be dragged or flicked across. `accent` colours the thumb where colour means something (buy, sell).
 */
export function Segment<T extends string>({
  value,
  options,
  onChange,
  label,
  size = 'sm',
  fill = false,
  quiet = false,
  accent,
  accentText = '#fff',
  className,
}: {
  value: T
  options: readonly { value: T; label: ReactNode; icon?: ReactNode }[]
  onChange: (v: T) => void
  /** What is being chosen, for screen readers. */
  label: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  fill?: boolean
  quiet?: boolean
  accent?: string
  accentText?: string
  className?: string
}) {
  return (
    <RubberSegment
      items={options.map((o) => ({ ...o }))}
      value={value}
      onChange={(v) => onChange(v as T)}
      aria-label={label}
      size={size === 'xs' ? 'sm' : size}
      radius={size === 'lg' ? 12 : size === 'md' ? 10 : 8}
      inset={size === 'xs' ? 2 : 3}
      trackColor={quiet ? 'transparent' : 'hsl(var(--foreground) / 0.06)'}
      thumbColor={accent ?? (quiet ? 'hsl(var(--foreground) / 0.1)' : 'hsl(var(--foreground))')}
      textColor="hsl(var(--foreground))"
      activeTextColor={accent ? accentText : quiet ? 'hsl(var(--foreground))' : 'hsl(var(--background))'}
      className={cn(size === 'xs' && 'seg-xs', fill && 'seg-fill', className)}
    />
  )
}

/** An on/off setting: a SquishSwitch (React Bits). */
export function Switch({ checked, onChange, label, small }: { checked: boolean; onChange: (v: boolean) => void; label: string; small?: boolean }) {
  return (
    <SquishSwitch
      checked={checked}
      onChange={onChange}
      ariaLabel={label}
      width={small ? 32 : 40}
      height={small ? 18 : 22}
      radius={small ? 9 : 11}
      trackColor="hsl(var(--foreground) / 0.16)"
      trackOnColor="hsl(var(--foreground))"
      thumbColor="hsl(var(--background))"
      thumbOnColor="hsl(var(--background))"
      className="shrink-0"
    />
  )
}

/** A checkbox with its words: a SpringCheck (React Bits). Checked means included, so it is never struck through. */
export function Check({ checked, onChange, label, title }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; title?: string }) {
  return (
    <span title={title} className="inline-flex">
      <SpringCheck
        checked={checked}
        onChange={onChange}
        label={label}
        color="hsl(var(--foreground))"
        fillColor="hsl(var(--foreground))"
        checkColor="hsl(var(--background))"
        boxSize={15}
        boxRadius={4}
        fontSize={12}
        strike="none"
        doneOpacity={1}
        className="check-text"
      />
    </span>
  )
}

/** Where a transaction stands: a StatusMark (React Bits) that morphs from waiting to done or failed. */
export function TxMark({ status, size = 16 }: { status: 'pending' | 'success' | 'failed'; size?: number }) {
  return (
    <StatusMark
      status={status === 'pending' ? 'running' : status === 'success' ? 'done' : 'failed'}
      size={size}
      strokeWidth={2}
      strike={false}
      color="currentColor"
      doneColor="hsl(var(--bid))"
      errorColor="hsl(var(--ask))"
    />
  )
}

/** Something that cannot be taken back: held to confirm (React Bits' HoldButton). */
export function Hold({ children, onConfirm, disabled, className }: { children: ReactNode; onConfirm: () => void; disabled?: boolean; className?: string }) {
  return (
    <HoldButton
      onHold={onConfirm}
      disabled={disabled}
      holdTime={900}
      releaseTime={240}
      size="sm"
      radius={999}
      backgroundColor="hsl(var(--destructive) / 0.1)"
      fillColor="hsl(var(--destructive))"
      textColor="hsl(var(--destructive))"
      fillTextColor="#fff"
      doneLabel="Done"
      resetAfter={1500}
      className={className}
    >
      {children}
    </HoldButton>
  )
}

/**
 * Tabs under a rule: an ink line slides from tab to tab. The strip scrolls sideways when it does not
 * fit, and keeps the chosen tab in view.
 */
export function LineTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className,
  tabClassName,
}: {
  tabs: readonly { id: T; label: ReactNode; count?: number }[]
  value: T
  onChange: (id: T) => void
  label?: string
  className?: string
  tabClassName?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const refs = useRef(new Map<string, HTMLButtonElement>())
  const [line, setLine] = useState<{ x: number; w: number } | null>(null)
  const key = tabs.map((t) => `${t.id}${t.count ?? ''}`).join()
  useLayoutEffect(() => {
    const place = () => {
      const el = refs.current.get(value)
      if (el && el.offsetWidth) setLine({ x: el.offsetLeft, w: el.offsetWidth })
    }
    place()
    const ro = new ResizeObserver(place)
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [value, key])
  useEffect(() => {
    const el = refs.current.get(value)
    const b = box.current
    if (el && b && (el.offsetLeft < b.scrollLeft || el.offsetLeft + el.offsetWidth > b.scrollLeft + b.clientWidth))
      b.scrollTo({ left: el.offsetLeft - 24, behavior: 'smooth' })
    // Again when the tabs change: a count that arrives later moves the ones after it.
  }, [value, key])
  const move = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value)
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1
    if (!tabs[to]) return
    e.preventDefault()
    onChange(tabs[to].id)
    refs.current.get(tabs[to].id)?.focus()
  }
  return (
    <div ref={box} role="tablist" aria-label={label} onKeyDown={move} className={cn('no-bar relative flex h-full items-stretch overflow-x-auto', className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          ref={(el) => void (el ? refs.current.set(t.id, el) : refs.current.delete(t.id))}
          type="button"
          role="tab"
          aria-selected={t.id === value}
          tabIndex={t.id === value ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={cn(
            'relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors duration-200 focus-visible:-outline-offset-2',
            t.id === value ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            tabClassName
          )}
        >
          {t.label}
          {!!t.count && <span className="num rounded-full bg-foreground/10 px-1.5 text-[10px] leading-4 text-foreground">{t.count}</span>}
        </button>
      ))}
      {line && (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-0 left-0 h-[1.5px] bg-foreground transition-[transform,width] duration-500 ease-out-expo motion-reduce:transition-none"
          style={{ width: line.w - 24, transform: `translateX(${line.x + 12}px)` }}
        />
      )}
    </div>
  )
}

/** Content that opens and closes in place. Closed, it stays mounted (a form keeps what was typed) but out of reach. */
export function Collapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  return (
    <div
      inert={open ? undefined : true}
      className={cn('grid transition-[grid-template-rows,opacity] duration-500 ease-out-expo motion-reduce:transition-none', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
    >
      <div className="min-h-0 overflow-hidden">
        <div className={className}>{children}</div>
      </div>
    </div>
  )
}

/** A titled section that opens in place, with a summary of what it holds while closed. */
export function Disclosure({ title, summary, children, defaultOpen = false, card = false }: { title: ReactNode; summary?: ReactNode; children: ReactNode; defaultOpen?: boolean; card?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className={cn(card && 'rounded-xl border transition-colors hover:border-foreground/25')}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={cn('flex w-full items-center justify-between gap-4 text-left transition-colors', card ? 'min-h-12 rounded-xl px-4 text-sm' : 'py-1 text-xs text-muted-foreground hover:text-foreground')}>
        <span>{title}</span>
        <span className="flex items-center gap-1.5">
          {!open && summary && <span className={cn('num', card ? 'text-right text-[13px] text-muted-foreground' : 'text-foreground/80')}>{summary}</span>}
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-500 ease-out-expo', open && 'rotate-180')} />
        </span>
      </button>
      <div id={id}>
        <Collapse open={open} className={card ? 'px-4 pb-5 pt-2' : 'pt-2'}>
          {children}
        </Collapse>
      </div>
    </div>
  )
}

/**
 * A slider with marks it settles onto (a share of the balance, leverage). The track fills with ink,
 * the thumb swells under the finger; arrow keys move it a step, and Home and End jump to its ends.
 */
export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  marks,
  from,
  onChange,
  label,
  format,
  disabled,
  accent = 'hsl(var(--foreground))',
}: {
  value: number
  min?: number
  max?: number
  step?: number
  marks?: number[]
  /** Where the ink starts, when not at the low end: the middle of a scale that goes both ways. */
  from?: number
  onChange: (v: number) => void
  label: string
  format?: (v: number) => string
  disabled?: boolean
  accent?: string
}) {
  const track = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState(false)
  const span = max - min || 1
  const pct = Math.min(100, Math.max(0, ((value - min) / span) * 100))
  const start = from === undefined ? 0 : ((from - min) / span) * 100
  const snap = (raw: number) => {
    // Within 2.5 % of a mark, take the mark.
    const near = marks?.find((m) => Math.abs(m - raw) / span < 0.025)
    return near ?? Math.min(max, Math.max(min, Math.round(raw / step) * step))
  }
  const at = (e: React.PointerEvent) => {
    const r = track.current!.getBoundingClientRect()
    onChange(snap(min + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * span))
  }
  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      aria-valuetext={format?.(value)}
      aria-disabled={disabled || undefined}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setHeld(true)
        at(e)
      }}
      onPointerMove={(e) => held && at(e)}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      onKeyDown={(e) => {
        const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]
        const to = e.key === 'Home' ? min : e.key === 'End' ? max : d ? Math.min(max, Math.max(min, value + d * step)) : null
        if (to === null || disabled) return
        e.preventDefault()
        onChange(to)
      }}
      className={cn('group relative h-5 touch-none select-none rounded-full', disabled ? 'opacity-40' : 'cursor-pointer')}
      style={{ '--ink': accent } as CSSProperties}
    >
      <div ref={track} className="absolute inset-x-1.5 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-foreground/12">
        <span className={cn('absolute inset-y-0 rounded-full bg-[var(--ink)]', !held && 'transition-[left,width] duration-300 ease-out-expo')} style={{ left: `${Math.min(start, pct)}%`, width: `${Math.abs(pct - start)}%` }} />
        {marks?.map((m) => {
          const x = ((m - min) / span) * 100
          return (
            <span
              key={m}
              className={cn('absolute top-1/2 h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] bg-background transition-colors duration-300', x >= Math.min(start, pct) && x <= Math.max(start, pct) ? 'border-[var(--ink)]' : 'border-foreground/25')}
              style={{ left: `${x}%` }}
            />
          )
        })}
        <span
          className={cn(
            'absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-[var(--ink)] shadow-[0_0_0_1px_var(--ink)] transition-[transform,left,box-shadow] ease-out-expo',
            held ? 'scale-125 duration-75' : 'duration-300 group-hover:scale-110'
          )}
          style={{ left: `${pct}%` }}
        />
        {held && format && (
          <span className="num pop absolute -top-8 -translate-x-1/2 rounded-md bg-foreground px-1.5 py-0.5 text-[10px] font-medium text-background" style={{ left: `${pct}%` }}>
            {format(value)}
          </span>
        )}
      </div>
    </div>
  )
}

/** The shape of something loading, with light crossing it. */
export function Shimmer({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden className={cn('sheen rounded', className)} style={style} />
}

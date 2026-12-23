'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { cmp, dec, mul, round, str } from '@/lib/decimal'
import { price as fmtPrice, priceDecimals } from '@/lib/format'
import { onPendingChange } from '@/lib/wallet/pending'
import { useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'

/** A price worked out here (a float) in the site's price format. */
export const showPrice = (n: number, reference = n) => (Number.isFinite(n) ? fmtPrice(n.toFixed(Math.min(18, priceDecimals(reference) + 1)), reference) : '∞')

/** Only what an amount can be made of, as it is typed. */
export const typedAmount = (s: string) => s.replace(',', '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1')

/** `percent` of an amount, exactly, cut to the places the field shows; all of it is all of it. */
export const partOf = (amount: string, percent: number, places = 6) => (percent >= 100 ? amount : round(str(mul(dec(amount), dec(String(percent / 100)))), places, 'down'))

/**
 * Sign and send one exchange operation. The toast follows it to its block; what is said here is only
 * what the wallet refused. `key` says which button is waiting.
 */
export function useSend() {
  const w = useWallet()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const send = async (key: string, op: string, params: Record<string, unknown>, label: string): Promise<string | null> => {
    setBusy(key)
    setError(null)
    try {
      return (await w.sendExchange({ op, params, label })).txHash
    } catch (e) {
      setError((e as Error).message)
      return null
    } finally {
      setBusy(null)
    }
  }
  return { send, busy, error, clear: () => setError(null) }
}

/** Read again whenever something this browser sent has landed (or been refused). */
export function useOnLanded(refresh: () => void) {
  useEffect(() => onPendingChange(refresh), [refresh])
}

export function SendError({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="swap-in mt-3 rounded-lg border border-ask/30 bg-ask/5 px-3 py-2 text-xs leading-relaxed text-ask">
      {text}
    </p>
  ) : null
}

/**
 * The button a form ends in: connect first, then the right network, then what is still missing, then
 * the thing itself. `problem` is said in the button's own place; `closed` when this network cannot do it.
 */
export function Submit({ children, problem, busy, onClick, closed }: { children: ReactNode; problem: string | null; busy: boolean; onClick: () => void; closed?: boolean }) {
  const w = useWallet()
  if (closed)
    return (
      <Button className="h-12 w-full text-[15px]" disabled>
        Not open on this network yet
      </Button>
    )
  if (!w.trader) return <ConnectButton className="h-12 w-full justify-center text-[15px]" />
  if (!w.rightNetwork)
    return (
      <Button className="h-12 w-full text-[15px]" onClick={() => void w.switchNetwork()}>
        Switch network
      </Button>
    )
  return (
    <Button className="h-12 w-full text-[15px]" disabled={!!problem || busy} onClick={onClick}>
      {busy ? 'Confirm in wallet…' : (problem ?? children)}
    </Button>
  )
}

/** A numbered step of a form: what to do, then the thing to do it with. */
export function Step({ n, title, right, children, className }: { n: number; title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mt-7 first:mt-0', className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2.5 text-[15px] font-medium tracking-tight">
          <span className="num grid h-5 w-5 place-items-center rounded-full border border-foreground/20 text-[11px]">{n}</span>
          {title}
        </h3>
        {right}
      </div>
      {children}
    </section>
  )
}

/** A numbered part of a long form: a question, why it matters, and what to answer it with. */
export function Part({ n, title, text, children }: { n: number; title: ReactNode; text?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="flex gap-4">
        <span className="num mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-foreground/20 text-[13px]">{n}</span>
        <div>
          <h2 className="text-[1.3rem] font-medium leading-tight tracking-[-0.03em]">{title}</h2>
          {text && <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">{text}</p>}
        </div>
      </div>
      <div className="mt-6 sm:pl-11">{children}</div>
    </section>
  )
}

/** One answer of a few, as a card. With `title`, that is its name and `children` what it means. */
export function Choice({ on, onPick, disabled, title, children }: { on: boolean; onPick: () => void; disabled?: boolean; title?: string; children?: ReactNode }) {
  const id = useId()
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-labelledby={title ? `${id}t` : undefined}
      aria-describedby={title && children ? `${id}d` : undefined}
      disabled={disabled}
      onClick={onPick}
      className={cn('press flex flex-col items-start justify-start rounded-2xl border bg-card p-4 text-left transition-[border-color,box-shadow] duration-300 disabled:opacity-45', on ? 'border-foreground shadow-[inset_0_0_0_1px_hsl(var(--foreground))]' : 'hover:border-foreground/30')}
    >
      {title ? (
        <>
          <span id={`${id}t`} className="block text-[17px] font-medium tracking-tight">
            {title}
          </span>
          {children && (
            <span id={`${id}d`} className="mt-1.5 block text-[13px] leading-relaxed text-muted-foreground">
              {children}
            </span>
          )}
        </>
      ) : (
        children
      )}
    </button>
  )
}

/** A line of text in a form, named above and set large. */
export function TextField({ id, label, value, onChange, placeholder, note, bad, right, mono, ...rest }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; note?: ReactNode; bad?: boolean; right?: ReactNode; mono?: boolean; maxLength?: number; inputMode?: 'text' | 'decimal' | 'numeric' | 'url' }) {
  return (
    <div>
      <div className={cn('field rounded-xl px-4 py-3', bad && '!border-ask/50')}>
        <label htmlFor={id} className="text-xs text-muted-foreground">
          {label}
        </label>
        <div className="flex h-9 items-center gap-3">
          <input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" spellCheck={false} className={cn('min-w-0 flex-1 bg-transparent placeholder:text-muted-foreground/50', mono ? 'font-mono text-sm' : 'text-[19px] font-medium tracking-[-0.02em]')} {...rest} />
          {right}
        </div>
      </div>
      {note && <p className={cn('mt-2 text-xs leading-relaxed', bad ? 'text-ask' : 'text-muted-foreground')}>{note}</p>}
    </div>
  )
}

/**
 * An amount of one token: large, with what you have under it and quick parts of that. `off` is said in
 * its place when the amount is not needed at all.
 */
export function AmountField({
  id,
  label,
  badge,
  unit,
  value,
  onChange,
  max,
  have = 'You have',
  worth,
  off,
  over,
  places = 6,
}: {
  id: string
  label: string
  badge?: ReactNode
  unit: string
  value: string
  onChange: (v: string) => void
  /** What can be used of it; null without a wallet. */
  max: string | null
  have?: string
  worth?: ReactNode
  off?: string
  over?: boolean
  places?: number
}) {
  const some = max !== null && cmp(dec(max), 0n) > 0
  return (
    <div className={cn('field rounded-xl px-4 py-3', over && '!border-ask/50', off && 'opacity-60')}>
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      {off ? (
        <p className="flex min-h-10 items-center justify-between gap-3 text-sm text-muted-foreground">
          {off}
          <span className="flex items-center gap-2 font-medium text-foreground">
            {badge} {unit}
          </span>
        </p>
      ) : (
        <div className="flex h-10 items-center gap-3">
          <input
            id={id}
            value={value}
            onChange={(e) => onChange(typedAmount(e.target.value))}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            className="num min-w-0 flex-1 bg-transparent text-[22px] font-medium tracking-[-0.02em] placeholder:text-muted-foreground/50"
          />
          <span className="flex shrink-0 items-center gap-2 text-sm font-medium">
            {badge} {unit}
          </span>
        </div>
      )}
      <div className="flex min-h-6 items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="num truncate">{worth ?? ' '}</span>
        {max !== null && (
          <span className={cn('flex shrink-0 items-center gap-1.5', over && 'text-ask')}>
            <span className="num" title={`${max} ${unit}`}>
              {have} {Number(round(max, 4, 'down')).toLocaleString('en-US', { maximumFractionDigits: 4 })}
            </span>
            {some && !off && (
              <>
                <Chip onClick={() => onChange(partOf(max, 50, places))}>Half</Chip>
                <Chip onClick={() => onChange(partOf(max, 100, places))}>Max</Chip>
              </>
            )}
          </span>
        )}
      </div>
    </div>
  )
}

export function Chip({ children, onClick, active, disabled }: { children: ReactNode; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn('press relative inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium after:absolute after:-inset-y-2 after:inset-x-0 disabled:opacity-40', active ? 'border-foreground bg-foreground text-background' : 'border-foreground/15 text-foreground hover:border-foreground/40')}
    >
      {children}
    </button>
  )
}

/** What a form comes to: a name and a figure on a line, `strong` for the one that matters. */
export function Line({ k, children, title, strong }: { k: ReactNode; children: ReactNode; title?: string; strong?: boolean }) {
  return (
    <div title={title} className="flex items-baseline justify-between gap-4 py-1.5 text-[13px]">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={cn('num text-right', strong && 'text-[15px] font-medium')}>{children}</dd>
    </div>
  )
}

export interface SplitPart {
  key: string
  label: ReactNode
  value: number
  /** How it reads; the bar alone is never the only way to it. */
  text: ReactNode
  look?: 'full' | 'half' | 'light' | 'line' | 'bid' | 'ask'
}

const LOOK = {
  full: 'bg-foreground',
  half: 'bg-foreground/45',
  light: 'bg-foreground/15',
  line: 'border border-foreground/40 bg-[repeating-linear-gradient(135deg,hsl(var(--foreground)/0.35)_0_1px,transparent_1px_5px)]',
  bid: 'bg-bid',
  ask: 'bg-ask',
} as const
const ORDER = ['full', 'half', 'light', 'line'] as const

/** A whole in its parts: one bar, and its key under it with every figure. */
export function SplitBar({ parts, label, className, tall }: { parts: SplitPart[]; label: string; className?: string; tall?: boolean }) {
  const total = parts.reduce((s, p) => s + Math.max(p.value, 0), 0)
  return (
    <div className={className} role="group" aria-label={label}>
      <div className={cn('flex gap-0.5 overflow-hidden rounded-full', tall ? 'h-4' : 'h-2.5')} aria-hidden>
        {total > 0 ? (
          parts.map((p, i) => (p.value > 0 ? <span key={p.key} className={cn('min-w-[3px] rounded-[3px] transition-[flex-grow] duration-700 ease-out-expo first:rounded-l-full last:rounded-r-full', LOOK[p.look ?? ORDER[i % 4]])} style={{ flexGrow: p.value / total, flexBasis: 0 }} /> : null))
        ) : (
          <span className="flex-1 bg-foreground/10" />
        )}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
        {parts.map((p, i) => (
          <li key={p.key} className="flex items-baseline gap-2 text-[13px]">
            <span className={cn('h-2.5 w-2.5 shrink-0 translate-y-px rounded-[3px]', LOOK[p.look ?? ORDER[i % 4]])} aria-hidden />
            <span className="text-muted-foreground">{p.label}</span>
            <span className="num font-medium">{p.text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** How far along something is, as a ring with whatever it is about inside. */
export function Ring({ at, size = 56, stroke = 4, children, label }: { at: number; size?: number; stroke?: number; children?: ReactNode; label: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-foreground/10" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${Math.max(0.001, Math.min(1, at)) * c} ${c}`} className="stroke-foreground transition-[stroke-dasharray] duration-700 ease-out-expo" />
      </svg>
      <span className="relative">{children}</span>
    </span>
  )
}

/** The time, again every `ms` (for countdowns and clocks). Null until the page is live, so server and browser agree. */
export function useNow(ms = 1000): number | null {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

/** A card of a form that stays beside what it is about. */
export const PANEL = 'rounded-2xl border bg-card p-5 sm:p-6 lg:sticky lg:top-6'

/** An idea with a small picture of it (drawn, not data). */
export function How({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-5 sm:p-6">
      <div aria-hidden className="relative flex h-24 items-end justify-center">
        {children}
      </div>
      <h3 className="mt-6 text-[17px] font-medium tracking-tight">{title}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{text}</p>
    </div>
  )
}

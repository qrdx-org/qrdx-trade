'use client'

import type { ReactNode } from 'react'
import { Collapse, Segment, Slider, Tip } from '@/components/motion'
import { ConnectButton } from '@/components/wallet/ConnectButton'
import { moveAt, pnlAt, signedMoney, tidyPrice } from '@/lib/chart/levels'
import { isAmount } from '@/lib/decimal'
import { useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import type { OrderKind, OrderSide } from './store'

export type Tif = 'gtc' | 'alo' | 'ioc' | 'fok'
const TIFS: { id: Tif; label: string; title: string }[] = [
  { id: 'gtc', label: 'GTC', title: 'Good till cancelled: what does not fill rests on the book' },
  { id: 'alo', label: 'Post', title: 'Post only: refused if it would take. It only ever adds liquidity' },
  { id: 'ioc', label: 'IOC', title: 'Immediate or cancel: fills what it can now, cancels the rest' },
  { id: 'fok', label: 'FOK', title: 'Fill or kill: fills whole, or nothing happens' },
]

/** Only digits and one point: what a price or a size can be. */
export const digits = (v: string) => v.replace(',', '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1')

export function SideSwitch({ value, onChange, verbs }: { value: OrderSide; onChange: (s: OrderSide) => void; verbs: [string, string] }) {
  return (
    <Segment
      label="Side"
      size="md"
      fill
      value={value}
      onChange={onChange}
      accent={value === 'buy' ? 'hsl(var(--bid))' : 'hsl(var(--ask))'}
      accentText="hsl(var(--background))"
      options={[
        { value: 'buy', label: <span className="font-semibold">{verbs[0]}</span> },
        { value: 'sell', label: <span className="font-semibold">{verbs[1]}</span> },
      ]}
    />
  )
}

const KIND_LABEL: Record<OrderKind, string> = { limit: 'Limit', market: 'Market', stop: 'Stop', twap: 'TWAP' }

/** Order types, as tabs under a rule. Plain buttons: a form reads as one control after another. */
export function KindTabs({ value, onChange, kinds }: { value: OrderKind; onChange: (k: OrderKind) => void; kinds: readonly OrderKind[] }) {
  const at = kinds.indexOf(value)
  return (
    <div className="relative flex border-b text-[13px]" role="group" aria-label="Order type">
      {kinds.map((k) => (
        <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)} className={cn('flex-1 pb-2.5 pt-1 font-medium transition-colors duration-200 focus-visible:-outline-offset-2', k === value ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {KIND_LABEL[k]}
        </button>
      ))}
      <span aria-hidden className="absolute -bottom-px left-0 h-[1.5px] bg-foreground transition-transform duration-500 ease-out-expo motion-reduce:transition-none" style={{ width: `${100 / kinds.length}%`, transform: `translateX(${at * 100}%)` }} />
    </div>
  )
}

/** One figure of the order: its name on the left, the number and its unit on the right. */
export function Entry({
  label,
  value,
  onChange,
  unit,
  onUnit,
  placeholder = '0.00',
  extra,
  small,
  tone,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  unit: string
  /** Clicking the unit switches it. */
  onUnit?: () => void
  placeholder?: string
  extra?: ReactNode
  small?: boolean
  tone?: 'bid' | 'ask'
}) {
  return (
    <label className={cn('field flex items-center gap-2 px-3', small ? 'h-9' : 'h-11')}>
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      {extra}
      <input
        value={value}
        onChange={(e) => onChange(digits(e.target.value))}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        className={cn('num min-w-0 flex-1 bg-transparent text-right font-medium placeholder:font-normal placeholder:text-muted-foreground/60', small ? 'text-xs' : 'text-sm', tone === 'bid' && 'text-bid', tone === 'ask' && 'text-ask')}
      />
      {onUnit ? (
        <button
          type="button"
          onClick={(e) => (e.preventDefault(), onUnit())}
          title="Enter it in the other token"
          className="press -mr-1 shrink-0 rounded px-1 py-0.5 text-xs font-medium text-muted-foreground underline decoration-foreground/25 decoration-dotted underline-offset-4 hover:text-foreground"
        >
          {unit}
        </button>
      ) : (
        <span className="shrink-0 text-xs font-medium text-muted-foreground">{unit}</span>
      )}
    </label>
  )
}

/** A small word inside a field that fills it in. */
export function Quick({ children, onClick, title }: { children: ReactNode; onClick: () => void; title?: string }) {
  return (
    <button type="button" title={title} onClick={(e) => (e.preventDefault(), onClick())} className="press shrink-0 rounded bg-foreground/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-foreground/10 hover:text-foreground">
      {children}
    </button>
  )
}

/** How much of what can be spent goes into the order. */
export function ShareSlider({ percent, onChange, disabled, side }: { percent: number; onChange: (p: number) => void; disabled?: boolean; side: OrderSide }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <Slider label="Share of what is available" value={Math.min(100, Math.max(0, percent))} marks={[0, 25, 50, 75, 100]} onChange={onChange} disabled={disabled} format={(v) => `${Math.round(v)}%`} accent={side === 'buy' ? 'hsl(var(--bid))' : 'hsl(var(--ask))'} />
      </div>
      <button type="button" disabled={disabled} onClick={() => onChange(100)} className="press num w-11 shrink-0 rounded-md border py-1 text-center text-[11px] font-medium text-muted-foreground hover:border-foreground/30 hover:text-foreground disabled:opacity-40">
        {percent > 0.5 && percent < 99.5 ? `${Math.round(percent)}%` : 'Max'}
      </button>
    </div>
  )
}

export function TifPicker({ value, onChange }: { value: Tif; onChange: (t: Tif) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="text-muted-foreground">Time in force</span>
      <Segment label="Time in force" size="xs" value={value} onChange={onChange} options={TIFS.map((t) => ({ value: t.id, label: <span title={t.title}>{t.label}</span> }))} />
    </div>
  )
}

/**
 * A take profit or stop loss: its price, or how far away it is in percent; each fills in the other,
 * and what it would make or lose is written beside it. Dragging the same line on the chart does it too.
 */
function LegField({ leg, long, price, onChange, entry, size, unit, placeholder, snap }: { leg: 'tp' | 'sl'; long: boolean; price: string; onChange: (p: string) => void; entry: string; size: string; unit: string; placeholder: string; snap: (n: number) => string }) {
  const ok = isAmount(price) && Number(price) > 0 && Number(entry) > 0
  const move = ok ? moveAt(price, entry, long) : null
  const value = ok && Number(size) > 0 ? pnlAt(price, entry, long ? size : `-${size}`) : null
  // Away from the entry: a gain for the target, a loss for the stop.
  const away = move === null ? '' : String(Math.abs(Number(move)) < 0.005 ? 0 : +Math.abs(Number(move)).toFixed(2))
  const setPct = (v: string) => {
    const n = Number(v)
    if (!v || !Number.isFinite(n) || !Number(entry)) return onChange('')
    const up = (leg === 'tp') === long
    onChange(snap(Number(entry) * (1 + ((up ? 1 : -1) * n) / 100)))
  }
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_5.25rem] gap-1.5">
        <Entry small label={leg === 'tp' ? 'Take profit' : 'Stop loss'} value={price} onChange={onChange} unit="" placeholder={placeholder} tone={ok ? (leg === 'tp' ? 'bid' : 'ask') : undefined} />
        <PercentInput label={leg === 'tp' ? 'Gain' : 'Loss'} value={away} onCommit={setPct} />
      </div>
      {value !== null && (
        <p className="num mt-1 flex justify-between px-1 text-[11px]">
          <span className="text-muted-foreground">{leg === 'tp' ? 'Makes' : Number(value) > 0 ? 'Still makes' : 'Loses'}, before fees</span>
          <span className={Number(value) >= 0 ? 'text-bid' : 'text-ask'}>{signedMoney(value, unit)}</span>
        </p>
      )}
    </div>
  )
}

function PercentInput({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  return (
    <span className="field flex h-9 items-center gap-1 px-2.5">
      <input
        key={value}
        aria-label={`${label} in percent`}
        defaultValue={value}
        inputMode="decimal"
        placeholder={label}
        onBlur={(e) => e.target.value !== value && onCommit(digits(e.target.value))}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
        className="num w-full min-w-0 bg-transparent text-right text-xs font-medium placeholder:font-normal placeholder:text-muted-foreground/60"
      />
      <span className="text-[11px] text-muted-foreground">%</span>
    </span>
  )
}

export function ProtectFields({
  open,
  long,
  tp,
  sl,
  setTp,
  setSl,
  entry,
  size,
  sizes,
  unit,
  against,
  snap,
  note,
}: {
  open: boolean
  long: boolean
  tp: string
  sl: string
  setTp: (v: string) => void
  setSl: (v: string) => void
  entry: string
  size: string
  /** What each covers at its price, where that is not all of `size`. */
  sizes?: { tp: string | null; sl: string | null } | null
  unit: string
  /** What the levels are judged on: "mark", "price". */
  against: string
  snap?: (n: number) => string
  note?: ReactNode
}) {
  const on = snap ?? ((n: number) => tidyPrice(n, Number(entry) || n))
  const [reward, risk] = [Number(tp) && Number(entry) ? Math.abs(Number(tp) - Number(entry)) : 0, Number(sl) && Number(entry) ? Math.abs(Number(sl) - Number(entry)) : 0]
  return (
    <Collapse open={open} className="space-y-2 pt-2.5">
      <LegField leg="tp" long={long} price={tp} onChange={setTp} entry={entry} size={sizes?.tp ?? size} unit={unit} placeholder={long ? `above ${against}` : `below ${against}`} snap={on} />
      <LegField leg="sl" long={long} price={sl} onChange={setSl} entry={entry} size={sizes?.sl ?? size} unit={unit} placeholder={long ? `below ${against}` : `above ${against}`} snap={on} />
      <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
        {reward > 0 && risk > 0 ? <span className="num text-foreground">Risks 1 to make {(reward / risk).toFixed(2)}. </span> : null}
        {note ?? 'Drag either line on the chart to move it.'}
      </p>
    </Collapse>
  )
}

export function Line({ k, v, title, tone }: { k: ReactNode; v: ReactNode; title?: string; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3" title={title}>
      <span className="text-muted-foreground">{k}</span>
      <span className={cn('num min-w-0 truncate text-right', tone)}>{v}</span>
    </div>
  )
}

export const Summary = ({ children }: { children: ReactNode }) => <div className="space-y-1.5 border-t pt-3 text-xs">{children}</div>

/** What the order needs before it can be sent, or the order itself, said on the button that sends it. */
export function Submit({ side, problem, busy, onClick, children }: { side: OrderSide; problem: string | null; busy: boolean; onClick: () => void; children: ReactNode }) {
  const w = useWallet()
  if (!w.trader) return <ConnectButton className="h-12 w-full rounded-full text-sm" />
  const ready = !problem && !busy && w.rightNetwork
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!ready}
      className={cn(
        'press min-h-12 w-full rounded-full px-4 py-2 text-sm font-semibold leading-tight',
        busy ? 'awaiting bg-foreground text-background' : ready ? (side === 'buy' ? 'bg-bid text-background hover:shadow-[0_0_0_4px_hsl(var(--bid)/0.18)]' : 'bg-ask text-background hover:shadow-[0_0_0_4px_hsl(var(--ask)/0.18)]') : 'cursor-not-allowed bg-foreground/[0.07] font-medium text-muted-foreground'
      )}
    >
      {busy ? 'Confirm in your wallet' : (problem ?? children)}
    </button>
  )
}

export function Said({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null
  return (
    <p role="status" className={cn('pop rounded-lg px-3 py-2 text-xs leading-relaxed', msg.ok ? 'bg-foreground/[0.05]' : 'bg-ask/10 text-ask')}>
      {msg.text}
    </p>
  )
}

/** A term with a dotted underline that explains itself. */
export function Term({ children, text }: { children: ReactNode; text: ReactNode }) {
  return (
    <Tip text={text} side="left">
      <span tabIndex={0} className="cursor-help underline decoration-foreground/25 decoration-dotted underline-offset-4">
        {children}
      </span>
    </Tip>
  )
}

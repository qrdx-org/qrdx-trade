'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp, X } from 'lucide-react'
import { iconButton, LineTabs, Shimmer, Tip } from '@/components/motion'
import { useTicket, useTicketDraft } from '@/components/trade/ticket/store'
import { size as fmtSize } from '@/lib/format'
import { useWide } from '@/lib/hooks/useMedia'
import { cn } from '@/lib/utils'

const KEY = 'qrdx-trade:layout'
interface Sizes {
  side: number
  ticket: number
  dock: number
}
const DEFAULTS: Sizes = { side: 292, ticket: 324, dock: 268 }
const LIMITS: Record<keyof Sizes, [number, number]> = { side: [236, 480], ticket: [292, 460], dock: [150, 720] }
const TABS_PX = 40
const clamp = (k: keyof Sizes, v: number) => Math.round(Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v)))

function readSizes(): Sizes {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Sizes>
    return Object.fromEntries((Object.keys(DEFAULTS) as (keyof Sizes)[]).map((k) => [k, Number.isFinite(s[k]) ? clamp(k, s[k]!) : DEFAULTS[k]])) as unknown as Sizes
  } catch {
    return DEFAULTS
  }
}

export interface DockTab {
  id: string
  label: string
  count?: number
  render: () => ReactNode
}

/**
 * A trading page's frame, shared by spot and perps: one surface ruled by hairlines, with the chart
 * largest, the book beside it, the order form down the full height, and the account below. The rules
 * between panes drag (double-click resets one), and stay where they are put.
 *
 * On a phone one pane shows at a time and the order form is a sheet that rises from the bottom.
 */
export function Terminal({
  header,
  notices,
  chart,
  side,
  ticket,
  verbs,
  tabs,
  tab,
  setTab,
  focus,
}: {
  header: ReactNode
  notices?: ReactNode
  chart: ReactNode
  side: { id: string; label: string; node: ReactNode }[]
  ticket: ReactNode
  /** What the two sides are called: "Buy" and "Sell", "Long" and "Short". */
  verbs: [string, string]
  tabs: DockTab[]
  tab: string
  setTab: (id: string) => void
  /** The chart fills the window. */
  focus: boolean
}) {
  const wide = useWide()
  const [sizes, setSizes] = useState(readSizes)
  const [folded, setFolded] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const save = useCallback((k: keyof Sizes, v: number) => {
    setSizes((s) => {
      const next = { ...s, [k]: clamp(k, v) }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  }, [])
  const vars = { '--side': `${sizes.side}px`, '--ticket': `${sizes.ticket}px`, '--dock': `${folded ? TABS_PX : sizes.dock}px` } as CSSProperties

  const [pane, setPane] = useState('chart')
  const [sideTab, setSideTab] = useState(side[0].id)
  const shownSide = side.find((s) => s.id === (wide || pane === 'chart' ? sideTab : pane)) ?? side[0]

  // ── The order form on a phone ──
  const [sheet, setSheet] = useState(false)
  const store = useTicket()
  useEffect(() => store.onPatch((p) => !p.quiet && (p.side || p.kind) && setSheet(true)), [store])
  useEffect(() => {
    if (!sheet || wide) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [sheet, wide])
  const drag = useRef<number | null>(null)
  const sheetRef = useRef<HTMLElement>(null)

  const current = tabs.find((t) => t.id === tab) ?? tabs[0]
  const choose = (id: string) => {
    setTab(id)
    setFolded(false)
    // The editor needs room to be written in.
    if (id === 'scripts' && sizes.dock < 380) save('dock', 380)
  }
  useEffect(() => {
    if (tab !== 'scripts') return
    setFolded(false)
    setSizes((s) => (s.dock < 380 ? { ...s, dock: 380 } : s))
  }, [tab])

  return (
    <div ref={root} className="flex min-h-full flex-col bg-card lg:h-full lg:overflow-hidden" style={vars}>
      {header}
      {notices}

      <div className="h-11 shrink-0 border-b lg:hidden">
        <LineTabs label="Panel" tabs={[{ id: 'chart', label: 'Chart' }, ...side.map(({ id, label }) => ({ id, label }))]} value={pane} onChange={setPane} tabClassName="flex-1 justify-center" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
          <div className="flex min-h-0 lg:flex-1">
            <section
              aria-label="Chart"
              className={cn('min-w-0 flex-1 bg-card', focus ? 'pop fixed inset-0 z-[45]' : 'relative h-[60dvh] min-h-[380px] lg:h-auto lg:min-h-0', !focus && pane !== 'chart' && 'hidden lg:block')}
            >
              {chart}
            </section>
            <Divider axis="x" name="Order book width" value={sizes.side} set={(v) => root.current?.style.setProperty('--side', `${clamp('side', v)}px`)} save={(v) => save('side', v)} reset={DEFAULTS.side} />
            <section aria-label={shownSide.label} className={cn('flex h-[60dvh] min-h-[420px] w-full shrink-0 flex-col lg:h-auto lg:min-h-0 lg:w-[var(--side)]', pane === 'chart' && 'hidden lg:flex')}>
              <div className="hidden h-10 shrink-0 border-b lg:block">
                <LineTabs label="Market data" tabs={side} value={sideTab} onChange={setSideTab} />
              </div>
              <div key={shownSide.id} className="swap-in min-h-0 flex-1">
                {shownSide.node}
              </div>
            </section>
          </div>
          <Divider axis="y" name="Account panel height" value={folded ? TABS_PX : sizes.dock} set={(v) => (setFolded(false), root.current?.style.setProperty('--dock', `${clamp('dock', v)}px`))} save={(v) => save('dock', v)} reset={DEFAULTS.dock} />
          <section aria-label="Account" className="flex min-h-[300px] shrink-0 flex-col border-t transition-[height] duration-300 ease-out-expo lg:h-[var(--dock)] lg:max-h-[72%] lg:min-h-0 lg:border-t-0 data-[dragging]:transition-none">
            <div className="flex h-10 shrink-0 items-center border-b">
              <LineTabs label="Account" tabs={tabs.map(({ id, label, count }) => ({ id, label, count }))} value={current.id} onChange={choose} className="min-w-0 flex-1" />
              <Tip text={folded ? 'Open the panel' : 'Fold the panel away'} side="top">
                <button type="button" onClick={() => setFolded((f) => !f)} aria-label={folded ? 'Open the panel' : 'Fold the panel away'} aria-expanded={!folded} className={cn(iconButton(), 'mr-2 hidden lg:flex')}>
                  {folded ? <ChevronUp /> : <ChevronDown />}
                </button>
              </Tip>
            </div>
            <div key={current.id} className={cn('swap-in min-h-0 flex-1 overflow-auto', folded && 'lg:hidden')}>
              {current.render()}
            </div>
          </section>
        </div>

        <Divider axis="x" name="Order form width" value={sizes.ticket} set={(v) => root.current?.style.setProperty('--ticket', `${clamp('ticket', v)}px`)} save={(v) => save('ticket', v)} reset={DEFAULTS.ticket} />
        {!wide && <button type="button" aria-label="Close the order form" tabIndex={sheet ? 0 : -1} onClick={() => setSheet(false)} className={cn('fixed inset-0 z-[48] bg-black/50 backdrop-blur-[2px] transition-opacity duration-300 lg:hidden', sheet ? 'opacity-100' : 'pointer-events-none opacity-0')} />}
        <aside
          ref={sheetRef}
          aria-label="Order form"
          inert={!wide && !sheet ? true : undefined}
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col rounded-t-2xl border-t bg-card shadow-[0_-24px_60px_-20px_rgb(0_0_0/0.4)] transition-transform duration-500 ease-out-expo',
            'lg:static lg:z-auto lg:max-h-none lg:w-[var(--ticket)] lg:shrink-0 lg:translate-y-0 lg:rounded-none lg:border-t-0 lg:shadow-none',
            !sheet && 'translate-y-full'
          )}
        >
          <div
            className="flex shrink-0 touch-none items-center justify-between px-4 pb-1 pt-2.5 lg:hidden"
            onPointerDown={(e) => {
              drag.current = e.clientY
              e.currentTarget.setPointerCapture(e.pointerId)
              sheetRef.current!.style.transition = 'none'
            }}
            onPointerMove={(e) => drag.current !== null && sheetRef.current!.style.setProperty('translate', `0 ${Math.max(0, e.clientY - drag.current)}px`)}
            onPointerUp={(e) => {
              const moved = drag.current === null ? 0 : e.clientY - drag.current
              drag.current = null
              sheetRef.current!.style.transition = ''
              sheetRef.current!.style.removeProperty('translate')
              if (moved > 90) setSheet(false)
            }}
          >
            <span className="w-7" />
            <span className="h-1 w-10 rounded-full bg-foreground/20" />
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => setSheet(false)} aria-label="Close the order form" className={iconButton()}>
              <X />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">{ticket}</div>
        </aside>
      </div>

      <div className="sticky bottom-0 z-30 grid grid-cols-2 gap-2 border-t p-2.5 frost lg:hidden">
        {(['buy', 'sell'] as const).map((s, i) => (
          <button key={s} type="button" onClick={() => (store.patch({ side: s }), setSheet(true))} className={cn('press h-11 rounded-full text-sm font-semibold text-background', s === 'buy' ? 'bg-bid' : 'bg-ask')}>
            {verbs[i]}
          </button>
        ))}
      </div>
      {focus && <FocusTicket verbs={verbs} />}
    </div>
  )
}

/** With the chart full screen, the order being written stays in sight. */
function FocusTicket({ verbs }: { verbs: [string, string] }) {
  const d = useTicketDraft()
  if (!d || !Number(d.size)) return null
  return (
    <p className="menu pop num pointer-events-none fixed bottom-4 left-1/2 z-[46] -translate-x-1/2 px-4 py-2 text-xs text-muted-foreground">
      Order form: <span className={d.side === 'buy' ? 'text-bid' : 'text-ask'}>{d.side === 'buy' ? verbs[0] : verbs[1]}</span> {fmtSize(d.size)}. Press Esc to go back and send it.
    </p>
  )
}

/** The rule between two panes: drag it, nudge it with the arrow keys, double-click to reset. */
function Divider({ axis, name, value, set, save, reset }: { axis: 'x' | 'y'; name: string; value: number; set: (v: number) => void; save: (v: number) => void; reset: number }) {
  const from = useRef<{ at: number; value: number; now: number } | null>(null)
  const [held, setHeld] = useState(false)
  const at = (e: React.PointerEvent) => (axis === 'x' ? e.clientX : e.clientY)
  const end = () => {
    if (!from.current) return
    save(from.current.now)
    from.current = null
    setHeld(false)
  }
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={name}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        from.current = { at: at(e), value, now: value }
        setHeld(true)
      }}
      onPointerMove={(e) => {
        if (!from.current) return
        // Every pane that resizes lies after its rule: moving back makes it larger.
        from.current.now = from.current.value + (from.current.at - at(e))
        set(from.current.now)
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => save(reset)}
      onKeyDown={(e) => {
        const d = { ArrowLeft: 16, ArrowUp: 16, ArrowRight: -16, ArrowDown: -16 }[e.key]
        if (!d) return
        e.preventDefault()
        save(value + d)
      }}
      className={cn('group relative z-10 hidden shrink-0 touch-none bg-border outline-none lg:block', axis === 'x' ? 'w-px cursor-col-resize' : 'h-px cursor-row-resize')}
    >
      <span className={cn('absolute', axis === 'x' ? '-inset-x-1 inset-y-0' : '-inset-y-1 inset-x-0')} />
      <span
        className={cn(
          'absolute rounded-full bg-foreground transition-all duration-300 ease-out-expo group-hover:opacity-60 group-focus-visible:opacity-100',
          axis === 'x' ? 'left-1/2 top-1/2 h-10 w-[3px] -translate-x-1/2 -translate-y-1/2' : 'left-1/2 top-1/2 h-[3px] w-10 -translate-x-1/2 -translate-y-1/2',
          held ? (axis === 'x' ? 'h-16 !opacity-100' : 'w-16 !opacity-100') : 'opacity-0'
        )}
      />
    </div>
  )
}

/** A line across the terminal about this market: what is wrong, or what to know before trading. */
export function Notice({ children, tone = 'warn' }: { children: ReactNode; tone?: 'warn' | 'plain' }) {
  return (
    <div className={cn('flex shrink-0 items-start gap-2.5 border-b px-4 py-2 text-xs leading-relaxed', tone === 'warn' ? 'bg-warn/[0.08]' : 'text-muted-foreground')}>
      {tone === 'warn' && <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />}
      <span>{children}</span>
    </div>
  )
}

/** The terminal's shape while the market loads, so the page does not jump. */
export function TerminalSkeleton() {
  return (
    <div className="flex h-full min-h-[70dvh] flex-col bg-card" aria-busy="true" aria-label="Loading the market">
      <div className="flex h-16 shrink-0 items-center gap-6 border-b px-4">
        <Shimmer className="h-9 w-9 rounded-full" />
        <Shimmer className="h-5 w-32" />
        <Shimmer className="h-7 w-28" />
        <Shimmer className="hidden h-7 w-80 md:block" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            <div className="flex-1 p-4">
              <Shimmer className="h-full w-full rounded-lg opacity-60" />
            </div>
            <div className="hidden w-[292px] space-y-1.5 border-l p-3 lg:block">
              {Array.from({ length: 18 }, (_, i) => (
                <Shimmer key={i} className="h-3.5" style={{ width: `${95 - ((i * 7) % 40)}%` }} />
              ))}
            </div>
          </div>
          <div className="hidden h-[268px] border-t lg:block" />
        </div>
        <div className="hidden w-[324px] space-y-3 border-l p-4 lg:block">
          <Shimmer className="h-10 w-full rounded-xl" />
          <Shimmer className="h-11 w-full rounded-lg" />
          <Shimmer className="h-11 w-full rounded-lg" />
          <Shimmer className="h-5 w-full rounded-full" />
          <Shimmer className="mt-6 h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  )
}

'use client'

import { useEffect, useState, useSyncExternalStore, type ElementType, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from 'framer-motion'
import { X } from 'lucide-react'
import { TxMark } from '@/components/motion'
import { cn } from '@/lib/utils'

/** framer-motion 11's element types predate React 19's. */
const Card = motion.div as ElementType

export interface ToastInput {
  /** The same id again changes the note in place. */
  id?: string
  title: ReactNode
  body?: ReactNode
  /** Where a transaction stands, drawn as a mark that morphs from waiting to done or failed. */
  status?: 'pending' | 'success' | 'failed'
  icon?: ReactNode
  tone?: 'bid' | 'ask' | 'warn'
  action?: { label: string; run: () => void }
  /** Milliseconds on screen; 0 stays until dismissed. */
  ttl?: number
}
type Toast = ToastInput & { id: string }

const MAX = 4
let list: Toast[] = []
const listeners = new Set<() => void>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
let seq = 0

const set = (next: Toast[]) => {
  list = next
  listeners.forEach((l) => l())
}

/** Show a note in the corner of the page (or change the one with this id). Returns its id. */
export function toast(t: ToastInput): string {
  const id = t.id ?? `t${++seq}`
  const at = list.findIndex((x) => x.id === id)
  set(at >= 0 ? list.map((x) => (x.id === id ? { ...x, ...t, id } : x)) : [...list.slice(-(MAX - 1)), { ...t, id }])
  clearTimeout(timers.get(id))
  const ttl = t.ttl ?? 8_000
  if (ttl > 0) timers.set(id, setTimeout(() => dismiss(id), ttl))
  return id
}

export function dismiss(id: string) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  if (list.some((x) => x.id === id)) set(list.filter((x) => x.id !== id))
}

export const isShown = (id: string) => list.some((x) => x.id === id)

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
const none: Toast[] = []

/**
 * Where the notes appear: the bottom left, clear of the order form (under the nav on a phone, clear of
 * its Buy and Sell). Several rest as one stack, the newest in front; pointing at it, or tapping it,
 * opens them all. A flick to the side dismisses one. Mounted once, in the trading layout.
 */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribe, () => list, () => none)
  const still = useReducedMotion()
  const [open, setOpen] = useState(false)
  const many = toasts.length > 1
  useEffect(() => {
    if (!many) setOpen(false)
  }, [many])
  const stacked = many && !open
  return (
    <div
      className="pointer-events-none fixed inset-x-3 top-[4.25rem] z-[70] sm:inset-x-auto sm:bottom-10 sm:left-3 sm:top-auto sm:w-[21rem]"
      role="status"
      aria-live="polite"
      onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <div className={cn('grid', !stacked && 'gap-2')}>
        <AnimatePresence initial={false} mode="popLayout">
          {toasts.map((t, i) => {
            const depth = toasts.length - 1 - i
            const behind = stacked && depth > 0
            return (
              <Card
                key={t.id}
                layout={!still}
                initial={still ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96 }}
                animate={{ opacity: behind && depth > 2 ? 0 : 1, y: behind ? -8 * depth : 0, scale: behind ? 1 - 0.045 * depth : 1 }}
                exit={still ? { opacity: 0 } : { opacity: 0, x: -80, transition: { duration: 0.2 } }}
                transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                drag={still || behind ? false : 'x'}
                dragSnapToOrigin
                dragElastic={0.6}
                dragConstraints={{ left: 0, right: 0 }}
                onDragEnd={(_: unknown, info: PanInfo) => (Math.abs(info.offset.x) > 90 || Math.abs(info.velocity.x) > 600) && dismiss(t.id)}
                onClick={() => stacked && setOpen(true)}
                style={{ zIndex: i, originY: 0, ...(stacked && { gridArea: '1 / 1' }) }}
                className={cn('menu pointer-events-auto relative flex cursor-grab items-start gap-3 overflow-hidden p-3.5 pr-9 text-xs active:cursor-grabbing', behind && 'h-12 self-start')}
              >
                {t.tone && <span className={cn('absolute inset-y-0 left-0 w-[3px]', t.tone === 'bid' ? 'bg-bid' : t.tone === 'ask' ? 'bg-ask' : 'bg-warn')} />}
                {(t.status || t.icon) && <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center">{t.status ? <TxMark status={t.status} /> : t.icon}</span>}
                <span className={cn('min-w-0 flex-1 transition-opacity duration-200', behind && 'opacity-0')}>
                  <span className="block font-medium leading-snug text-foreground">{t.title}</span>
                  {t.body && <span className="mt-0.5 block break-words leading-relaxed text-muted-foreground">{t.body}</span>}
                  {t.action && (
                    <button type="button" onClick={() => (t.action!.run(), dismiss(t.id))} className="press mt-2 h-7 rounded-full bg-foreground px-3 text-[11px] font-medium text-background">
                      {t.action.label}
                    </button>
                  )}
                </span>
                {stacked && depth === 0 && <span className="num absolute bottom-2 right-3 text-[10px] text-muted-foreground">1 of {toasts.length}</span>}
                <button type="button" onClick={(e) => (e.stopPropagation(), dismiss(t.id))} aria-label="Dismiss" className="absolute right-2.5 top-2.5 rounded p-1 text-muted-foreground transition-colors hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              </Card>
            )
          })}
        </AnimatePresence>
      </div>
    </div>
  )
}

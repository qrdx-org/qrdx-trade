'use client'

import { useState, type ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import * as Tooltip from '@radix-ui/react-tooltip'
import { cn } from '@/lib/utils'

/**
 * A panel that opens from the control that asked for it, over everything (the terminal's panes clip).
 * `children` gets a function that closes it.
 */
export function Menu({
  trigger,
  children,
  className,
  side = 'bottom',
  align = 'start',
  label,
  open: held,
  onOpenChange,
}: {
  trigger: ReactNode
  children: ReactNode | ((close: () => void) => ReactNode)
  className?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  align?: 'start' | 'center' | 'end'
  label?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [own, setOwn] = useState(false)
  const open = held ?? own
  const set = (o: boolean) => {
    setOwn(o)
    onOpenChange?.(o)
  }
  return (
    <Popover.Root open={open} onOpenChange={set}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          aria-label={label}
          className={cn('menu z-50 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-1.5 text-popover-foreground outline-none', side === 'top' ? 'pop' : 'pop pop-up', className)}
        >
          {typeof children === 'function' ? children(() => set(false)) : children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** One row of a menu. */
export function MenuItem({ icon, children, hint, active, onClick, disabled, tone }: { icon?: ReactNode; children: ReactNode; hint?: ReactNode; active?: boolean; onClick?: () => void; disabled?: boolean; tone?: 'bid' | 'ask' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-foreground/[0.07] focus-visible:-outline-offset-2 disabled:pointer-events-none disabled:opacity-40',
        active && 'bg-foreground/[0.07]',
        tone === 'bid' && 'text-bid',
        tone === 'ask' && 'text-ask'
      )}
    >
      {icon && <span className="flex h-4 w-4 shrink-0 items-center justify-center [&_svg]:h-3.5 [&_svg]:w-3.5">{icon}</span>}
      <span className="min-w-0 flex-1 truncate font-medium">{children}</span>
      {hint && <span className="num shrink-0 text-[11px] text-muted-foreground">{hint}</span>}
    </button>
  )
}

/** A few words about a control, on hover and focus. */
export function Tip({ children, text, side = 'bottom', keys }: { children: ReactNode; text: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; keys?: string }) {
  return (
    <Tooltip.Provider delayDuration={350} skipDelayDuration={200}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content side={side} sideOffset={6} collisionPadding={8} className="pop z-[60] max-w-64 rounded-md bg-foreground px-2 py-1 text-[11px] leading-snug text-background shadow-lg">
            {text}
            {keys && <kbd className="ml-1.5 rounded border border-background/30 px-1 font-sans text-[10px] opacity-80">{keys}</kbd>}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}

/** A square icon button of the terminal's toolbars. */
export const iconButton = (active = false) =>
  cn(
    'press flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:h-[15px] [&_svg]:w-[15px]',
    active && 'bg-foreground text-background hover:bg-foreground hover:text-background'
  )

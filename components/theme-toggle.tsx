'use client'

import * as React from 'react'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'

/** Light (ink on paper) / dark (ink). Toggles from what is showing, not the stored preference. */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])
  const dark = mounted && resolvedTheme === 'dark'
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      className={cn(
        'relative inline-flex h-8 w-8 items-center justify-center press rounded-md text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground',
        className
      )}
      aria-label={dark ? 'Light theme' : 'Dark theme'}
      title={dark ? 'Light theme' : 'Dark theme'}
    >
      <Sun className="h-4 w-4 rotate-0 scale-100 transition-transform duration-700 ease-out-expo dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-transform duration-700 ease-out-expo dark:rotate-0 dark:scale-100" />
    </button>
  )
}

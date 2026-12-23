'use client'

import { useCallback, useSyncExternalStore } from 'react'

/** Whether a media query matches. True on the server, where the wide layout is the default. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (l: () => void) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', l)
      return () => m.removeEventListener('change', l)
    },
    [query]
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => true
  )
}

/** The terminal's side-by-side layout; below it one panel shows at a time. */
export const useWide = () => useMedia('(min-width: 1024px)')

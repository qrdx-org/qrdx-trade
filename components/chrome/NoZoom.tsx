'use client'

import { useEffect } from 'react'

/**
 * Keeps a phone from zooming the page by accident: two fingers on a form, a double tap on a button.
 * The viewport (app/layout.tsx) and `touch-action` (globals.css) say so to most browsers; Safari on
 * iOS ignores the first and reports pinches as `gesture*` events, which are refused here. Only the
 * page's own zoom goes: charts read the same touches themselves and still pinch, one finger still
 * scrolls, and a computer's zoom and the phone's text size settings are left alone.
 */
export function NoZoom() {
  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return
    const stop = (e: Event) => e.preventDefault()
    const pinch = (e: TouchEvent) => {
      if (e.touches.length > 1 && e.cancelable) e.preventDefault()
    }
    const events = ['gesturestart', 'gesturechange', 'gestureend']
    for (const ev of events) document.addEventListener(ev, stop, { passive: false })
    document.addEventListener('touchmove', pinch, { passive: false })
    return () => {
      for (const ev of events) document.removeEventListener(ev, stop)
      document.removeEventListener('touchmove', pinch)
    }
  }, [])
  return null
}

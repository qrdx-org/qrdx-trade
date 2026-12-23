'use client'

/**
 * Polling reads of /api/v1. Each hook instance polls while the tab is visible,
 * keeps the last good value through transient errors, and exposes the error so
 * the UI can say "node unreachable" instead of showing stale data as live.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ApiErrorBody } from '../types'

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly body?: ApiErrorBody['error']
  ) {
    super(message)
    this.name = 'ApiRequestError'
  }
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<{ data: T; redirectedTo: string | null }> {
  const res = await fetch(path, { signal, cache: 'no-store' })
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const err = (body as ApiErrorBody | null)?.error
    throw new ApiRequestError(res.status, err?.code ?? 'http_error', err?.message ?? `HTTP ${res.status}`, err)
  }
  return { data: body as T, redirectedTo: res.redirected ? new URL(res.url).pathname : null }
}

export interface ApiState<T> {
  data: T | null
  error: ApiRequestError | Error | null
  loading: boolean
  /** The API answered with a redirect (address → slug). */
  redirectedTo: string | null
  refresh: () => void
}

/** How long a view holds a good answer through reads its `keep` calls a downgrade. */
const KEEP_MS = 30_000

export interface ApiOptions<T> {
  /**
   * A read that only looks like a downgrade of the last (a node read failing upstream turns a
   * live market into "node unavailable", or the node's candles into a fallback series): keep
   * the last answer until reads have said so for 30 s, so a blip does not tear the view down.
   */
  keep?: (last: T, next: T) => boolean
}

/**
 * `refresh()` asks for a read now. It never cancels one in flight: a busy market's stream asks
 * every few hundred ms, and cancelling would starve any read slower than that. A refresh during
 * a read gets one more read after it. A change of interval reschedules the next read without
 * cancelling either.
 */
export function useApi<T>(path: string | null, intervalMs = 0, options: ApiOptions<T> = {}): ApiState<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<ApiRequestError | Error | null>(null)
  const [loading, setLoading] = useState(!!path)
  const [redirectedTo, setRedirected] = useState<string | null>(null)
  const current = useRef(path)
  const last = useRef<T | null>(null)
  const keptSince = useRef<number | null>(null)
  const keep = useRef(options.keep)
  keep.current = options.keep
  const every = useRef(intervalMs)
  const runner = useRef<{ run: () => void; reschedule: () => void } | null>(null)

  useEffect(() => {
    current.current = path
    last.current = null
    keptSince.current = null
    setData(null)
    setError(null)
    setRedirected(null)
    setLoading(!!path)
  }, [path])

  useEffect(() => {
    if (!path) return
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false
    let again = false
    const schedule = () => {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (every.current <= 0 || ctrl.signal.aborted || inFlight) return
      const wait = () => {
        timer = setTimeout(() => (document.visibilityState === 'visible' ? run() : wait()), every.current)
      }
      wait()
    }
    const run = async () => {
      if (inFlight) {
        again = true
        return
      }
      inFlight = true
      if (timer) clearTimeout(timer)
      try {
        const r = await apiGet<T>(path, ctrl.signal)
        if (current.current !== path) return
        const prev = last.current
        if (prev !== null && keep.current?.(prev, r.data)) {
          if (keptSince.current === null) keptSince.current = Date.now()
          if (Date.now() - keptSince.current < KEEP_MS) return
        }
        keptSince.current = null
        last.current = r.data
        setData(r.data)
        setRedirected(r.redirectedTo)
        setError(null)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        if (current.current === path) setError(e as Error)
      } finally {
        inFlight = false
        if (!ctrl.signal.aborted) {
          if (current.current === path) setLoading(false)
          if (again) {
            again = false
            run()
          } else schedule()
        }
      }
    }
    runner.current = { run, reschedule: schedule }
    run()
    return () => {
      ctrl.abort()
      if (timer) clearTimeout(timer)
      runner.current = null
    }
  }, [path])

  useEffect(() => {
    if (every.current === intervalMs) return
    every.current = intervalMs
    runner.current?.reschedule()
  }, [intervalMs])

  const refresh = useCallback(() => runner.current?.run(), [])
  return { data, error, loading, redirectedTo, refresh }
}

/** Debounce a value (for quote requests as the user types). */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

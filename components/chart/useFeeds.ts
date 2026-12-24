'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { apiGet, ApiRequestError } from '@/lib/hooks/useApi'
import type { Bar } from '@/lib/chart/indicators'
import { feedKey, type Feed, type Need } from '@/lib/script/core'
import { about, group, intervalOf, nameOf, pathOf, servedFor } from '@/lib/script/feeds'
import type { CandleSeries } from '@/lib/types'

/** Candles a script reads besides the chart's, as the page shows them. */
export interface FeedSource {
  key: string
  /** "ETH-USD 4h" */
  name: string
  state: 'loading' | 'ready' | 'none'
  /** Where they come from, or why there are none. */
  note: string
}
/** What the chart shows: its API path, and whether its prices were converted to dollars. */
export interface Place {
  path: string
  usd: boolean
  label: string
}

interface Entry {
  feed: Feed | null
  note: string
  busy: boolean
  /** When to read it again, ms. */
  until: number
}

const LIMIT = 500
const LOOK_MS = 3_000

/**
 * Fetches the candles a script named with `higher` and `market` from this site's public API, and keeps
 * them current: bars of the chart's length every few seconds, longer ones when the next has closed. What
 * the API does not have stays missing, and says so.
 */
export function useFeeds(needs: Need[], place: Place | null, step: number, newest: number, active: boolean): { feeds: Record<string, Feed>; sources: FeedSource[]; waiting: boolean } {
  const cache = useRef(new Map<string, Entry>())
  const [version, setVersion] = useState(0)
  const key = needs.map(feedKey).join()
  const wanted = useMemo(() => {
    if (!place) return []
    const api = place.path.split('/').slice(0, 3).join('/')
    return needs.flatMap((need) => {
      const served = servedFor(need.seconds)
      if (!served) return []
      const own = need.market === ''
      return [{ need, served: served[1], key: feedKey(need), name: about(need, place.label), url: `${own ? place.path : api + pathOf(need.market)}/candles?interval=${served[0]}&limit=${LIMIT}${own && place.usd ? '&unit=usd' : ''}` }]
    })
  }, [key, place?.path, place?.usd, place?.label]) // eslint-disable-line react-hooks/exhaustive-deps

  // A new bar here is a new bar there.
  useEffect(() => {
    for (const w of wanted) if (w.need.seconds === step) Object.assign(cache.current.get(w.url) ?? {}, { until: 0 })
  }, [newest]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active || !wanted.length) return
    let stop = false
    const load = async (w: (typeof wanted)[number]) => {
      const had = cache.current.get(w.url)
      const e: Entry = { feed: had?.feed ?? null, note: had?.note ?? '', busy: true, until: 0 }
      cache.current.set(w.url, e)
      try {
        const { data } = await apiGet<CandleSeries>(w.url)
        const bars: Bar[] = data.candles.map((c) => ({ t: c.t, o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: +c.v }))
        const { seconds } = w.need
        // An empty answer from the exchanges behind an index is usually a passing one.
        if (bars.length) e.feed = { bars: seconds === w.served ? bars : group(bars, seconds, w.served), asOf: data.asOf }
        e.note = bars.length ? data.label : e.feed ? e.note : `There are no candles for ${w.name}.`
        const now = Date.now()
        const next = Math.ceil(data.asOf / seconds) * seconds * 1_000
        e.until = !bars.length ? now + 15_000 : seconds === step ? now + 15_000 : Math.min(Math.max(next + 4_000, now + 20_000), now + 600_000)
      } catch (x) {
        const gone = x instanceof ApiRequestError && x.status >= 400 && x.status < 500 && x.status !== 429
        e.note = e.feed ? e.note : gone ? `There is no ${w.need.market ? nameOf(w.need.market) : 'such'} market here.` : `${w.name} did not load. Trying again.`
        e.until = Date.now() + (gone ? 120_000 : 15_000)
      }
      e.busy = false
      setVersion((n) => n + 1)
    }
    const look = () => {
      if (stop || document.visibilityState !== 'visible') return
      for (const w of wanted) {
        const e = cache.current.get(w.url)
        if (!e || (!e.busy && Date.now() >= e.until)) void load(w)
      }
    }
    look()
    const id = setInterval(look, LOOK_MS)
    return () => {
      stop = true
      clearInterval(id)
    }
  }, [active, wanted, step, newest])

  return useMemo(() => {
    const feeds: Record<string, Feed> = {}
    const sources = wanted.map((w): FeedSource => {
      const e = cache.current.get(w.url)
      if (e?.feed) feeds[w.key] = e.feed
      const made = w.need.seconds === w.served ? '' : `, put together from ${intervalOf(w.served)} bars`
      return { key: w.key, name: w.name, state: e?.feed ? 'ready' : e?.note ? 'none' : 'loading', note: e?.feed ? `${e.note}${made}` : (e?.note ?? '') }
    })
    return { feeds, sources, waiting: sources.some((s) => s.state === 'loading') }
  }, [wanted, version])
}

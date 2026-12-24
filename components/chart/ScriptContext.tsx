'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Code2 } from 'lucide-react'
import { toast } from '@/components/notify/toast'
import { useTicket, type TicketPatch } from '@/components/trade/ticket/store'
import { notify } from '@/lib/alerts'
import type { Bar } from '@/lib/chart/indicators'
import { price as fmtPrice } from '@/lib/format'
import { EXAMPLES } from '@/lib/script/examples'
import { LIBRARIES, type Library } from '@/lib/script/library'
import { run, type Need, type RunOptions, type RunResult, type Signal } from '@/lib/script/run'
import { fromHash, librariesFor } from '@/lib/script/share'
import { sweep, type Tried } from '@/lib/script/sweep'
import type { Answer, Job } from '@/lib/script/worker'
import { useFeeds, type FeedSource, type Place } from './useFeeds'

type Value = number | boolean | string

export interface ScriptDoc {
  id: string
  name: string
  source: string
  /** Settings changed from their defaults, by name. */
  inputs: Record<string, Value>
  /** Libraries that came with it in a link, by name in lower case. */
  libs?: Record<string, string>
}

/** What the chart shows, as it hands it over. */
export interface Shown {
  bars: Bar[]
  interval: string
  forming: boolean
  /** Its API path, and whether its prices were converted to dollars. */
  path: string
  usd: boolean
}

export interface Costs {
  /** Taker fee per fill, percent. */
  fee: number
  /** Percent a market order gives away. */
  slippage: number
}

interface Scripts {
  mine: ScriptDoc[]
  current: ScriptDoc
  isExample: boolean
  open: (id: string) => void
  edit: (p: Partial<Pick<ScriptDoc, 'name' | 'source' | 'inputs'>>) => void
  /** Opens a new script of the trader's own, as given. */
  create: (from: Omit<ScriptDoc, 'id' | 'inputs'> & { inputs?: ScriptDoc['inputs'] }) => void
  remove: (id: string) => void
  onChart: boolean
  setOnChart: (v: boolean) => void
  costs: Costs
  setCosts: (c: Costs) => void
  /** Libraries `use` finds: this trader's other scripts, those that came with this one, and the built-in ones. */
  libraries: Library[]
  /** The text of those this script uses that are not built in, for a link to carry. */
  carried: Record<string, string>
  /** Candles it reads besides the chart's, and whether any are still on their way. */
  sources: FeedSource[]
  waiting: boolean
  /** The last run and the bars it covered. */
  out: { result: RunResult; bars: Bar[] } | null
  interval: string
  /** This site's API for the network on screen: "/api/v1". */
  api: string | null
  running: boolean
  /** Perps can open shorts; on spot a sell only closes. */
  shorts: boolean
  /** The chart hands over what it shows. */
  publish: (s: Shown, settled: boolean) => void
  /** The test run once for each value of a setting; null when it cannot be. */
  tryValues: (name: string, values: Value[]) => Promise<Tried[] | null>
  /** The editor is on screen: keep results coming even when they are not on the chart. */
  setWatching: (v: boolean) => void
  /** Copy a signal into the order form. It is the trader who sends it. */
  fill: (s: Signal) => void
  /** Grows by one when a link brings a script, for the page to show the editor. */
  arrived: number
}

const Ctx = createContext<Scripts | null>(null)
export const useScripts = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error('useScripts needs a ScriptProvider')
  return s
}

const KEY = 'qrdx-trade:scripts'
const LIMIT_MS = 4_000
const SWEEP_MS = 20_000
const NO_NEEDS: Need[] = []
const fromExample = (id: string): ScriptDoc | null => {
  const e = EXAMPLES.find((x) => x.id === id)
  return e ? { id: e.id, name: e.name, source: e.source, inputs: {} } : null
}

interface Saved {
  mine: ScriptDoc[]
  current: string
  onChart: boolean
  /** Settings changed on an example that is otherwise untouched. */
  inputs: Record<string, Value>
  costs: Costs | null
}
function read(): Saved {
  const none: Saved = { mine: [], current: EXAMPLES[0].id, onChart: false, inputs: {}, costs: null }
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    if (!s) return none
    const mine = (Array.isArray(s.mine) ? s.mine : []).filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string' && typeof d.source === 'string').map((d) => ({ id: d.id, name: d.name, source: d.source, inputs: d.inputs && typeof d.inputs === 'object' ? d.inputs : {}, ...(d.libs && typeof d.libs === 'object' ? { libs: d.libs } : {}) }))
    const costs = s.costs && Number.isFinite(s.costs.fee) && Number.isFinite(s.costs.slippage) ? s.costs : null
    return { mine, current: typeof s.current === 'string' ? s.current : none.current, onChart: s.onChart === true, inputs: s.inputs && typeof s.inputs === 'object' ? s.inputs : {}, costs }
  } catch {
    return none
  }
}

const here = ({ source, bars, opts, tries, id }: Job): Answer => (tries ? { id, tried: sweep(source, bars, opts, tries.name, tries.values) } : { id, result: run(source, bars, opts) })

/** Runs in a worker, one job at a time; one that takes too long is stopped with the worker. Null: a later job took its place. */
function useRunner(limit: number) {
  const worker = useRef<Worker | null | undefined>(undefined)
  const seq = useRef(0)
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = undefined
    },
    []
  )
  return useCallback(
    (job: Omit<Job, 'id'>): Promise<Answer | 'late' | null> => {
      const id = ++seq.current
      if (worker.current === undefined) {
        try {
          worker.current = new Worker(new URL('../../lib/script/worker.ts', import.meta.url))
        } catch {
          worker.current = null
        }
      }
      const w = worker.current
      // Without workers it runs here: its work is bounded either way (lib/script/run.ts).
      if (!w) return Promise.resolve(here({ ...job, id }))
      return new Promise((resolve) => {
        const done = (r: Answer | 'late') => {
          clearTimeout(timer)
          w.removeEventListener('message', hear)
          w.removeEventListener('error', broke)
          resolve(id === seq.current ? r : null)
        }
        const hear = (e: MessageEvent<Answer>) => e.data.id === id && done(e.data)
        const broke = () => {
          w.terminate()
          worker.current = null
          done(here({ ...job, id }))
        }
        const timer = setTimeout(() => {
          w.terminate()
          worker.current = undefined
          done('late')
        }, limit)
        w.addEventListener('message', hear)
        w.addEventListener('error', broke)
        w.postMessage({ ...job, id } satisfies Job)
      })
    },
    [limit]
  )
}

export function ScriptProvider({ children, shorts, defaultFee, market }: { children: ReactNode; shorts: boolean; defaultFee: number; market: string }) {
  const ticket = useTicket()
  const [saved, setSaved] = useState<Saved>({ mine: [], current: EXAMPLES[0].id, onChart: false, inputs: {}, costs: null })
  const loaded = useRef(false)
  useEffect(() => {
    setSaved(read())
    loaded.current = true
  }, [])
  const change = useCallback((fn: (s: Saved) => Saved) => {
    setSaved((s) => {
      const next = fn(s)
      try {
        if (loaded.current) localStorage.setItem(KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  }, [])

  const example = fromExample(saved.current)
  const own = saved.mine.find((d) => d.id === saved.current)
  const current = own ?? (example ? { ...example, inputs: saved.inputs } : fromExample(EXAMPLES[0].id)!)
  const costs = saved.costs ?? { fee: defaultFee, slippage: 0.05 }

  const open = useCallback((id: string) => change((s) => ({ ...s, current: id, inputs: {} })), [change])
  const create = useCallback<Scripts['create']>(
    ({ name, source, inputs = {}, libs }) =>
      change((s) => {
        const id = `s${Date.now().toString(36)}`
        // A name is how other scripts use it, so two do not share one.
        const names = new Set(s.mine.map((d) => d.name.toLowerCase()))
        let own = name
        for (let k = 2; names.has(own.toLowerCase()); k++) own = `${name} ${k}`
        return { ...s, mine: [{ id, name: own, source, inputs, ...(libs ? { libs } : {}) }, ...s.mine], current: id }
      }),
    [change]
  )
  const remove = useCallback((id: string) => change((s) => ({ ...s, mine: s.mine.filter((d) => d.id !== id), current: s.current === id ? EXAMPLES[0].id : s.current, inputs: {} })), [change])
  const edit = useCallback(
    (p: Partial<Pick<ScriptDoc, 'name' | 'source' | 'inputs'>>) =>
      change((s) => {
        if (s.mine.some((d) => d.id === s.current)) return { ...s, mine: s.mine.map((d) => (d.id === s.current ? { ...d, ...p } : d)) }
        const ex = fromExample(s.current) ?? fromExample(EXAMPLES[0].id)!
        // Turning an example's settings keeps it an example; changing its text makes a copy of yours.
        if (p.source === undefined && p.name === undefined) return { ...s, inputs: p.inputs ?? {} }
        const id = `s${Date.now().toString(36)}`
        return { ...s, mine: [{ ...ex, inputs: s.inputs, name: `${ex.name}, edited`, ...p, id }, ...s.mine], current: id, inputs: {} }
      }),
    [change]
  )

  // A script in the link (lib/script/share.ts; the docs' “Open in Trade”): into the editor, never straight onto the chart.
  const [arrived, setArrived] = useState(0)
  useEffect(() => {
    const read = async () => {
      if (!location.hash.includes('script=')) return
      const got = await fromHash(location.hash)
      history.replaceState(history.state, '', location.pathname + location.search)
      if (!got) return void toast({ icon: <Code2 className="h-3.5 w-3.5" />, title: 'That link’s script could not be read', body: 'It may have been cut short. Ask for it again.', ttl: 8_000 })
      change((s) => {
        const libs = JSON.stringify(got.libs ?? {})
        const known = s.mine.find((d) => d.source === got.source && JSON.stringify(d.libs ?? {}) === libs) ?? EXAMPLES.find((e) => e.source === got.source)
        if (known) return { ...s, current: known.id, inputs: {}, onChart: false }
        const id = `s${Date.now().toString(36)}`
        return { ...s, mine: [{ id, ...got, inputs: {} }, ...s.mine], current: id, inputs: {}, onChart: false }
      })
      setArrived((n) => n + 1)
      toast({ icon: <Code2 className="h-3.5 w-3.5" />, title: `Opened “${got.name}”`, body: 'Read it, then switch it on with On chart.', ttl: 8_000 })
    }
    void read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [change])

  // ── What the chart shows, handed over at most once a second between bars ──
  const [feed, setFeed] = useState<Shown | null>(null)
  const held = useRef<{ timer: ReturnType<typeof setTimeout> | null; last: number; next: Shown | null }>({ timer: null, last: 0, next: null })
  const publish = useCallback((s: Shown, settled: boolean) => {
    const h = held.current
    h.next = s
    const push = () => {
      h.timer = null
      h.last = Date.now()
      setFeed(h.next)
    }
    if (settled || Date.now() - h.last > 1_000) {
      if (h.timer) clearTimeout(h.timer)
      push()
    } else h.timer ??= setTimeout(push, 1_000 - (Date.now() - h.last))
  }, [])
  useEffect(() => () => void (held.current.timer && clearTimeout(held.current.timer)), [])

  const [watching, setWatching] = useState(false)
  const [out, setOut] = useState<Scripts['out']>(null)
  const [running, setRunning] = useState(false)
  const go = useRunner(LIMIT_MS)
  const tryOut = useRunner(SWEEP_MS)
  const active = saved.onChart || watching
  const inputsKey = JSON.stringify(current.inputs)

  // ── Libraries: other scripts by their names, and those that came in the link ──
  const ownLibs = useMemo(() => Object.fromEntries([...saved.mine].reverse().map((d) => [d.name.trim().toLowerCase(), d.source])), [saved.mine])
  const known = useMemo(() => ({ ...ownLibs, ...current.libs }), [ownLibs, current.libs])
  const libraries = useMemo<Library[]>(() => {
    const own = Object.entries(known).filter(([n, src]) => n && src !== current.source && /^fn\s/m.test(src))
    return [...own.map(([name, source]) => ({ name, about: name in ownLibs ? 'Your script' : 'Came with this script', source })), ...LIBRARIES.filter((l) => !(l.name in known))]
  }, [known, ownLibs, current.source])
  const carriedKey = JSON.stringify(librariesFor(current.source, known))
  const carried = useMemo(() => JSON.parse(carriedKey) as Record<string, string>, [carriedKey])

  // ── Candles it reads besides the chart's ──
  const needs = out?.result.needs ?? NO_NEEDS
  const place = useMemo<Place | null>(() => (feed ? { path: feed.path, usd: feed.usd, label: market } : null), [feed?.path, feed?.usd, market]) // eslint-disable-line react-hooks/exhaustive-deps
  const step = feed && feed.bars.length > 1 && feed.bars[0].at === undefined ? feed.bars.slice(1).reduce((m, b, i) => Math.min(m, b.t - feed.bars[i].t), Infinity) : 0
  const { feeds, sources, waiting } = useFeeds(needs, place, step, feed?.bars[feed.bars.length - 1]?.t ?? 0, active)

  const opts = useMemo<RunOptions>(
    () => ({ inputs: current.inputs, fee: costs.fee / 100, slippageBps: costs.slippage * 100, shorts, forming: feed?.forming, libraries: carried, feeds }),
    [inputsKey, costs.fee, costs.slippage, shorts, feed?.forming, carried, feeds] // eslint-disable-line react-hooks/exhaustive-deps
  )
  useEffect(() => {
    if (!active || !feed?.bars.length) return
    let stop = false
    setRunning(true)
    // Typing settles before it runs.
    const t = setTimeout(async () => {
      const got = await go({ source: current.source, bars: feed.bars, opts })
      if (stop) return
      setRunning(false)
      if (!got) return
      const result = got === 'late' ? { ...run('', []), ok: false, error: { message: 'This script took longer than 4 seconds, so it was stopped.', line: 1 } } : 'result' in got ? got.result : null
      if (result) setOut({ result, bars: feed.bars })
    }, 120)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [active, feed, current.source, opts, go])
  const tryValues = useCallback<Scripts['tryValues']>(
    async (name, values) => {
      if (!feed?.bars.length || !values.length) return null
      const got = await tryOut({ source: current.source, bars: feed.bars, opts, tries: { name, values } })
      return got && got !== 'late' && 'tried' in got ? got.tried : null
    },
    [feed, current.source, opts, tryOut]
  )

  const fill = useCallback(
    (s: Signal) => {
      const at = String(Number(s.price.toPrecision(7)))
      // An order that waits goes in as one: a limit for a better price, a stop for a worse one.
      const how: TicketPatch = s.waits === 'trigger' ? { kind: 'stop', trigger: at } : s.waits === 'limit' || s.side !== 'close' ? { kind: 'limit', price: at } : { kind: 'market' }
      // A short is closed by buying. Reduce only, so that a close can never open the other side.
      const p: TicketPatch = s.side === 'close' ? { ...how, side: s.closes === 'short' ? 'buy' : 'sell', reduceOnly: true } : { ...how, side: s.side, reduceOnly: false }
      if (s.side !== 'close') {
        if (s.target !== null) p.tp = String(Number(s.target.toPrecision(7)))
        if (s.stop !== null) p.sl = String(Number(s.stop.toPrecision(7)))
      }
      ticket.patch(p)
    },
    [ticket]
  )

  // A signal on a bar that closed while the script was on the chart: say so, once. It places nothing.
  const said = useRef<{ key: string; from: number; done: Set<string> } | null>(null)
  useEffect(() => {
    // Until every candle it reads has arrived, what it says is not yet what it means.
    if (!saved.onChart || !out?.result.ok || !feed || waiting) return
    const key = `${market}|${feed.interval}|${current.id}|${current.source}|${inputsKey}|${carriedKey}`
    const closed = out.bars[out.bars.length - (feed.forming ? 2 : 1)]?.t ?? 0
    if (said.current?.key !== key) said.current = { key, from: closed, done: new Set() }
    const { from, done } = said.current
    const fresh = (t: number, what: string) => t > from && t <= closed && !done.has(`${t}|${what}`) && !!done.add(`${t}|${what}`)
    for (const s of out.result.signals) {
      if (!fresh(s.t, `${s.side}|${s.label}`)) continue
      const word = s.side === 'close' ? 'Close' : s.side === 'buy' ? 'Buy' : 'Sell'
      const title = `${current.name}: ${word.toLowerCase()} signal on ${market}`
      const body = `${s.label} ${s.waits ? `waiting at ${fmtPrice(String(s.price), s.price)}` : `at ${fmtPrice(String(s.price), s.price)}`}. No order was placed.`
      notify(title, body, `script-${s.t}-${s.side}`)
      toast({ icon: <Code2 className="h-3.5 w-3.5" />, title, body, tone: s.side === 'buy' ? 'bid' : 'ask', ttl: 30_000, action: { label: 'Fill ticket', run: () => fill(s) } })
    }
    for (const a of out.result.alerts) {
      if (!fresh(a.t, `alert|${a.text}`)) continue
      notify(`${current.name} on ${market}`, a.text, `script-alert-${a.t}`)
      toast({ icon: <Code2 className="h-3.5 w-3.5" />, title: `${current.name} on ${market}`, body: a.text, ttl: 20_000 })
    }
  }, [out, waiting]) // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<Scripts>(
    () => ({
      mine: saved.mine,
      current,
      isExample: !own,
      open,
      edit,
      create,
      remove,
      onChart: saved.onChart,
      setOnChart: (v) => change((s) => ({ ...s, onChart: v })),
      costs,
      setCosts: (c) => change((s) => ({ ...s, costs: c })),
      libraries,
      carried,
      sources,
      waiting,
      out: active ? out : null,
      interval: feed?.interval ?? '',
      api: feed ? feed.path.split('/').slice(0, 3).join('/') : null,
      running,
      shorts,
      publish,
      tryValues,
      setWatching,
      fill,
      arrived,
    }),
    [arrived, saved, out, libraries, carried, sources, waiting, tryValues, feed?.interval, feed?.path, running, active, shorts, open, edit, create, remove, change, publish, fill, defaultFee] // eslint-disable-line react-hooks/exhaustive-deps
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

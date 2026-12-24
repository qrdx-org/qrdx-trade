'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Code2 } from 'lucide-react'
import { toast } from '@/components/notify/toast'
import { useTicket, type TicketPatch } from '@/components/trade/ticket/store'
import { notify } from '@/lib/alerts'
import type { Bar } from '@/lib/chart/indicators'
import { price as fmtPrice } from '@/lib/format'
import { EXAMPLES } from '@/lib/script/examples'
import { run, type RunOptions, type RunResult, type Signal } from '@/lib/script/run'
import { fromHash } from '@/lib/script/share'

export interface ScriptDoc {
  id: string
  name: string
  source: string
  /** Settings changed from their defaults, by name. */
  inputs: Record<string, number | boolean>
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
  create: () => void
  remove: (id: string) => void
  onChart: boolean
  setOnChart: (v: boolean) => void
  costs: Costs
  setCosts: (c: Costs) => void
  /** The last run and the bars it covered. */
  out: { result: RunResult; bars: Bar[] } | null
  interval: string
  running: boolean
  /** Perps can open shorts; on spot a sell only closes. */
  shorts: boolean
  /** The chart hands over what it shows. */
  publish: (bars: Bar[], interval: string, forming: boolean, settled: boolean) => void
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
const fromExample = (id: string): ScriptDoc | null => {
  const e = EXAMPLES.find((x) => x.id === id)
  return e ? { id: e.id, name: e.name, source: e.source, inputs: {} } : null
}

interface Saved {
  mine: ScriptDoc[]
  current: string
  onChart: boolean
  /** Settings changed on an example that is otherwise untouched. */
  inputs: Record<string, number | boolean>
  costs: Costs | null
}
function read(): Saved {
  const none: Saved = { mine: [], current: EXAMPLES[0].id, onChart: false, inputs: {}, costs: null }
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    if (!s) return none
    const mine = (Array.isArray(s.mine) ? s.mine : []).filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string' && typeof d.source === 'string').map((d) => ({ ...d, inputs: d.inputs && typeof d.inputs === 'object' ? d.inputs : {} }))
    const costs = s.costs && Number.isFinite(s.costs.fee) && Number.isFinite(s.costs.slippage) ? s.costs : null
    return { mine, current: typeof s.current === 'string' ? s.current : none.current, onChart: s.onChart === true, inputs: s.inputs && typeof s.inputs === 'object' ? s.inputs : {}, costs }
  } catch {
    return none
  }
}

/** Runs in a worker, one job at a time; a script that takes too long is stopped with the worker. */
function useRunner() {
  const worker = useRef<Worker | null | undefined>(undefined)
  const seq = useRef(0)
  useEffect(() => () => worker.current?.terminate(), [])
  return useCallback((source: string, bars: Bar[], opts: RunOptions): Promise<RunResult | null> => {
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
    if (!w) return Promise.resolve(run(source, bars, opts))
    return new Promise((resolve) => {
      const done = (r: RunResult | null) => {
        clearTimeout(timer)
        w.removeEventListener('message', hear)
        w.removeEventListener('error', broke)
        resolve(id === seq.current ? r : null)
      }
      const hear = (e: MessageEvent<{ id: number; result: RunResult }>) => e.data.id === id && done(e.data.result)
      const broke = () => {
        w.terminate()
        worker.current = null
        done(run(source, bars, opts))
      }
      const timer = setTimeout(() => {
        w.terminate()
        worker.current = undefined
        done({ ...run('plot(close)', []), ok: false, error: { message: 'This script took longer than 4 seconds, so it was stopped.', line: 1 } })
      }, LIMIT_MS)
      w.addEventListener('message', hear)
      w.addEventListener('error', broke)
      w.postMessage({ id, source, bars, opts })
    })
  }, [])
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
  const create = useCallback(
    () =>
      change((s) => {
        const id = `s${Date.now().toString(36)}`
        return { ...s, mine: [{ id, name: 'Untitled', source: '// Draw something, or signal a trade.\nplot(ema(close, 20), "EMA 20")\n', inputs: {} }, ...s.mine], current: id }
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
        const known = s.mine.find((d) => d.source === got.source) ?? EXAMPLES.find((e) => e.source === got.source)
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
  const [feed, setFeed] = useState<{ bars: Bar[]; interval: string; forming: boolean } | null>(null)
  const held = useRef<{ timer: ReturnType<typeof setTimeout> | null; last: number; next: typeof feed }>({ timer: null, last: 0, next: null })
  const publish = useCallback((bars: Bar[], interval: string, forming: boolean, settled: boolean) => {
    const h = held.current
    h.next = { bars, interval, forming }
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
  const go = useRunner()
  const active = saved.onChart || watching
  const inputsKey = JSON.stringify(current.inputs)
  useEffect(() => {
    if (!active || !feed?.bars.length) return
    let stop = false
    setRunning(true)
    // Typing settles before it runs.
    const t = setTimeout(async () => {
      const result = await go(current.source, feed.bars, { inputs: current.inputs, fee: costs.fee / 100, slippageBps: costs.slippage * 100, shorts, forming: feed.forming })
      if (stop) return
      setRunning(false)
      if (result) setOut({ result, bars: feed.bars })
    }, 120)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [active, feed, current.source, inputsKey, costs.fee, costs.slippage, shorts, go]) // eslint-disable-line react-hooks/exhaustive-deps

  const fill = useCallback(
    (s: Signal) => {
      // A short is closed by buying. Reduce only, so that a close can never open the other side.
      const p: TicketPatch = s.side === 'close' ? { side: s.closes === 'short' ? 'buy' : 'sell', kind: 'market', reduceOnly: true } : { side: s.side, kind: 'limit', price: String(Number(s.price.toPrecision(7))), reduceOnly: false }
      if (s.side !== 'close') {
        if (s.target !== null) p.tp = String(Number(s.target.toPrecision(7)))
        if (s.stop !== null) p.sl = String(Number(s.stop.toPrecision(7)))
      }
      ticket.patch(p)
    },
    [ticket]
  )

  // A signal on a bar that closed while the script was on the chart: say so. It places nothing.
  const seen = useRef<{ key: string; t: number } | null>(null)
  useEffect(() => {
    if (!saved.onChart || !out?.result.ok || !feed) return
    const key = `${market}|${feed.interval}|${current.id}|${current.source}|${inputsKey}`
    const closed = out.bars[out.bars.length - (feed.forming ? 2 : 1)]?.t ?? 0
    const before = seen.current
    seen.current = { key, t: closed }
    if (!before || before.key !== key || closed <= before.t) return
    for (const s of out.result.signals.filter((x) => x.t > before.t && x.t <= closed)) {
      const word = s.side === 'close' ? 'Close' : s.side === 'buy' ? 'Buy' : 'Sell'
      const title = `${current.name}: ${word.toLowerCase()} signal on ${market}`
      const body = `${s.label} at ${fmtPrice(String(s.price), s.price)}. No order was placed.`
      notify(title, body, `script-${s.t}`)
      toast({ icon: <Code2 className="h-3.5 w-3.5" />, title, body, tone: s.side === 'buy' ? 'bid' : 'ask', ttl: 30_000, action: { label: 'Fill ticket', run: () => fill(s) } })
    }
    for (const a of out.result.alerts.filter((x) => x.t > before.t)) {
      notify(`${current.name} on ${market}`, a.text, `script-alert-${a.t}`)
      toast({ icon: <Code2 className="h-3.5 w-3.5" />, title: `${current.name} on ${market}`, body: a.text, ttl: 20_000 })
    }
  }, [out]) // eslint-disable-line react-hooks/exhaustive-deps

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
      out: active ? out : null,
      interval: feed?.interval ?? '',
      running,
      shorts,
      publish,
      setWatching,
      fill,
      arrived,
    }),
    [arrived, saved, out, feed?.interval, running, active, shorts, open, edit, create, remove, change, publish, fill, defaultFee] // eslint-disable-line react-hooks/exhaustive-deps
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

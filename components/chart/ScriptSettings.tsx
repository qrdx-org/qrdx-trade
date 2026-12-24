'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, RotateCcw } from 'lucide-react'
import { Segment, Slider, Switch } from '@/components/motion'
import type { ScriptInput } from '@/lib/script/run'
import { valuesOf, type Tried } from '@/lib/script/sweep'
import { cn } from '@/lib/utils'
import { useScripts } from './ScriptContext'
import { signed, toneOf } from './ScriptResults'

type Value = ScriptInput['value']
const HEAD = 'font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground'
const said = (v: Value) => (typeof v === 'boolean' ? (v ? 'On' : 'Off') : String(v))

export function Settings() {
  const s = useScripts()
  const r = s.out?.result
  const inputs = r?.inputs ?? []
  const set = (name: string, v: Value) => s.edit({ inputs: { ...s.current.inputs, [name]: v } })
  const groups = [...new Set(inputs.map((i) => i.group ?? ''))]
  const changed = inputs.some((i) => i.value !== i.default)
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g} className="space-y-3">
          {g && <p className={HEAD}>{g}</p>}
          {inputs
            .filter((i) => (i.group ?? '') === g)
            .map((i) => (
              <Setting key={i.name} i={i} set={(v) => set(i.name, v)} tests={!!r?.report} />
            ))}
        </section>
      ))}
      {inputs.length === 0 && r?.ok && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Give a script settings with <code className="font-mono text-foreground">input(&quot;Length&quot;, 20, min: 2, max: 200)</code>.
        </p>
      )}
      {changed && (
        <button type="button" onClick={() => s.edit({ inputs: {} })} className="press flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground">
          <RotateCcw className="h-3 w-3" /> Back to the script’s own values
        </button>
      )}
      <div className="space-y-2 border-t pt-3 text-xs">
        <p className={HEAD}>Costs in the test</p>
        {(
          [
            ['fee', 'Fee per fill'],
            ['slippage', 'Slippage'],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex items-center justify-between">
            {label}
            <span className="field flex h-7 w-20 items-center px-2">
              <input
                key={s.costs[k]}
                defaultValue={s.costs[k]}
                inputMode="decimal"
                onBlur={(e) => {
                  const v = Number(e.target.value)
                  if (Number.isFinite(v) && v >= 0 && v <= 10) s.setCosts({ ...s.costs, [k]: v })
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="num w-full bg-transparent text-right text-[11px]"
              />
              <span className="ml-1 text-muted-foreground">%</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}

function Setting({ i, set, tests }: { i: ScriptInput; set: (v: Value) => void; tests: boolean }) {
  const [trying, setTrying] = useState(false)
  const { value } = i
  const values = tests ? valuesOf(i) : []
  // A few short choices fit side by side; more go in a list.
  const row = i.options && i.options.length <= 5 && i.options.join('').length <= 18
  return (
    <div className="text-xs">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <span className="min-w-0" title={i.about}>
          {i.name}
        </span>
        {typeof value === 'boolean' ? (
          <Switch small checked={value} onChange={set} label={i.name} />
        ) : i.options ? (
          row ? (
            <Segment size="xs" label={i.name} value={String(value)} options={i.options.map((o) => ({ value: o, label: o }))} onChange={set} />
          ) : (
            <span className="field relative flex h-7 max-w-40 items-center">
              <select aria-label={i.name} value={String(value)} onChange={(e) => set(e.target.value)} className="h-full w-full appearance-none bg-transparent pl-2 pr-6 text-[11px] outline-none [&_option]:bg-popover">
                {i.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-muted-foreground" />
            </span>
          )
        ) : (
          <input
            aria-label={i.name}
            key={`${i.name}:${value}`}
            defaultValue={String(value)}
            inputMode={typeof value === 'number' ? 'decimal' : 'text'}
            maxLength={typeof value === 'number' ? 20 : 60}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (typeof value === 'string') {
                if (v && v !== value) set(v)
              } else if (v !== '' && Number.isFinite(Number(v)) && Number(v) !== value) set(Number(v))
              else e.target.value = String(value)
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={cn('field h-7 px-2 text-right text-[11px] outline-none', typeof value === 'number' ? 'num w-20' : 'w-32')}
          />
        )}
      </div>
      {i.about && <p className="-mt-0.5 mb-1 text-[11px] leading-snug text-muted-foreground">{i.about}</p>}
      {typeof value === 'number' && i.min !== undefined && i.max !== undefined && <Slider label={i.name} min={i.min} max={i.max} step={i.step ?? (Number.isInteger(i.default) && Number.isInteger(i.min) ? 1 : (i.max - i.min) / 100)} value={value} onChange={(v) => set(Number(v.toPrecision(6)))} />}
      {values.length > 1 && (
        <button type="button" aria-expanded={trying} onClick={() => setTrying(!trying)} className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground">
          Try {typeof i.default === 'number' ? 'a range' : 'each'} <ChevronDown className={cn('h-3 w-3 transition-transform duration-300', trying && 'rotate-180')} />
        </button>
      )}
      {trying && <Range i={i} values={values} set={set} />}
    </div>
  )
}

/** The whole test at each value of one setting. Each bar is a run; choosing one sets it. */
function Range({ i, values, set }: { i: ScriptInput; values: Value[]; set: (v: Value) => void }) {
  const s = useScripts()
  const [tried, setTried] = useState<Tried[] | null | 'none'>(null)
  const [at, setAt] = useState<number | null>(null)
  const { tryValues, waiting } = s
  // One pass for the script as it stands; bars that arrive while reading do not start it again.
  const latest = useRef(tryValues)
  latest.current = tryValues
  const key = JSON.stringify([s.current.source, { ...s.current.inputs, [i.name]: 0 }, s.costs, s.interval, values, waiting])
  useEffect(() => {
    if (waiting) return
    let stop = false
    const t = setTimeout(async () => {
      const got = await latest.current(i.name, values)
      if (!stop) setTried(got ?? 'none')
    }, 200)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (tried === 'none') return <p className="mt-1 text-[11px] text-muted-foreground">It could not be tried: the script stops, signals nothing, or takes too long at some values.</p>
  if (!tried) return <div className="sheen mt-1.5 h-16 rounded-lg" aria-label="Trying each value" />
  const [lo, hi] = [Math.min(0, ...tried.map((t) => t.net)), Math.max(0, ...tried.map((t) => t.net))]
  const span = hi - lo || 1
  const nearest = tried.reduce((b, t, k) => (typeof t.value === 'number' && typeof i.value === 'number' ? (Math.abs(t.value - i.value) < Math.abs((tried[b].value as number) - i.value) ? k : b) : t.value === i.value ? k : b), 0)
  const now = tried[at ?? nearest]
  return (
    <div className="mt-1.5 rounded-lg border px-2.5 pb-2 pt-2" onPointerLeave={() => setAt(null)}>
      <p className="num flex justify-between gap-2 text-[11px]">
        <span>
          {i.name} {said(now.value)}
        </span>
        <span className="text-muted-foreground">
          <span className={toneOf(now.net)}>{signed(now.net)}</span>, {now.trades} trade{now.trades === 1 ? '' : 's'}, fell {now.maxDrawdown.toFixed(1)}%
        </span>
      </p>
      <div className="relative mt-1.5 flex h-14 gap-[2px]" role="group" aria-label={`Net result at each value of ${i.name}`}>
        <span aria-hidden className="absolute inset-x-0 h-px bg-foreground/25" style={{ top: `${(hi / span) * 100}%` }} />
        {tried.map((t, k) => (
          <button
            key={String(t.value)}
            type="button"
            aria-label={`${said(t.value)}: ${signed(t.net)}, ${t.trades} trades`}
            aria-pressed={k === nearest}
            onPointerEnter={() => setAt(k)}
            onFocus={() => setAt(k)}
            onBlur={() => setAt(null)}
            onClick={() => set(t.value)}
            className={cn('relative min-w-0 flex-1 rounded-sm transition-colors', k === (at ?? nearest) && 'bg-foreground/[0.09]')}
          >
            <span className={cn('absolute inset-x-0 rounded-[2px]', t.net >= 0 ? 'bg-bid' : 'bg-ask', k !== nearest && 'opacity-55')} style={{ top: `${((hi - Math.max(0, t.net)) / span) * 100}%`, height: `max(1px, ${(Math.abs(t.net) / span) * 100}%)` }} />
          </button>
        ))}
      </div>
      <p className="num mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>{said(tried[0].value)}</span>
        <span>{said(tried[tried.length - 1].value)}</span>
      </p>
      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">Good results next to each other say more than one tall bar on its own.</p>
    </div>
  )
}

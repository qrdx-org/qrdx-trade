'use client'

import { useMemo, useState } from 'react'
import { Activity, AreaChart, BarChart2, Camera, CandlestickChart, Check, ChevronDown, Code2, Expand, LineChart, Plus, Search, Settings2, Shrink, SplitSquareVertical, Trash2, type LucideIcon } from 'lucide-react'
import { iconButton, Menu, MenuItem, Segment, Slider, Switch, Tip } from '@/components/motion'
import { checkedParams, INDICATORS, indicatorDef, type IndicatorInstance } from '@/lib/chart/indicators'
import { plotCss } from '@/lib/chart/theme'
import { INTERVALS, type ChartInterval } from '@/lib/hooks/useCandles'
import { isTickInterval, TICKS, type TickInterval } from '@/lib/live-candles'
import { cn } from '@/lib/utils'

export type ChartKind = 'candles' | 'hollow' | 'bars' | 'line' | 'area' | 'baseline' | 'heikin'
const KINDS: { id: ChartKind; label: string; icon: LucideIcon; hint?: string }[] = [
  { id: 'candles', label: 'Candles', icon: CandlestickChart },
  { id: 'hollow', label: 'Hollow candles', icon: CandlestickChart },
  { id: 'bars', label: 'Bars', icon: BarChart2 },
  { id: 'line', label: 'Line', icon: LineChart },
  { id: 'area', label: 'Area', icon: AreaChart },
  { id: 'baseline', label: 'Baseline', icon: SplitSquareVertical, hint: 'from the first bar' },
  { id: 'heikin', label: 'Heikin-Ashi', icon: Activity, hint: 'averaged' },
]
const TICK_INTERVALS = Object.keys(TICKS) as TickInterval[]
const label = (i: ChartInterval) => (isTickInterval(i) ? `${TICKS[i]}T` : i)
const COLORS = ['fg', 'warn', 'muted', 'bid', 'ask']

export function ChartToolbar({
  interval,
  setInterval,
  kind,
  setKind,
  indicators,
  setIndicators,
  volume,
  setVolume,
  unit,
  scriptOn,
  onScripts,
  onShot,
  focus,
  setFocus,
}: {
  interval: ChartInterval
  setInterval: (i: ChartInterval) => void
  kind: ChartKind
  setKind: (k: ChartKind) => void
  indicators: IndicatorInstance[]
  setIndicators: (i: IndicatorInstance[]) => void
  volume: boolean
  setVolume: (v: boolean) => void
  unit: { value: 'quote' | 'usd'; quote: string; set: (u: 'quote' | 'usd') => void } | null
  scriptOn: boolean
  onScripts: () => void
  onShot: () => void
  focus: boolean
  setFocus: (v: boolean) => void
}) {
  const Kind = KINDS.find((k) => k.id === kind)!
  return (
    <div className="@container flex h-10 shrink-0 items-center gap-1 border-b px-2">
      <div className="no-bar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [mask-image:linear-gradient(to_right,#000_calc(100%-14px),transparent)]">
        <Segment
          label="Interval"
          size="xs"
          quiet
          value={interval}
          onChange={setInterval}
          options={[...INTERVALS, ...TICK_INTERVALS].map((i) => ({ value: i as ChartInterval, label: isTickInterval(i) ? <span title={`A bar every ${TICKS[i]} trades`}>{label(i)}</span> : i }))}
          className="shrink-0"
        />
        <Divider />
        <Menu
          label="Chart style"
          trigger={
            <button type="button" aria-label={`Chart style: ${Kind.label}`} className={cn(iconButton(), 'w-auto gap-1 px-1.5')}>
              <Kind.icon /> <ChevronDown className="!h-3 !w-3 opacity-60" />
            </button>
          }
        >
          {(close) => (
            <div className="w-56">
              {KINDS.map((k) => (
                <MenuItem key={k.id} icon={<k.icon />} active={kind === k.id} hint={kind === k.id ? <Check className="h-3.5 w-3.5" /> : k.hint} onClick={() => (setKind(k.id), close())}>
                  {k.label}
                </MenuItem>
              ))}
              <div className="mt-1 flex items-center justify-between border-t px-2.5 pb-1 pt-2.5 text-xs">
                Volume <Switch small checked={volume} onChange={setVolume} label="Show volume" />
              </div>
            </div>
          )}
        </Menu>
        <IndicatorMenu indicators={indicators} setIndicators={setIndicators} />
        <button type="button" onClick={onScripts} className={cn('press flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground', scriptOn && 'text-foreground')}>
          <Code2 className="h-3.5 w-3.5" /> <span className="hidden @2xl:inline">Scripts</span>
          {scriptOn && <span className="h-1.5 w-1.5 rounded-full bg-bid" aria-label="A script is on the chart" />}
        </button>
      </div>
      {unit && (
        <Segment
          label="Price in"
          size="xs"
          value={unit.value}
          onChange={unit.set}
          options={[
            { value: 'quote', label: unit.quote },
            { value: 'usd', label: <span title="Each candle at its quote’s price in dollars">USD</span> },
          ]}
          className="shrink-0"
        />
      )}
      <Tip text="Save a picture of the chart">
        <button type="button" onClick={onShot} aria-label="Save a picture of the chart" className={iconButton()}>
          <Camera />
        </button>
      </Tip>
      <Tip text={focus ? 'Back to the terminal' : 'Fill the screen'} keys={focus ? 'Esc' : undefined}>
        <button type="button" onClick={() => setFocus(!focus)} aria-label={focus ? 'Back to the terminal' : 'Fill the screen with the chart'} className={iconButton()}>
          {focus ? <Shrink /> : <Expand />}
        </button>
      </Tip>
    </div>
  )
}

const Divider = () => <span className="mx-0.5 h-4 w-px shrink-0 bg-border" />

/** Find an indicator, add it, and set the ones that are on. */
function IndicatorMenu({ indicators, setIndicators }: { indicators: IndicatorInstance[]; setIndicators: (i: IndicatorInstance[]) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const found = useMemo(() => {
    const n = q.trim().toLowerCase()
    return INDICATORS.filter((d) => !n || `${d.name} ${d.short} ${d.about}`.toLowerCase().includes(n))
  }, [q])
  const add = (type: string) => {
    const def = indicatorDef(type)!
    const id = `${type}-${Date.now().toString(36)}`
    // A second line on the price gets the next colour, so the two can be told apart.
    const used = indicators.filter((i) => indicatorDef(i.type)?.group === 'On price').length
    const params = checkedParams(def, undefined)
    const twin = indicators.filter((i) => i.type === type).length
    if (twin && params.n) params.n = Math.min(500, params.n * (twin + 1))
    setIndicators([...indicators, { id, type, params, ...(def.group === 'On price' && def.params.length === 1 && type !== 'donchian' ? { color: COLORS[used % COLORS.length] } : {}) }])
    setOpen(def.params.length ? id : null)
  }
  const edit = (id: string, p: Partial<IndicatorInstance>) => setIndicators(indicators.map((i) => (i.id === id ? { ...i, ...p } : i)))
  return (
    <Menu
      label="Indicators"
      onOpenChange={(o) => !o && setQ('')}
      className="w-[21rem] max-w-[calc(100vw-1rem)] p-0"
      trigger={
        <button type="button" className="press flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground">
          <Activity className="h-3.5 w-3.5" /> <span className="hidden @2xl:inline">Indicators</span>
          {indicators.length > 0 && <span className="num rounded-full bg-foreground/10 px-1.5 text-[10px] leading-4 text-foreground">{indicators.length}</span>}
        </button>
      }
    >
      <label className="flex h-10 items-center gap-2 border-b px-3">
        <Search className="h-3.5 w-3.5 text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an indicator" className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground" />
      </label>
      <div className="max-h-[min(26rem,60vh)] overflow-y-auto p-1.5">
        {!q && indicators.length > 0 && (
          <>
            <p className="px-2.5 pb-1 pt-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">On the chart</p>
            {indicators.map((ind) => {
              const def = indicatorDef(ind.type)!
              const expanded = open === ind.id
              return (
                <div key={ind.id} className={cn('rounded-lg', expanded && 'bg-foreground/[0.04]')}>
                  <div className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
                    <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: plotCss(ind.color ?? 'fg') }} />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {def.short} <span className="num font-normal text-muted-foreground">{def.params.map((p) => ind.params[p.key]).join(' · ')}</span>
                    </span>
                    {(def.params.length > 0 || def.group === 'On price') && (
                      <button type="button" aria-label={`Settings of ${def.short}`} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : ind.id)} className={cn(iconButton(), 'h-6 w-6')}>
                        <Settings2 />
                      </button>
                    )}
                    <button type="button" aria-label={`Remove ${def.short}`} onClick={() => setIndicators(indicators.filter((i) => i.id !== ind.id))} className={cn(iconButton(), 'h-6 w-6 hover:text-ask')}>
                      <Trash2 />
                    </button>
                  </div>
                  {expanded && (
                    <div className="pop pop-up space-y-2 px-2.5 pb-3">
                      {def.params.map((p) => (
                        <div key={p.key} className="grid grid-cols-[5.5rem_1fr_3.25rem] items-center gap-2 text-[11px]">
                          <span className="text-muted-foreground">{p.label}</span>
                          <Slider label={p.label} min={p.min} max={Math.min(p.max, Math.max(p.default * 5, 50))} step={p.step ?? 1} value={ind.params[p.key]} onChange={(v) => edit(ind.id, { params: checkedParams(def, { ...ind.params, [p.key]: v }) })} />
                          <input
                            aria-label={p.label}
                            value={ind.params[p.key]}
                            onChange={(e) => edit(ind.id, { params: checkedParams(def, { ...ind.params, [p.key]: e.target.value }) })}
                            inputMode="decimal"
                            className="num field h-7 w-full px-2 text-right text-[11px] outline-none"
                          />
                        </div>
                      ))}
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="w-[5.5rem] text-muted-foreground">Colour</span>
                        {COLORS.map((c) => (
                          <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={(ind.color ?? 'fg') === c} onClick={() => edit(ind.id, { color: c })} className={cn('press h-5 w-5 rounded-full border-2 border-popover ring-1 ring-transparent', (ind.color ?? 'fg') === c && 'ring-foreground')} style={{ background: plotCss(c) }} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
            <div className="mx-2.5 my-1.5 h-px bg-border" />
          </>
        )}
        {(['On price', 'Below the chart'] as const).map((g) => {
          const list = found.filter((d) => d.group === g)
          return (
            list.length > 0 && (
              <div key={g}>
                <p className="px-2.5 pb-1 pt-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{g}</p>
                {list.map((d) => (
                  <button key={d.type} type="button" onClick={() => add(d.type)} className="group flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-foreground/[0.07] focus-visible:-outline-offset-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium">{d.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{d.about}</span>
                    </span>
                    <Plus className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-300 ease-out-expo group-hover:rotate-90 group-hover:text-foreground" />
                  </button>
                ))}
              </div>
            )
          )
        })}
        {!found.length && <p className="px-3 py-6 text-center text-xs text-muted-foreground">Nothing matches. You can write it yourself under Scripts.</p>}
      </div>
    </Menu>
  )
}

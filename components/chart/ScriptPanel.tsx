'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowUpRight, BookOpen, FileCode2, Plus, Search, Share2, Trash2, TriangleAlert } from 'lucide-react'
import { iconButton, LineTabs, Menu, Shimmer, Slider, Switch, Tip } from '@/components/motion'
import { price as fmtPrice } from '@/lib/format'
import { EXAMPLES } from '@/lib/script/examples'
import { highlight, type Token } from '@/lib/script/highlight'
import { FUNCTIONS, VARIABLES, type Report, type RunResult } from '@/lib/script/run'
import { toHash } from '@/lib/script/share'
import { docs } from '@/lib/links'
import { toast } from '@/components/notify/toast'
import { cn } from '@/lib/utils'
import { useScripts } from './ScriptContext'

/**
 * Write an indicator or a strategy over this chart's own bars. It draws on the chart, says how its
 * signals would have done, and can hand one to the order form. It never sends an order.
 */
export function ScriptPanel() {
  const s = useScripts()
  const { setWatching } = s
  useEffect(() => {
    setWatching(true)
    return () => setWatching(false)
  }, [setWatching])
  const [side, setSide] = useState<'results' | 'settings' | 'trades'>('results')
  const r = s.out?.result ?? null
  return (
    <div className="flex h-full min-h-[26rem] flex-col lg:min-h-0 lg:flex-row">
      <Library />
      <div className="flex min-h-56 min-w-0 flex-1 flex-col border-b lg:min-h-0 lg:border-b-0">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
          <input
            key={s.current.id}
            aria-label="Script name"
            defaultValue={s.current.name}
            onBlur={(e) => {
              const name = e.target.value.trim()
              if (name && name !== s.current.name) s.edit({ name })
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="min-w-0 flex-1 truncate rounded bg-transparent text-xs font-medium outline-none hover:bg-foreground/[0.05] focus:bg-foreground/[0.05]"
          />
          {s.isExample && <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:inline">Example. Editing makes a copy.</span>}
          <Reference />
          <Tip text="Copy a link that opens this script">
            <button
              type="button"
              aria-label="Copy a link to this script"
              onClick={async () => {
                const url = `${location.origin}${location.pathname}${await toHash(s.current)}`
                await navigator.clipboard.writeText(url).then(
                  () => toast({ title: 'Link copied', body: 'It holds the script itself. Whoever opens it sees the code before anything runs on their chart.', ttl: 6_000 }),
                  () => toast({ title: 'The browser did not allow copying', ttl: 5_000 })
                )
              }}
              className={iconButton()}
            >
              <Share2 />
            </button>
          </Tip>
          {!s.isExample && (
            <Tip text="Delete this script">
              <button type="button" aria-label="Delete this script" onClick={() => s.remove(s.current.id)} className={cn(iconButton(), 'hover:text-ask')}>
                <Trash2 />
              </button>
            </Tip>
          )}
          <label className="flex shrink-0 items-center gap-2 border-l pl-3 text-xs font-medium">
            On chart <Switch small checked={s.onChart} onChange={s.setOnChart} label="Show this script on the chart" />
          </label>
        </div>
        <Editor source={s.current.source} onChange={(source) => s.edit({ source })} result={r} />
      </div>
      <div className="flex w-full shrink-0 flex-col lg:w-[19rem] lg:border-l xl:w-[23rem]">
        <div className="flex h-9 shrink-0 items-center border-b">
          <LineTabs
            label="Script output"
            tabs={[
              { id: 'results', label: 'Results' },
              { id: 'trades', label: 'Trades', count: r?.report?.list.length },
              { id: 'settings', label: 'Settings', count: r?.inputs.length },
            ]}
            value={side}
            onChange={(v) => setSide(v as typeof side)}
            tabClassName="text-xs"
          />
          {s.running && <span className="ml-auto mr-3 h-1.5 w-1.5 animate-pulse rounded-full bg-foreground/60" aria-label="Running" />}
        </div>
        <div key={side} className="swap-in min-h-0 flex-1 overflow-y-auto p-3">
          {side === 'settings' ? <Settings /> : !r ? <Waiting /> : !r.ok ? <Failed r={r} /> : side === 'trades' ? <Trades r={r} /> : <Results r={r} />}
        </div>
      </div>
    </div>
  )
}

function Library() {
  const s = useScripts()
  const row = (id: string, name: string, hint?: string) => (
    <button
      key={id}
      type="button"
      onClick={() => s.open(id)}
      title={hint}
      className={cn('flex shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors lg:w-full', s.current.id === id ? 'bg-foreground/[0.08] font-medium text-foreground' : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground')}
    >
      <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-60" />
      <span className="truncate">{name}</span>
    </button>
  )
  return (
    <div className="no-bar flex shrink-0 gap-1 overflow-x-auto border-b p-2 lg:w-44 lg:flex-col lg:gap-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
      <button type="button" onClick={s.create} className="press flex shrink-0 items-center gap-2 rounded-md border border-dashed border-foreground/20 px-2 py-1.5 text-xs font-medium hover:border-foreground/50 lg:mb-2 lg:w-full">
        <Plus className="h-3.5 w-3.5" /> New script
      </button>
      {s.mine.length > 0 && <p className="hidden px-2 pb-1 pt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground lg:block">Yours</p>}
      {s.mine.map((d) => row(d.id, d.name))}
      <p className="hidden px-2 pb-1 pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground lg:block">Examples</p>
      {EXAMPLES.map((e) => row(e.id, e.name, e.about))}
    </div>
  )
}

const INK: Record<Token['kind'], string> = {
  comment: 'text-muted-foreground/80 italic',
  string: 'text-bid',
  number: 'text-warn',
  keyword: 'font-semibold text-foreground',
  function: 'text-foreground underline decoration-foreground/25 underline-offset-[3px]',
  series: 'text-foreground/90',
  plain: 'text-foreground/70',
}

/** A plain text area over its own coloured copy, so typing, undo and selection stay the browser's. */
function Editor({ source, onChange, result }: { source: string; onChange: (s: string) => void; result: RunResult | null }) {
  const area = useRef<HTMLTextAreaElement>(null)
  const back = useRef<HTMLDivElement>(null)
  // The text is this box's own while it is being typed, and follows the script when another opens.
  const [text, setText] = useState(source)
  const sent = useRef(source)
  useEffect(() => {
    if (source !== sent.current) {
      sent.current = source
      setText(source)
    }
  }, [source])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const type = (v: string) => {
    setText(v)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      sent.current = v
      onChange(v)
    }, 350)
  }
  const tokens = useMemo(() => highlight(text), [text])
  const lines = text.split('\n').length
  const bad = result && !result.ok && text === sent.current ? result.error : null
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden font-mono text-[12px] leading-[19px]">
      <div ref={back} aria-hidden className="absolute inset-0 overflow-hidden">
        <div className="flex min-h-full w-max min-w-full py-2">
          <div className="sticky left-0 w-10 shrink-0 select-none bg-card pr-2.5 text-right text-muted-foreground/50">
            {Array.from({ length: lines }, (_, i) => (
              <div key={i} className={cn(bad?.line === i + 1 && 'font-semibold text-ask')}>
                {i + 1}
              </div>
            ))}
          </div>
          <pre className="relative flex-1 whitespace-pre pr-6 font-mono">
            {bad && <span className="absolute inset-x-0 h-[19px] bg-ask/10" style={{ top: (bad.line - 1) * 19 }} />}
            {tokens.map((t, i) => (
              <span key={i} className={cn('relative', INK[t.kind])}>
                {t.text}
              </span>
            ))}
          </pre>
        </div>
      </div>
      <textarea
        ref={area}
        aria-label="Script"
        value={text}
        onChange={(e) => type(e.target.value)}
        onScroll={(e) => back.current?.scrollTo(e.currentTarget.scrollLeft, e.currentTarget.scrollTop)}
        onKeyDown={(e) => {
          const el = e.currentTarget
          if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault()
            document.execCommand('insertText', false, '  ')
          } else if (e.key === 'Enter') {
            // Keep the indent, and step in after a line that opens a block.
            const line = el.value.slice(0, el.selectionStart).split('\n').pop() ?? ''
            const indent = /^\s*/.exec(line)![0] + (/^\s*(if|else|for)\b/.test(line) ? '  ' : '')
            if (indent) {
              e.preventDefault()
              document.execCommand('insertText', false, `\n${indent}`)
            }
          } else if (e.key === 'Escape') el.blur()
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        wrap="off"
        className="absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent py-2 pl-10 pr-6 font-mono text-transparent caret-foreground outline-none selection:bg-foreground/20 selection:text-transparent"
        style={{ fontSize: 12, lineHeight: '19px' }}
      />
      {bad && (
        <div className="pop absolute inset-x-3 bottom-3 flex items-start gap-2 rounded-lg border border-ask/30 bg-popover/95 px-3 py-2 font-sans text-xs shadow-lg backdrop-blur">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ask" />
          <span>
            <span className="font-medium">Line {bad.line}.</span> {bad.message}
          </span>
        </div>
      )}
    </div>
  )
}

function Waiting() {
  return (
    <div className="space-y-3">
      <Shimmer className="h-14 w-full rounded-lg" />
      <Shimmer className="h-24 w-full rounded-lg" />
    </div>
  )
}

function Failed({ r }: { r: RunResult }) {
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      The script stopped at line {r.error?.line}. {r.error?.message}
    </p>
  )
}

const signed = (n: number, places = 2) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(places)}%`
const toneOf = (n: number) => (n > 0 ? 'text-bid' : n < 0 ? 'text-ask' : '')

function Results({ r }: { r: RunResult }) {
  const s = useScripts()
  const rep = r.report
  const last = r.signals[r.signals.length - 1]
  return (
    <div className="space-y-3">
      {r.warnings.map((w) => (
        <p key={w} className="flex gap-2 rounded-lg bg-warn/10 px-2.5 py-2 text-[11px] leading-relaxed">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-warn" /> {w}
        </p>
      ))}
      {!rep ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          This script draws {r.plots.length} line{r.plots.length === 1 ? '' : 's'}
          {r.marks.length ? ` and marked ${r.marks.length} bar${r.marks.length === 1 ? '' : 's'}` : ''}. Add <code className="font-mono text-foreground">buy()</code> and <code className="font-mono text-foreground">sell()</code> to test it as a strategy.
        </p>
      ) : (
        <>
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Net result</p>
              <p className={cn('num text-2xl font-medium leading-tight tracking-tight', toneOf(rep.net))}>{signed(rep.net)}</p>
            </div>
            <p className="num text-right text-[11px] leading-snug text-muted-foreground">
              holding instead
              <br />
              <span className="text-foreground">{signed(rep.hold)}</span>
            </p>
          </div>
          <Equity report={rep} />
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border bg-border text-[11px]">
            {(
              [
                ['Trades', String(rep.trades)],
                ['Won', rep.trades ? `${Math.round((rep.wins / rep.trades) * 100)}%` : 'None'],
                ['Profit factor', rep.profitFactor === null ? 'No losses' : rep.profitFactor.toFixed(2)],
                ['Worst fall', `−${rep.maxDrawdown.toFixed(2)}%`],
                ['Average', signed(rep.avg)],
                ['In a trade', `${Math.round(rep.exposure)}%`],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="bg-card px-2.5 py-2">
                <dt className="truncate text-muted-foreground">{k}</dt>
                <dd className="num mt-0.5 text-[13px] font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {last && (
            <div className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs">
              <span className="min-w-0">
                <span className={cn('font-medium', last.side === 'buy' ? 'text-bid' : last.side === 'sell' ? 'text-ask' : '')}>{last.label}</span>
                <span className="num text-muted-foreground">
                  {' '}
                  at {fmtPrice(String(last.price), last.price)}, {r.bars - 1 - last.bar} bar{r.bars - 1 - last.bar === 1 ? '' : 's'} ago
                </span>
              </span>
              <button type="button" onClick={() => s.fill(last)} className="press h-7 shrink-0 rounded-full bg-foreground px-3 text-[11px] font-medium text-background">
                Fill ticket
              </button>
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Tested on the {r.bars} {s.interval} bars this chart holds{rep.trades < 30 ? `, with ${rep.trades === 0 ? 'no finished trades' : `only ${rep.trades} trade${rep.trades === 1 ? '' : 's'}`}: too few to judge it by` : ''}. Signals fill at the next bar’s open after {s.costs.fee}% fees and {s.costs.slippage}% slippage{s.shorts ? '' : '; on spot a sell only closes'}. Past results do not repeat on demand.
          </p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">A script never sends an order. New signals show a note while it is on the chart, and you place the trade.</p>
        </>
      )}
    </div>
  )
}

/** The tested balance over the bars, in percent, against where it started. */
function Equity({ report }: { report: Report }) {
  const [W, H] = [300, 72]
  const [at, setAt] = useState<number | null>(null)
  const pts = report.equity
  const geo = useMemo(() => {
    if (pts.length < 2) return null
    const vs = pts.map((p) => p.v)
    const [lo, hi] = [Math.min(0, ...vs), Math.max(0, ...vs)]
    const span = hi - lo || 1
    const x = (i: number) => (i / (pts.length - 1)) * W
    const y = (v: number) => 4 + (1 - (v - lo) / span) * (H - 8)
    return { x, y, d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('') }
  }, [pts])
  if (!geo) return null
  const i = at ?? pts.length - 1
  return (
    <figure className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-[72px] w-full touch-none"
        role="img"
        aria-label={`Tested balance, ending ${signed(report.net)}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setAt(Math.min(pts.length - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))))
        }}
        onPointerLeave={() => setAt(null)}
      >
        <line x1={0} x2={W} y1={geo.y(0)} y2={geo.y(0)} className="stroke-foreground/20" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <path d={`${geo.d}L${W} ${geo.y(0)}L0 ${geo.y(0)}Z`} className="fill-foreground/[0.06]" />
        <path d={geo.d} fill="none" className="stroke-foreground" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {at !== null && <line x1={geo.x(at)} x2={geo.x(at)} y1={0} y2={H} className="stroke-foreground/40" vectorEffect="non-scaling-stroke" />}
      </svg>
      {at !== null && <figcaption className="num absolute right-0 top-0 rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background">{signed(pts[i].v)}</figcaption>}
    </figure>
  )
}

function Trades({ r }: { r: RunResult }) {
  const list = r.report?.list ?? []
  if (!list.length) return <p className="text-xs text-muted-foreground">{r.report ? 'No signal has led to a trade on these bars.' : 'This script does not signal trades.'}</p>
  return (
    <table className="num w-full text-[11px]">
      <thead className="text-muted-foreground">
        <tr className="text-right">
          <th className="pb-1.5 text-left font-normal">Side</th>
          <th className="pb-1.5 font-normal">In</th>
          <th className="pb-1.5 font-normal">Out</th>
          <th className="pb-1.5 font-normal">Bars</th>
          <th className="pb-1.5 font-normal">Net</th>
        </tr>
      </thead>
      <tbody>
        {[...list].reverse().map((t, i) => (
          <tr key={i} className="border-t text-right" title={t.reason}>
            <td className={cn('py-1.5 text-left', t.side === 'long' ? 'text-bid' : 'text-ask')}>{t.side === 'long' ? 'Long' : 'Short'}</td>
            <td>{fmtPrice(String(t.entry), t.entry)}</td>
            <td>{t.open ? <span className="text-muted-foreground">open</span> : fmtPrice(String(t.exit), t.exit)}</td>
            <td className="text-muted-foreground">{t.bars}</td>
            <td className={toneOf(t.pct)}>{signed(t.pct)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Settings() {
  const s = useScripts()
  const inputs = s.out?.result.inputs ?? []
  const set = (name: string, v: number | boolean) => s.edit({ inputs: { ...s.current.inputs, [name]: v } })
  return (
    <div className="space-y-4">
      {inputs.length > 0 && (
        <div className="space-y-3">
          {inputs.map((i) => (
            <div key={i.name} className="text-xs">
              <div className="mb-1 flex items-center justify-between">
                <span>{i.name}</span>
                {typeof i.value === 'boolean' ? (
                  <Switch small checked={i.value} onChange={(v) => set(i.name, v)} label={i.name} />
                ) : (
                  <input
                    aria-label={i.name}
                    key={`${i.name}:${i.value}`}
                    defaultValue={i.value}
                    inputMode="decimal"
                    onBlur={(e) => Number.isFinite(Number(e.target.value)) && e.target.value !== '' && set(i.name, Number(e.target.value))}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    className="num field h-7 w-20 px-2 text-right text-[11px] outline-none"
                  />
                )}
              </div>
              {typeof i.value === 'number' && i.min !== undefined && i.max !== undefined && <Slider label={i.name} min={i.min} max={i.max} step={Number.isInteger(i.default) ? 1 : 0.1} value={i.value} onChange={(v) => set(i.name, Number(v.toFixed(4)))} />}
            </div>
          ))}
        </div>
      )}
      <div className={cn('space-y-2 text-xs', inputs.length > 0 && 'border-t pt-3')}>
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Costs in the test</p>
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

/** Every function and series a script can use. */
function Reference() {
  const [q, setQ] = useState('')
  const n = q.trim().toLowerCase()
  const groups = [...new Set(FUNCTIONS.map((f) => f.group))]
  return (
    <Menu
      label="Script reference"
      side="top"
      align="end"
      className="w-[23rem] max-w-[calc(100vw-1rem)] p-0"
      onOpenChange={(o) => !o && setQ('')}
      trigger={
        <button type="button" className="press flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground">
          <BookOpen className="h-3.5 w-3.5" /> Reference
        </button>
      }
    >
      <label className="flex h-10 items-center gap-2 border-b px-3">
        <Search className="h-3.5 w-3.5 text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a function" className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground" />
      </label>
      <div className="max-h-[min(24rem,55vh)] overflow-y-auto p-3 text-[11px]">
        {!n && (
          <p className="mb-3 leading-relaxed text-muted-foreground">
            The script runs once for every bar, oldest first. <code className="font-mono text-foreground">close[1]</code> is the bar before. Indent what belongs to an <code className="font-mono text-foreground">if</code>. <code className="font-mono text-foreground">var</code> keeps a value from bar to bar, and <code className="font-mono text-foreground">fn name(x) = …</code> makes a function.
          </p>
        )}
        {groups.map((g) => {
          const list = FUNCTIONS.filter((f) => f.group === g && (!n || `${f.name} ${f.about}`.toLowerCase().includes(n)))
          return (
            list.length > 0 && (
              <section key={g} className="mb-3">
                <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{g}</p>
                {list.map((f) => (
                  <a key={f.name} href={docs.scriptFunction(f.name)} target="_blank" rel="noopener noreferrer" title="Open in the docs, drawn on a chart" className="group -mx-1.5 block rounded-md px-1.5 py-1 leading-snug transition-colors hover:bg-foreground/[0.06]">
                    <code className="flex items-center justify-between font-mono text-[11px] text-foreground">
                      {f.sig}
                      <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </code>
                    <span className="block text-muted-foreground">{f.about}</span>
                  </a>
                ))}
              </section>
            )
          )
        })}
        {VARIABLES.some((v) => !n || `${v.name} ${v.about}`.toLowerCase().includes(n)) && (
          <section>
            <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Each bar</p>
            <dl className="grid grid-cols-[6rem_1fr] gap-y-1">
              {VARIABLES.filter((v) => !n || `${v.name} ${v.about}`.toLowerCase().includes(n)).map((v) => (
                <div key={v.name} className="contents">
                  <dt className="font-mono">{v.name}</dt>
                  <dd className="text-muted-foreground">{v.about}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
      <a href={docs.script} target="_blank" rel="noopener noreferrer" className="group flex items-center justify-between border-t px-3 py-2.5 text-xs font-medium transition-colors hover:bg-foreground/[0.05]">
        The guide to QRDX Script
        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </a>
    </Menu>
  )
}

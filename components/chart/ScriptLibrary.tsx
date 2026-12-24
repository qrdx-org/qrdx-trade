'use client'

import { useMemo, useState } from 'react'
import { ArrowUpRight, BookOpen, ChevronDown, FileCode2, Library as LibraryIcon, LineChart, Plus, Search, TrendingUp } from 'lucide-react'
import { Menu, MenuItem } from '@/components/motion'
import { docs } from '@/lib/links'
import { functionsIn, means } from '@/lib/script/assist'
import { EXAMPLES, USES } from '@/lib/script/examples'
import { FUNCTIONS, GROUPS, VARIABLES } from '@/lib/script/run'
import { cn } from '@/lib/utils'
import { useScripts } from './ScriptContext'

const HEAD = 'font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground'

const BLANK = {
  indicator: { name: 'My indicator', source: '// Runs once for every bar. plot() draws a line.\nbars = input("Length", 20, min: 2, max: 200)\naverage = ema(close, bars)\n\nplot(average, "EMA", color: close > average ? "green" : "red")\n' },
  strategy: {
    name: 'My strategy',
    source:
      '// buy() and sell() signal; the test trades them on these bars.\nfast = ema(close, input("Fast", 12, min: 2, max: 100))\nslow = ema(close, input("Slow", 48, min: 5, max: 300))\nrisk = 2 * atr(14)\n\nplot(fast, "Fast")\nplot(slow, "Slow", color: "muted")\n\nif crossover(fast, slow)\n  buy("Up", stop: close - risk)\nif crossunder(fast, slow)\n  exit("Down")\n',
  },
  library: {
    name: 'My tools',
    source: '// Your other scripts can use these functions:  use "my tools"\n\n// The middle of the last bars\' range.\nfn middle(bars = 20) = (highest(high, bars) + lowest(low, bars)) / 2\n\n// 1 above the middle, -1 below it.\nfn side(bars = 20)\n  m = middle(bars)\n  return close > m ? 1 : -1\n\nplot(middle(), "Middle")\n',
  },
}

function NewScript({ className }: { className?: string }) {
  const s = useScripts()
  return (
    <Menu
      label="New script"
      className="w-64"
      trigger={
        <button type="button" className={cn('press flex shrink-0 items-center gap-2 rounded-md border border-dashed border-foreground/20 px-2 py-1.5 text-xs font-medium hover:border-foreground/50', className)}>
          <Plus className="h-3.5 w-3.5" /> New script
        </button>
      }
    >
      {(close) =>
        (
          [
            ['indicator', 'Indicator', 'Draws lines', <LineChart key="i" />],
            ['strategy', 'Strategy', 'Tests trades', <TrendingUp key="s" />],
            ['library', 'Library', 'Functions to reuse', <LibraryIcon key="l" />],
          ] as const
        ).map(([k, label, hint, icon]) => (
          <MenuItem key={k} icon={icon} hint={hint} onClick={() => (s.create(BLANK[k]), close())}>
            {label}
          </MenuItem>
        ))
      }
    </Menu>
  )
}

/** Every script to open: the trader's own, then the examples by what they are for. */
function List({ onPick, autoFocus }: { onPick?: () => void; autoFocus?: boolean }) {
  const s = useScripts()
  const [q, setQ] = useState('')
  const n = q.trim().toLowerCase()
  const has = (...t: string[]) => !n || t.join(' ').toLowerCase().includes(n)
  const mine = s.mine.filter((d) => has(d.name))
  const uses = USES.map((u) => [u, EXAMPLES.filter((e) => e.use === u && has(e.name, e.about, e.kind, u))] as const).filter(([, l]) => l.length)
  const row = (id: string, name: string, hint?: string) => (
    <button
      key={id}
      type="button"
      onClick={() => (s.open(id), onPick?.())}
      title={hint}
      aria-current={s.current.id === id || undefined}
      className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors', s.current.id === id ? 'bg-foreground/[0.08] font-medium text-foreground' : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground')}
    >
      <span className="truncate">{name}</span>
    </button>
  )
  return (
    <>
      <label className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <input autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a script" aria-label="Find a script" className="w-full min-w-0 bg-transparent text-xs outline-none placeholder:text-muted-foreground" />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <NewScript className="mb-2 w-full" />
        {mine.length > 0 && (
          <section className="mb-2">
            <p className={cn(HEAD, 'px-2 py-1')}>Yours</p>
            {mine.map((d) => row(d.id, d.name))}
          </section>
        )}
        {uses.map(([u, l]) => (
          <section key={u} className="mb-2">
            <p className={cn(HEAD, 'px-2 py-1')}>{u}</p>
            {l.map((e) => row(e.id, e.name, `${e.kind}. ${e.about}`))}
          </section>
        ))}
        {!mine.length && !uses.length && <p className="px-2 py-3 text-xs text-muted-foreground">Nothing is called that.</p>}
      </div>
    </>
  )
}

/** Beside the editor where there is room, and in a menu from its header where there is not. */
export function ScriptLibrary() {
  return (
    <div className="hidden w-52 shrink-0 flex-col border-r lg:flex">
      <List />
    </div>
  )
}
export function LibraryMenu() {
  return (
    <Menu
      label="Scripts"
      className="flex h-[min(28rem,70vh)] w-[17rem] flex-col p-0"
      trigger={
        <button type="button" className="press flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs font-medium lg:hidden">
          <FileCode2 className="h-3.5 w-3.5" /> Scripts <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      }
    >
      {(close) => <List onPick={close} />}
    </Menu>
  )
}

/** Every function, name and library a script can use, each linked to the docs. */
export function Reference() {
  const s = useScripts()
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<string | null>(null)
  const n = q.trim().toLowerCase()
  const groups = useMemo(() => GROUPS.map((g) => [g, FUNCTIONS.filter((f) => f.group === g && (!n || means(f.name, f.about, n)))] as const).filter(([g, l]) => l.length > 0 && (n || !group || group === g)), [n, group])
  const names = VARIABLES.filter((v) => !n || means(v.name, v.about, n))
  const libs = s.libraries.map((l) => [l, functionsIn(l.source).filter((f) => !n || `${l.name} ${f.name} ${f.about}`.toLowerCase().includes(n))] as const).filter(([, l]) => l.length)
  const chip = (id: string | null, label: string) => (
    <button key={label} type="button" aria-pressed={group === id} onClick={() => setGroup(id)} className={cn('shrink-0 rounded-full px-2 py-1 text-[11px] transition-colors', group === id ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground')}>
      {label}
    </button>
  )
  return (
    <Menu
      label="Script reference"
      side="top"
      align="end"
      className="w-[27rem] max-w-[calc(100vw-1rem)] p-0"
      onOpenChange={(o) => !o && (setQ(''), setGroup(null))}
      trigger={
        <button type="button" className="press flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground">
          <BookOpen className="h-3.5 w-3.5" /> <span className="max-sm:sr-only">Reference</span>
        </button>
      }
    >
      <label className="flex h-10 items-center gap-2 border-b px-3">
        <Search className="h-3.5 w-3.5 text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${FUNCTIONS.length} functions`} aria-label="Search the functions" className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground" />
      </label>
      {!n && (
        <div className="no-bar flex gap-0.5 overflow-x-auto border-b px-2 py-1.5">
          {chip(null, 'All')}
          {GROUPS.map((g) => chip(g, g))}
          {chip('names', 'Each bar')}
          {chip('libraries', 'Libraries')}
        </div>
      )}
      <div className="h-[min(22rem,50vh)] overflow-y-auto p-3 text-[11px]">
        {!n && !group && (
          <p className="mb-3 leading-relaxed text-muted-foreground">
            The script runs once for every bar, oldest first. <Code>close[1]</Code> is the bar before. Indent what belongs to an <Code>if</Code>. <Code>var</Code> keeps a value from bar to bar, <Code>fn name(x)</Code> makes a function, and <Code>use &quot;filters&quot;</Code> brings in a library’s.
          </p>
        )}
        {group !== 'names' &&
          group !== 'libraries' &&
          groups.map(([g, list]) => (
            <section key={g} className="mb-3">
              <p className={cn(HEAD, 'mb-1')}>{g}</p>
              {list.map((f) => (
                <a key={f.name} href={docs.scriptFunction(f.name)} target="_blank" rel="noopener noreferrer" title="Open in the docs, drawn on a chart" className="group -mx-1.5 block rounded-md px-1.5 py-1 leading-snug transition-colors hover:bg-foreground/[0.06]">
                  <code className="flex items-start justify-between gap-2 font-mono text-[11px] text-foreground">
                    {f.sig}
                    <ArrowUpRight className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </code>
                  <span className="block text-muted-foreground">{f.about}</span>
                </a>
              ))}
            </section>
          ))}
        {(n || !group || group === 'names') && names.length > 0 && (
          <section className="mb-3">
            <p className={cn(HEAD, 'mb-1')}>Each bar</p>
            <dl className="grid grid-cols-[6.5rem_1fr] gap-y-1">
              {names.map((v) => (
                <div key={v.name} className="contents">
                  <dt className="font-mono">{v.name}</dt>
                  <dd className="text-muted-foreground">{v.about}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {(n || !group || group === 'libraries') &&
          libs.map(([l, fns]) => (
            <section key={l.name} className="mb-3">
              <p className="mb-1 font-mono text-[11px]">use &quot;{l.name}&quot;</p>
              <p className="mb-1 text-muted-foreground">{l.about}</p>
              {fns.map((f) => (
                <p key={f.name} className="py-0.5 leading-snug">
                  <code className="font-mono">{f.sig}</code> <span className="text-muted-foreground">{f.about}</span>
                </p>
              ))}
            </section>
          ))}
        {n && !groups.length && !names.length && !libs.length && <p className="text-muted-foreground">Nothing matches. The names are English words: average, gap, volume, session.</p>}
      </div>
      <a href={docs.script} target="_blank" rel="noopener noreferrer" className="group flex items-center justify-between border-t px-3 py-2.5 text-xs font-medium transition-colors hover:bg-foreground/[0.05]">
        The guide to QRDX Script
        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-500 ease-out-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </a>
    </Menu>
  )
}
const Code = ({ children }: { children: React.ReactNode }) => <code className="font-mono text-foreground">{children}</code>

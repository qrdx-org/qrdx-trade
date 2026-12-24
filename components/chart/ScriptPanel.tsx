'use client'

import { useEffect, useMemo, useState } from 'react'
import { Copy, Share2, Trash2 } from 'lucide-react'
import { iconButton, LineTabs, Shimmer, Switch, Tip } from '@/components/motion'
import { toast } from '@/components/notify/toast'
import { useApi } from '@/lib/hooks/useApi'
import type { Known } from '@/lib/script/assist'
import type { RunResult } from '@/lib/script/run'
import { toHash } from '@/lib/script/share'
import type { MarketsResponse } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useScripts } from './ScriptContext'
import { ScriptEditor } from './ScriptEditor'
import { LibraryMenu, Reference, ScriptLibrary } from './ScriptLibrary'
import { Console, Results, Trades } from './ScriptResults'
import { Settings } from './ScriptSettings'

type Side = 'results' | 'settings' | 'trades' | 'console'

/**
 * Write an indicator or a strategy over this chart's own bars. It draws on the chart, says how its
 * signals would have done, and can hand one to the order form. It never sends an order.
 */
export function ScriptPanel() {
  const s = useScripts()
  const { setWatching, libraries } = s
  useEffect(() => {
    setWatching(true)
    return () => setWatching(false)
  }, [setWatching])
  const [side, setSide] = useState<Side>('results')
  const r = s.out?.result ?? null
  const markets = useApi<MarketsResponse>(s.api ? `${s.api}/markets` : null)
  const known = useMemo<Known>(
    () => ({ libraries, markets: markets.data ? [...markets.data.perps.map((p) => (p.quote === 'USD' ? p.base : `${p.base}-${p.quote}`)), ...markets.data.spot.filter((p) => p.pair).map((p) => `${p.base.symbol}/${p.quote.symbol}`)] : [] }),
    [libraries, markets.data]
  )
  return (
    <div className="flex h-full min-h-[26rem] flex-col lg:min-h-0 lg:flex-row">
      <ScriptLibrary />
      <div className="flex min-h-72 min-w-0 flex-1 flex-col border-b lg:min-h-0 lg:border-b-0">
        <div className="flex h-9 shrink-0 items-center gap-1.5 border-b px-3">
          <LibraryMenu />
          <input
            key={s.current.id}
            aria-label="Script name"
            defaultValue={s.current.name}
            maxLength={60}
            onBlur={(e) => {
              const name = e.target.value.trim()
              if (name && name !== s.current.name) s.edit({ name })
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="min-w-0 flex-1 truncate rounded bg-transparent px-1 text-xs font-medium outline-none hover:bg-foreground/[0.05] focus:bg-foreground/[0.05]"
          />
          {s.isExample && <span className="hidden shrink-0 text-[11px] text-muted-foreground 2xl:inline">Example. Editing makes a copy.</span>}
          <Reference />
          <Tip text="Copy a link that opens this script">
            <button
              type="button"
              aria-label="Copy a link to this script"
              onClick={async () => {
                const carries = Object.keys(s.carried).length
                const url = `${location.origin}${location.pathname}${await toHash({ name: s.current.name, source: s.current.source, libs: s.carried })}`
                await navigator.clipboard.writeText(url).then(
                  () => toast({ title: 'Link copied', body: `It holds the script itself${carries ? ` and the ${carries === 1 ? 'library' : `${carries} libraries`} it uses` : ''}. Whoever opens it sees the code before anything runs on their chart.`, ttl: 6_000 }),
                  () => toast({ title: 'The browser did not allow copying', ttl: 5_000 })
                )
              }}
              className={iconButton()}
            >
              <Share2 />
            </button>
          </Tip>
          {!s.isExample && (
            <>
              <Tip text="Make a copy">
                <button type="button" aria-label="Make a copy of this script" onClick={() => s.create({ name: `${s.current.name} copy`, source: s.current.source, inputs: s.current.inputs, libs: s.current.libs })} className={cn(iconButton(), 'max-sm:hidden')}>
                  <Copy />
                </button>
              </Tip>
              <Tip text="Delete this script">
                <button type="button" aria-label="Delete this script" onClick={() => s.remove(s.current.id)} className={cn(iconButton(), 'hover:text-ask')}>
                  <Trash2 />
                </button>
              </Tip>
            </>
          )}
          <label className="flex shrink-0 items-center gap-2 border-l pl-3 text-xs font-medium">
            <span className="max-sm:sr-only">On chart</span> <Switch small checked={s.onChart} onChange={s.setOnChart} label="Show this script on the chart" />
          </label>
        </div>
        <ScriptEditor key={s.current.id} source={s.current.source} onChange={(source) => s.edit({ source })} result={r} known={known} />
      </div>
      <div className="flex w-full shrink-0 flex-col lg:w-[19rem] lg:border-l xl:w-[23rem]">
        <div className="flex h-9 shrink-0 items-center border-b">
          <LineTabs
            label="Script output"
            tabs={[
              { id: 'results', label: 'Results' },
              { id: 'trades', label: 'Trades', count: r?.report?.list.length },
              { id: 'settings', label: 'Settings', count: r?.inputs.length },
              { id: 'console', label: 'Console', count: r?.prints.length },
            ]}
            value={side}
            onChange={(v) => setSide(v as Side)}
            tabClassName="px-2.5 text-xs"
          />
          {(s.running || s.waiting) && <span className="ml-auto mr-3 h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-foreground/60" aria-label={s.waiting ? 'Fetching candles' : 'Running'} />}
        </div>
        <div key={side} className="swap-in min-h-0 flex-1 overflow-y-auto p-3">
          {side === 'settings' ? <Settings /> : !r ? <Waiting /> : side === 'console' ? <Console r={r} /> : !r.ok ? <Failed r={r} /> : side === 'trades' ? <Trades r={r} /> : <Results r={r} />}
        </div>
      </div>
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
      The script stopped at line {r.error?.line}
      {r.error?.library ? ` of the library “${r.error.library}”` : ''}. {r.error?.message}
    </p>
  )
}

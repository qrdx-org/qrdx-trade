'use client'

import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useWidth } from '@/components/portfolio/bits'
import { stakeAfter } from '@/lib/earn'
import { niceTicks } from '@/lib/portfolio'

const N = 60
const H = 260
const FOOT = 26
const SIDE = 58

const plain = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : n >= 1 ? 2 : 4 })
const words = (years: number) => {
  const m = Math.round(years * 12)
  if (m < 12) return `${m} month${m === 1 ? '' : 's'}`
  const [y, rest] = [Math.floor(m / 12), m % 12]
  return `${y} year${y === 1 ? '' : 's'}${rest ? ` and ${rest} month${rest === 1 ? '' : 's'}` : ''}`
}

/**
 * What a stake earns over time at a yearly rate that compounds every epoch: the earnings alone, from
 * zero, so the curve is not flattened by the stake itself. A projection at today's rate, and labelled
 * as one. Drag across, or use the arrow keys, to read any month.
 */
export function GrowthCurve({ amount, bps, years, epochs }: { amount: number; bps: number; years: number; epochs: number }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const [i, setI] = useState(N)
  const points = useMemo(() => Array.from({ length: N + 1 }, (_, k) => stakeAfter(amount, bps, (k / N) * years, epochs) - amount), [amount, bps, years, epochs])
  const top = (points[N] || 1) * 1.12
  const plot = Math.max(1, w - SIDE)
  const x = (k: number) => (k / N) * plot
  const y = (v: number) => (1 - v / top) * H
  const line = points.map((v, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const done = `M0,${H}L${points.slice(0, i + 1).map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join('L')}L${x(i).toFixed(1)},${H}Z`

  const point = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    setI(Math.round(Math.min(1, Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / plot)) * N))
  }
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, PageDown: i - 10, PageUp: i + 10, Home: 0, End: N }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setI(Math.min(N, Math.max(0, to)))
  }
  const at = (i / N) * years

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {at === 0 ? 'On the first day' : `After ${words(at)}`}, {plain(amount)} QRDX has earned
          </p>
          <p className="num mt-1 text-[2rem] font-medium leading-none tracking-[-0.04em] sm:text-[2.6rem]">
            +{plain(points[i])} <span className="text-base tracking-normal text-muted-foreground">QRDX</span>
          </p>
        </div>
        <p className="num text-sm text-muted-foreground">
          <span className="text-foreground">{plain(amount + points[i])}</span> in all
        </p>
      </div>
      <div ref={box} className="mt-8" style={{ height: H + FOOT }}>
        {w > 0 && (
          <svg
            width={w}
            height={H + FOOT}
            role="slider"
            tabIndex={0}
            aria-label="Time staked"
            aria-valuemin={0}
            aria-valuemax={N}
            aria-valuenow={i}
            aria-valuetext={`${words(at)}: ${plain(points[i])} QRDX earned`}
            onPointerDown={point}
            onPointerMove={point}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setI(N)}
            onKeyDown={key}
            className="block cursor-ew-resize touch-pan-y select-none overflow-visible rounded-lg"
          >
            {niceTicks(0, top, 4).map((v) => (
              <g key={v}>
                <line x1={0} x2={plot} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-foreground/25' : 'stroke-foreground/[0.07]'} />
                <text x={w} y={y(v) + 3.5} textAnchor="end" className="num fill-muted-foreground text-[11px]">
                  {v === 0 ? '0' : `+${plain(v)}`}
                </text>
              </g>
            ))}
            <path d={done} className="fill-foreground/[0.07]" />
            <path d={line} fill="none" strokeWidth={2.5} strokeDasharray="1 6" strokeLinecap="round" className="stroke-foreground/60" />
            <path d={points.slice(0, i + 1).map((v, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join('')} fill="none" strokeWidth={2.5} strokeLinecap="round" className="stroke-foreground" />
            <line x1={x(i)} x2={x(i)} y1={y(points[i])} y2={H} className="stroke-foreground/40" />
            <circle cx={x(i)} cy={y(points[i])} r={7} strokeWidth={3} className="fill-foreground stroke-background" />
            {Array.from({ length: Math.min(years, 5) + 1 }, (_, k) => (years / Math.min(years, 5)) * k).map((t, k, all) => (
              <text key={t} x={(t / years) * plot} y={H + 19} textAnchor={k === 0 ? 'start' : k === all.length - 1 ? 'end' : 'middle'} className="num fill-muted-foreground text-[11px]">
                {t === 0 ? 'Now' : `${t} yr`}
              </text>
            ))}
          </svg>
        )}
      </div>
    </div>
  )
}

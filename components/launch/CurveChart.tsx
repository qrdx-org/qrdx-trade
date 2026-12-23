'use client'

import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Chip } from '@/components/earn/bits'
import { Fact, useWidth } from '@/components/portfolio/bits'
import { compact, price as fmtPrice } from '@/lib/format'
import { curveBuy, curvePrice, curveRaised, type CurveShape } from '@/lib/launch'
import { niceTicks } from '@/lib/portfolio'
import { cn } from '@/lib/utils'

const N = 100
const FOOT = 26
const SIDE = 58

/** Money in the quote, or in dollars when the quote has a price. */
const money = (n: number, unit: string, usd: number | null) => (usd ? `$${compact(n * usd)}` : `${compact(n)} ${unit}`)

/**
 * A launch curve: how the coin's price climbs as its coins are bought, from the first to the last.
 * Drag across (or use the arrow keys) to stand at any point and read what the coin is worth there and
 * what buyers have paid. `start` is where it stands: a live coin's own place on its curve.
 */
export function CurveChart({ curve, supply, unit, usd, start = 0.5, height = 240 }: { curve: CurveShape; supply: number; unit: string; usd: number | null; start?: number; height?: number }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const [i, setI] = useState(Math.round(start * N))
  const caps = useMemo(() => Array.from({ length: N + 1 }, (_, k) => curvePrice(curve, k / N) * supply), [curve, supply])
  const k = usd ?? 1
  const top = caps[N] * k * 1.08
  const plot = Math.max(1, w - SIDE)
  const x = (n: number) => (n / N) * plot
  const y = (v: number) => (1 - v / top) * height
  const path = (to: number) => caps.slice(0, to + 1).map((c, n) => `${n ? 'L' : 'M'}${x(n).toFixed(1)},${y(c * k).toFixed(1)}`).join('')
  const point = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    else if (e.pointerType !== 'mouse' && !e.currentTarget.hasPointerCapture(e.pointerId)) return
    setI(Math.round(Math.min(1, Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / plot)) * N))
  }
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, PageDown: i - 10, PageUp: i + 10, Home: 0, End: N }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setI(Math.min(N, Math.max(0, to)))
  }
  const price = curvePrice(curve, i / N)
  const said = i === 0 ? 'Before the first buy' : i === N ? 'When all of it is bought' : `When ${i}% of it is bought`
  return (
    <div>
      <p className="text-sm text-muted-foreground">{said}, the coin is worth</p>
      <p className="num mt-1 text-[2rem] font-medium leading-none tracking-[-0.04em] sm:text-[2.6rem]">{money(caps[i], unit, usd)}</p>
      <div ref={box} className="mt-6" style={{ height: height + FOOT }}>
        {w > 0 && (
          <svg
            width={w}
            height={height + FOOT}
            role="slider"
            tabIndex={0}
            aria-label="How much of the curve is bought"
            aria-valuemin={0}
            aria-valuemax={N}
            aria-valuenow={i}
            aria-valuetext={`${i}% bought: worth ${money(caps[i], unit, usd)}, ${fmtPrice(String(price))} ${unit} each`}
            onPointerDown={point}
            onPointerMove={point}
            onKeyDown={key}
            className="block cursor-ew-resize touch-pan-y select-none overflow-visible rounded-lg"
          >
            {niceTicks(0, top, 4).map((v) => (
              <g key={v}>
                <line x1={0} x2={plot} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-foreground/25' : 'stroke-foreground/[0.07]'} />
                <text x={w} y={y(v) + 3.5} textAnchor="end" className="num fill-muted-foreground text-[11px]">
                  {v === 0 ? '0' : `${usd ? '$' : ''}${compact(v).replace(/\.?0+(?=[A-Z]?$)/, '')}`}
                </text>
              </g>
            ))}
            <path d={`${path(i)}L${x(i).toFixed(1)},${height}L0,${height}Z`} className="fill-foreground/[0.07]" />
            <path d={path(N)} fill="none" strokeWidth={2.5} strokeDasharray="1 6" strokeLinecap="round" className="stroke-foreground/60" />
            <path d={path(i)} fill="none" strokeWidth={2.5} strokeLinecap="round" className="stroke-foreground" />
            <line x1={x(i)} x2={x(i)} y1={y(caps[i] * k)} y2={height} className="stroke-foreground/40" />
            <circle cx={x(i)} cy={y(caps[i] * k)} r={7} strokeWidth={3} className="fill-foreground stroke-background" />
            {[0, 25, 50, 75, 100].map((t) => (
              <text key={t} x={x(t)} y={height + 19} textAnchor={t === 0 ? 'start' : t === 100 ? 'end' : 'middle'} className="num fill-muted-foreground text-[11px]">
                {t === 0 ? 'Launch' : `${t}%`}
              </text>
            ))}
          </svg>
        )}
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-foreground/[0.07] pt-5 sm:grid-cols-3">
        <div className="col-span-2 sm:col-span-1">
          <Fact k="One coin costs">
            {fmtPrice(String(price))} {unit}
          </Fact>
        </div>
        <Fact k="Buyers have paid">{money(curveRaised(curve, i / N), unit, usd)}</Fact>
        <Fact k="Coins left">{compact(curve.supply * (1 - i / N))}</Fact>
      </dl>
    </div>
  )
}

/** What the first buyer gets: how far a purchase of a given size moves a new coin. */
export function FirstBuy({ curve, supply, unit, coin, fee, usd }: { curve: CurveShape; supply: number; unit: string; coin: string; fee: number; usd: number | null }) {
  const whole = curveRaised(curve, 1)
  // Sizes that say something on this curve: a hundredth, a tenth and half of what it takes in, to one figure.
  const sizes = [0.01, 0.1, 0.5].map((s) => Number((whole * s).toPrecision(1)))
  const [pick, setPick] = useState(1)
  const spend = sizes[pick]
  const b = curveBuy(curve, spend, fee)
  const up = b.price / curve.from - 1
  return (
    <div className="mt-6 rounded-xl bg-foreground/[0.035] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium tracking-tight">If the first person spends</p>
        <div className="flex gap-1.5">
          {sizes.map((s, i) => (
            <Chip key={i} active={pick === i} onClick={() => setPick(i)}>
              {s.toLocaleString('en-US', { maximumSignificantDigits: 1 })} {unit}
            </Chip>
          ))}
        </div>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        {usd && <span className="num">That is about ${compact(spend * usd)}. </span>}
        They get <span className="num text-foreground">{compact(b.coins)}</span> {coin}, <span className="num text-foreground">{((b.coins / supply) * 100).toFixed(b.coins / supply < 0.1 ? 1 : 0)}%</span> of all there are, and the price goes up{' '}
        <span className={cn('num text-foreground')}>{up >= 10 ? `${(up + 1).toFixed(0)}×` : `${(up * 100).toFixed(up < 0.1 ? 1 : 0)}%`}</span>.
      </p>
    </div>
  )
}

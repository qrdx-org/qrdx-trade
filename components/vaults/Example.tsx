'use client'

import { useState } from 'react'
import { SplitBar } from '@/components/earn/bits'
import { Slider } from '@/components/motion'
import { vaultExit } from '@/lib/earn'
import { compact } from '@/lib/format'
import { cn } from '@/lib/utils'

const PUT_IN = [100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000]

/** What a deposit comes back as, for any result and cut: sums on made-up amounts, and labelled so. */
export function Example({ unit }: { unit: string }) {
  const [step, setStep] = useState(3)
  const [result, setResult] = useState(30)
  const [cut, setCut] = useState(10)
  const put = PUT_IN[step]
  const e = vaultExit(put * (1 + result / 100), put, cut / 100)
  const f = (n: number) => (Math.abs(n) >= 1e6 ? compact(Math.abs(n)) : Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 }))
  const said = (n: number) => `${n.toLocaleString('en-US')}${unit && ` ${unit}`}`
  return (
    <div className="grid grid-cols-1 gap-x-14 gap-y-10 rounded-2xl border bg-card p-5 sm:p-8 lg:grid-cols-2">
      <div className="space-y-8">
        <Dial label="You put in" value={said(put)}>
          <Slider label="You put in" value={step} min={0} max={PUT_IN.length - 1} onChange={setStep} format={(i) => said(PUT_IN[i])} />
        </Dial>
        <Dial label="The vault makes" value={`${result > 0 ? '+' : ''}${result}%`} tone={result > 0 ? 'text-bid' : result < 0 ? 'text-ask' : undefined}>
          <Slider label="The vault makes" value={result} min={-100} max={100} from={0} marks={[0]} onChange={setResult} format={(v) => `${v > 0 ? '+' : ''}${v}%`} />
        </Dial>
        <Dial label="The leader keeps, of a gain" value={`${cut}%`}>
          <Slider label="The leader keeps, of a gain" value={cut} min={0} max={50} marks={[10]} onChange={setCut} format={(v) => `${v}%`} />
        </Dial>
      </div>
      <div className="flex flex-col justify-between gap-8 lg:border-l lg:border-foreground/[0.07] lg:pl-14">
        <div>
          <p className="text-[13px] text-muted-foreground">You take out</p>
          <p className="num mt-1 text-[2.4rem] font-medium leading-none tracking-[-0.04em] sm:text-[3rem]">
            {e.paid.toLocaleString('en-US', { maximumFractionDigits: 2 })} <span className="text-lg tracking-normal text-muted-foreground">{unit}</span>
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {e.gain > 0
              ? `The vault made ${f(e.gain)} on your money. ${e.cut > 0 ? `The leader keeps ${f(e.cut)} of that, the rest is yours.` : 'All of it is yours.'}`
              : e.gain < 0
                ? `The loss is yours, all ${f(e.gain)} of it. The leader takes no cut, and gives nothing back.`
                : 'What you put in, no more and no less.'}
          </p>
        </div>
        <SplitBar
          tall
          label="Where the money ends up"
          parts={[
            { key: 'in', label: e.gain < 0 ? 'Left of what you put in' : 'Your deposit', value: Math.min(put, e.paid), text: f(Math.min(put, e.paid)), look: 'half' },
            ...(e.gain > 0 ? [{ key: 'gain', label: 'Your gain', value: e.gain - e.cut, text: f(e.gain - e.cut), look: 'bid' as const }] : []),
            ...(e.cut > 0 ? [{ key: 'cut', label: 'Leader’s cut', value: e.cut, text: f(e.cut), look: 'line' as const }] : []),
            ...(e.gain < 0 ? [{ key: 'lost', label: 'Lost', value: -e.gain, text: f(e.gain), look: 'ask' as const }] : []),
          ]}
        />
      </div>
    </div>
  )
}

function Dial({ label, value, tone, children }: { label: string; value: string; tone?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className={cn('num text-[17px] font-medium tracking-tight', tone)}>{value}</span>
      </div>
      {children}
    </div>
  )
}

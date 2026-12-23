'use client'

import type { ReactNode } from 'react'
import { Plus, ShieldAlert, X } from 'lucide-react'
import { Choice, TextField, typedAmount } from '@/components/earn/bits'
import { Collapse, Disclosure, Switch } from '@/components/motion'
import { extensionSummary, untradableReason, type TokenExtensions } from '@/lib/launch'

/**
 * The token standard's options (qrdx-node docs/NATIVE_TOKENS.md §7), chosen when the token is
 * created: they cannot be added later. A plain token sets none of them. They stay folded away, in the
 * three groups people think in: how it looks, what its issuer can do, how it moves.
 */
export function TokenStandard({ value, onChange, creator }: { value: TokenExtensions; onChange: (next: TokenExtensions) => void; creator: string | null }) {
  const set = (patch: Partial<TokenExtensions>) => onChange({ ...value, ...patch })
  const untradable = untradableReason(value)
  const powers = extensionSummary(value, creator)
  const fee = value.transferFeeBps.trim() !== ''
  const bps = Number(value.transferFeeBps || 0)

  const looks = [value.uri.trim() && 'a details page', value.fields.length > 0 && `${value.fields.length} detail${value.fields.length === 1 ? '' : 's'}`, value.decimals !== 18 && `${value.decimals} decimals`, !value.metadataEditable && 'locked'].filter(Boolean)
  const control = [value.freeze !== 'none' && 'can freeze', value.pausable && 'can pause', value.permanentDelegate.trim() && 'can take back', value.defaultOperators.trim() && 'operators'].filter(Boolean)
  const moves = [value.nonTransferable && 'cannot be sent', fee && `${bps / 100}% fee`, value.postDoomsdayTrade && 'backed'].filter(Boolean)

  return (
    <div>
      <div className="space-y-3">
        <Disclosure card title="Picture, description and links" summary={looks.join(', ') || 'none'}>
          <div className="space-y-3">
            <TextField mono id="std-uri" label="Link to a details file" value={value.uri} onChange={(uri) => set({ uri })} maxLength={256} placeholder="ipfs://… or https://…" note="A JSON file with an image, a description and links. Wallets read it." />
            {value.fields.map((f, i) => (
              <div key={i} className="flex items-stretch gap-2">
                <TextField id={`std-key-${i}`} label="Detail" value={f.key} onChange={(key) => set({ fields: value.fields.map((x, j) => (j === i ? { ...x, key } : x)) })} maxLength={32} placeholder="website" />
                <div className="flex-1">
                  <TextField id={`std-value-${i}`} label="Says" value={f.value} onChange={(v) => set({ fields: value.fields.map((x, j) => (j === i ? { ...x, value: v } : x)) })} maxLength={256} placeholder="https://…" />
                </div>
                <button type="button" onClick={() => set({ fields: value.fields.filter((_, j) => j !== i) })} aria-label={`Remove detail ${i + 1}`} className="press grid w-11 shrink-0 place-items-center rounded-xl border text-muted-foreground hover:border-foreground/30 hover:text-foreground">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
            {value.fields.length < 16 && (
              <button type="button" onClick={() => set({ fields: [...value.fields, { key: '', value: '' }] })} className="press inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] hover:border-foreground/30">
                <Plus className="h-3.5 w-3.5" /> Add a detail
              </button>
            )}
            <TextField id="std-decimals" label="Decimals" value={String(value.decimals)} onChange={(v) => set({ decimals: Math.min(18, Math.max(0, Number(v.replace(/\D/g, '') || 0))) })} inputMode="numeric" note="How finely one coin divides. 18 is usual, 6 for something like a dollar, 0 for whole ones only." />
            <Toggle checked={!value.metadataEditable} onChange={(v) => set({ metadataEditable: !v })} label="Lock all of this" hint="Nobody can ever change the name, ticker or details. Otherwise you can, later." />
          </div>
        </Disclosure>

        <Disclosure card title="What you can do to other people’s coins" summary={control.join(', ') || 'nothing'}>
          <div className="space-y-5">
            <div>
              <p className="mb-2.5 text-sm" id="std-freeze">Who can freeze a balance, so that it cannot move?</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="radiogroup" aria-labelledby="std-freeze">
                {(
                  [
                    ['none', 'Nobody'],
                    ['self', 'Me'],
                    ['other', 'Another address'],
                  ] as const
                ).map(([k, label]) => (
                  <Choice key={k} on={value.freeze === k} onPick={() => set({ freeze: k, defaultFrozen: k === 'none' ? false : value.defaultFrozen })} title={label} />
                ))}
              </div>
              <Collapse open={value.freeze !== 'none'}>
                <div className="space-y-3 pt-3">
                  {value.freeze === 'other' && <TextField mono id="std-freeze-other" label="Their address" value={value.freezeOther} onChange={(freezeOther) => set({ freezeOther })} placeholder="0xPQ… or 0x…" />}
                  <Toggle checked={value.defaultFrozen} onChange={(defaultFrozen) => set({ defaultFrozen })} label="Everyone starts frozen" hint="People can receive it, and move it only once you let them. Yours is never frozen at the start." />
                </div>
              </Collapse>
            </div>
            <Toggle checked={value.pausable} onChange={(pausable) => set({ pausable })} label="Let me pause it" hint="You can stop every transfer and trade of it, and start them again." />
            <TextField mono id="std-delegate" label="Who can take coins back (optional)" value={value.permanentDelegate} onChange={(permanentDelegate) => set({ permanentDelegate })} placeholder="0xPQ… or 0x…" note="May move or burn anyone’s coins, without asking. For issuers whose rules require it." />
            <TextField mono id="std-operators" label="Default operators (optional)" value={value.defaultOperators} onChange={(defaultOperators) => set({ defaultOperators })} placeholder="Up to 8 addresses, with commas" note="May move every holder’s coins until that holder says no." />
          </div>
        </Disclosure>

        <Disclosure card title="How it moves" summary={moves.join(', ') || 'freely'}>
          <div className="space-y-5">
            <Toggle checked={value.nonTransferable} onChange={(nonTransferable) => set({ nonTransferable, transferFeeBps: nonTransferable ? '' : value.transferFeeBps })} label="It can never be sent on" hint="For badges, memberships and certificates. Also known as soulbound." />
            <Collapse open={!value.nonTransferable}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextField id="std-fee" label="Fee on each transfer, in hundredths of a percent" value={value.transferFeeBps} onChange={(v) => set({ transferFeeBps: v.replace(/\D/g, '') })} inputMode="numeric" placeholder="None" note={fee ? `${bps / 100}%: from 100 sent, ${(100 - bps / 100).toLocaleString('en-US')} arrive.` : '100 is 1%. You collect it.'} />
                {fee && <TextField id="std-fee-max" label="Never more than (optional)" value={value.maxTransferFee} onChange={(v) => set({ maxTransferFee: typedAmount(v) })} inputMode="decimal" placeholder="No limit" note="In coins, for one transfer." />}
              </div>
            </Collapse>
            <Toggle checked={value.postDoomsdayTrade} onChange={(postDoomsdayTrade) => set({ postDoomsdayTrade })} label="It is backed by locked assets from another chain" hint="Apps may then keep trading it after the Doomsday Protocol triggers (whitepaper §9.2). Only say so if it is true." />
          </div>
        </Disclosure>
      </div>

      <Collapse open={powers.length > 0 || !!untradable}>
        <div className="mt-4 rounded-xl border border-warn/40 bg-warn/[0.06] p-4 text-[13px] leading-relaxed">
          {powers.length > 0 && (
            <>
              <p className="flex items-center gap-2 font-medium">
                <ShieldAlert className="h-4 w-4 text-warn" /> Buyers will see that
              </p>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {powers.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          )}
          {untradable && <p className="mt-2 text-warn first:mt-0">{untradable} So it is made without a market.</p>}
        </div>
      </Collapse>
    </div>
  )
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <p className="text-sm">{label}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

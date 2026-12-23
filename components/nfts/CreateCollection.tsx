'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Choice, Line, PANEL, Part, SplitBar, Submit, TextField } from '@/components/earn/bits'
import { PageHeader, Slider, WRAP } from '@/components/motion'
import { waitForExchange } from '@/lib/nft-client'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { cn } from '@/lib/utils'
import { percentOf, Steps } from './bits'
import { MetadataNote, NftImage, shortAddr, useMetadata } from './NftMedia'
import type { Step } from './useNftActions'

/**
 * Create a native NFT collection (NFT_CREATE_COLLECTION), one question at a time with its card beside
 * them: name and look, how many there can be, the creator's share (ERC-2981), and what can change.
 * You hold its mint and update authorities. Pieces are added on its own page.
 */
export function CreateCollection() {
  const w = useWallet()
  const router = useRouter()
  const { apiBase, network } = useNet()
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [uri, setUri] = useState('')
  const [capped, setCapped] = useState(false)
  const [maxSupply, setMaxSupply] = useState('')
  const [royalty, setRoyalty] = useState(5)
  const [soulbound, setSoulbound] = useState(false)
  const [lockMetadata, setLockMetadata] = useState(false)
  const [steps, setSteps] = useState<Step[]>([])
  const [busy, setBusy] = useState(false)
  const meta = useMetadata(uri || null)

  const bps = Math.round(royalty * 100)
  const cap = capped ? maxSupply : ''
  const problem = !name.trim()
    ? 'Give it a name'
    : !symbol.trim()
      ? 'Give it a short name'
      : /[\s:]/.test(symbol)
        ? 'No spaces or colons in the short name'
        : uri.length > 256
          ? 'The link is too long'
          : capped && !/^[1-9]\d*$/.test(maxSupply)
            ? 'Enter how many there can be'
            : null

  const create = async () => {
    if (problem) return
    setBusy(true)
    const s: Step[] = [{ label: `Create ${name.trim()}`, state: 'signing' }]
    setSteps([...s])
    try {
      const params: Record<string, unknown> = { name: name.trim(), symbol: symbol.trim(), uri: uri.trim(), royalty_bps: soulbound ? 0 : bps }
      if (cap) params.max_supply = Number(cap)
      if (soulbound) params.non_transferable = true
      if (lockMetadata) params.update_authority = ''
      const { txHash } = await w.sendExchange({ op: 'NFT_CREATE_COLLECTION', params, label: `Create NFT collection ${name.trim()}` })
      const data = await waitForExchange(apiBase, txHash)
      s[0] = { ...s[0], state: 'done' }
      setSteps([...s])
      router.push(`/nfts/${String(data.collection)}`)
    } catch (e) {
      s[0] = { ...s[0], state: 'failed', error: (e as Error).message }
      setSteps([...s])
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="pb-8">
      <PageHeader back={{ href: '/nfts', label: 'NFT market' }} title={[{ text: 'Start a' }, { text: 'collection', serif: true }]} text={`A home for your pieces on ${network.name}, with no contract to deploy. Only you can add to it, so everyone knows what is really yours.`} />
      <div className={cn(WRAP, 'mt-10 grid grid-cols-1 items-start gap-10 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-16')}>
        <div className="space-y-14">
          <Part n={1} title="What is it called?" text="The name people see, and a short one for lists.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <TextField id="collection-name" label="Name" value={name} onChange={setName} maxLength={64} placeholder="Quantum Art" />
              <TextField id="collection-symbol" label="Short name" value={symbol} onChange={(v) => setSymbol(v.replace(/\s/g, '').toUpperCase())} maxLength={16} placeholder="QART" />
            </div>
          </Part>

          <Part n={2} title="What does it look like?" text="A link to a file with its picture and description. You can leave it out, and set it later.">
            <TextField mono id="collection-uri" label="Link to the file (optional)" value={uri} onChange={(v) => setUri(v.trim())} maxLength={256} placeholder="ipfs://…/collection.json" note={<MetadataNote uri={uri} />} />
          </Part>

          <Part n={3} title="How many pieces can there be?" text="A limit is for good: nobody can raise it, you included.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="How many pieces">
              <Choice on={!capped} onPick={() => setCapped(false)} title="No limit">
                Add as many as you like, whenever you like.
              </Choice>
              <Choice on={capped} onPick={() => setCapped(true)} title="A set number">
                Buyers know how rare each one is.
              </Choice>
            </div>
            {capped && (
              <div className="swap-in mt-3">
                <TextField id="collection-max" label="Never more than" value={maxSupply} onChange={(v) => setMaxSupply(v.replace(/\D/g, ''))} inputMode="numeric" placeholder="100" note={Number(maxSupply) > 999 ? Number(maxSupply).toLocaleString('en-US') : undefined} />
              </div>
            )}
          </Part>

          <Part n={4} title="Can people sell them?" text="Most are bought and sold. Some are meant to stay with one person: a badge, a membership, a certificate.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Can they be sold">
              <Choice on={!soulbound} onPick={() => setSoulbound(false)} title="Yes">
                Owners can sell them and give them away.
              </Choice>
              <Choice on={soulbound} onPick={() => setSoulbound(true)} title="Never">
                Each stays with whoever gets it first. Also called soulbound.
              </Choice>
            </div>
            {!soulbound && (
              <div className="swap-in mt-8">
                <div className="mb-3 flex items-baseline justify-between gap-4 text-sm">
                  <span className="text-muted-foreground">Your share of every sale</span>
                  <span className="num text-[17px] font-medium tracking-tight">{percentOf(bps)}</span>
                </div>
                <Slider label="Your share of every sale" value={royalty} min={0} max={25} step={0.5} marks={[0, 2.5, 5, 10]} onChange={setRoyalty} format={(v) => `${v}%`} />
                <SplitBar
                  tall
                  className="mt-6"
                  label="What a sale of 100 QRDX pays"
                  parts={[
                    { key: 'seller', label: 'Of 100 QRDX, the seller gets', value: 100 - royalty, text: String(100 - royalty), look: 'full' },
                    { key: 'you', label: 'You get', value: royalty, text: String(royalty), look: 'line' },
                  ]}
                />
                {royalty > 10 && <p className="mt-3 text-[13px] text-warn">More than 10% makes buyers think twice.</p>}
              </div>
            )}
          </Part>

          <Part n={5} title="Can its details change later?" text="Names, pictures and descriptions, of the collection and of every piece in it.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Can its details change">
              <Choice on={!lockMetadata} onPick={() => setLockMetadata(false)} title="Yes, by me">
                You can fix a mistake, or move the files.
              </Choice>
              <Choice on={lockMetadata} onPick={() => setLockMetadata(true)} title="Never">
                What people buy is what they keep. This cannot be undone.
              </Choice>
            </div>
          </Part>
        </div>

        <aside className="lg:sticky lg:top-6">
          <p className="mb-3 text-[13px] text-muted-foreground">How people will see it</p>
          <div className="overflow-hidden rounded-2xl border bg-card">
            {uri ? (
              <NftImage uri={uri} name={name || 'New'} rounded="rounded-none" />
            ) : (
              <div className="grid aspect-[16/10] place-items-center border-b border-dashed bg-foreground/[0.03] text-[13px] text-muted-foreground">Its picture goes here</div>
            )}
            <div className="p-5">
              <p className="truncate text-[17px] font-medium tracking-tight">{name || 'Your collection'}</p>
              <p className="text-[13px] text-muted-foreground">{w.trader ? <>by <span className="font-mono text-xs">{shortAddr(w.trader)}</span></> : (symbol || 'SHORT NAME')}</p>
              {meta?.description && <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{meta.description}</p>}
            </div>
          </div>
          <div className={cn(PANEL, 'mt-5 lg:static')}>
            <dl className="border-b border-foreground/[0.07] pb-3">
              <Line k="Pieces">{capped ? (maxSupply ? `At most ${Number(maxSupply).toLocaleString('en-US')}` : '—') : 'No limit'}</Line>
              <Line k="Your share of a sale">{soulbound ? 'Never sold' : percentOf(bps)}</Line>
              <Line k="Details">{lockMetadata ? 'Fixed for good' : 'You can change them'}</Line>
              <Line k="You pay" strong>
                Gas only
              </Line>
            </dl>
            <div className="mt-5 space-y-3">
              <Submit problem={problem} busy={busy} onClick={() => void create()}>
                Create {name.trim()}
              </Submit>
              <Steps steps={steps} />
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">It starts empty. You add pieces on its page, as soon as it exists.</p>
          </div>
        </aside>
      </div>
    </main>
  )
}

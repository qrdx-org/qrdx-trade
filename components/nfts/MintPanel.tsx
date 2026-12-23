'use client'

import { useState } from 'react'
import { Submit, TextField } from '@/components/earn/bits'
import { Collapse, Pill } from '@/components/motion'
import { waitForExchange } from '@/lib/nft-client'
import type { NodeNftCollection } from '@/lib/server/node'
import { useNet, useWallet } from '@/lib/wallet/WalletContext'
import { Steps } from './bits'
import { MetadataNote, NftImage } from './NftMedia'
import type { Step } from './useNftActions'

const ADDRESS = /^0x(PQ[0-9a-fA-F]{64}|[0-9a-fA-F]{40})$/

/** Add a piece to a collection you are the mint authority of (NFT_MINT), with the piece beside the form. */
export function MintPanel({ collection, onMinted }: { collection: NodeNftCollection; onMinted: () => void }) {
  const w = useWallet()
  const { apiBase } = useNet()
  const [open, setOpen] = useState(collection.supply === 0)
  const [uri, setUri] = useState('')
  const [name, setName] = useState('')
  const [to, setTo] = useState('')
  const [tokenId, setTokenId] = useState('')
  const [steps, setSteps] = useState<Step[]>([])
  const [busy, setBusy] = useState(false)
  const full = collection.max_supply != null && collection.supply >= collection.max_supply
  const problem = full ? 'The collection is complete' : to && !ADDRESS.test(to) ? 'Enter a 0x… or 0xPQ… address' : uri.length > 256 ? 'The link is too long' : null
  const next = `${collection.name} #${tokenId || collection.minted + 1}`

  const mint = async () => {
    setBusy(true)
    const s: Step[] = [{ label: `Make ${name || next}`, state: 'signing' }]
    setSteps([...s])
    try {
      const params: Record<string, unknown> = { collection: collection.collection }
      if (uri) params.uri = uri
      if (name) params.name = name
      if (to) params.to = to
      if (tokenId) params.token_id = tokenId
      const { txHash } = await w.sendExchange({ op: 'NFT_MINT', params, label: `Mint ${name || 'an NFT'} in ${collection.name}` })
      const data = await waitForExchange(apiBase, txHash)
      s[0] = { ...s[0], label: `Made #${String(data.token_id ?? '')}`, state: 'done' }
      setSteps([...s])
      setUri('')
      setName('')
      setTokenId('')
      onMinted()
    } catch (e) {
      s[0] = { ...s[0], state: 'failed', error: (e as Error).message }
      setSteps([...s])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-10 rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-[17px] font-medium tracking-tight">{full ? 'Your collection is complete' : 'This collection is yours to add to'}</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {collection.max_supply ? `${collection.supply.toLocaleString('en-US')} of ${collection.max_supply.toLocaleString('en-US')} made.` : `${collection.supply.toLocaleString('en-US')} made so far.`} Only you can make more.
          </p>
        </div>
        {!full && (
          <Pill variant={open ? 'outline' : 'primary'} onClick={() => setOpen((o) => !o)}>
            {open ? 'Close' : 'Add a piece'}
          </Pill>
        )}
      </div>
      <Collapse open={open && !full}>
        <div className="grid grid-cols-1 gap-8 pt-6 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="space-y-3">
            <TextField mono id="mint-uri" label="Link to its file" value={uri} onChange={(v) => setUri(v.trim())} maxLength={256} placeholder="ipfs://…/1.json" note={<MetadataNote uri={uri} />} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_150px]">
              <TextField id="mint-name" label="Name (optional)" value={name} onChange={setName} maxLength={64} placeholder={next} />
              <TextField id="mint-id" label="Number (optional)" value={tokenId} onChange={(v) => setTokenId(v.replace(/\D/g, ''))} inputMode="numeric" placeholder={String(collection.minted + 1)} />
            </div>
            <TextField mono id="mint-to" label="Goes to" value={to} onChange={(v) => setTo(v.trim())} placeholder="You, unless you name someone" bad={!!to && !ADDRESS.test(to)} />
          </div>
          <div>
            {uri ? <NftImage uri={uri} name={name || next} rounded="rounded-2xl" /> : <div className="grid aspect-square place-items-center rounded-2xl border border-dashed text-[13px] text-muted-foreground">Its picture goes here</div>}
            <p className="mt-3 truncate text-[15px] font-medium tracking-tight">{name || next}</p>
          </div>
        </div>
        <div className="mt-6 max-w-sm space-y-3">
          <Submit problem={problem} busy={busy} onClick={() => void mint()}>
            Make this piece
          </Submit>
          <Steps steps={steps} />
        </div>
      </Collapse>
    </div>
  )
}

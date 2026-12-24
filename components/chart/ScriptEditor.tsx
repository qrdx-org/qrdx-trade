'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowUpRight } from 'lucide-react'
import { docs } from '@/lib/links'
import { complete, helpAt, indentAfter, shiftLines, stepsOver, toggleComment, type Edit, type Known, type Suggestion } from '@/lib/script/assist'
import { highlight, type Token } from '@/lib/script/highlight'
import type { RunResult } from '@/lib/script/run'
import { cn } from '@/lib/utils'

const INK: Record<Token['kind'], string> = {
  comment: 'text-muted-foreground/80 italic',
  string: 'text-bid',
  number: 'text-warn',
  keyword: 'font-semibold text-foreground',
  function: 'text-foreground underline decoration-foreground/25 underline-offset-[3px]',
  series: 'text-foreground/90',
  plain: 'text-foreground/70',
}
const ROW = 19
const PAD = 8
const GUTTER = 40
const SHOWN = 7
const LETTER: Record<Suggestion['kind'], string> = { function: 'ƒ', own: 'ƒ', name: 'x', word: '·', option: ':', text: '"' }

/**
 * A plain text area over its own coloured copy, so typing, undo and selection stay the browser's. What
 * could come next shows under the caret (Tab takes it); what the call being typed takes, along the foot.
 */
export function ScriptEditor({ source, onChange, result, known }: { source: string; onChange: (s: string) => void; result: RunResult | null; known: Known }) {
  const area = useRef<HTMLTextAreaElement>(null)
  const back = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const ruler = useRef<HTMLSpanElement>(null)
  // The text is this box's own while it is being typed, and follows the script when another opens.
  const [text, setText] = useState(source)
  const sent = useRef(source)
  const [caret, setCaret] = useState(0)
  const [list, setList] = useState<{ from: number; list: Suggestion[]; k: number; moved: boolean; left: number; top: number; up: boolean } | null>(null)
  const typing = useRef(false)
  useEffect(() => {
    if (source !== sent.current) {
      sent.current = source
      setText(source)
      setList(null)
    }
  }, [source])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(onChange)
  latest.current = onChange
  // What was typed last is kept when the editor closes before it was sent.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  const offer = (v: string, at: number, asked = false) => {
    const got = complete(v, at, known, asked)
    const [a, b] = [area.current, box.current]
    if (!got || !a || !b) return setList(null)
    const before = v.slice(0, got.from)
    const line = before.split('\n').length
    const char = (ruler.current?.getBoundingClientRect().width ?? 72) / 10
    const top = PAD + line * ROW - a.scrollTop
    const height = Math.min(got.list.length, SHOWN) * 24 + 8
    // Above the line where there is no room under it.
    const up = top + height > b.clientHeight && top - ROW > height
    setList({ ...got, k: 0, moved: false, left: Math.max(4, Math.min(GUTTER + (before.length - before.lastIndexOf('\n') - 1) * char - a.scrollLeft - 26, b.clientWidth - 296)), top: up ? top - ROW - height - 2 : Math.max(2, Math.min(top + 2, b.clientHeight - height - 2)), up })
  }
  const type = (v: string, at: number) => {
    typing.current = true
    setText(v)
    setCaret(at)
    offer(v, at)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      sent.current = v
      latest.current(v)
    }, 350)
  }
  /** Through the browser's own editing, so it can be undone. */
  const apply = (e: Edit) => {
    const el = area.current!
    el.focus()
    // Only what differs is replaced: undoing it then leaves no more than that selected.
    const old = el.value.slice(e.from, e.to)
    const least = Math.min(old.length, e.text.length)
    let [head, tail] = [0, 0]
    while (head < least && old[head] === e.text[head]) head++
    while (tail < least - head && old[old.length - 1 - tail] === e.text[e.text.length - 1 - tail]) tail++
    const put = e.text.slice(head, e.text.length - tail)
    if (put || head + tail < old.length) {
      el.setSelectionRange(e.from + head, e.to - tail)
      document.execCommand(put ? 'insertText' : 'delete', false, put)
    }
    el.setSelectionRange(...e.select)
    setCaret(e.select[1])
  }
  const take = (s: Suggestion) => {
    if (!list) return
    const end = list.from + s.insert.length - s.back
    apply({ from: list.from, to: area.current!.selectionEnd, text: s.insert, select: [end, end] })
    // A library’s name, or an option, leads on to what goes in it.
    if (s.insert.endsWith('.')) offer(area.current!.value, end)
    else setList(null)
  }

  const tokens = useMemo(() => highlight(text), [text])
  const lines = text.split('\n').length
  const stopped = result && !result.ok && text === sent.current ? result.error : null
  const bad = stopped && !stopped.library ? stopped : null
  const help = useMemo(() => helpAt(text, Math.min(caret, text.length), known), [text, caret, known])
  const chosen = useRef<HTMLLIElement>(null)
  useLayoutEffect(() => {
    // Within the list only: the page stays where it is.
    const [li, ul] = [chosen.current, chosen.current?.parentElement]
    if (li && ul) ul.scrollTop = Math.min(li.offsetTop - 4, Math.max(ul.scrollTop, li.offsetTop + li.offsetHeight + 4 - ul.clientHeight))
  }, [list?.k])
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={box} className="relative min-h-0 flex-1 overflow-hidden font-mono text-[12px] leading-[19px]">
        <span ref={ruler} aria-hidden className="invisible absolute whitespace-pre">
          {'0'.repeat(10)}
        </span>
        <div ref={back} aria-hidden className="absolute inset-0 overflow-hidden">
          <div className="flex min-h-full w-max min-w-full pb-14 pt-2">
            <div className="sticky left-0 z-[1] w-10 shrink-0 select-none bg-card pr-2.5 text-right text-muted-foreground/50">
              {Array.from({ length: lines }, (_, i) => (
                <div key={i} className={cn(bad?.line === i + 1 && 'font-semibold text-ask')}>
                  {i + 1}
                </div>
              ))}
            </div>
            <pre className="relative flex-1 whitespace-pre pr-6 font-mono">
              {bad && <span className="absolute inset-x-0 h-[19px] bg-ask/10" style={{ top: (bad.line - 1) * ROW }} />}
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
          aria-autocomplete="list"
          aria-controls={list ? 'script-next' : undefined}
          aria-activedescendant={list ? `script-next-${list.k}` : undefined}
          value={text}
          onChange={(e) => type(e.target.value, e.target.selectionEnd)}
          onSelect={(e) => {
            const at = e.currentTarget.selectionEnd
            if (!typing.current && at !== caret) setList(null)
            typing.current = false
            setCaret(at)
          }}
          onBlur={() => setList(null)}
          onScroll={(e) => {
            back.current?.scrollTo(e.currentTarget.scrollLeft, e.currentTarget.scrollTop)
            if (!typing.current) setList(null)
          }}
          onKeyDown={(e) => {
            const el = e.currentTarget
            const mod = e.metaKey || e.ctrlKey
            const [from, to] = [el.selectionStart, el.selectionEnd]
            if (list && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !mod && !e.shiftKey) {
              e.preventDefault()
              const n = list.list.length
              setList({ ...list, k: (list.k + (e.key === 'ArrowDown' ? 1 : n - 1)) % n, moved: true })
            } else if (list && ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && list.moved))) {
              e.preventDefault()
              take(list.list[list.k])
            } else if (mod && e.key === ' ') {
              e.preventDefault()
              offer(text, to, true)
            } else if (mod && e.key === '/') {
              e.preventDefault()
              apply(toggleComment(text, from, to))
            } else if (from === to && stepsOver(text, from, e.key)) {
              e.preventDefault()
              el.setSelectionRange(from + 1, from + 1)
              setCaret(from + 1)
              setList(null)
            } else if (e.key === 'Tab') {
              e.preventDefault()
              if (e.shiftKey || from !== to) apply(shiftLines(text, from, to, e.shiftKey))
              else document.execCommand('insertText', false, '  ')
            } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              setList(null)
              const indent = indentAfter(el.value.slice(0, from).split('\n').pop() ?? '')
              if (indent) {
                e.preventDefault()
                document.execCommand('insertText', false, `\n${indent}`)
              }
            } else if (e.key === 'Escape') {
              if (list) {
                e.stopPropagation()
                setList(null)
              } else el.blur()
            }
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          wrap="off"
          className="absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent pb-14 pl-10 pr-6 pt-2 font-mono text-transparent caret-foreground outline-none selection:bg-foreground/20 selection:text-transparent"
          style={{ fontSize: 12, lineHeight: `${ROW}px` }}
        />
        {list && (
          <ul id="script-next" role="listbox" aria-label="What could come next" className="menu absolute z-10 w-72 overflow-y-auto p-1 font-sans" style={{ left: list.left, top: list.top, maxHeight: SHOWN * 24 + 8 }}>
            {list.list.map((s, i) => (
              <li
                key={`${s.kind}${s.label}`}
                ref={i === list.k ? chosen : undefined}
                id={`script-next-${i}`}
                role="option"
                aria-selected={i === list.k}
                // Before the text area loses its focus.
                onPointerDown={(e) => (e.preventDefault(), take(s))}
                className={cn('flex h-6 cursor-pointer items-center gap-2 rounded-md px-1.5 text-[11px]', i === list.k ? 'bg-foreground/[0.09]' : 'hover:bg-foreground/[0.05]')}
              >
                <span aria-hidden className={cn('w-3 shrink-0 text-center font-mono', s.kind === 'own' || s.kind === 'name' ? 'text-foreground' : 'text-muted-foreground')}>
                  {LETTER[s.kind]}
                </span>
                <span className="shrink-0 font-mono">{s.label}</span>
                <span className="min-w-0 truncate text-muted-foreground">{s.detail}</span>
              </li>
            ))}
          </ul>
        )}
        {stopped && !list && (
          <div className="pop absolute inset-x-3 bottom-3 flex items-start gap-2 rounded-lg border border-ask/30 bg-popover/95 px-3 py-2 font-sans text-xs shadow-lg backdrop-blur">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ask" />
            <span>
              <span className="font-medium">
                {stopped.library ? `In the library “${stopped.library}”, line ${stopped.line}.` : `Line ${stopped.line}.`}
              </span>{' '}
              {stopped.message}
            </span>
          </div>
        )}
      </div>
      <div className="flex h-7 shrink-0 items-center gap-3 overflow-hidden border-t px-3 text-[11px] text-muted-foreground" aria-live="polite">
        {help ? (
          <>
            <code className="shrink-0 whitespace-pre font-mono">
              {help.parts.map((p, i) => (
                <span key={i} className={p.on ? 'rounded bg-foreground px-1 text-background' : i === 0 ? 'text-foreground' : undefined}>
                  {p.text}
                </span>
              ))}
            </code>
            <span className="min-w-0 truncate">{help.about}</span>
            {help.builtIn && (
              <a href={docs.scriptFunction(help.name)} target="_blank" rel="noopener noreferrer" className="ml-auto flex shrink-0 items-center gap-0.5 font-medium text-foreground/80 hover:text-foreground">
                Docs <ArrowUpRight className="h-3 w-3" />
              </a>
            )}
          </>
        ) : (
          <span className="truncate">
            <Key>Tab</Key> takes a suggestion, <Key>Ctrl Space</Key> asks for one, <Key>Ctrl /</Key> comments lines
          </span>
        )}
      </div>
    </div>
  )
}

const Key = ({ children }: { children: string }) => <kbd className="rounded border bg-foreground/[0.04] px-1 font-sans text-[10px] text-foreground/80">{children}</kbd>

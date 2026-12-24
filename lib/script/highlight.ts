/** Splits a script's text into coloured runs for the editor. Display only: lib/script/lang.ts decides what it means. */
import { KEYWORDS } from './lang'
import { FUNCTIONS, VARIABLES } from './run'

export type Token = { text: string; kind: 'comment' | 'string' | 'number' | 'keyword' | 'function' | 'series' | 'plain' }
const WORDS = new Set(KEYWORDS)
const FN = new Set([...FUNCTIONS.map((f) => f.name), 'hist'])
const SERIES = new Set(VARIABLES.map((v) => v.name))
const PARTS = /(\/\/[^\n]*|#(?![0-9a-fA-F]{6}\b)[^\n]*)|("[^"\n]*"?|'[^'\n]*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|([\s\S])/g

export function highlight(src: string): Token[] {
  const out: Token[] = []
  const own = new Set([...src.matchAll(/^\s*fn\s+(\w+)/gm)].map((m) => m[1]))
  for (const m of src.matchAll(PARTS)) {
    const [word, end] = [m[4], m.index + m[0].length]
    // A name is a function where it is called: `size` and `last` may be a script's own names elsewhere.
    const called = word && /^\s*\(/.test(src.slice(end, end + 8))
    const kind: Token['kind'] = m[1]
      ? 'comment'
      : m[2]
        ? 'string'
        : m[3]
          ? 'number'
          : !word
            ? 'plain'
            : called && (FN.has(word) || own.has(word))
              ? 'function'
              : WORDS.has(word) && !/^\s*[:=](?!=)/.test(src.slice(end, end + 8))
                ? 'keyword'
                : SERIES.has(word)
                  ? 'series'
                  : 'plain'
    const last = out[out.length - 1]
    if (kind === 'plain' && last?.kind === 'plain') last.text += m[0]
    else out.push({ text: m[0], kind })
  }
  return out
}

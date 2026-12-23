/** Splits a script's text into coloured runs for the editor. Display only: lib/script/lang.ts decides what it means. */
import { FUNCTIONS, VARIABLES } from './run'

export type Token = { text: string; kind: 'comment' | 'string' | 'number' | 'keyword' | 'function' | 'series' | 'plain' }
const KEYWORDS = new Set(['if', 'else', 'for', 'to', 'var', 'fn', 'and', 'or', 'not', 'true', 'false', 'na'])
const FN = new Set([...FUNCTIONS.map((f) => f.name), 'hist'])
const SERIES = new Set(VARIABLES.map((v) => v.name))
const PARTS = /(\/\/[^\n]*|#(?![0-9a-fA-F]{6}\b)[^\n]*)|("[^"\n]*"?|'[^'\n]*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|([\s\S])/g

export function highlight(src: string): Token[] {
  const out: Token[] = []
  for (const m of src.matchAll(PARTS)) {
    const kind: Token['kind'] = m[1] ? 'comment' : m[2] ? 'string' : m[3] ? 'number' : m[4] ? (KEYWORDS.has(m[4]) ? 'keyword' : FN.has(m[4]) ? 'function' : SERIES.has(m[4]) ? 'series' : 'plain') : 'plain'
    const last = out[out.length - 1]
    if (kind === 'plain' && last?.kind === 'plain') last.text += m[0]
    else out.push({ text: m[0], kind })
  }
  return out
}

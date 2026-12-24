/** Theme colours for the chart's canvas, which cannot read CSS variables. */

/** A theme variable ("158 64% 36%") as rgba(), which the chart's colour parser accepts. */
export function cssColor(name: string, alpha = 1): string {
  if (typeof window === 'undefined') return 'rgba(136,136,136,1)'
  const m = /([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/.exec(getComputedStyle(document.documentElement).getPropertyValue(name))
  if (!m) return `rgba(136,136,136,${alpha})`
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100]
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))))
  return `rgba(${f(0)},${f(8)},${f(4)},${alpha})`
}

type Rgb = [number, number, number]
const VAR: Record<string, string> = { fg: '--foreground', bid: '--bid', ask: '--ask', warn: '--warn', muted: '--muted-foreground' }

/** An indicator's or script's colour (`fg`, `bid`, `ask`, `warn`, `muted`, a hex code or a `mix:`) for the canvas. */
export const plotColor = (c: string, alpha = 1): string => `rgba(${rgb(c).join(',')},${alpha})`

/** `mix:bid:ask:0.4`: four tenths of the way from one colour to the other. */
const MIX = /^mix:([^:]+):([^:]+):([\d.]+)$/
function rgb(c: string): Rgb {
  if (VAR[c]) return cssColor(VAR[c]).match(/[\d.]+/g)!.slice(0, 3).map(Number) as Rgb
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
  if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]
  const mix = MIX.exec(c)
  if (!mix) return rgb('fg')
  const [a, b, t] = [rgb(mix[1]), rgb(mix[2]), Number(mix[3])]
  return a.map((v, k) => Math.round(v + (b[k] - v) * t)) as Rgb
}

/** The same colour for the page's own elements. */
export function plotCss(c: string): string {
  const mix = MIX.exec(c)
  return mix ? `color-mix(in srgb, ${plotCss(mix[2])} ${Number(mix[3]) * 100}%, ${plotCss(mix[1])})` : VAR[c] ? `hsl(var(${VAR[c]}))` : c
}

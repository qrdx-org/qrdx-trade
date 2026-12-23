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

const VAR: Record<string, string> = { fg: '--foreground', bid: '--bid', ask: '--ask', warn: '--warn', muted: '--muted-foreground' }

/** An indicator's or script's colour (`fg`, `bid`, `ask`, `warn`, `muted` or a hex code) for the canvas. */
export function plotColor(c: string, alpha = 1): string {
  if (VAR[c]) return cssColor(VAR[c], alpha)
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
  return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})` : cssColor('--foreground', alpha)
}

/** The same colour for the page's own elements. */
export const plotCss = (c: string): string => (VAR[c] ? `hsl(var(${VAR[c]}))` : c)

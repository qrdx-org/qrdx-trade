import type { IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, Logical, PrimitivePaneViewZOrder, SeriesType, Time } from 'lightweight-charts'
import type { Band, Shade, Shape } from '@/lib/chart/indicators'
import { plotColor } from '@/lib/chart/theme'

/** What one pane shows besides its lines. Bars are counted from the chart's first. */
export interface Ink {
  bands: Band[]
  shades: Shade[]
  shapes: Shape[]
}
export const NO_INK: Ink = { bands: [], shades: [], shapes: [] }

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/**
 * A script's fills, backgrounds, lines, boxes and labels, drawn on one pane of the chart's own canvas,
 * so they move with it. Areas go under the candles; lines and texts go over them.
 */
export class ScriptInk implements ISeriesPrimitive<Time> {
  private ink = NO_INK
  private redraw: (() => void) | null = null
  private readonly inks = new Map<string, string>()
  private readonly views: IPrimitivePaneView[]

  constructor(
    private readonly chart: IChartApi,
    private readonly series: ISeriesApi<SeriesType>,
    private readonly font: string
  ) {
    const view = (z: PrimitivePaneViewZOrder, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): IPrimitivePaneView => ({
      zOrder: () => z,
      renderer: () => ({ draw: (t: Target) => t.useMediaCoordinateSpace(({ context, mediaSize }) => (context.save(), draw(context, mediaSize.width, mediaSize.height), context.restore())) }),
    })
    this.views = [view('bottom', (g, w, h) => this.under(g, w, h)), view('normal', (g, w, h) => this.over(g, w, h))]
  }
  attached(p: { requestUpdate: () => void }) {
    this.redraw = p.requestUpdate
  }
  detached() {
    this.redraw = null
  }
  paneViews() {
    return this.views
  }
  set(ink: Ink) {
    if (ink === this.ink) return
    this.ink = ink
    this.redraw?.()
  }

  /** Reading a theme colour asks the page for its styles: once for each is enough. */
  private color(c: string, alpha: number): string {
    const k = `${c}|${alpha}`
    let v = this.inks.get(k)
    if (!v) this.inks.set(k, (v = plotColor(c, alpha)))
    return v
  }
  private x(bar: number): number {
    return this.chart.timeScale().logicalToCoordinate(bar as Logical) ?? NaN
  }
  private y(v: number): number {
    return this.series.priceToCoordinate(v) ?? NaN
  }

  private under(g: CanvasRenderingContext2D, w: number, h: number) {
    const seen = this.chart.timeScale().getVisibleLogicalRange()
    if (!seen) return
    const half = this.chart.timeScale().options().barSpacing / 2
    const [from, to] = [Math.max(0, Math.floor(seen.from) - 1), Math.ceil(seen.to) + 1]
    for (const s of this.ink.shades) {
      const end = Math.min(to, s.colors.length - 1)
      // Bars of one colour in a row are one rectangle: no seams between them.
      for (let i = from; i <= end; i++) {
        const c = s.colors[i]
        if (!c) continue
        let k = i
        while (k < end && s.colors[k + 1] === c) k++
        g.fillStyle = this.color(c, s.opacity)
        const [a, b] = [Math.round(this.x(i) - half), Math.round(this.x(k) + half)]
        g.fillRect(a, 0, b - a, h)
        i = k
      }
    }
    for (const f of this.ink.bands) {
      const end = Math.min(to, f.a.length - 1)
      for (let i = from; i < end; i++) {
        const c = f.colors[i + 1]
        if (!c || f.a[i] === null || f.b[i] === null) continue
        let k = i
        while (k < end && f.colors[k + 1] === c && f.a[k + 1] !== null && f.b[k + 1] !== null) k++
        if (k === i) continue
        g.fillStyle = this.color(c, f.opacity)
        g.beginPath()
        for (let j = i; j <= k; j++) g.lineTo(this.x(j), this.y(f.a[j]!))
        for (let j = k; j >= i; j--) g.lineTo(this.x(j), this.y(f.b[j]!))
        g.fill()
        i = k - 1
      }
    }
    for (const s of this.ink.shapes) {
      if (s.kind !== 'box') continue
      const [x1, x2, y1, y2] = [this.x(s.from.bar) - half, s.extend ? w + 2 : this.x(s.to.bar) + half, this.y(s.from.v), this.y(s.to.v)]
      if (![x1, x2, y1, y2].every(Number.isFinite) || x2 < 0 || x1 > w) continue
      g.fillStyle = this.color(s.color, s.opacity)
      g.fillRect(x1, y1, x2 - x1, Math.max(1, y2 - y1))
      // Thin rows, as of a volume profile, are clearer without an edge.
      if (y2 - y1 < 14 && !s.text) continue
      g.strokeStyle = this.color(s.color, Math.min(1, s.opacity * 3))
      g.lineWidth = 1
      g.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, Math.max(0, y2 - y1 - 1))
    }
  }

  private over(g: CanvasRenderingContext2D, w: number, h: number) {
    g.font = `10.5px ${this.font}`
    g.textBaseline = 'middle'
    for (const s of this.ink.shapes) {
      let [x1, y1, x2, y2] = [this.x(s.from.bar), this.y(s.from.v), this.x(s.to.bar), this.y(s.to.v)]
      if (![x1, y1, x2, y2].every(Number.isFinite)) continue
      if (s.kind === 'line') {
        if (s.extend && x2 !== x1) [x2, y2] = [w + 2, y1 + ((y2 - y1) * (w + 2 - x1)) / (x2 - x1)]
        if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > w) continue
        g.strokeStyle = this.color(s.color, s.opacity)
        g.lineWidth = s.width
        g.setLineDash(s.dash ? [4, 4] : [])
        g.beginPath()
        g.moveTo(x1, y1)
        g.lineTo(x2, y2)
        g.stroke()
        g.setLineDash([])
        if (s.text) this.words(g, s.text, Math.min(x2, w - 6), y2 - 9, 'right', s.color)
      } else if (s.kind === 'box') {
        const half = this.chart.timeScale().options().barSpacing / 2
        // Inside a thin box; over a tall one, clear of the candles in it.
        if (s.text && x1 < w && (s.extend || x2 + half > 0)) this.words(g, s.text, Math.max(x1 - half, 0) + (y2 - y1 < 20 ? 5 : 1), y2 - y1 < 20 ? (y1 + y2) / 2 : y1 - 8, 'left', s.color, false)
      } else if (x1 > -80 && x1 < w + 80) this.words(g, s.text, x1, Math.min(h - 9, Math.max(9, y1 + (s.above ? -13 : 13))), 'center', s.color)
    }
  }

  private words(g: CanvasRenderingContext2D, t: string, x: number, y: number, align: 'left' | 'center' | 'right', color: string, back = true) {
    g.textAlign = align
    if (back) {
      const w = g.measureText(t).width + 8
      g.fillStyle = this.backing()
      g.beginPath()
      g.roundRect(align === 'center' ? x - w / 2 : align === 'right' ? x - w + 4 : x - 4, y - 8, w, 16, 4)
      g.fill()
    }
    g.fillStyle = this.color(color, 1)
    g.fillText(t, x, y + 0.5)
  }
  private back: string | null = null
  private backing(): string {
    return (this.back ??= `hsl(${getComputedStyle(document.documentElement).getPropertyValue('--card').trim()} / 0.86)`)
  }
}

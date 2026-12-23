'use client'

import { useEffect, useReducer } from 'react'
import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts'

/**
 * Re-render when the chart's axes move (a scroll, a zoom, a drag of the price axis, a new high), so
 * what is laid over it stays on its prices. A primitive that draws nothing is how the library says so.
 */
export function useChartFrame(chart: IChartApi | null, series: ISeriesApi<SeriesType> | null) {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!chart || !series) return
    let raf = 0
    const soon = () => {
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0
          bump()
        })
    }
    const probe = { updateAllViews: soon }
    series.attachPrimitive(probe as Parameters<ISeriesApi<SeriesType, Time>['attachPrimitive']>[0])
    chart.timeScale().subscribeVisibleLogicalRangeChange(soon)
    const ro = new ResizeObserver(soon)
    ro.observe(chart.chartElement())
    soon()
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      // The chart may have been removed first (a new theme or chart type).
      try {
        series.detachPrimitive(probe as Parameters<ISeriesApi<SeriesType, Time>['detachPrimitive']>[0])
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(soon)
      } catch {}
    }
  }, [chart, series])
}

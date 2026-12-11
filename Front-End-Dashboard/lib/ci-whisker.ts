/**
 * A 95% interval drawn as a whisker over each bar of a category bar chart (11 Dec 2026, panel revisions C2/C3).
 *
 * ECharts has no error-bar series, so this is a custom series: each item is [categoryIndex, low, high] and is drawn
 * as a line from low to high with a short cap at each end. `encode` puts both ends on the value axis, so the axis
 * stretches to fit the whole interval and not only the bar. Presentation only: it draws the values it is given.
 */
import type { CustomSeriesOption, CustomSeriesRenderItemAPI, CustomSeriesRenderItemParams, CustomSeriesRenderItemReturn } from "echarts";

export type CiItem = { index: number; low: number; high: number };

export function ciWhiskerSeries(opts: {
  /** True when the categories run down the y axis (horizontal bars). */
  horizontal: boolean;
  items: CiItem[];
  color: string;
  name?: string;
}): CustomSeriesOption {
  const { horizontal, items, color } = opts;
  const renderItem = (_params: CustomSeriesRenderItemParams, api: CustomSeriesRenderItemAPI): CustomSeriesRenderItemReturn => {
    const cat = Number(api.value(0));
    const low = Number(api.value(1));
    const high = Number(api.value(2));
    if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
    const a = horizontal ? api.coord([low, cat]) : api.coord([cat, low]);
    const b = horizontal ? api.coord([high, cat]) : api.coord([cat, high]);
    // The cap is a quarter of the category band, kept between 6 and 14 px.
    const band = api.size ? (api.size(horizontal ? [0, 1] : [1, 0]) as number[]) : [0, 0];
    const cap = Math.max(6, Math.min(14, (horizontal ? band[1] : band[0]) * 0.25)) / 2;
    const style = { stroke: color, lineWidth: 1.6 };
    const line = (x1: number, y1: number, x2: number, y2: number) => ({ type: "line" as const, shape: { x1, y1, x2, y2 }, style });
    return {
      type: "group",
      children: horizontal
        ? [line(a[0], a[1], b[0], b[1]), line(a[0], a[1] - cap, a[0], a[1] + cap), line(b[0], b[1] - cap, b[0], b[1] + cap)]
        : [line(a[0], a[1], b[0], b[1]), line(a[0] - cap, a[1], a[0] + cap, a[1]), line(b[0] - cap, b[1], b[0] + cap, b[1])],
    };
  };
  return {
    type: "custom",
    name: opts.name ?? "95% interval",
    renderItem,
    data: items.map((d) => [d.index, d.low, d.high]),
    encode: horizontal ? { x: [1, 2], y: 0 } : { x: 0, y: [1, 2] },
    z: 4,
    silent: true,
    tooltip: { show: false },
  };
}

/** Dark or white text for a label drawn inside a bar of this "#rrggbb" colour, by its relative luminance. */
export function inkOn(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  // White wins when its contrast against the bar beats near-black's (#10213f, L about 0.016).
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.066) ? "#ffffff" : "#10213f";
}

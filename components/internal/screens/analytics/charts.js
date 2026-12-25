import { clock } from "@/lib/analytics/figures";
import { moneyText } from "@/lib/orders/money";

import {
  INK,
  PALETTE,
  areaGradient,
  baseGrid,
  baseLegend,
  baseTooltip,
  categoryAxis,
  emphasisBar,
  emphasisLine,
  emphasisPie,
  itemTooltip,
  staggerDelay,
  valueAxis,
  withEnter,
} from "./theme";

// The chart shapes the reports share. Values are plain numbers; `money` names the currency they are in.

const short = (v) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : `${v}`);
export const writer = (money) => (v) => (v === null || v === undefined || v === "-" ? "–" : money ? moneyText(Math.round(v * 100) / 100, money) : Number(v).toLocaleString("en-US"));
const escape = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
const axisTip = (formats) => (items) =>
  [escape(items[0]?.axisValueLabel ?? items[0]?.name), ...items.filter((i) => i.value !== null && i.value !== undefined).map((i) => `${i.marker} ${escape(i.seriesName)}: <b>${(formats[i.seriesName] || writer())(i.value)}</b>`)].join("<br/>");
const cut = (text, max = 22) => (String(text).length > max ? `${String(text).slice(0, max - 1)}…` : String(text));

// lines: [{ name, data, money?, bar?, right?, dashed?, faint?, color? }] over the same labels.
export function trend({ labels, lines, zoom = true, unit = "" }) {
  const formats = Object.fromEntries(lines.map((l) => [l.name, unit ? (v) => `${v}${unit}` : writer(l.money)]));
  const right = lines.some((l) => l.right);
  return withEnter({
    color: PALETTE,
    backgroundColor: "transparent",
    tooltip: baseTooltip({ formatter: axisTip(formats) }),
    legend: lines.length > 1 ? { ...baseLegend, type: "scroll" } : undefined,
    grid: baseGrid({ top: 16, bottom: lines.length > 1 ? 32 : 0 }),
    xAxis: categoryAxis(labels, { axisLabel: { color: INK.faint, fontSize: 11, hideOverlap: true } }),
    yAxis: [
      valueAxis({ minInterval: 1, axisLabel: { color: INK.faint, fontSize: 11, formatter: (v) => `${short(v)}${unit}` } }),
      ...(right ? [valueAxis({ minInterval: 1, splitLine: { show: false }, axisLabel: { color: INK.faint, fontSize: 11, formatter: short } })] : []),
    ],
    dataZoom: zoom && labels.length > 20 ? [{ type: "inside", throttle: 60, zoomOnMouseWheel: "ctrl" }] : undefined,
    series: lines.map((l, i) => {
      const color = l.color || PALETTE[i % PALETTE.length];
      const base = { name: l.name, data: l.data, yAxisIndex: l.right ? 1 : 0, stack: l.stack };
      return l.bar
        ? { ...base, type: "bar", barMaxWidth: 18, itemStyle: { borderRadius: l.stack ? 0 : [4, 4, 0, 0], color }, emphasis: emphasisBar, animationDelay: staggerDelay(20) }
        : {
            ...base,
            type: "line",
            smooth: 0.3,
            symbol: "circle",
            symbolSize: 6,
            showSymbol: labels.length < 3,
            lineStyle: { width: l.faint ? 1 : 2.25, color, type: l.dashed ? "dashed" : "solid" },
            itemStyle: { color },
            areaStyle: l.area ? { color: areaGradient(color, 0.2, 0.01) } : undefined,
            emphasis: emphasisLine,
          };
    }),
  });
}

// rows: [{ name, value }], biggest at the top.
export function bars({ rows, money = "", unit = "", name = "" }) {
  const write = unit ? (v) => `${v}${unit}` : writer(money);
  return withEnter({
    color: PALETTE,
    backgroundColor: "transparent",
    tooltip: { ...itemTooltip, formatter: (p) => `${escape(p.name)}<br/><b>${write(p.value)}</b>${name ? ` ${name}` : ""}` },
    grid: baseGrid({ top: 4, right: money ? 72 : 48 }),
    xAxis: valueAxis({ minInterval: 1, axisLabel: { color: INK.faint, fontSize: 11, formatter: (v) => `${short(v)}${unit}`, hideOverlap: true } }),
    yAxis: { ...categoryAxis(rows.map((r) => r.name)), inverse: true, axisLabel: { color: INK.muted, fontSize: 11, formatter: (v) => cut(v) } },
    series: [
      {
        type: "bar",
        data: rows.map((r) => r.value),
        barMaxWidth: 20,
        itemStyle: { borderRadius: [0, 5, 5, 0], color: "#e7e7e7" },
        label: { show: true, position: "right", color: INK.faint, fontSize: 11, formatter: (p) => write(p.value) },
        emphasis: emphasisBar,
        animationDelay: staggerDelay(45),
      },
    ],
  });
}

// Shares of a whole. More than seven slices can't be told apart, so the smallest become "Other".
export function donut({ rows, unit = "" }) {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const data = sorted.length > 7 ? [...sorted.slice(0, 6), { name: "Other", value: sorted.slice(6).reduce((n, r) => n + r.value, 0) }] : sorted;
  return withEnter({
    color: PALETTE,
    backgroundColor: "transparent",
    tooltip: { ...itemTooltip, formatter: (p) => `${escape(p.name)}<br/><b>${Number(p.value).toLocaleString("en-US")}</b> ${unit} (${p.percent}%)` },
    legend: { ...baseLegend, type: "scroll" },
    series: [
      {
        type: "pie",
        radius: ["52%", "74%"],
        center: ["50%", "44%"],
        padAngle: data.length > 1 ? 2 : 0,
        itemStyle: { borderRadius: 6, borderColor: "#1a1a1a", borderWidth: 2 },
        label: { color: INK.muted, fontSize: 11, formatter: (p) => `${cut(p.name, 18)}\n${p.percent}%` },
        labelLine: { lineStyle: { color: "#525252" } },
        emphasis: emphasisPie,
        data,
      },
    ],
  });
}

// Steps from many to few, as bars centred on one line. steps: [{ name, value }].
export function steps(rows) {
  const first = rows[0]?.value || 0;
  const share = (v) => (first ? `${Math.round((v / first) * 1000) / 10}%` : "0%");
  return withEnter({
    ...bars({ rows }),
    tooltip: { ...itemTooltip, formatter: (p) => `${escape(p.name)}<br/><b>${Number(p.value).toLocaleString("en-US")}</b> (${share(p.value)} of ${escape(rows[0]?.name || "").toLowerCase()})` },
    grid: baseGrid({ top: 4, right: 96 }),
    series: [
      {
        type: "bar",
        data: rows.map((r) => r.value),
        barMaxWidth: 44,
        showBackground: true,
        backgroundStyle: { color: "#262626", borderRadius: [0, 6, 6, 0] },
        itemStyle: { borderRadius: [0, 6, 6, 0], color: "#e7e7e7" },
        label: { show: true, position: "right", color: INK.muted, fontSize: 11, formatter: (p) => `${Number(p.value).toLocaleString("en-US")} · ${share(p.value)}` },
        animationDelay: staggerDelay(80),
      },
    ],
  });
}

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// When things happen: cells of { dow 1 to 7, hour, count }.
export function heat(cells) {
  const max = Math.max(1, ...cells.map((c) => c.count));
  return withEnter({
    backgroundColor: "transparent",
    tooltip: { ...itemTooltip, formatter: (p) => `${DOW[p.value[1]]} ${clock(p.value[0] * 60)}<br/><b>${p.value[2].toLocaleString("en-US")}</b>` },
    grid: baseGrid({ top: 4, bottom: 44 }),
    xAxis: categoryAxis(Array.from({ length: 24 }, (_, h) => clock(h * 60)), { axisLabel: { color: INK.faint, fontSize: 11, hideOverlap: true } }),
    yAxis: { ...categoryAxis(DOW), inverse: true },
    visualMap: { min: 0, max, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, itemWidth: 10, textStyle: { color: INK.faint, fontSize: 11 }, inRange: { color: ["#262626", "#737373", "#ffffff"] } },
    series: [{ type: "heatmap", data: cells.map((c) => [c.hour, c.dow - 1, c.count]), itemStyle: { borderRadius: 3, borderColor: "#1a1a1a", borderWidth: 2 } }],
  });
}

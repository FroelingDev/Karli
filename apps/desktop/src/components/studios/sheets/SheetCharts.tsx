import * as React from "react";
import { ChartBar, ChartLine, ChartPieSlice, GearSix, Trash, X } from "@phosphor-icons/react";
import {
  extractChartData,
  type Calc,
  type SheetChart,
  type SheetChartType,
  type SheetData,
} from "@karli/sheets";
import { KARLI_LOOK } from "../data/dashFrame";

export interface SheetChartsLayerProps {
  sheet: SheetData;
  si: number;
  calc: Calc;
  zoom: number;
  dark: boolean;
  editable: boolean;
  onUpdateChart: (chartId: string, patch: Partial<SheetChart>) => void;
  onDeleteChart: (chartId: string) => void;
}

const CHART_TYPES: Array<{ id: SheetChartType; label: string }> = [
  { id: "column", label: "Column" },
  { id: "bar", label: "Bar" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "pie", label: "Pie" },
  { id: "donut", label: "Donut" },
];

function fmtTick(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** Floating interactive chart cards rendered inside the spreadsheet scroll stage. */
export function SheetChartsLayer({
  sheet,
  si,
  calc,
  zoom,
  dark,
  editable,
  onUpdateChart,
  onDeleteChart,
}: SheetChartsLayerProps): React.ReactElement | null {
  const charts = sheet.charts;
  if (!charts || charts.length === 0) return null;

  return (
    <>
      {charts.map((chart) => (
        <SheetChartCard
          key={chart.id}
          chart={chart}
          sheet={sheet}
          si={si}
          calc={calc}
          zoom={zoom}
          dark={dark}
          editable={editable}
          onUpdate={(patch) => onUpdateChart(chart.id, patch)}
          onDelete={() => onDeleteChart(chart.id)}
        />
      ))}
    </>
  );
}

function SheetChartCard({
  chart,
  sheet,
  si,
  calc,
  zoom,
  dark,
  editable,
  onUpdate,
  onDelete,
}: {
  chart: SheetChart;
  sheet: SheetData;
  si: number;
  calc: Calc;
  zoom: number;
  dark: boolean;
  editable: boolean;
  onUpdate: (patch: Partial<SheetChart>) => void;
  onDelete: () => void;
}): React.ReactElement {
  const [editing, setEditing] = React.useState(false);
  const [titleDraft, setTitleDraft] = React.useState(chart.title ?? "");
  const [rangeDraft, setRangeDraft] = React.useState(chart.range);
  const [hoverTip, setHoverTip] = React.useState<{ x: number; y: number; text: string } | null>(null);
  const [dragRect, setDragRect] = React.useState<{ x: number; y: number; w: number; h: number } | null>(null);

  React.useEffect(() => {
    setTitleDraft(chart.title ?? "");
    setRangeDraft(chart.range);
  }, [chart.title, chart.range]);

  const x = dragRect?.x ?? chart.x ?? 460;
  const y = dragRect?.y ?? chart.y ?? 24;
  const w = dragRect?.w ?? chart.w ?? 440;
  const h = dragRect?.h ?? chart.h ?? 280;

  const palette = KARLI_LOOK[dark ? "dark" : "light"].charts;
  const data = React.useMemo(
    () => extractChartData(sheet, si, calc, chart.range),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet.cells, chart.range, si, calc],
  );

  const startMove = (e: React.PointerEvent) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = x;
    const oy = y;
    let fx = ox;
    let fy = oy;
    const onMove = (ev: PointerEvent) => {
      fx = Math.max(0, Math.round(ox + (ev.clientX - sx) / zoom));
      fy = Math.max(0, Math.round(oy + (ev.clientY - sy) / zoom));
      setDragRect({ x: fx, y: fy, w, h });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragRect(null);
      if (fx !== ox || fy !== oy) onUpdate({ x: fx, y: fy });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startResize = (e: React.PointerEvent) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const ow = w;
    const oh = h;
    let fw = ow;
    let fh = oh;
    const onMove = (ev: PointerEvent) => {
      fw = Math.max(260, Math.min(1100, Math.round(ow + (ev.clientX - sx) / zoom)));
      fh = Math.max(200, Math.min(800, Math.round(oh + (ev.clientY - sy) / zoom)));
      setDragRect({ x, y, w: fw, h: fh });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragRect(null);
      if (fw !== ow || fh !== oh) onUpdate({ w: fw, h: fh });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const TypeIcon =
    chart.type === "line" || chart.type === "area"
      ? ChartLine
      : chart.type === "pie" || chart.type === "donut"
        ? ChartPieSlice
        : ChartBar;

  return (
    <div
      className="sh-chart-card"
      style={{
        left: x * zoom,
        top: y * zoom,
        width: w * zoom,
        height: h * zoom,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="sh-chart-head" onPointerDown={startMove}>
        <TypeIcon size={14} className="sh-chart-icon" />
        <span className="sh-chart-title">{chart.title || `Chart (${chart.range})`}</span>
        <span className="sh-chart-range-pill">{chart.range}</span>
        {editable ? (
          <div className="sh-chart-actions" onPointerDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="sh-chart-btn"
              title="Edit chart"
              data-on={editing || undefined}
              onClick={() => setEditing((v) => !v)}
            >
              <GearSix size={13} />
            </button>
            <button type="button" className="sh-chart-btn" title="Delete chart" onClick={onDelete}>
              <Trash size={13} />
            </button>
          </div>
        ) : null}
      </div>

      {editing ? (
        <div className="sh-chart-editor" onPointerDown={(e) => e.stopPropagation()}>
          <div className="sh-chart-ed-row">
            <label>
              <span>Type</span>
              <select
                value={chart.type}
                onChange={(e) => onUpdate({ type: e.target.value as SheetChartType })}
              >
                {CHART_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Range</span>
              <input
                value={rangeDraft}
                onChange={(e) => setRangeDraft(e.target.value)}
                onBlur={() => {
                  if (rangeDraft.trim() && rangeDraft.trim() !== chart.range) {
                    onUpdate({ range: rangeDraft.trim().toUpperCase() });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && rangeDraft.trim()) {
                    onUpdate({ range: rangeDraft.trim().toUpperCase() });
                  }
                }}
              />
            </label>
          </div>
          <div className="sh-chart-ed-row">
            <label style={{ flex: 1 }}>
              <span>Title</span>
              <input
                value={titleDraft}
                placeholder="Chart title"
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => onUpdate({ title: titleDraft.trim() || undefined })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onUpdate({ title: titleDraft.trim() || undefined });
                }}
              />
            </label>
            <label className="sh-chart-check">
              <input
                type="checkbox"
                checked={chart.showLegend !== false}
                onChange={(e) => onUpdate({ showLegend: e.target.checked })}
              />
              <span>Legend</span>
            </label>
            <button type="button" className="sh-chart-btn" onClick={() => setEditing(false)} aria-label="Close chart settings">
              <X size={13} />
            </button>
          </div>
        </div>
      ) : null}

      <div className="sh-chart-body" onMouseLeave={() => setHoverTip(null)}>
        {data.categories.length === 0 || data.series.length === 0 ? (
          <div className="sh-chart-empty">No numeric data in {chart.range}</div>
        ) : (
          <ChartSvg
            type={chart.type}
            categories={data.categories}
            series={data.series}
            palette={palette}
            stacked={Boolean(chart.stacked)}
            showLegend={chart.showLegend !== false}
            onHover={setHoverTip}
          />
        )}
        {hoverTip ? (
          <div
            className="sh-chart-tip"
            style={{
              left: Math.min(Math.max(8, hoverTip.x), Math.max(8, w * zoom - 150)),
              top: Math.max(8, hoverTip.y - 34),
            }}
          >
            {hoverTip.text}
          </div>
        ) : null}
      </div>

      {editable ? (
        <div
          className="sh-chart-resize"
          title="Resize chart"
          onPointerDown={startResize}
        />
      ) : null}
    </div>
  );
}

function ChartSvg({
  type,
  categories,
  series,
  palette,
  stacked,
  showLegend,
  onHover,
}: {
  type: SheetChartType;
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  palette: string[];
  stacked: boolean;
  showLegend: boolean;
  onHover: (tip: { x: number; y: number; text: string } | null) => void;
}): React.ReactElement {
  const vbW = 420;
  const vbH = 220;

  if (type === "pie" || type === "donut") {
    const vals = series[0]?.values ?? [];
    const total = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const cx = showLegend ? 130 : 210;
    const cy = 110;
    const r = 82;
    const inner = type === "donut" ? 46 : 0;
    let angle = -Math.PI / 2;

    const slices = categories.map((cat, i) => {
      const val = Math.max(0, vals[i] ?? 0);
      const frac = val / total;
      const sweep = frac * Math.PI * 2;
      const start = angle;
      const end = angle + sweep;
      angle = end;
      const large = sweep > Math.PI ? 1 : 0;
      const x1 = cx + Math.cos(start) * r;
      const y1 = cy + Math.sin(start) * r;
      const x2 = cx + Math.cos(end) * r;
      const y2 = cy + Math.sin(end) * r;
      let d: string;
      if (inner > 0) {
        const ix1 = cx + Math.cos(end) * inner;
        const iy1 = cy + Math.sin(end) * inner;
        const ix2 = cx + Math.cos(start) * inner;
        const iy2 = cy + Math.sin(start) * inner;
        d = `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${inner} ${inner} 0 ${large} 0 ${ix2} ${iy2} Z`;
      } else {
        d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
      }
      return { cat, val, pct: Math.round(frac * 100), d, color: palette[i % palette.length]! };
    });

    return (
      <svg viewBox={`0 0 ${vbW} ${vbH}`} className="sh-chart-svg" role="img" aria-label={`${type} chart`}>
        {slices.map((s, i) => (
          <path
            key={i}
            d={s.d}
            fill={s.color}
            className="sh-chart-mark"
            onMouseMove={(ev) => {
              const box = ev.currentTarget.ownerSVGElement?.getBoundingClientRect();
              if (!box) return;
              onHover({ x: ev.clientX - box.left, y: ev.clientY - box.top, text: `${s.cat}: ${fmtTick(s.val)} (${s.pct}%)` });
            }}
          />
        ))}
        {showLegend ? (
          <g transform="translate(236, 26)">
            {slices.slice(0, 7).map((s, i) => (
              <g key={i} transform={`translate(0, ${i * 23})`}>
                <rect width="10" height="10" rx="3" fill={s.color} y="2" />
                <text x="16" y="11" className="sh-chart-legend-txt">
                  {s.cat.slice(0, 14)} ({s.pct}%)
                </text>
              </g>
            ))}
          </g>
        ) : null}
      </svg>
    );
  }

  const padL = type === "bar" ? 72 : 44;
  const padR = 16;
  const padT = showLegend && series.length > 1 ? 26 : 12;
  const padB = 30;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const allVals: number[] = [];
  if (stacked) {
    for (let i = 0; i < categories.length; i++) {
      allVals.push(series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
    }
  } else {
    for (const s of series) allVals.push(...s.values);
  }
  const maxVal = Math.max(0, ...allVals, 1);
  const minVal = Math.min(0, ...allVals);
  const span = Math.max(1e-6, maxVal - minVal);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => minVal + t * span);

  if (type === "bar") {
    const slotH = plotH / Math.max(1, categories.length);
    const groupH = Math.max(8, slotH * 0.74);
    const barH = stacked ? groupH : Math.max(4, groupH / Math.max(1, series.length));

    return (
      <svg viewBox={`0 0 ${vbW} ${vbH}`} className="sh-chart-svg" role="img" aria-label="Bar chart">
        {ticks.map((tv, i) => {
          const x = padL + ((tv - minVal) / span) * plotW;
          return (
            <g key={i}>
              <line x1={x} y1={padT} x2={x} y2={padT + plotH} className="sh-chart-grid" />
              <text x={x} y={vbH - 10} textAnchor="middle" className="sh-chart-axis-txt">
                {fmtTick(tv)}
              </text>
            </g>
          );
        })}
        {categories.map((cat, ci) => {
          const cy = padT + ci * slotH + (slotH - groupH) / 2;
          let acc = 0;
          return (
            <g key={ci}>
              <text x={padL - 8} y={cy + groupH / 2 + 4} textAnchor="end" className="sh-chart-axis-txt">
                {cat.slice(0, 10)}
              </text>
              {series.map((s, si) => {
                const v = s.values[ci] ?? 0;
                const xStart = stacked ? padL + ((acc - minVal) / span) * plotW : padL + ((0 - minVal) / span) * plotW;
                const wBar = Math.max(2, (Math.abs(v) / span) * plotW);
                const xBar = v >= 0 ? xStart : xStart - wBar;
                const yBar = stacked ? cy : cy + si * barH;
                if (stacked) acc += v;
                return (
                  <rect
                    key={si}
                    x={xBar}
                    y={yBar}
                    width={wBar}
                    height={Math.max(2, barH - 2)}
                    rx={3}
                    fill={palette[si % palette.length]}
                    className="sh-chart-mark"
                    onMouseMove={(ev) => {
                      const box = ev.currentTarget.ownerSVGElement?.getBoundingClientRect();
                      if (!box) return;
                      onHover({ x: ev.clientX - box.left, y: ev.clientY - box.top, text: `${cat} · ${s.name}: ${fmtTick(v)}` });
                    }}
                  />
                );
              })}
            </g>
          );
        })}
        {showLegend && series.length > 1 ? <Legend series={series} palette={palette} x={padL} /> : null}
      </svg>
    );
  }

  const slotW = plotW / Math.max(1, categories.length);
  const yOf = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;
  const zeroY = yOf(0);

  return (
    <svg viewBox={`0 0 ${vbW} ${vbH}`} className="sh-chart-svg" role="img" aria-label={`${type} chart`}>
      {ticks.map((tv, i) => {
        const y = yOf(tv);
        return (
          <g key={i}>
            <line x1={padL} y1={y} x2={padL + plotW} y2={y} className="sh-chart-grid" />
            <text x={padL - 6} y={y + 4} textAnchor="end" className="sh-chart-axis-txt">
              {fmtTick(tv)}
            </text>
          </g>
        );
      })}

      {categories.map((cat, ci) => {
        const step = categories.length > 8 ? Math.ceil(categories.length / 6) : 1;
        if (ci % step !== 0 && ci !== categories.length - 1) return null;
        return (
          <text key={ci} x={padL + ci * slotW + slotW / 2} y={vbH - 10} textAnchor="middle" className="sh-chart-axis-txt">
            {cat.slice(0, 10)}
          </text>
        );
      })}

      {type === "column"
        ? categories.map((cat, ci) => {
            const groupW = Math.max(8, slotW * 0.72);
            const barW = stacked ? groupW : Math.max(4, groupW / Math.max(1, series.length));
            const gx = padL + ci * slotW + (slotW - groupW) / 2;
            let acc = 0;
            return (
              <g key={ci}>
                {series.map((s, si) => {
                  const v = s.values[ci] ?? 0;
                  const topY = stacked ? yOf(acc + v) : v >= 0 ? yOf(v) : zeroY;
                  const botY = stacked ? yOf(acc) : v >= 0 ? zeroY : yOf(v);
                  const bh = Math.max(2, Math.abs(botY - topY));
                  if (stacked) acc += v;
                  return (
                    <rect
                      key={si}
                      x={stacked ? gx : gx + si * barW}
                      y={Math.min(topY, botY)}
                      width={Math.max(2, barW - 2)}
                      height={bh}
                      rx={3}
                      fill={palette[si % palette.length]}
                      className="sh-chart-mark"
                      onMouseMove={(ev) => {
                        const box = ev.currentTarget.ownerSVGElement?.getBoundingClientRect();
                        if (!box) return;
                        onHover({ x: ev.clientX - box.left, y: ev.clientY - box.top, text: `${cat} · ${s.name}: ${fmtTick(v)}` });
                      }}
                    />
                  );
                })}
              </g>
            );
          })
        : series.map((s, si) => {
            const color = palette[si % palette.length]!;
            const pts = categories.map((_, ci) => ({
              x: padL + ci * slotW + slotW / 2,
              y: yOf(s.values[ci] ?? 0),
              v: s.values[ci] ?? 0,
              cat: categories[ci]!,
            }));
            const lineD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
            const areaD =
              pts.length > 0
                ? `${lineD} L ${pts[pts.length - 1]!.x} ${zeroY} L ${pts[0]!.x} ${zeroY} Z`
                : "";
            return (
              <g key={si}>
                {type === "area" && areaD ? <path d={areaD} fill={color} fillOpacity={0.18} /> : null}
                <path d={lineD} fill="none" stroke={color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
                {pts.map((p, pi) => (
                  <circle
                    key={pi}
                    cx={p.x}
                    cy={p.y}
                    r={3.5}
                    fill={color}
                    className="sh-chart-mark"
                    onMouseMove={(ev) => {
                      const box = ev.currentTarget.ownerSVGElement?.getBoundingClientRect();
                      if (!box) return;
                      onHover({ x: ev.clientX - box.left, y: ev.clientY - box.top, text: `${p.cat} · ${s.name}: ${fmtTick(p.v)}` });
                    }}
                  />
                ))}
              </g>
            );
          })}

      {showLegend && series.length > 1 ? <Legend series={series} palette={palette} x={padL} /> : null}
    </svg>
  );
}

function Legend({
  series,
  palette,
  x,
}: {
  series: Array<{ name: string }>;
  palette: string[];
  x: number;
}): React.ReactElement {
  return (
    <g transform={`translate(${x}, 6)`}>
      {series.slice(0, 5).map((s, i) => (
        <g key={i} transform={`translate(${i * 86}, 0)`}>
          <rect width="9" height="9" rx="2.5" fill={palette[i % palette.length]} y="1" />
          <text x="13" y="9" className="sh-chart-legend-txt">
            {s.name.slice(0, 10)}
          </text>
        </g>
      ))}
    </g>
  );
}

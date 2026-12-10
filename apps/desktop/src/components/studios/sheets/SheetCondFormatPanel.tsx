import * as React from "react";
import { PaintBrushBroad, Plus, Trash, X } from "@phosphor-icons/react";
import type { ConditionalFormatKind, ConditionalFormatRule, SheetColor } from "@karli/sheets";

export interface SheetCondFormatPanelProps {
  rules: ConditionalFormatRule[];
  defaultRange: string;
  editable: boolean;
  onReplaceRules: (rules: ConditionalFormatRule[]) => void;
  onClose: () => void;
}

const RULE_KINDS: Array<{ id: ConditionalFormatKind; label: string; needsValue: boolean; needsSecond?: boolean }> = [
  { id: "greaterThan", label: "Greater than", needsValue: true },
  { id: "lessThan", label: "Less than", needsValue: true },
  { id: "between", label: "Between", needsValue: true, needsSecond: true },
  { id: "equals", label: "Equals", needsValue: true },
  { id: "notEquals", label: "Not equal to", needsValue: true },
  { id: "contains", label: "Text contains", needsValue: true },
  { id: "notContains", label: "Does not contain", needsValue: true },
  { id: "isEmpty", label: "Is empty", needsValue: false },
  { id: "notEmpty", label: "Is not empty", needsValue: false },
  { id: "colorScale", label: "Color scale (low → high)", needsValue: false },
  { id: "dataBar", label: "Data bars", needsValue: false },
];

const STYLE_PRESETS: Array<{ id: string; label: string; fill: SheetColor; text: SheetColor; previewBg: string; previewFg: string }> = [
  {
    id: "green",
    label: "Green highlight",
    fill: { kind: "standard", hue: "green", shade: 100 },
    text: { kind: "standard", hue: "green", shade: 800 },
    previewBg: "#dcfce7",
    previewFg: "#166534",
  },
  {
    id: "red",
    label: "Red alert",
    fill: { kind: "standard", hue: "red", shade: 100 },
    text: { kind: "standard", hue: "red", shade: 800 },
    previewBg: "#fee2e2",
    previewFg: "#991b1b",
  },
  {
    id: "yellow",
    label: "Amber warning",
    fill: { kind: "standard", hue: "yellow", shade: 100 },
    text: { kind: "standard", hue: "orange", shade: 800 },
    previewBg: "#fef3c7",
    previewFg: "#92400e",
  },
  {
    id: "blue",
    label: "Blue accent",
    fill: { kind: "standard", hue: "blue", shade: 100 },
    text: { kind: "standard", hue: "blue", shade: 800 },
    previewBg: "#dbeafe",
    previewFg: "#1e40af",
  },
  {
    id: "teal",
    label: "Karli teal",
    fill: { kind: "standard", hue: "teal", shade: 100 },
    text: { kind: "standard", hue: "teal", shade: 800 },
    previewBg: "#ccfbf1",
    previewFg: "#115e59",
  },
];

function describeRule(rule: ConditionalFormatRule): string {
  const kindMeta = RULE_KINDS.find((k) => k.id === rule.kind);
  const label = kindMeta?.label ?? rule.kind;
  if (rule.kind === "between") return `${label} ${rule.value ?? ""} and ${rule.value2 ?? ""}`;
  if (kindMeta?.needsValue) return `${label} ${rule.value ?? ""}`;
  return label;
}

/** Floating right card for managing conditional formatting rules on the active sheet. */
export function SheetCondFormatPanel({
  rules,
  defaultRange,
  editable,
  onReplaceRules,
  onClose,
}: SheetCondFormatPanelProps): React.ReactElement {
  const [range, setRange] = React.useState(defaultRange);
  const [kind, setKind] = React.useState<ConditionalFormatKind>("greaterThan");
  const [value, setValue] = React.useState("0");
  const [value2, setValue2] = React.useState("100");
  const [presetId, setPresetId] = React.useState("green");
  const [bold, setBold] = React.useState(false);

  React.useEffect(() => {
    setRange(defaultRange);
  }, [defaultRange]);

  const kindMeta = RULE_KINDS.find((k) => k.id === kind) ?? RULE_KINDS[0]!;
  const isScaleOrBar = kind === "colorScale" || kind === "dataBar";

  const addRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editable || !range.trim()) return;
    const preset = STYLE_PRESETS.find((p) => p.id === presetId) ?? STYLE_PRESETS[0]!;
    const numericKinds = new Set<ConditionalFormatKind>(["greaterThan", "lessThan", "between"]);
    const parseVal = (raw: string): number | string => {
      if (numericKinds.has(kind)) {
        const n = Number(raw);
        if (raw.trim() !== "" && Number.isFinite(n)) return n;
      }
      return raw;
    };

    const nextRule: ConditionalFormatRule = {
      id: `cfr_${Date.now().toString(36)}`,
      ranges: range
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
      kind,
      ...(kindMeta.needsValue ? { value: parseVal(value) } : {}),
      ...(kindMeta.needsSecond ? { value2: parseVal(value2) } : {}),
      ...(kind === "colorScale"
        ? {
            minColor: { kind: "standard", hue: "red", shade: 100 },
            maxColor: { kind: "standard", hue: "green", shade: 300 },
          }
        : kind === "dataBar"
          ? { barColor: preset.fill }
          : { fillColor: preset.fill, textColor: preset.text, ...(bold ? { bold: true } : {}) }),
    };

    onReplaceRules([...rules, nextRule]);
  };

  return (
    <aside className="sh-cf-panel" aria-label="Conditional formatting" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sh-cf-head">
        <span className="sh-cf-title">
          <PaintBrushBroad size={15} />
          <span>Conditional formatting</span>
        </span>
        <button type="button" className="sh-chart-btn" onClick={onClose} aria-label="Close conditional formatting">
          <X size={14} />
        </button>
      </div>

      <div className="sh-cf-body">
        {rules.length > 0 ? (
          <div className="sh-cf-list">
            {rules.map((r) => (
              <div key={r.id} className="sh-cf-item">
                <div className="sh-cf-item-info">
                  <strong>{describeRule(r)}</strong>
                  <span>{r.ranges.join(", ")}</span>
                </div>
                {editable ? (
                  <button
                    type="button"
                    className="sh-chart-btn"
                    title="Delete rule"
                    onClick={() => onReplaceRules(rules.filter((x) => x.id !== r.id))}
                  >
                    <Trash size={13} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="sh-cf-empty">No conditional rules on this sheet yet.</p>
        )}

        {editable ? (
          <form className="sh-cf-form" onSubmit={addRule}>
            <div className="sh-cf-section-label">Add rule</div>
            <label className="sh-cf-field">
              <span>Apply to range</span>
              <input value={range} onChange={(e) => setRange(e.target.value)} placeholder="B2:B20" />
            </label>
            <label className="sh-cf-field">
              <span>Format cells if…</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as ConditionalFormatKind)}>
                {RULE_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            {kindMeta.needsValue ? (
              <div className="sh-cf-val-row">
                <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Value" />
                {kindMeta.needsSecond ? (
                  <input value={value2} onChange={(e) => setValue2(e.target.value)} placeholder="And" />
                ) : null}
              </div>
            ) : null}

            {!isScaleOrBar ? (
              <>
                <div className="sh-cf-presets">
                  {STYLE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="sh-cf-preset"
                      data-on={presetId === p.id || undefined}
                      style={{ background: p.previewBg, color: p.previewFg }}
                      onClick={() => setPresetId(p.id)}
                    >
                      Aa
                    </button>
                  ))}
                </div>
                <label className="sh-cf-check">
                  <input type="checkbox" checked={bold} onChange={(e) => setBold(e.target.checked)} />
                  <span>Bold text</span>
                </label>
              </>
            ) : null}

            <button type="submit" className="sh-cf-add-btn">
              <Plus size={13} weight="bold" />
              <span>Add rule</span>
            </button>
          </form>
        ) : null}
      </div>
    </aside>
  );
}

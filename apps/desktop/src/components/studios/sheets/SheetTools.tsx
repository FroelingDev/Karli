import * as React from "react";
import {
  ArrowsMerge,
  CaretDown,
  CurrencyDollar,
  DotsThree,
  PaintBucket,
  Percent,
  Sigma,
  TextAa,
  TextAlignCenter,
  TextAlignLeft,
  TextAlignRight,
  TextB,
  TextItalic,
  TextStrikethrough,
  TextUnderline,
} from "@phosphor-icons/react";
import { formatValue, NUMBER_FORMAT_PRESETS, type CellFormat, type Scalar, type SheetColor } from "@karli/sheets";
import { fillHex, HUES, SHADES } from "./sheetColors";
import { Menu, Popover, type MenuItem } from "./SheetMenu";

/* ------------------------------------------------------------ colour picker */

export function ColorPicker({
  value,
  noneLabel,
  dark,
  onPick,
}: {
  value: SheetColor | undefined;
  noneLabel: string;
  dark: boolean;
  onPick: (c: SheetColor) => void;
}): React.ReactElement {
  const [hex, setHex] = React.useState(value?.kind === "rgb" ? value.hex : "");
  const same = (c: SheetColor) =>
    value && value.kind === c.kind && (c.kind !== "standard" || (value.kind === "standard" && value.hue === c.hue && value.shade === c.shade));
  const swatch = (c: SheetColor, title: string) => (
    <button
      key={title}
      type="button"
      className="sh-swatch"
      title={title}
      aria-label={title}
      aria-pressed={same(c) || undefined}
      style={{ background: fillHex(c, dark) ?? undefined }}
      onClick={() => onPick(c)}
    />
  );
  return (
    <div className="sh-color-picker">
      <div className="sh-swatch-row">
        <button type="button" className="sh-swatch sh-swatch-none" title={noneLabel} aria-label={noneLabel} onClick={() => onPick({ kind: "none" })} />
        {SHADES.map((shade) => swatch({ kind: "standard", hue: "gray", shade }, `Gray ${shade}`))}
      </div>
      <div className="sh-swatch-grid">
        {SHADES.map((shade) => HUES.filter((h) => h !== "gray").map((hue) => swatch({ kind: "standard", hue, shade }, `${hue[0]!.toUpperCase()}${hue.slice(1)} ${shade}`)))}
      </div>
      <form
        className="sh-color-custom"
        onSubmit={(e) => {
          e.preventDefault();
          const h = hex.trim().startsWith("#") ? hex.trim() : `#${hex.trim()}`;
          if (/^#[0-9a-fA-F]{6}$/.test(h)) onPick({ kind: "rgb", hex: h.toLowerCase() });
        }}
      >
        <span className="sh-color-custom-dot" style={{ background: /^#?[0-9a-fA-F]{6}$/.test(hex.trim()) ? (hex.startsWith("#") ? hex : `#${hex}`) : undefined }} />
        <input value={hex} onChange={(e) => setHex(e.target.value)} placeholder="Custom #hex" aria-label="Custom colour" spellCheck={false} />
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------- borders */

const BORDER_EDGES: Array<{ edges: string; label: string; path: string }> = [
  { edges: "all", label: "All borders", path: "M2 2h12v12H2zM8 2v12M2 8h12" },
  { edges: "inner", label: "Inner", path: "M8 2v12M2 8h12" },
  { edges: "innerHorizontal", label: "Inner horizontal", path: "M2 8h12" },
  { edges: "innerVertical", label: "Inner vertical", path: "M8 2v12" },
  { edges: "outer", label: "Outer", path: "M2 2h12v12H2z" },
  { edges: "top", label: "Top", path: "M2 2h12" },
  { edges: "bottom", label: "Bottom", path: "M2 14h12" },
  { edges: "left", label: "Left", path: "M2 2v12" },
  { edges: "right", label: "Right", path: "M14 2v12" },
];

function BorderIcon({ path, faint = true }: { path: string; faint?: boolean }): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
      {faint ? <path d="M2 2h12v12H2zM8 2v12M2 8h12" fill="none" stroke="currentColor" strokeOpacity=".25" strokeDasharray="1 1.5" /> : null}
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/* ------------------------------------------------------------- format card */

export interface FormatActions {
  format: (patch: CellFormat) => void;
  borders: (edges: string, style: string, color: SheetColor) => void;
  merge: () => void;
  unmerge: () => void;
  decimals: (delta: 1 | -1) => void;
  sum: (fn: string) => void;
  clearFormatting: () => void;
}

export interface FormatToolsProps {
  active: CellFormat;
  /** The active cell's value, for number format samples. */
  sample: Scalar;
  dark: boolean;
  hasMerge: boolean;
  multiCell: boolean;
  actions: FormatActions;
}

const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36];

type Open = { kind: "align" | "text" | "fill" | "borders" | "number" | "size" | "sum" | "more"; box: DOMRect } | null;

export function FormatTools({ active, sample, dark, hasMerge, multiCell, actions }: FormatToolsProps): React.ReactElement {
  const [open, setOpen] = React.useState<Open>(null);
  const [lastText, setLastText] = React.useState<SheetColor>({ kind: "standard", hue: "red", shade: 600 });
  const [lastFill, setLastFill] = React.useState<SheetColor>({ kind: "standard", hue: "yellow", shade: 100 });
  const [borderStyle, setBorderStyle] = React.useState("thin");
  const [borderColor, setBorderColor] = React.useState<SheetColor>({ kind: "none" });
  const [sizeDraft, setSizeDraft] = React.useState<string | null>(null);
  const font = active.font ?? {};
  const size = font.size ?? 10;
  const pattern = active.numberFormat?.pattern ?? "General";
  const toggle = (kind: NonNullable<Open>["kind"]) => (e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setOpen((o) => (o?.kind === kind ? null : { kind, box }));
  };
  const close = React.useCallback(() => setOpen(null), []);
  const sampleNum = typeof sample === "number" ? sample : 1234.5;
  const halign = active.alignment?.horizontal ?? "general";

  const numberItems: MenuItem[] = [
    ...NUMBER_FORMAT_PRESETS.map((p) => ({
      label: p.label,
      checked: p.pattern === pattern,
      shortcut: formatValue(p.id === "text" ? "text" : typeof sample === "number" ? sampleNum : p.sample, p.pattern).text.slice(0, 18),
      onSelect: () => actions.format({ numberFormat: { pattern: p.pattern } }),
    })),
    { kind: "separator" as const },
    {
      label: "Custom format…",
      onSelect: () => {
        const p = window.prompt("Number format pattern", pattern);
        if (p) actions.format({ numberFormat: { pattern: p } });
      },
    },
  ];

  const alignItems: MenuItem[] = [
    { kind: "label", label: "Horizontal" },
    { label: "Automatic", checked: halign === "general", onSelect: () => actions.format({ alignment: { horizontal: "general" } }) },
    { label: "Left", checked: halign === "left", shortcut: "⇧⌘L", onSelect: () => actions.format({ alignment: { horizontal: "left" } }) },
    { label: "Center", checked: halign === "center", shortcut: "⇧⌘E", onSelect: () => actions.format({ alignment: { horizontal: "center" } }) },
    { label: "Right", checked: halign === "right", shortcut: "⇧⌘R", onSelect: () => actions.format({ alignment: { horizontal: "right" } }) },
    { kind: "separator" },
    { kind: "label", label: "Vertical" },
    { label: "Top", checked: (active.alignment?.vertical ?? "top") === "top", onSelect: () => actions.format({ alignment: { vertical: "top" } }) },
    { label: "Middle", checked: active.alignment?.vertical === "center", onSelect: () => actions.format({ alignment: { vertical: "center" } }) },
    { label: "Bottom", checked: active.alignment?.vertical === "bottom", onSelect: () => actions.format({ alignment: { vertical: "bottom" } }) },
    { kind: "separator" },
    { kind: "label", label: "Text" },
    { label: "Overflow", checked: (active.alignment?.wrap ?? "overflow") === "overflow", onSelect: () => actions.format({ alignment: { wrap: "overflow" } }) },
    { label: "Wrap", checked: active.alignment?.wrap === "wrap", onSelect: () => actions.format({ alignment: { wrap: "wrap" } }) },
    { label: "Clip", checked: active.alignment?.wrap === "clip", onSelect: () => actions.format({ alignment: { wrap: "clip" } }) },
  ];

  const AlignIcon = halign === "center" ? TextAlignCenter : halign === "right" ? TextAlignRight : TextAlignLeft;

  return (
    <div className="sh-card sh-format-tools" role="toolbar" aria-label="Format cells">
      <button type="button" className="sh-tool" aria-pressed={Boolean(font.bold)} title="Bold (⌘B)" onClick={() => actions.format({ font: { bold: !font.bold } })}>
        <TextB size={17} weight={font.bold ? "bold" : "regular"} />
      </button>
      <button type="button" className="sh-tool" aria-pressed={Boolean(font.italic)} title="Italic (⌘I)" onClick={() => actions.format({ font: { italic: !font.italic } })}>
        <TextItalic size={17} />
      </button>
      <button
        type="button"
        className="sh-tool sh-tool-hide-narrow"
        aria-pressed={Boolean(font.underline && font.underline !== "none")}
        title="Underline (⌘U)"
        onClick={() => actions.format({ font: { underline: font.underline && font.underline !== "none" ? "none" : "single" } })}
      >
        <TextUnderline size={17} />
      </button>
      <button
        type="button"
        className="sh-tool sh-tool-hide-narrow"
        aria-pressed={Boolean(font.strikethrough)}
        title="Strikethrough (⇧⌘X)"
        onClick={() => actions.format({ font: { strikethrough: !font.strikethrough } })}
      >
        <TextStrikethrough size={17} />
      </button>
      <button type="button" className="sh-tool sh-tool-split" title="Align and wrap" aria-haspopup="menu" onClick={toggle("align")}>
        <AlignIcon size={17} />
        <CaretDown size={10} weight="bold" />
      </button>
      <span className="sh-tool-sep" />
      <span className="sh-tool-pair">
        <button type="button" className="sh-tool" title="Text colour" onClick={() => actions.format({ font: { color: lastText } })}>
          <TextAa size={17} />
          <span className="sh-tool-bar" style={{ background: fillHex(lastText, false) ?? "currentColor" }} />
        </button>
        <button type="button" className="sh-tool sh-tool-caret" title="Text colour" aria-haspopup="dialog" onClick={toggle("text")}>
          <CaretDown size={10} weight="bold" />
        </button>
      </span>
      <span className="sh-tool-pair">
        <button type="button" className="sh-tool" title="Fill colour" onClick={() => actions.format({ fillColor: lastFill })}>
          <PaintBucket size={17} />
          <span className="sh-tool-bar" style={{ background: fillHex(lastFill, false) ?? "currentColor" }} />
        </button>
        <button type="button" className="sh-tool sh-tool-caret" title="Fill colour" aria-haspopup="dialog" onClick={toggle("fill")}>
          <CaretDown size={10} weight="bold" />
        </button>
      </span>
      <button type="button" className="sh-tool sh-tool-split" title="Borders" aria-haspopup="dialog" onClick={toggle("borders")}>
        <BorderIcon path="M2 2h12v12H2z" faint />
        <CaretDown size={10} weight="bold" />
      </button>
      <span className="sh-tool-sep" />
      <button type="button" className="sh-tool sh-tool-text" title="Number format" aria-haspopup="menu" onClick={toggle("number")}>
        <span>{NUMBER_FORMAT_PRESETS.find((p) => p.pattern === pattern)?.label ?? (pattern === "General" ? "Automatic" : "Custom")}</span>
        <CaretDown size={10} weight="bold" />
      </button>
      <button type="button" className="sh-tool sh-tool-hide-narrow" title="Currency" onClick={() => actions.format({ numberFormat: { pattern: "$#,##0.00" } })}>
        <CurrencyDollar size={17} />
      </button>
      <button type="button" className="sh-tool sh-tool-hide-narrow" title="Percent" onClick={() => actions.format({ numberFormat: { pattern: "0.00%" } })}>
        <Percent size={17} />
      </button>
      <button type="button" className="sh-tool sh-tool-text sh-tool-hide-narrow" title="Fewer decimal places" onClick={() => actions.decimals(-1)}>
        <span className="sh-decimals">.0←</span>
      </button>
      <button type="button" className="sh-tool sh-tool-text sh-tool-hide-narrow" title="More decimal places" onClick={() => actions.decimals(1)}>
        <span className="sh-decimals">.00→</span>
      </button>
      <span className="sh-tool-sep" />
      <span className="sh-size-field">
        <input
          aria-label="Font size"
          value={sizeDraft ?? String(size)}
          onChange={(e) => setSizeDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => setSizeDraft(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const n = Math.round(Number(sizeDraft));
              if (n >= 6 && n <= 96) actions.format({ font: { size: n } });
              setSizeDraft(null);
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              setSizeDraft(null);
              e.currentTarget.blur();
            }
          }}
        />
        <button type="button" className="sh-tool sh-tool-caret" title="Font size" aria-haspopup="menu" onClick={toggle("size")}>
          <CaretDown size={10} weight="bold" />
        </button>
      </span>
      {multiCell || hasMerge ? (
        <button
          type="button"
          className="sh-tool sh-tool-hide-narrow"
          aria-pressed={hasMerge}
          title={hasMerge ? "Unmerge cells" : "Merge cells"}
          onClick={() => (hasMerge ? actions.unmerge() : actions.merge())}
        >
          <ArrowsMerge size={17} />
        </button>
      ) : null}
      <button type="button" className="sh-tool sh-tool-split sh-tool-hide-narrow" title="Sum" aria-haspopup="menu" onClick={toggle("sum")}>
        <Sigma size={17} />
        <CaretDown size={10} weight="bold" />
      </button>
      <button type="button" className="sh-tool" title="More" aria-haspopup="menu" onClick={toggle("more")}>
        <DotsThree size={18} weight="bold" />
      </button>

      {open?.kind === "align" ? <Menu items={alignItems} at={open.box} onClose={close} /> : null}
      {open?.kind === "number" ? <Menu items={numberItems} at={open.box} onClose={close} minWidth={280} /> : null}
      {open?.kind === "size" ? (
        <Menu
          items={FONT_SIZES.map((n) => ({ label: String(n), checked: n === size, onSelect: () => actions.format({ font: { size: n } }) }))}
          at={open.box}
          onClose={close}
          minWidth={88}
        />
      ) : null}
      {open?.kind === "sum" ? (
        <Menu
          items={["SUM", "AVERAGE", "COUNT", "MAX", "MIN"].map((fn) => ({ label: fn[0] + fn.slice(1).toLowerCase(), onSelect: () => actions.sum(fn) }))}
          at={open.box}
          onClose={close}
          minWidth={140}
        />
      ) : null}
      {open?.kind === "more" ? (
        <Menu
          items={[
            { label: "Underline", checked: Boolean(font.underline && font.underline !== "none"), onSelect: () => actions.format({ font: { underline: font.underline && font.underline !== "none" ? "none" : "single" } }) },
            { label: "Strikethrough", checked: Boolean(font.strikethrough), onSelect: () => actions.format({ font: { strikethrough: !font.strikethrough } }) },
            { label: "Currency", icon: <CurrencyDollar size={15} />, onSelect: () => actions.format({ numberFormat: { pattern: "$#,##0.00" } }) },
            { label: "Percent", icon: <Percent size={15} />, onSelect: () => actions.format({ numberFormat: { pattern: "0.00%" } }) },
            { label: "Fewer decimal places", onSelect: () => actions.decimals(-1) },
            { label: "More decimal places", onSelect: () => actions.decimals(1) },
            ...(multiCell || hasMerge ? [{ label: hasMerge ? "Unmerge cells" : "Merge cells", onSelect: () => (hasMerge ? actions.unmerge() : actions.merge()) }] : []),
            { kind: "separator" as const },
            { label: "Clear formatting", shortcut: "⌘\\", onSelect: actions.clearFormatting },
          ]}
          at={open.box}
          onClose={close}
        />
      ) : null}
      {open?.kind === "text" || open?.kind === "fill" ? (
        <Popover at={open.box} onClose={close} className="sh-color-popover">
          <ColorPicker
            dark={dark}
            noneLabel={open.kind === "text" ? "Automatic" : "None"}
            value={open.kind === "text" ? font.color : active.fillColor}
            onPick={(c) => {
              if (open.kind === "text") {
                if (c.kind !== "none") setLastText(c);
                actions.format({ font: { color: c } });
              } else {
                if (c.kind !== "none") setLastFill(c);
                actions.format({ fillColor: c });
              }
              close();
            }}
          />
        </Popover>
      ) : null}
      {open?.kind === "borders" ? (
        <Popover at={open.box} onClose={close} className="sh-border-popover">
          <div className="sh-border-grid">
            {BORDER_EDGES.map((b) => (
              <button
                key={b.edges}
                type="button"
                className="sh-tool"
                title={b.label}
                aria-label={b.label}
                onClick={() => {
                  actions.borders(b.edges, borderStyle, borderColor);
                  close();
                }}
              >
                <BorderIcon path={b.path} />
              </button>
            ))}
            <button
              type="button"
              className="sh-tool"
              title="Remove borders"
              aria-label="Remove borders"
              onClick={() => {
                actions.borders("all", "none", borderColor);
                close();
              }}
            >
              <BorderIcon path="" />
            </button>
          </div>
          <div className="sh-border-styles" role="radiogroup" aria-label="Border style">
            {["thin", "medium", "thick", "dashed", "dotted", "double"].map((st) => (
              <button key={st} type="button" role="radio" aria-checked={borderStyle === st} className="sh-border-style" title={st} onClick={() => setBorderStyle(st)}>
                <span data-style={st} />
              </button>
            ))}
          </div>
          <div className="sh-border-color-label">Border colour</div>
          <ColorPicker dark={dark} noneLabel="Automatic" value={borderColor} onPick={setBorderColor} />
        </Popover>
      ) : null}
    </div>
  );
}

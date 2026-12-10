import * as React from "react";
import {
  Code,
  Copy,
  DownloadSimple,
  FrameCorners,
  GridFour,
  LockSimple,
  LockSimpleOpen,
  Palette,
  Play,
  Plus,
  Sparkle,
  Stack,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  ARTBOARD_PRESETS,
  DESIGN_NOTE_COLORS,
  FONT_STACK_PRESETS,
  type DesignBoard,
  type DesignCanvas,
  type DesignGuide,
  type DesignNote,
  type DesignOp,
  type DesignTokens,
} from "@karli/design";
import type { Artifact } from "@karli/protocol";

export interface DesignInspectorProps {
  canvas: DesignCanvas;
  selectedBoard: DesignBoard | null;
  selectedNote: DesignNote | null;
  editable: boolean;
  designSystems: Artifact[];
  onApply: (ops: DesignOp[], now?: boolean) => void;
  onSelectBoard: (boardId: string, focus?: boolean) => void;
  onPlayBoard: (boardId: string) => void;
  onDuplicateBoard: (board: DesignBoard) => void;
  onExportBoard: (board: DesignBoard) => void;
  onSendToKarli: (prompt: string) => void;
  onClose: () => void;
}

type InspectorTab = "frame" | "layers" | "theme";

function guidePresetId(guides?: DesignGuide[]): string {
  if (!guides || guides.length === 0) return "none";
  const g = guides[0]!;
  if (g.kind === "columns" && (g.count ?? 12) === 12) return "cols-12";
  if (g.kind === "columns" && (g.count ?? 12) === 4) return "cols-4";
  if (g.kind === "grid") return "grid-8";
  return "custom";
}

function guidesForPreset(preset: string): DesignGuide[] {
  if (preset === "cols-12") return [{ kind: "columns", count: 12, gutter: 24, margin: 48 }];
  if (preset === "cols-4") return [{ kind: "columns", count: 4, gutter: 16, margin: 20 }];
  if (preset === "grid-8") return [{ kind: "grid", size: 8 }];
  return [];
}

function extractTokensFromDesignSystem(ds: Artifact): Partial<DesignTokens> {
  const raw = ds.uiState?.designSystemTokens ?? ds.uiState?.tokens ?? ds.uiState;
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<DesignTokens> = {};
  const pick = (keys: string[]): string | undefined => {
    for (const k of keys) {
      if (typeof obj[k] === "string" && (obj[k] as string).trim()) return (obj[k] as string).trim();
    }
    return undefined;
  };
  const bg = pick(["bg", "background", "canvasBg"]);
  const surface = pick(["surface", "cardBg", "panel"]);
  const ink = pick(["ink", "text", "foreground"]);
  const muted = pick(["muted", "textMuted"]);
  const accent = pick(["accent", "primary", "brand"]);
  const border = pick(["border", "borderColor"]);
  if (bg) out.bg = bg;
  if (surface) out.surface = surface;
  if (ink) out.ink = ink;
  if (muted) out.muted = muted;
  if (accent) out.accent = accent;
  if (border) out.border = border;
  return out;
}

export function DesignInspector({
  canvas,
  selectedBoard,
  selectedNote,
  editable,
  designSystems,
  onApply,
  onSelectBoard,
  onPlayBoard,
  onDuplicateBoard,
  onExportBoard,
  onSendToKarli,
  onClose,
}: DesignInspectorProps): React.ReactElement {
  const [tab, setTab] = React.useState<InspectorTab>(() =>
    selectedBoard || selectedNote ? "frame" : "layers",
  );
  const [codeOpen, setCodeOpen] = React.useState(false);
  const [htmlDraft, setHtmlDraft] = React.useState("");
  const [cssDraft, setCssDraft] = React.useState("");

  React.useEffect(() => {
    if (selectedBoard) {
      setHtmlDraft(selectedBoard.html);
      setCssDraft(selectedBoard.css ?? "");
    }
  }, [selectedBoard?.id, selectedBoard?.html, selectedBoard?.css]);

  const pageBoards = React.useMemo(
    () =>
      canvas.order
        .map((id) => canvas.boards[id])
        .filter((b): b is DesignBoard => Boolean(b && b.pageId === canvas.activePageId)),
    [canvas.activePageId, canvas.boards, canvas.order],
  );

  const updateBoard = (patch: Partial<Omit<DesignBoard, "id">>) => {
    if (!selectedBoard || !editable) return;
    onApply([{ op: "update_board", id: selectedBoard.id, ...patch }]);
  };

  const updateTokens = (patch: Partial<DesignTokens>) => {
    if (!editable) return;
    onApply([{ op: "set_meta", tokens: patch }]);
  };

  return (
    <aside className="kd-inspector" aria-label="Design inspector">
      <div className="kd-inspector-head">
        <div className="kd-seg" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "frame"}
            data-on={tab === "frame" || undefined}
            onClick={() => setTab("frame")}
          >
            <FrameCorners size={13} />
            <span>Frame</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "layers"}
            data-on={tab === "layers" || undefined}
            onClick={() => setTab("layers")}
          >
            <Stack size={13} />
            <span>Layers</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "theme"}
            data-on={tab === "theme" || undefined}
            onClick={() => setTab("theme")}
          >
            <Palette size={13} />
            <span>Theme</span>
          </button>
        </div>
        <button type="button" className="kd-icon-btn" onClick={onClose} aria-label="Close inspector">
          <X size={14} weight="bold" />
        </button>
      </div>

      <div className="kd-inspector-body">
        {tab === "frame" ? (
          selectedBoard ? (
            <div className="kd-section-stack">
              <div className="kd-field">
                <label className="kd-label" htmlFor="kd-board-title">
                  Artboard
                </label>
                <input
                  id="kd-board-title"
                  className="kd-input"
                  value={selectedBoard.title}
                  disabled={!editable}
                  onChange={(e) => updateBoard({ title: e.target.value })}
                />
              </div>

              <div className="kd-field">
                <span className="kd-label">Size preset</span>
                <select
                  className="kd-select"
                  disabled={!editable || selectedBoard.locked}
                  value={
                    ARTBOARD_PRESETS.find((p) => p.w === selectedBoard.w && p.h === selectedBoard.h)?.id ??
                    "custom"
                  }
                  onChange={(e) => {
                    const preset = ARTBOARD_PRESETS.find((p) => p.id === e.target.value);
                    if (!preset) return;
                    updateBoard({
                      w: preset.w,
                      h: preset.h,
                      radius: preset.radius ?? 12,
                      expand: preset.expand,
                    });
                  }}
                >
                  <option value="custom">Custom ({selectedBoard.w} × {selectedBoard.h})</option>
                  {ARTBOARD_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} ({p.hint})
                    </option>
                  ))}
                </select>
              </div>

              <div className="kd-grid-2">
                <label className="kd-num-field">
                  <span>X</span>
                  <input
                    type="number"
                    value={selectedBoard.x}
                    disabled={!editable || selectedBoard.locked}
                    onChange={(e) => updateBoard({ x: Number(e.target.value) })}
                  />
                </label>
                <label className="kd-num-field">
                  <span>Y</span>
                  <input
                    type="number"
                    value={selectedBoard.y}
                    disabled={!editable || selectedBoard.locked}
                    onChange={(e) => updateBoard({ y: Number(e.target.value) })}
                  />
                </label>
                <label className="kd-num-field">
                  <span>W</span>
                  <input
                    type="number"
                    min={40}
                    max={8000}
                    value={selectedBoard.w}
                    disabled={!editable || selectedBoard.locked}
                    onChange={(e) => updateBoard({ w: Number(e.target.value) })}
                  />
                </label>
                <label className="kd-num-field">
                  <span>H</span>
                  <input
                    type="number"
                    min={40}
                    max={8000}
                    value={selectedBoard.h}
                    disabled={!editable || selectedBoard.locked}
                    onChange={(e) => updateBoard({ h: Number(e.target.value) })}
                  />
                </label>
              </div>

              <div className="kd-grid-2">
                <label className="kd-num-field">
                  <span>Radius</span>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={selectedBoard.radius ?? 12}
                    disabled={!editable}
                    onChange={(e) => updateBoard({ radius: Number(e.target.value) })}
                  />
                </label>
                <label className="kd-color-field">
                  <span>Fill</span>
                  <input
                    type="color"
                    value={selectedBoard.background?.startsWith("#") ? selectedBoard.background : canvas.tokens.bg}
                    disabled={!editable}
                    onChange={(e) => updateBoard({ background: e.target.value })}
                  />
                </label>
              </div>

              <div className="kd-field">
                <span className="kd-label">Layout guides</span>
                <div className="kd-chip-row">
                  {[
                    { id: "none", label: "Off" },
                    { id: "cols-12", label: "12-col" },
                    { id: "cols-4", label: "4-col" },
                    { id: "grid-8", label: "8px Grid" },
                  ].map((opt) => {
                    const active = guidePresetId(selectedBoard.guides) === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className="kd-chip"
                        data-on={active || undefined}
                        disabled={!editable}
                        onClick={() => updateBoard({ guides: guidesForPreset(opt.id) })}
                      >
                        {opt.id !== "none" ? <GridFour size={12} /> : null}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="kd-toggle-list">
                <label className="kd-toggle-row">
                  <span>Interactive prototype</span>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedBoard.isInteractive)}
                    disabled={!editable}
                    onChange={(e) => updateBoard({ isInteractive: e.target.checked })}
                  />
                </label>
                <label className="kd-toggle-row">
                  <span>Fluid page in Play mode</span>
                  <input
                    type="checkbox"
                    checked={selectedBoard.expand === "fill"}
                    disabled={!editable}
                    onChange={(e) =>
                      onApply([
                        {
                          op: "update_board",
                          id: selectedBoard.id,
                          expand: e.target.checked ? "fill" : null,
                        },
                      ])
                    }
                  />
                </label>
                <label className="kd-toggle-row">
                  <span>Lock position & size</span>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedBoard.locked)}
                    disabled={!editable}
                    onChange={(e) => updateBoard({ locked: e.target.checked })}
                  />
                </label>
              </div>

              <div className="kd-action-grid">
                <button type="button" className="kd-btn" onClick={() => onPlayBoard(selectedBoard.id)}>
                  <Play size={13} weight="fill" />
                  <span>Play</span>
                </button>
                <button
                  type="button"
                  className="kd-btn"
                  disabled={!editable}
                  onClick={() => onDuplicateBoard(selectedBoard)}
                >
                  <Copy size={13} />
                  <span>Duplicate</span>
                </button>
                <button type="button" className="kd-btn" onClick={() => onExportBoard(selectedBoard)}>
                  <DownloadSimple size={13} />
                  <span>Export HTML</span>
                </button>
                <button
                  type="button"
                  className="kd-btn"
                  data-on={codeOpen || undefined}
                  onClick={() => setCodeOpen((v) => !v)}
                >
                  <Code size={13} />
                  <span>{codeOpen ? "Hide code" : "Edit HTML"}</span>
                </button>
              </div>

              {codeOpen ? (
                <div className="kd-code-box">
                  <span className="kd-label">Artboard HTML</span>
                  <textarea
                    className="kd-code-area"
                    rows={7}
                    value={htmlDraft}
                    disabled={!editable}
                    onChange={(e) => setHtmlDraft(e.target.value)}
                  />
                  <span className="kd-label">Artboard CSS</span>
                  <textarea
                    className="kd-code-area"
                    rows={4}
                    value={cssDraft}
                    disabled={!editable}
                    onChange={(e) => setCssDraft(e.target.value)}
                  />
                  {editable ? (
                    <button
                      type="button"
                      className="kd-btn kd-btn-primary"
                      onClick={() =>
                        onApply(
                          [{ op: "update_board", id: selectedBoard.id, html: htmlDraft, css: cssDraft }],
                          true,
                        )
                      }
                    >
                      Apply HTML & CSS
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div className="kd-field">
                <span className="kd-label">Ask Karli on this artboard</span>
                <div className="kd-prompt-stack">
                  {[
                    `Create a responsive mobile version (390×844) of "${selectedBoard.title}" beside it on the canvas.`,
                    `Create a high-contrast dark mode variation of "${selectedBoard.title}" beside it.`,
                    `Polish typography, spacing, and visual hierarchy on "${selectedBoard.title}" without changing the core message.`,
                  ].map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="kd-prompt-chip"
                      onClick={() => onSendToKarli(prompt)}
                    >
                      <Sparkle size={12} weight="fill" />
                      <span>
                        {idx === 0 ? "Make mobile version" : idx === 1 ? "Create dark variant" : "Polish typography & spacing"}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {editable && !selectedBoard.locked ? (
                <button
                  type="button"
                  className="kd-btn kd-btn-danger"
                  onClick={() => onApply([{ op: "delete_board", id: selectedBoard.id }], true)}
                >
                  <Trash size={13} />
                  <span>Delete artboard</span>
                </button>
              ) : null}
            </div>
          ) : selectedNote ? (
            <div className="kd-section-stack">
              <div className="kd-field">
                <span className="kd-label">Note ({selectedNote.kind})</span>
                <textarea
                  className="kd-textarea"
                  rows={4}
                  value={selectedNote.text ?? ""}
                  disabled={!editable}
                  onChange={(e) =>
                    onApply([{ op: "update_note", id: selectedNote.id, text: e.target.value }])
                  }
                />
              </div>
              <div className="kd-field">
                <span className="kd-label">Color</span>
                <div className="kd-swatch-row">
                  {DESIGN_NOTE_COLORS.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      className="kd-swatch"
                      title={swatch.label}
                      data-on={selectedNote.color === swatch.bg || undefined}
                      style={{ background: swatch.bg }}
                      disabled={!editable}
                      onClick={() =>
                        onApply([{ op: "update_note", id: selectedNote.id, color: swatch.bg }])
                      }
                    />
                  ))}
                </div>
              </div>
              {editable ? (
                <button
                  type="button"
                  className="kd-btn kd-btn-danger"
                  onClick={() => onApply([{ op: "delete_note", id: selectedNote.id }], true)}
                >
                  <Trash size={13} />
                  <span>Delete note</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="kd-empty-inspector">
              <FrameCorners size={22} />
              <p>Select an artboard or note on the canvas to inspect its frame, layout guides, and HTML.</p>
            </div>
          )
        ) : null}

        {tab === "layers" ? (
          <div className="kd-section-stack">
            <div className="kd-list-header">
              <span className="kd-label">Pages ({canvas.pages.length})</span>
              {editable ? (
                <button
                  type="button"
                  className="kd-mini-btn"
                  onClick={() =>
                    onApply([
                      {
                        op: "add_page",
                        name: `Page ${canvas.pages.length + 1}`,
                        activate: true,
                      },
                    ], true)
                  }
                >
                  <Plus size={12} weight="bold" />
                  <span>Page</span>
                </button>
              ) : null}
            </div>
            <div className="kd-layer-list">
              {canvas.pages.map((p) => {
                const count = canvas.order.filter((id) => canvas.boards[id]?.pageId === p.id).length;
                const active = p.id === canvas.activePageId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="kd-layer-row"
                    data-on={active || undefined}
                    onClick={() => onApply([{ op: "set_meta", activePageId: p.id }], true)}
                  >
                    <span className="kd-layer-name">{p.name}</span>
                    <span className="kd-layer-meta">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="kd-list-header" style={{ marginTop: 8 }}>
              <span className="kd-label">Artboards on page ({pageBoards.length})</span>
            </div>
            {pageBoards.length === 0 ? (
              <p className="kd-muted-hint">No artboards on this page yet.</p>
            ) : (
              <div className="kd-layer-list">
                {pageBoards.map((b) => {
                  const active = selectedBoard?.id === b.id;
                  return (
                    <div key={b.id} className="kd-layer-item" data-on={active || undefined}>
                      <button
                        type="button"
                        className="kd-layer-main"
                        onClick={() => onSelectBoard(b.id, true)}
                      >
                        <FrameCorners size={13} />
                        <span className="kd-layer-name">{b.title}</span>
                        <span className="kd-layer-meta">
                          {b.w}×{b.h}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="kd-layer-icon"
                        title={b.locked ? "Unlock" : "Lock"}
                        disabled={!editable}
                        onClick={() => onApply([{ op: "update_board", id: b.id, locked: !b.locked }])}
                      >
                        {b.locked ? <LockSimple size={12} /> : <LockSimpleOpen size={12} />}
                      </button>
                      <button
                        type="button"
                        className="kd-layer-icon"
                        title="Play"
                        onClick={() => onPlayBoard(b.id)}
                      >
                        <Play size={12} weight="fill" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {tab === "theme" ? (
          <div className="kd-section-stack">
            {designSystems.length > 0 && editable ? (
              <div className="kd-field">
                <span className="kd-label">Import from Design System</span>
                <div className="kd-prompt-stack">
                  {designSystems.map((ds) => (
                    <button
                      key={ds.id}
                      type="button"
                      className="kd-prompt-chip"
                      onClick={() => {
                        const imported = extractTokensFromDesignSystem(ds);
                        if (Object.keys(imported).length > 0) {
                          onApply([{ op: "set_meta", tokens: imported }], true);
                        }
                      }}
                    >
                      <Palette size={13} />
                      <span>Sync “{ds.title}”</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="kd-field">
              <span className="kd-label">Colors (shared tokens)</span>
              <div className="kd-token-grid">
                {(
                  [
                    ["bg", "Background"],
                    ["surface", "Surface"],
                    ["ink", "Primary ink"],
                    ["muted", "Muted ink"],
                    ["accent", "Accent"],
                    ["accentInk", "Accent ink"],
                    ["border", "Border"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="kd-color-row">
                    <span>{label}</span>
                    <div className="kd-color-pick">
                      <input
                        type="color"
                        value={canvas.tokens[key].startsWith("#") ? canvas.tokens[key] : "#0e9f84"}
                        disabled={!editable}
                        onChange={(e) => updateTokens({ [key]: e.target.value })}
                      />
                      <code>{canvas.tokens[key]}</code>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="kd-field">
              <span className="kd-label">Display font</span>
              <select
                className="kd-select"
                disabled={!editable}
                value={
                  FONT_STACK_PRESETS.find((f) => f.stack === canvas.tokens.fontDisplay)?.stack ??
                  canvas.tokens.fontDisplay
                }
                onChange={(e) => updateTokens({ fontDisplay: e.target.value })}
              >
                {FONT_STACK_PRESETS.map((f) => (
                  <option key={f.id} value={f.stack}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="kd-field">
              <span className="kd-label">Body font</span>
              <select
                className="kd-select"
                disabled={!editable}
                value={
                  FONT_STACK_PRESETS.find((f) => f.stack === canvas.tokens.fontBody)?.stack ??
                  canvas.tokens.fontBody
                }
                onChange={(e) => updateTokens({ fontBody: e.target.value })}
              >
                {FONT_STACK_PRESETS.map((f) => (
                  <option key={f.id} value={f.stack}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="kd-field">
              <div className="kd-list-header">
                <span className="kd-label">Corner radius</span>
                <span className="kd-layer-meta">{canvas.tokens.radius}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                value={canvas.tokens.radius}
                disabled={!editable}
                onChange={(e) => updateTokens({ radius: Number(e.target.value) })}
              />
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

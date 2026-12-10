import type { ArtboardPreset, DesignTokens } from "./types.js";

export const DEFAULT_DESIGN_TOKENS: DesignTokens = {
  bg: "#ffffff",
  surface: "#f6f7f9",
  ink: "#14161a",
  muted: "#5c6270",
  accent: "#0e9f84",
  accentInk: "#ffffff",
  border: "#e3e5ea",
  radius: 12,
  fontDisplay: '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif',
  fontBody: '"SF Pro Text", -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif',
  fontMono: '"SF Mono", "JetBrains Mono", ui-monospace, monospace',
};

export const FONT_STACK_PRESETS: Array<{ id: string; label: string; stack: string }> = [
  {
    id: "sf-sans",
    label: "SF Pro / Sans",
    stack: '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif',
  },
  {
    id: "editorial-serif",
    label: "Editorial Serif",
    stack: '"New York", "Iowan Old Style", Charter, Georgia, serif',
  },
  {
    id: "geometric",
    label: "Geometric Sans",
    stack: '"Avenir Next", "Plus Jakarta Sans", "Inter", system-ui, sans-serif',
  },
  {
    id: "mono",
    label: "Technical Mono",
    stack: '"SF Mono", "JetBrains Mono", ui-monospace, monospace',
  },
];

export const ARTBOARD_PRESETS: ArtboardPreset[] = [
  {
    id: "desktop",
    label: "Desktop Web",
    category: "web",
    w: 1280,
    h: 820,
    radius: 12,
    expand: "fill",
    hint: "1280 × 820",
  },
  {
    id: "mobile",
    label: "Mobile App",
    category: "mobile",
    w: 390,
    h: 844,
    radius: 36,
    hint: "390 × 844",
  },
  {
    id: "tablet",
    label: "Tablet",
    category: "mobile",
    w: 834,
    h: 1112,
    radius: 20,
    hint: "834 × 1112",
  },
  {
    id: "poster",
    label: "Poster / Flyer",
    category: "print",
    w: 760,
    h: 1040,
    radius: 8,
    hint: "760 × 1040",
  },
  {
    id: "social-square",
    label: "Social Square",
    category: "social",
    w: 800,
    h: 800,
    radius: 12,
    hint: "800 × 800",
  },
  {
    id: "og-banner",
    label: "Banner / OG",
    category: "social",
    w: 1200,
    h: 630,
    radius: 12,
    hint: "1200 × 630",
  },
  {
    id: "component",
    label: "Card / Component",
    category: "component",
    w: 440,
    h: 340,
    radius: 16,
    hint: "440 × 340",
  },
];

export const DESIGN_NOTE_COLORS = [
  { id: "yellow", label: "Yellow", bg: "#F9E56F", ink: "#14161a" },
  { id: "peach", label: "Peach", bg: "#F9BD85", ink: "#14161a" },
  { id: "pink", label: "Pink", bg: "#F7ABC9", ink: "#14161a" },
  { id: "green", label: "Green", bg: "#AEE2AB", ink: "#14161a" },
  { id: "blue", label: "Blue", bg: "#9DC8F7", ink: "#14161a" },
  { id: "purple", label: "Purple", bg: "#C6BDFA", ink: "#14161a" },
  { id: "teal", label: "Teal", bg: "#77DDC7", ink: "#14161a" },
  { id: "gray", label: "Gray", bg: "#EFEFEF", ink: "#14161a" },
] as const;

export function starterBoardHtml(presetId: string, title: string): string {
  const safeTitle = title.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] ?? c);
  if (presetId === "mobile") {
    return `<div style="min-height:100%;display:flex;flex-direction:column;background:var(--ds-bg);color:var(--ds-ink);font-family:var(--ds-font-body);padding:56px 24px 32px;gap:24px;">
  <div style="display:flex;align-items:center;justify-content:space-between;">
    <span style="font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:var(--ds-accent);">Mobile Screen</span>
    <span style="width:28px;height:28px;border-radius:999px;background:var(--ds-surface);border:1px solid var(--ds-border);display:inline-block;"></span>
  </div>
  <div style="display:flex;flex-direction:column;gap:10px;">
    <h1 style="margin:0;font-family:var(--ds-font-display);font-size:30px;line-height:1.12;letter-spacing:-0.03em;font-weight:650;">${safeTitle}</h1>
    <p style="margin:0;font-size:15px;line-height:1.5;color:var(--ds-muted);">Double-click any text to edit in place, or ask Karli to turn this frame into a complete interactive screen.</p>
  </div>
  <div style="display:flex;flex-direction:column;gap:12px;margin-top:4px;">
    <div style="padding:16px;border-radius:var(--ds-radius);background:var(--ds-surface);border:1px solid var(--ds-border);">
      <div style="font-size:12px;color:var(--ds-muted);margin-bottom:4px;">Primary module</div>
      <div style="font-size:15px;font-weight:600;">Ready for layout & components</div>
    </div>
    <div style="padding:16px;border-radius:var(--ds-radius);background:var(--ds-surface);border:1px solid var(--ds-border);">
      <div style="font-size:12px;color:var(--ds-muted);margin-bottom:4px;">Secondary module</div>
      <div style="font-size:15px;font-weight:600;">Live tokens & prototype links</div>
    </div>
  </div>
  <div style="margin-top:auto;">
    <button type="button" style="width:100%;height:48px;border:0;border-radius:var(--ds-radius);background:var(--ds-accent);color:var(--ds-accent-ink);font-size:15px;font-weight:600;cursor:pointer;">Continue</button>
  </div>
</div>`;
  }

  if (presetId === "component") {
    return `<div style="min-height:100%;display:flex;flex-direction:column;justify-content:space-between;background:var(--ds-bg);color:var(--ds-ink);font-family:var(--ds-font-body);padding:28px;">
  <div style="display:flex;flex-direction:column;gap:8px;">
    <span style="align-self:flex-start;padding:4px 10px;border-radius:999px;background:var(--ds-surface);border:1px solid var(--ds-border);font-size:11px;font-weight:600;color:var(--ds-accent);">Component</span>
    <h1 style="margin:4px 0 0;font-family:var(--ds-font-display);font-size:24px;line-height:1.2;letter-spacing:-0.02em;font-weight:650;">${safeTitle}</h1>
    <p style="margin:0;font-size:14px;line-height:1.5;color:var(--ds-muted);">Click to edit copy or ask Karli to explore visual variations.</p>
  </div>
  <div style="display:flex;gap:10px;padding-top:20px;">
    <button type="button" style="padding:10px 18px;border:0;border-radius:var(--ds-radius);background:var(--ds-accent);color:var(--ds-accent-ink);font-size:13.5px;font-weight:600;cursor:pointer;">Primary Action</button>
    <button type="button" style="padding:10px 16px;border:1px solid var(--ds-border);border-radius:var(--ds-radius);background:var(--ds-surface);color:var(--ds-ink);font-size:13.5px;font-weight:500;cursor:pointer;">Secondary</button>
  </div>
</div>`;
  }

  return `<div style="min-height:100%;display:flex;flex-direction:column;background:var(--ds-bg);color:var(--ds-ink);font-family:var(--ds-font-body);">
  <header style="display:flex;align-items:center;justify-content:space-between;padding:24px 48px;border-bottom:1px solid var(--ds-border);">
    <div style="display:flex;align-items:center;gap:10px;font-weight:650;font-size:15px;letter-spacing:-0.01em;">
      <span style="width:10px;height:10px;border-radius:999px;background:var(--ds-accent);display:inline-block;"></span>
      <span>${safeTitle}</span>
    </div>
    <nav style="display:flex;align-items:center;gap:24px;font-size:13.5px;color:var(--ds-muted);">
      <span>Overview</span>
      <span>Features</span>
      <span>Pricing</span>
      <button type="button" style="padding:8px 16px;border:0;border-radius:999px;background:var(--ds-accent);color:var(--ds-accent-ink);font-size:13px;font-weight:600;cursor:pointer;">Get started</button>
    </nav>
  </header>
  <main style="flex:1;display:flex;flex-direction:column;justify-content:center;padding:64px 48px;max-width:780px;gap:20px;">
    <span style="align-self:flex-start;padding:5px 12px;border-radius:999px;background:var(--ds-surface);border:1px solid var(--ds-border);font-size:12px;font-weight:600;color:var(--ds-accent);">Artboard ready</span>
    <h1 style="margin:0;font-family:var(--ds-font-display);font-size:52px;line-height:1.06;letter-spacing:-0.035em;font-weight:650;">${safeTitle}</h1>
    <p style="margin:0;font-size:18px;line-height:1.55;color:var(--ds-muted);max-width:560px;">Double-click any text to edit right on the canvas, tweak tokens in the inspector, or ask Karli to design screens and interactive flows.</p>
    <div style="display:flex;align-items:center;gap:12px;margin-top:8px;">
      <button type="button" style="padding:12px 22px;border:0;border-radius:var(--ds-radius);background:var(--ds-accent);color:var(--ds-accent-ink);font-size:14.5px;font-weight:600;cursor:pointer;">Primary Action</button>
      <button type="button" style="padding:12px 20px;border:1px solid var(--ds-border);border-radius:var(--ds-radius);background:var(--ds-surface);color:var(--ds-ink);font-size:14.5px;font-weight:500;cursor:pointer;">Learn more</button>
    </div>
  </main>
</div>`;
}

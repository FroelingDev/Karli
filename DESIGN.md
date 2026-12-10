# Karli — Design System & Visual Source of Truth

This document is the canonical design specification for **Karli** (Desktop & Web). Every new screen, dialog, control, and artifact should follow these principles, tokens, proportions, and interaction patterns.

---

## 1. Design Philosophy

Karli combines three clear ideas:

1. **Native macOS Restraint:** Crisp obsidian dark surfaces and warm porcelain light surfaces, traffic-light safe areas, and zero frosted liquid-glass haze or unnecessary chrome.
2. **Lovable-Inspired Clean Flat + Tactile Buttons:** Structural surfaces (sidebar, message bubbles, composer, cards, inspector, popovers, modals) stay **opaque, flat, and calm** with crisp `1px` borders. Key interactive buttons (Send, primary CTAs, top action buttons, Share, Add to chat) use solid opaque fills with a **subtle tactile raised micro-3D lip** (`inset 0 1px 0` top sheen + `inset 0 -1.5px/-2px 0` bottom edge + `translateY(1px)` press) so interactive targets feel crisp and clickable without any liquid-glass translucency.
3. **iMessage-First Clarity:** Conversations read like native macOS Messages — clean flat bubbles with formatted Markdown, zero raw tool-call cards cluttering the stream, and live agent status surfaced exclusively inside the centered floating **Karli** bubble.

---

## 2. Color System & Semantic Tokens

All color tokens live in [`packages/ui-desktop/src/tokens.css`](./packages/ui-desktop/src/tokens.css). Never hardcode raw ad-hoc hex values in components when a semantic token exists.

### Surfaces & Neutral Scale

| Role | Token | Light Mode (Porcelain) | Dark Mode (Obsidian Graphite) |
| --- | --- | --- | --- |
| Primary canvas | `--karli-bg` | `#f7f8fa` | `#111215` |
| Canvas gradient | `--karli-bg-canvas` | `#fafbfc` → `#f4f5f8` | `#131418` → `#0f1013` |
| Frosted sidebar | `--karli-sidebar-bg` | `rgba(238, 240, 244, 0.78)` | `rgba(20, 21, 25, 0.86)` |
| Elevated surface | `--karli-surface` | `rgba(255, 255, 255, 0.86)` | `rgba(27, 29, 34, 0.88)` |
| Solid popup/dialog | `--karli-surface-solid` | `#ffffff` | `#1b1d22` |
| Subtle fill / card | `--karli-surface-subtle` | `rgba(236, 238, 243, 0.76)` | `rgba(34, 36, 42, 0.78)` |
| Hairline border | `--karli-border` | `rgba(15, 18, 26, 0.08)` | `rgba(255, 255, 255, 0.075)` |
| Emphasized border | `--karli-border-strong` | `rgba(15, 18, 26, 0.14)` | `rgba(255, 255, 255, 0.14)` |

### Typography Colors

| Role | Token | Light Mode | Dark Mode |
| --- | --- | --- | --- |
| Primary ink | `--karli-text` | `#14161a` | `#f3f4f6` |
| Secondary copy | `--karli-text-muted` | `#5c6270` | `#9aa0ac` |
| Metadata / hints | `--karli-text-subtle` | `#8b91a0` | `#69707d` |

### Karli Signature Accent & Chat Bubbles

Karli uses a single restrained **Emerald-Teal** signature accent across user message bubbles, primary send/save actions, focus rings, active working status, and links.

| Role | Token | Light Mode | Dark Mode |
| --- | --- | --- | --- |
| Brand accent | `--karli-brand` | `#0e9f84` | `#18b89b` |
| Brand hover/deep | `--karli-brand-strong` | `#0b8770` | `#129b82` |
| Brand soft tint | `--karli-brand-soft` | `rgba(14, 159, 132, 0.12)` | `rgba(24, 184, 155, 0.16)` |
| User message bubble | `--karli-user-bubble` | `#14ab8f` → `#0d8f77` (white ink) | `#18a58c` → `#118a74` (white ink) |
| Karli message bubble | `--karli-karli-bubble` | `#eceef2` | `#1f2127` |
| Online / active | `--karli-status-online` | `#16a34a` | `#22c55e` |
| Warning | `--karli-status-warn` | `#d97706` | `#f59e0b` |
| Danger / error | `--karli-status-danger` | `#dc2626` | `#f87171` |

---

## 3. Flat Surfaces & Selective Tactile Buttons (Lovable Style)

No frosted liquid-glass translucency (`backdrop-filter: blur`) on surfaces or controls:

- **Flat Opaque Structural Surfaces** (sidebar, composer, cards, message bubbles, inspector, active sidebar rows, tabs, chips, popovers, modals):
  - Clean solid matte fills (`--karli-bg`, `--karli-sidebar-bg`, `--karli-surface-solid`, `--karli-surface-subtle`)
  - Crisp `1px` hairline borders (`--karli-border` / `--karli-border-strong`)
  - No `backdrop-filter` blur haze on cards or chrome (subtle dim scrim only on modal backdrops)
- **Tactile Micro-3D Buttons** (`.karli-glass-primary-btn`, `.karli-send-btn`, `.karli-glass-btn`, `.karli-glass-icon-btn`, `.karli-add-to-chat-float`):
  - Solid opaque fill (brand accent for primary actions; crisp `#ffffff` light / `#24262d` dark for secondary buttons)
  - Subtle tactile raised lip (`inset 0 1px 0` faint top edge + `inset 0 -1.5px/-2px 0` bottom lip + tight `0 1px 2px` shadow)
  - Physical keycap press on `:active` (`transform: translateY(1px)` with recessed shadow)

---

## 4. Iconography (100% Flat Phosphor Icons)

- **Library:** Every desktop UI icon MUST come from [`@phosphor-icons/react`](https://phosphoricons.com/) using flat weights (`regular` by default, `bold` for small glyphs like `DotsThree`/`ArrowUp`/`Check`, and `fill` for active badges like `PushPin` / `Star`), exported via `apps/desktop/src/components/GlassIcons.tsx`.
- **Wrapper:** Render icons through `GlassIcons.tsx` (`.karli-glass-icon`) for crisp optical centering using `currentColor`.
- **Optical Sizes:**
  - Inline pills / badges / hover actions: `13px–16px`
  - Composer controls (`+` attach, Send) & sidebar rows: `15px–16px`
  - Floating Karli mascot slot: `20px` inside `30px × 30px` frame
  - Sidebar hero Karli tile: `28px` inside `44px × 44px` frame
  - Inspector panel hero: `34px` inside `62px × 62px` frame
- **Emoji Reactions:** Always render native OS emojis using `"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif` — never custom icon sprites.

---

## 5. Typography & Spacing Scale

- **Sans Stack:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui, sans-serif`
- **Mono Stack:** `"SF Mono", "JetBrains Mono", ui-monospace, monospace`
- **Scale:**
  - Page titles (Artifacts, Scheduled Tasks): `26px`, weight `600`, tracking `-0.03em`
  - Section headers: `16px`, weight `620`, tracking `-0.02em`
  - Chat bubble body: `14px`, line-height `1.48`, tracking `-0.008em`
  - Composer input: `13.5px`, line-height `1.4`
  - Sidebar labels & menu items: `13px`, weight `500–550`
  - Metadata, badges & shortcuts: `11px–12px`
- **Markdown in Karli Bubbles:** All assistant responses render via `MarkdownMessage` (headings, bold, italics, bulleted/numbered lists, blockquotes, inline code pills, fenced code blocks, and emerald-teal links) — raw Markdown syntax such as `**` must never appear to the user.

---

## 6. Layout & Component Proportions

### Shell & Left Sidebar (`252px`)
1. **Top Row (macOS Traffic-Light Safe Area):** Right-aligned `30px` circular glass buttons for **Search** (opens `⌘K` Command Palette) and **`+` New Chat**.
2. **Hero Main Bot Tile:** Centered `86px × 88px` rounded (`20px`) glass tile featuring Karli's mascot slot, subtle star badge, and `"Karli"` label. Opens Main Chat.
3. **Workspace Navigation:** Compact rows underneath Karli for **Scheduled Tasks**, **Plugins & iOS**, and **Artifacts** with subtle count badges.
4. **Chats List:** Scrollable list of additional chat sessions with soft-tinted `30px` circular glass avatars, title, and provider subtitle.
5. **Bottom Account Footer:** User profile pill (avatar + name) opening the Account Popover (**Settings**, **Changelogs**, **Support**, **Get the iOS App**, **Sign Out**) + quick Settings button on the right.

### Chat Stage (Edge-to-Edge, No Top Navigation Line)
- **Floating Top Overlay:** Soft top fade gradient with NO hairline border.
  - **Center:** Clickable floating **Karli** glass bubble (`min-width: 98px`, `padding: 6px 16px`, `30px` mascot slot positioned above `"Karli"`). Shows live current step (`Active thinking…`, `Writing plan…`, `Creating artifact…`, `Browsing…`, `Replying…`) while working. Clicking opens the right-hand **Karli Inspector Panel** (`344px`).
  - **Right:** Single **Share** glass pill button (opens Share Flow dialog).
- **iMessage Stream:** Max-width `720px`, centered, `84px` top clearance so messages glide smoothly beneath the floating Karli bubble. Grouped consecutive messages tighten spacing (`-6px`) with tail radius (`5px`) only on the final bubble of a speaker group.
- **Hover Actions & Selection:**
  - Hovering any message reveals a floating glass bar with **Native Emoji React**, **Reply (`↩`)**, and **More (`...` → Copy / Copy message ID)**.
  - Selecting any chat text reveals a floating **`Add to chat ⌘L`** pill above the selection; clicking or pressing `⌘L` inserts a removable quote pill directly inside the composer.

### Compact Pill Chat Composer (`44px` Single-Line Height)
- Max-width `720px`, `min-height: 44px`, `padding: 5px 6px`, `border-radius: 9999px` (smoothly shifts to `22px` when multiline or when reply/quote pills are attached).
- Left: `32px × 32px` circular glass **`+`** button to attach any file (`*/*`, uploaded to daemon workspace).
- Center: Auto-resizing `13.5px` textarea (`min-height: 20px`, `max-height: 140px`).
- Right: `32px × 32px` circular emerald-teal 3D glass **Send** button.

### Full-Page Views
- **Artifact Full-Page Viewer (`ArtifactFullPageView`):** Edge-to-edge artifact canvas with floating top controls (Preview/Source switch, center title + version pill, top-right Notes drawer toggle, Share modal, and Close `X`), live text-selection quoting (`Ask Karli` / `Add Note`), and a floating bottom collapsible Karli chat dock.
- **Karli Inspector Side Panel (`344px`):** Opens from the center Karli bubble with **Activity** (Routines with live switches, Karli's Computer & BYO providers, Model Routing), **Library** (all artifacts), and **Skills** (Karli-generated & host skills).
- **Artifacts Gallery (`ArtifactsPage`):** `All / Yours / Shared` underline tabs, `"Make something new"` 7-tile template strip (**Docs, Slides, Sheets, Design, Data, Whiteboard, App**), and 3-column visual preview grid.
- **Scheduled Tasks (`SchedulesPage`):** `Yours / Templates` underline tabs, inline search, **New task** emerald-teal pill button, and 2-column grid of routine cards with live active dots, toggles, Run Now, and Delete.
- **Settings Modal (`SettingsModal` — T3 Code Style):** Opens as a centered modal (`940px × 670px`) over a blurred backdrop with a `224px` left sidebar (`Search /`, **General**, **Appearance**, **AI Models**, **Providers**, **Scheduled tasks**, **Mobile & iOS**, **About**). **Appearance** supports live Color Mode (**System / Dark / Light**), selectable Accent Colors (**Emerald**, **Electric Blue**, **Violet**, **Rose**, **Amber**, **Graphite**), and Surface Palettes (**Obsidian**, **Midnight Slate**, **Warm Stone**) — all persisted via `data-theme`, `data-surface`, and `data-accent` on `<html>`. **AI Models** configures `1. Default → 2. Secondary → 3. Tertiary` routing from live entitled BYO CLI catalogs.

---

## 7. Keyboard Shortcuts & Accessibility

- **`⌘K` / `Ctrl+K`:** Toggle Command Palette Search (`SearchPaletteModal`) with `↑ / ↓ / Enter / Esc`.
- **`⌘L` / `Ctrl+L`:** Add highlighted text from chat directly into the composer as a quoted reference.
- **`Enter` / `Shift+Enter`:** Send message / insert newline.
- **Primitives:** All interactive overlays, menus, selects, switches, tabs, and dialogs MUST use `@ui-sdk/react/*` primitives for accessible focus management, top-layer positioning, and ARIA semantics.

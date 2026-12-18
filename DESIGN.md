# Karli — Design System & Visual Source of Truth

This document is the canonical design specification for **Karli** (Desktop & Web). Every new screen, dialog, control, and artifact should follow these principles, tokens, proportions, and interaction patterns.

---

## 1. Design Philosophy

Karli combines three clear ideas:

1. **Native macOS Restraint:** Crisp obsidian dark surfaces and warm porcelain light surfaces, traffic-light safe areas, and zero frosted liquid-glass haze or unnecessary chrome.
2. **Muse-Inspired Clean Flat UI:** Structural surfaces (sidebar, message bubbles, composer, cards, inspector, popovers, modals) and interactive controls stay **opaque, flat, and calm**. Hierarchy comes from solid fills and crisp `1px` hairline borders — never inset lips, drop shadows, gradients, or keycap press depth on buttons.
3. **iMessage-First Clarity:** Conversations read like native macOS Messages — clean flat bubbles with formatted Markdown, zero raw tool-call cards cluttering the stream, and live agent status surfaced exclusively inside the centered floating **Karli** bubble.

---

## 2. Color System & Semantic Tokens

All color tokens live in [`packages/ui-desktop/src/tokens.css`](./packages/ui-desktop/src/tokens.css). Never hardcode raw ad-hoc hex values in components when a semantic token exists.

### Surfaces & Neutral Scale

| Role | Token | Light Mode (Porcelain) | Dark Mode (Obsidian Graphite) |
| --- | --- | --- | --- |
| Primary canvas | `--karli-bg` | `#fafaf9` | `#181819` |
| Canvas | `--karli-bg-canvas` | `#fafaf9` | `#181819` |
| Icon rail & sidebar | `--karli-sidebar-bg` | `#fafaf9` | `#181819` |
| Elevated surface | `--karli-surface` | `#ffffff` | `#1f1f20` |
| Solid popup/dialog | `--karli-surface-solid` | `#ffffff` | `#1f1f20` |
| Subtle fill / card / composer | `--karli-surface-subtle` | `#f1f1ef` | `#28292b` |
| Hairline border | `--karli-border` | `rgba(24, 24, 27, 0.08)` | `rgba(255, 255, 255, 0.08)` |
| Emphasized border | `--karli-border-strong` | `rgba(24, 24, 27, 0.14)` | `rgba(255, 255, 255, 0.14)` |
| Chrome hover wash | `--karli-chrome-hover` | `rgba(24, 24, 27, 0.06)` | `rgba(255, 255, 255, 0.06)` |
| Icon ink | `--karli-icon` | `#71717a` | `#8a8a8a` |
| Icon hover | `--karli-icon-hover` | `#18181b` | `#f2f2f2` |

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
| User message bubble | `--karli-user-bubble` | `#0e9f84` (white ink) | `#0e9f84` (white ink) |
| Karli message bubble | `--karli-karli-bubble` | `#eceef2` | `#1f2127` |
| Online / active | `--karli-status-online` | `#16a34a` | `#22c55e` |
| Warning | `--karli-status-warn` | `#d97706` | `#f59e0b` |
| Danger / error | `--karli-status-danger` | `#dc2626` | `#f87171` |

---

## 3. Flat Surfaces & Flat Buttons (Muse Style)

No frosted liquid-glass translucency (`backdrop-filter: blur`) on surfaces or controls, and **no 3D / tactile button depth**:

- **Flat Opaque Structural Surfaces** (sidebar, composer, cards, message bubbles, inspector, active sidebar rows, tabs, chips, popovers, modals):
  - Clean solid matte fills (`--karli-bg`, `--karli-sidebar-bg`, `--karli-surface-solid`, `--karli-surface-subtle`)
  - Crisp `1px` hairline borders (`--karli-border` / `--karli-border-strong`)
  - No `backdrop-filter` blur haze on cards or chrome (subtle dim scrim only on modal backdrops)
  - No drop shadows or inset sheens on chat chrome (composer, share/status pills, hover action bars)
- **Flat Buttons** (`.karli-glass-primary-btn`, `.karli-send-btn`, `.karli-glass-btn`, `.karli-glass-icon-btn`, `.karli-add-to-chat-float`):
  - Chrome controls use soft monochrome washes (`--karli-glass-bg` / `--karli-chrome-hover`) with thin borders — not bright accent fills
  - Icon buttons stay transparent until hover, then a subtle same-palette wash + brighter icon ink
  - Send uses a quiet near-white (dark mode) / near-black (light mode) disc — never a glowing brand lip
  - Brand accent remains for user bubbles, links, online status, and intentional primary CTAs only
  - Thin low-contrast border only — `--karli-glass-shadow*` and `--karli-glass-primary-shadow*` are always `none`
  - Hover / active states stay in the same grey family (no colorful hover shifts, no `translateY`)

---

## 4. Iconography (Muse-like Thin Outline Phosphor Icons)

- **Library:** Every desktop UI icon MUST come from [`@phosphor-icons/react`](https://phosphoricons.com/) using **thin outline** weights (`light` by default, `regular` only for tiny glyphs like `DotsThree` / `ArrowUp` / `Check`, and `fill` only for active badges like `PushPin` / `Star`), exported via `apps/desktop/src/components/GlassIcons.tsx`.
- **Color:** Icons inherit `--karli-icon` (muted grey) and brighten to `--karli-icon-hover` on hover / active — never a second accent color on chrome icons.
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

### Dual-Layer Shell: Left Icon Rail (`76px`) + Contextual Secondary Sidebar (`240px`)
1. **Left Icon Rail (`76px`, Permanent):**
   - Top macOS traffic-light safe area (`12px` inset centered over the `76px` rail). Displays Karli's circular `40px` avatar below traffic lights whenever viewing non-chat pages or open artifacts to jump straight back to Main Chat.
   - Vertically centered primary icons (`42px` circular soft active fill): **Chat**, **Search (`⌘K`)**, **Scheduled Tasks**, **Spaces & Library**, **Connect Apps**, **Karli's Computer**, hairline divider, pinned recent artifacts, and **`+` Create a Space**.
   - Bottom utility icons: **iOS Companion** and **`=` Menu Popover** (**Keyboard shortcuts `⌘/`**, **Get the iOS App**, **Changelogs**, **Support**, **Settings `⌘,`**, **Sign Out**).
2. **Contextual Secondary Sidebar (`240px`, Resizable, Collapsible via `⌘B`):**
   - **Chat Mode:** Pill search input + `...` options popover, **Main chat** active pill, collapsible **Channels** (iOS Companion, Karli's Computer with live status dots), and collapsible **Side chats** with inline `+` New side chat button and clean single-line Muse rows.
   - **Library Mode:** Search pill, file-type navigation (`All spaces`, `Docs`, `Slides`, `Sheets`, `Design`, `Data`, `Whiteboard`, `Video`, `Apps`), and access filters (`Personal only`, `Team & Shared`).
   - **Scheduled Tasks / Connect Apps Modes:** Clean view filters and category lists.

### Chat Stage (Edge-to-Edge, No Top Navigation Line)
- **Floating Top Overlay:** Soft top fade gradient with NO hairline border.
  - **Left:** When the secondary sidebar is collapsed, displays a compact **Chats** pill (`⌘B`).
  - **Center:** Clickable floating **Karli** medallion (`52px` circular avatar + overlapping name pill). Shows live current step while working. Clicking opens the right-hand **Karli Inspector Panel** (`356px`).
  - **Right:** Single **Share** matte pill button (opens Share Flow dialog).
- **iMessage Stream:** Max-width `720px`, centered, `96px` top clearance, centered timestamp dividers (`Yesterday, 11:19 PM`, `8:25 AM`) across time gaps/days, and grouped `22px` bubbles with `6px` inner grouped corners (`data-pos`).
- **Hover Actions & Selection:**
  - Hovering any message reveals a floating bar with **Native Emoji React**, **Reply (`↩`)**, and **More (`...` → Copy / Copy message ID)**.
  - Selecting any chat text reveals a floating **`Add to chat ⌘L`** pill above the selection; clicking or pressing `⌘L` inserts a removable quote pill directly inside the composer.

### Compact Pill Chat Composer (`54px` Single-Line Height)
- Max-width `720px`, `min-height: 54px`, `padding: 7px 11px`, `border-radius: 27px` (smoothly shifts to `22px` when multiline or when reply/quote pills are attached).
- Flat solid fill (`--karli-composer-bg`) — no inset sheen or floating drop shadow.
- Left: `32px × 32px` circular flat **`+`** button to attach any file (`*/*`, uploaded to daemon workspace).
- Center: Auto-resizing `15px` editor (`min-height: 24px`, `max-height: 156px`).
- Right: `32px × 32px` circular flat **Send** disc.

### Full-Canvas Workspace Views & Inspector
- **Artifact Full-Page & Split-Pane Viewer (`ArtifactFullPageView`):** Edge-to-edge or side-by-side split-pane artifact canvas with live text-selection quoting (`Ask Karli` / `Add Note`) and collaborative presence.
- **Karli Inspector Side Panel (`356px`):** Opens from the center Karli medallion with 4 segmented tabs: **Activity** (collapsible `X scheduled tasks` + `See all scheduled tasks` + day-grouped Recent Activity timeline + Computer & AI Models), **Skills & Guardrails**, **Identity** (Profile card + **SOUL** & **MEMORY** editorial cards + Chat Context Summary), and **Library**.
- **Spaces & Artifacts Library (`ArtifactsPage`):** Native full-canvas view (driven by the Library secondary sidebar) with a calm matte `"Create something new"` 8-studio strip, `Recent` and `All spaces` sections, and miniature visual previews per category.
- **Scheduled Tasks (`SchedulesPage`) & Connect Apps (`ConnectAppsModal` embedded):** Native full-canvas views inside the app shell.
- **Settings Modal (`SettingsModal`):** Centered modal (`940px × 670px`) with **General**, **Appearance** (System/Dark/Light, Emerald/Electric Blue/Warm Cocoa/Violet/Rose/Amber/Graphite accents, Obsidian/Midnight Slate/Warm Stone surfaces), **Character**, **AI Models**, **Computer**, **Providers**, **Secrets**, **Mobile & iOS**, and **About**.

---

## 7. Keyboard Shortcuts & Accessibility

- **`⌘K` / `Ctrl+K`:** Toggle Command Palette Search (`SearchPaletteModal`) with `↑ / ↓ / Enter / Esc`.
- **`⌘B` / `Ctrl+B`:** Toggle the contextual secondary sidebar.
- **`⌘N` / `Ctrl+N`:** Create a new side chat.
- **`⌘,` / `Ctrl+,`:** Open Settings.
- **`⌘/` / `Ctrl+/`:** Open Keyboard Shortcuts modal (`KeyboardShortcutsModal`).
- **`⌘L` / `Ctrl+L`:** Add highlighted text from chat directly into the composer as a quoted reference.
- **`Enter` / `Shift+Enter`:** Send message / insert newline.
- **Primitives:** All interactive overlays, menus, selects, switches, tabs, and dialogs MUST use `@ui-sdk/react/*` primitives for accessible focus management, top-layer positioning, and ARIA semantics.

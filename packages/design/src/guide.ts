/**
 * How Karli authors a Design artifact. Returned by `karli_design_read {kind:"guide"}`.
 */
export const DESIGN_GUIDE = `# Design artifacts (live artboard canvas & interactive prototypes)

A Design artifact is an infinite canvas of live HTML/CSS artboards — websites, landing pages, mobile app screens, UI mockups, components, posters, social visuals, and clickable multi-screen prototypes — plus canvas notes, section titles, and shared design tokens.

Never write design canvases through karli_artifact_update's source_code or ui_state. Always read with karli_design_read and write atomically with karli_design_update.

## Canvas structure
- **Pages:** \`pages: [{id, name}]\` (starts with \`page-1\`). Use extra pages for distinct flows (e.g. "Landing Explorations", "Mobile Flow").
- **Artboards:** Each board has \`id\`, \`title\`, \`x\`, \`y\`, \`w\`, \`h\`, \`html\`, optional \`css\`, \`radius\`, \`background\`, \`expand: "fill"\`, \`isInteractive: true\`, \`guides\`, \`locked\`.
  - Sizes: Desktop web \`1280×820\` (or \`1440×900\`, with \`expand: "fill"\`), Mobile \`390×844\` (\`radius: 36\`), Tablet \`834×1112\` (\`radius: 20\`), Poster \`760×1040\`, Social square \`800×800\`, OG banner \`1200×630\`, Component \`440×340\`.
  - Spacing: Leave \`80px\` between artboards in a row and \`140px\` between rows. If you omit \`x\` and \`y\` on \`set_board\`, the engine places it cleanly 80px to the right of the last board.
- **Notes & Titles:** \`set_note\` adds \`kind: "title"\` (bold section label positioned ~110px above a row of artboards), \`kind: "sticky"\` (annotation note), \`kind: "text"\`, \`kind: "rect"\`, \`kind: "oval"\`, or \`kind: "arrow"\` (optional \`fromBoardId\` / \`toBoardId\` flow link).
- **Shared Tokens & CSS:** Every artboard iframe automatically receives \`:root\` CSS variables from \`tokens\` plus \`sharedCss\`:
  \`--ds-bg\`, \`--ds-surface\`, \`--ds-ink\`, \`--ds-muted\`, \`--ds-accent\`, \`--ds-accent-ink\`, \`--ds-border\`, \`--ds-radius\`, \`--ds-font-display\`, \`--ds-font-body\`, \`--ds-font-mono\`.

## Authoring artboard HTML & CSS
- Write crisp, self-contained HTML inside \`board.html\` (body content only — no \`<html>\`/\`<head>\` wrapper needed) and put reusable styles in \`sharedCss\` or per-board \`css\`.
- Artboards render inside a sealed sandboxed iframe with no external network access:
  - Never load external fonts, external scripts, or external \`https://\` images that may fail offline; use crisp inline \`<svg>\` illustrations/icons, CSS gradients, rich typography using the token font stacks, or data URLs.
  - Inline \`<script>\` works inside interactive artboards! Set \`isInteractive: true\` on artboards with real interactive controls (tabs, toggles, drawers, calculators, filters, click-through nav) so they get the blue interactive badge and Play CTA.
- **Clickable multi-screen prototypes:** Add \`data-nav="targetBoardId"\` (or \`href="#artboard-targetBoardId"\`) on any button, card, or nav link. In Focused / Play mode, clicking navigates smoothly to that artboard — and on the canvas, flow arrows automatically connect linked screens!
- **Visual craft:**
  - Always use the design tokens (\`var(--ds-bg)\`, \`var(--ds-surface)\`, \`var(--ds-ink)\`, \`var(--ds-muted)\`, \`var(--ds-accent)\`, \`var(--ds-border)\`, \`var(--ds-radius)\`) so switching colors/fonts in the Theme inspector updates every artboard live.
  - Give every screen strong visual hierarchy, realistic copy (no lorem ipsum), crisp spacing (8px scale), intentional alignment, and realistic UI states.
  - For explorations ("give me 3 directions"), place 2–3 distinct artboards side by side with clear titles (e.g. "Direction A — Editorial", "Direction B — Bold Dark") and a \`kind: "title"\` heading above the row.
  - Preserve user edits: when revising an existing canvas, read \`overview\` and \`get_board\` first, keep the user's headlines/copy unless asked to rewrite them, and prefer \`str_replace_board\` for surgical edits.

## Atomic updates
\`karli_design_update { base: <revision>, ops: [...] }\` applies all ops as one revision or none:
- \`{ op: "set_meta", title?, tokens?, sharedCss?, launch?, activePageId? }\`
- \`{ op: "add_page", id?, name, activate? }\` / \`rename_page\` / \`delete_page\`
- \`{ op: "set_board", id?, title, x?, y?, w?, h?, html, css?, radius?, background?, expand?, isInteractive?, guides? }\`
- \`{ op: "update_board", id, title?, x?, y?, w?, h?, html?, css?, radius?, background?, expand?, isInteractive?, guides?, locked? }\`
- \`{ op: "str_replace_board", id, field?: "html"|"css", old, new }\`
- \`{ op: "delete_board", id }\` / \`{ op: "reorder_boards", order }\`
- \`{ op: "set_note", id?, kind?, x, y, w?, h?, text?, color?, fromBoardId?, toBoardId? }\` / \`update_note\` / \`delete_note\`

## Checking & handing over
After updating, call \`karli_design_read { kind: "check" }\` to see whether any artboard threw a script error or overflowed horizontally, and check \`selectedBoardIds\` / \`selectedElement\` when the user says "this button" or "this screen".
Summarize briefly what you designed on the canvas, mention if Play mode links multiple screens, and remind them they can double-click text to edit directly or tweak colors/fonts in the Theme inspector.`;

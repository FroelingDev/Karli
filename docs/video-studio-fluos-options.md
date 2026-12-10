# Video Studio & Fluos Integration Options

Status: **Deferred** (skipped for now while moving forward on other Karli priorities).

Currently, `video-editing` artifacts render through a lightweight Remotion Player wrapper ([`RemotionVideoStudio.tsx`](../apps/desktop/src/components/studios/RemotionVideoStudio.tsx)) under Karli's shared `StudioTitlePill` chrome, with no dedicated engine package or targeted Karli read/edit tools.

---

## What Fluos Desktop Actually Is

Inspecting `/Applications/Fluos.app` (v0.4.1) and the local Fluos repo (`<local-fluos-repo>`):

- **Desktop shell (`fluos-connect-desktop`):** Native macOS WebKit/Zero shell (`window.zero` bridge in `lib/native-desktop.ts`) wrapping the Fluos web studio (Next.js + Convex + Clerk).
- **Local helper (`fluos-connect`):** Runs local BYO CLIs (Claude Code, Codex, Cursor, Antigravity) and prepares/drives Hyperframes CLI + Chrome for local video builds.
- **Video engine:** Built on **Hyperframes** (`@hyperframes/core`, `@hyperframes/parsers`, `@hyperframes/studio-server`) with bundled `ffmpeg` and `ffprobe` inside `/Applications/Fluos.app/Contents/MacOS/`.
- **Document format:** Registers the `.fluos` package UTI (`io.fluos.project`, `com.apple.package` / `public.directory`) and URL scheme `fluos-connect://`.

Because macOS does not allow reparenting one compiled native `.app` window inside another app's DOM, we cannot embed `Fluos.app`'s window directly inside Karli's React tree. However, because Karli Desktop is **Electron** and Fluos is **web + Hyperframes**, there are three clean integration paths.

---

## Option A — Embed Fluos Web Studio via Electron `<webview>` / `WebContentsView`

Mount the Fluos web editor (hosted Fluos URL or local Next.js server from `<local-fluos-repo>`) inside Karli's Video artifact pane.

### How it works
- Render an Electron `<webview>` or `WebContentsView` inside `VideoStudio` using a persistent session partition (e.g., `persist:fluos`) so Clerk authentication stays signed in across restarts.
- Keep `fluos-connect` running locally on the Mac so Fluos's local rendering pipeline works unchanged.
- Optionally pass an embed flag or small preload shim (mirroring `window.zero` from `lib/native-desktop.ts`) so Fluos hides its outer window/sidebar chrome when hosted inside Karli's `StudioTitlePill` shell.
- Store the linked Fluos project URL / ID inside `artifact.uiState.fluos`.

### Trade-offs
- **Pros:** Fastest path to the full, battle-tested Fluos editor inside Karli; zero duplication of Fluos UI.
- **Cons:** Fluos runs its own Convex/chat backend inside the embed, so Karli's chat dock and MCP tools cannot directly edit the video unless a dedicated Karli ↔ Fluos bridge or API is added.

---

## Option B — Embed Fluos's Hyperframes Engine Natively in Karli

Build a `@karli/video` engine package and run `@hyperframes/studio-server` from `apps/daemon`, using the exact same rendering foundation as Fluos while keeping Karli in full control.

### How it works
- **Engine package (`packages/video` / `@karli/video`):** Atomic revision-checked scene/composition state + authoring guide, following the same pattern as `@karli/sheets`, `@karli/dashboard`, and `@karli/design`.
- **Daemon (`apps/daemon`):** Manages a local `.fluos`-compatible project folder per video artifact, runs `@hyperframes/studio-server` for live preview/timeline scrubbing, and uses Hyperframes CLI + `ffmpeg` (can reuse `/Applications/Fluos.app/Contents/MacOS/ffmpeg` or system `ffmpeg`) for real MP4 export.
- **Karli MCP tools:** `karli_video_read` (`guide`, `overview`, `get_scene`, `check`) and `karli_video_update` (`{ base, ops }`) so Karli can edit scenes, timing, transitions, captions, and tokens surgically without rewriting the whole artifact.
- **Desktop UI:** Embeds Hyperframes Studio's player/timeline under Karli's `StudioTitlePill`, with Karli Change Card + Undo, spatial comments, and a one-click **"Open in Fluos"** button (`open -a Fluos <project.fluos>`).

### Trade-offs
- **Pros:** 100% native Karli experience (Karli edits videos directly via MCP tools, offline-capable, unified theme/chrome, `.fluos` interoperability with `Fluos.app`).
- **Cons:** More upfront engineering than embedding Fluos Web Studio directly.

---

## Option C — Hybrid (Embedded Fluos Studio + Karli Handoff)

Combine Option A's embedded Fluos editor with lightweight Karli artifact coordination.

### How it works
- Embed Fluos Studio inside Karli's Video pane with a persistent Electron session partition.
- Link each Karli `video-editing` artifact to a Fluos project URL or local `.fluos` package.
- Add Karli MCP helper tools (e.g., `karli_fluos_open`, `karli_fluos_handoff`) so Karli can take a Karli Doc, Slides deck, or Design artifact and send a structured brief/assets directly into a Fluos project (or open it in `Fluos.app`).

### Trade-offs
- **Pros:** Gives you the real Fluos Studio inside Karli immediately while still letting Karli orchestrate cross-artifact workflows ("turn this doc/design into a Fluos video").
- **Cons:** Editing still happens through Fluos's agent/UI rather than Karli's own unified tool loop.

---

## Quick Comparison

| Criterion | Option A (Embed Fluos) | Option B (Native Hyperframes) | Option C (Hybrid) |
| --- | --- | --- | --- |
| Engineering effort | Low | High | Medium |
| Full Fluos UI out of the box | Yes | Partial (Hyperframes studio + Karli UI) | Yes |
| Karli directly edits scenes via MCP | No | Yes (`karli_video_read` / `_update`) | Brief/handoff only |
| Works fully offline / local-only | Depends on Fluos/Convex | Yes | Depends on Fluos/Convex |
| Interop with `Fluos.app` | Same account / cloud sync | `.fluos` package + "Open in Fluos" | Both |

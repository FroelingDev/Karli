# Karli — Architecture & Implementation Plan

> **Karli** is a calm, Muse-inspired, cross-platform AI agent platform where users bring their own AI subscriptions (Claude Code, Gemini CLI, Codex, OpenCode, Ollama, or API keys) without paying extra for cloud AI compute.
> - **Mobile:** Native iOS & Android app (Expo + React Native + shadcn/ui for mobile via React Native Reusables) for a fast, calm, Muse-like companion experience connected to your computer through an encrypted tunnel.
> - **Desktop:** Electron + React 19 + `ui-sdk.dev` app with Muse-style persistent multi-message threads, scheduled background runs, a local Virtual Computer sandbox, and Claude Desktop-style **interactive artifacts** that Karli can both build and directly operate.
> - **Backend & Channels:** Supabase (Auth, Postgres + RLS, Realtime Presence/Broadcast, Storage, Edge Functions).

---

## 1. Key Technical Decisions

| Layer | Choice | Why |
| :--- | :--- | :--- |
| **Agent Name** | **Karli** | Calm, persistent companion with multi-message communication, memory, schedules, and interactive artifacts. |
| **Monorepo** | **pnpm + Turborepo** (TypeScript) | Single typed codebase across daemon, desktop, mobile, Supabase functions, and shared packages. |
| **Desktop Shell** | **Electron + React 19 + Vite** | Same choice as **T3 Code** (`pingdotgg/t3code`), Claude Desktop, and Cursor. Guarantees identical Chromium rendering for interactive artifacts across macOS/Windows/Linux (avoiding Tauri's 3 divergent OS WebViews), includes Node.js natively for spawning local CLIs/MCP/PTYs, and has mature auto-updates. |
| **Desktop UI & Artifacts** | **`ui-sdk.dev` (`@ui-sdk/core`, `@ui-sdk/react`, `@ui-sdk/react/agent`)** | Provides 50+ accessible interaction behaviors (`createStickToBottom`, `createVirtualizer`, `createResize`, `createReorder`, `createViewport`, etc.) plus the **Agent Bridge** (`snapshot()` / `act()`), allowing Karli to build interactive artifacts and manipulate live UI state alongside the user without screenshots. |
| **Mobile App** | **Expo (React Native) + NativeWind + React Native Reusables (shadcn/ui for mobile)** | Renders 100% native iOS/Android views with shadcn-style copy-paste components (`@rn-primitives`), native navigation (Expo Router), haptics, and gestures. Interactive artifacts open in a sandboxed `react-native-webview` loading `@karli/artifacts`. |
| **Backend & Channels** | **Supabase** | Auth for cross-device sign-in, Postgres + RLS for metadata/sync, Realtime Presence + Broadcast for the outbound mobile↔desktop tunnel, Storage for attachments, and Edge Functions for APNs/FCM push notifications. |
| **Local Runtime** | **Karli Host Daemon (`apps/daemon`)** | Bundled inside Desktop (isolated child process so Electron startup stays fast) and runnable headless in Docker on a user's own VPS for 24/7 uptime. |

---

## 2. System Architecture

```text
  [Karli Mobile — iOS / Android]       [Karli Desktop — macOS / Win / Linux]
  • Expo + React Native                • Electron + React 19 + @ui-sdk/react
  • shadcn/ui for mobile (RNR)         • Split-pane interactive artifacts
  • WebView for interactive artifacts  • Bundles & manages Karli Daemon
           │                                          │
           │ (E2EE via Supabase Realtime)             │ (Local IPC / localhost WS)
           ▼                                          ▼
  ┌──────────────────────────────────┐       ┌─────────────────────────────────┐
  │        Supabase Backend          │       │    Karli Host Daemon            │
  │  • Auth (Google/GitHub/Apple)    │◄═════►│    (apps/daemon)                │
  │  • Realtime Presence (online)    │  WSS  │  • Local SQLite + Memory files  │
  │  • Realtime Broadcast (tunnel)   │tunnel │  • Sleep-safe Cron Scheduler    │
  │  • Postgres + RLS (sync/hosts)   │       │  • Built-in Karli MCP Server    │
  │  • Storage (files/images/voice)  │       │  • Virtual Computer (Sandbox)   │
  │  • Edge Functions (APNs/FCM)     │       │  • BYO Agent Drivers:           │
  └──────────────────────────────────┘       │    Claude Code / Gemini CLI /   │
                                             │    Codex / OpenCode / APIs      │
                                             └─────────────────────────────────┘
```

### Core Boundary Principle (Inspired by T3 Code)
* **The Host Daemon owns execution:** Provider processes, local OAuth credentials, files, Git, virtual computer sandboxes, durable SQLite state, and scheduled jobs always live on the host machine.
* **Clients stay thin & unified:** Both Desktop and Mobile share `@karli/client-runtime` and `@karli/protocol`, talking to the daemon over the same typed RPC/event contract so reconnect, offline caching, and multi-host switching never diverge.
* **Electron Process Isolation:** Never load heavy native modules on Electron's main startup path; run `apps/daemon` in an isolated child process so startup stays instant and crashes never take down the UI.

---

## 3. Supabase Backend & "Channels" Tunnel Design

### Database Schema (`supabase/migrations/`)
All tables enforce strict Row Level Security (`auth.uid() = user_id`):

* `hosts` — Registered computers/VPSes running `apps/daemon` (`id`, `user_id`, `name`, `os`, `public_key`, `detected_agents`, `capabilities`, `last_seen_at`).
* `devices` — Paired mobile & desktop clients (`id`, `user_id`, `name`, `platform`, `public_key`, `push_token`, `revoked_at`).
* `threads` — Persistent Karli conversations (`id`, `user_id`, `host_id`, `active_driver`, `title`, `summary`, `updated_at`).
* `events` — Ordered thread event log (`seq`, `thread_id`, `user_id`, `kind`, `payload_encrypted`, `created_at`).
  * Event kinds: `user_message`, `karli_message`, `tool_status`, `artifact_updated`, `approval_request`, `approval_response`, `schedule_fired`.
* `artifacts` — First-class versioned interactive artifacts (`id`, `thread_id`, `user_id`, `title`, `kind`, `version`, `source_code`, `ui_state`, `updated_at`).
* `schedules` — Synced view of Karli's recurring/one-shot jobs (`id`, `host_id`, `thread_id`, `user_id`, `name`, `cron`, `goal`, `misfire_policy`, `next_run_at`, `enabled`).

### How Sign-In + Tunnel ("Channels") Works
1. **Desktop Sign-In & Discovery:** User signs in via Supabase Auth. `apps/daemon` scans for installed, already-authenticated local agents (`claude`, `gemini`, `codex`, `opencode`, `ollama`), registers the host in `hosts`, and opens an outbound WSS connection to Supabase Realtime (`channel:user:<uid>:host:<host_id>`).
2. **Mobile Pairing & Presence:** User signs into the same Supabase account on mobile (plus optional QR scan to verify X25519/Ed25519 device keys for E2EE). Supabase Presence immediately displays online hosts and available subscriptions (e.g., *"MacBook Pro · Online — Claude Code, Gemini, Codex"*).
3. **Encrypted Tunnel & Streaming:** Mobile sends high-level commands (`send_prompt`, `switch_driver`, `approve_tool`, `artifact_act`, `cancel_run`) over Realtime Broadcast. The daemon runs the chosen local CLI and streams deltas, multi-messages, and artifact updates back.
   * **Zero credential exposure:** Claude Code / Gemini / Codex OAuth tokens never leave the host machine.
   * **Large files & previews:** Images, voice notes, and large files upload via **Supabase Storage** (signed URLs) rather than Realtime Broadcast. When on the same Wi-Fi, clients can upgrade to a direct LAN socket for low-latency dev-server previews.
4. **Offline & Push Notifications:**
   * Mobile caches threads and artifacts in local SQLite for offline reading and queues outgoing messages when the host laptop is asleep.
   * When Karli calls `karli_send_message` during a scheduled/background run and the user isn't active, the daemon calls a **Supabase Edge Function** (`supabase/functions/push-notify`) to send an APNs/FCM push notification.

---

## 4. Unified BYO Agent Layer & Built-In Karli MCP (`packages/agents`)

Every subscription/model is wrapped behind one `AgentDriver` adapter (`startTurn`, `streamEvents`, `cancel`, `capabilities`):

* **Phase 1 CLI Drivers:**
  * **Claude Code** (headless JSON stream / SDK mode)
  * **Gemini CLI** (headless / ACP mode)
  * **Codex CLI** (CLI / app-server mode)
  * **OpenCode & Generic ACP** (any Agent Client Protocol agent)
* **Direct API / Local Driver:** Vercel AI SDK adapter for Anthropic, OpenAI, Gemini API, OpenRouter, and Ollama / LM Studio.

### Built-In Karli MCP Server
`apps/daemon` runs a local MCP server automatically injected into whichever BYO CLI is active. Every model immediately gains Karli's full capabilities:

| Tool Group | MCP Tools | Purpose |
| :--- | :--- | :--- |
| **Muse Messaging** | `karli_send_message(text, artifact_id?)`, `karli_no_reply()` | Lets Karli send multiple natural messages per task or stay silent on scheduled checks with nothing new. |
| **Artifacts (`ui-sdk`)** | `karli_artifact_create`, `karli_artifact_update`, `karli_artifact_snapshot`, `karli_artifact_act` | Creates versioned React 19 + `@ui-sdk/react` interactive artifacts and lets Karli read/manipulate live artifact UI state via `@ui-sdk/react/agent`. |
| **Memory** | `karli_memory_read`, `karli_memory_write`, `karli_memory_search` | Reads/writes human-readable workspace Markdown (`USER.md`, `MEMORY.md`, daily logs) indexed with SQLite FTS5. |
| **Virtual Computer** | `karli_exec`, `karli_read_file`, `karli_write_file`, `karli_list_files`, `karli_expose_port` | Operates inside Karli's sandboxed virtual computer. |
| **Scheduler** | `karli_schedule_create`, `karli_schedule_list`, `karli_schedule_delete` | Lets users schedule recurring or one-shot runs conversationally. |

---

## 5. Virtual Computer Sandbox (`packages/sandbox`)

Abstracted behind one `SandboxProvider` interface with 3 progressive tiers:

1. **Tier 1 — Scoped Local Workspace (Default, zero dependencies):** Dedicated directory (`~/Karli/workspaces/<id>`) with OS sandboxing (`sandbox-exec` on macOS, `bubblewrap` on Linux, permission prompts on Windows). Ensures 30-second onboarding with no Docker required.
2. **Tier 2 — Isolated Local Container / MicroVM (Recommended):** Persistent Ubuntu image via **Docker / OrbStack / Podman** (or native lightweight Linux VMs on macOS via `Virtualization.framework` / Lima) with a persistent `/workspace` mount, Python, Node, git, and headless Chromium/Playwright.
3. **Tier 3 — BYO Cloud Sandbox (Optional Always-On):** Plug in personal Daytona, E2B, Fly.io, or SSH VPS credentials for heavy or 24/7 remote execution.

---

## 6. Muse-Like Persistence, Multi-Message & Scheduler

* **Multi-Message Inbox:** Instead of dumping one wall of text at the end of a turn, Karli sends short, natural updates via `karli_send_message` while collapsing tool executions into quiet, expandable status pills.
* **Persistent Memory + Compaction:**
  * Durable local SQLite event log (synced to Supabase `events` using monotonic `seq` cursors).
  * Human-readable Markdown memory (`USER.md`, `MEMORY.md`, `memory/YYYY-MM-DD.md`) + SQLite FTS5 search.
  * Automatic rolling context compaction so single continuous threads stay fast over weeks/months.
* **Sleep-Safe Scheduler (`apps/daemon`):**
  * SQLite job store + `croner` 15-second tick loop.
  * `misfire_policy` (`run_once` vs `skip`) handles sleeping laptops cleanly without duplicate bursts on wake.
  * Per-thread run queue prevents scheduled runs from colliding mid-turn with active user chats.
  * Remote approval cards appear on mobile if a scheduled or remote run needs permission before an impactful action.

---

## 7. UI & Interactive Artifacts Architecture

### Desktop (`apps/desktop` — Electron + React 19 + `ui-sdk.dev`)
* Built with `@ui-sdk/core` and `@ui-sdk/react` (plus the official `ui-sdk` agent skill in `AGENTS.md`).
* Calm Muse-inspired two-pane layout:
  * **Left/Center:** Persistent conversation stream (`createStickToBottom`, `createVirtualizer`, collapsible tool traces, host/agent switcher pill, composer with attachments).
  * **Right (Claude Desktop-style):** Resizable interactive Artifact Panel (`createResize`) with version switcher, code/preview toggle, and live `@ui-sdk/react/agent` bridge.

### Mobile (`apps/mobile` — Expo + React Native + shadcn/ui for Mobile)
* Built with **Expo Router**, **NativeWind**, **Reanimated**, and **React Native Reusables** (shadcn/ui components on `@rn-primitives`) for a crisp, native Muse feel.
* Features:
  * Host & agent channel selector (switch between Claude Code, Gemini, Codex on your connected machine).
  * Native streaming multi-message chat with subtle collapsible tool pills and tap-to-approve cards.
  * Bottom-sheet / full-screen **Artifact Viewer** backed by `react-native-webview` loading `@karli/artifacts` so interactive `ui-sdk` artifacts work seamlessly on iOS and Android.
  * Offline SQLite cache + native APNs/FCM push notifications.

### Shared Artifact Runtime (`packages/artifacts`)
* Sandboxed React 19 bundle preloaded with `@ui-sdk/core`, `@ui-sdk/react`, `@ui-sdk/react/agent`, Tailwind, Lucide icons, Mermaid, and Recharts.
* Exposes a `postMessage` bridge to the host app so interactive artifacts can persist user edits (`ui_state`), send actions back to Karli, and let Karli call `agent.snapshot()` / `agent.act(...)` directly.

---

## 8. Monorepo Structure

```text
karli/
├── apps/
│   ├── daemon/              # Personal host runtime: SQLite, Karli MCP, scheduler, sandbox, BYO drivers, Supabase tunnel
│   ├── desktop/             # Electron + React 19 + Vite + @ui-sdk/react (bundles daemon, split-pane artifacts)
│   └── mobile/              # Expo (React Native) + NativeWind + React Native Reusables (shadcn/ui for mobile)
├── supabase/
│   ├── migrations/          # Postgres schema + RLS (hosts, devices, threads, events, artifacts, schedules)
│   └── functions/           # Edge Functions (push-notify, pair-device, webhooks)
└── packages/
    ├── protocol/            # Shared Zod schemas, RPC/event contracts, E2EE encryption helpers
    ├── client-runtime/      # Shared connection manager, Supabase Realtime channel client, since_seq sync store
    ├── agents/              # AgentDrivers (Claude Code, Gemini CLI, Codex, OpenCode, direct API) + Karli MCP server
    ├── sandbox/             # SandboxProvider (Tier 1 local workspace, Tier 2 Docker/VM, Tier 3 BYO cloud)
    ├── artifacts/           # Shared sandboxed React 19 + @ui-sdk/react + @ui-sdk/react/agent bundle & bridge
    └── ui-desktop/          # Karli's Muse-inspired desktop component library built on @ui-sdk/react
```

---

## 9. Phased Implementation Roadmap

1. **Phase 1 — Monorepo & Supabase Foundation:**
   * Initialize pnpm + Turborepo monorepo, Supabase project (`hosts`, `devices`, `threads`, `events`, `artifacts`, `schedules` + RLS + Realtime), and `@karli/protocol` + `@karli/client-runtime`.
   * Install `@ui-sdk/core` + `@ui-sdk/react` and configure the `ui-sdk` skill in `AGENTS.md`.
2. **Phase 2 — Karli Daemon + Desktop Chat + BYO CLIs:**
   * Build `apps/daemon` (SQLite event log, Karli MCP server with `karli_send_message` + `karli_memory_*`, Claude Code + Gemini CLI + Codex drivers).
   * Build `apps/desktop` (Electron shell isolating `apps/daemon` as a child process, React 19 + `ui-sdk` Muse-style chat UI).
3. **Phase 3 — Interactive `ui-sdk` Artifacts + Virtual Computer:**
   * Build `packages/artifacts` (sandboxed React 19 + `@ui-sdk/react` + `@ui-sdk/react/agent` bridge) and the resizable desktop split pane with version history.
   * Implement `packages/sandbox` (Tier 1 scoped local workspace first, then Tier 2 Docker/VM container).
4. **Phase 4 — Scheduler & Proactive Multi-Message Loop:**
   * Add persistent SQLite cron/one-shot jobs, sleep/wake misfire handling, per-thread run queue, `karli_no_reply`, and desktop notifications.
5. **Phase 5 — Supabase Channels Tunnel & Native Mobile App:**
   * Wire Supabase Auth, Realtime Presence + E2EE Broadcast channel, device pairing/revocation, and Edge Function push notifications.
   * Build `apps/mobile` (Expo + NativeWind + React Native Reusables shadcn/ui, channel/model switcher, streaming chat, approval cards, artifact WebView sheet, offline cache).

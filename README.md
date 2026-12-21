# Karli

[![GitHub stars](https://img.shields.io/github/stars/FroelingDev/Karli?labelColor=111112&style=for-the-badge&color=2563EB)](https://github.com/FroelingDev/Karli/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-111112?labelColor=111112&style=for-the-badge&color=22C55E)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-111112?labelColor=111112&style=for-the-badge&color=3178C6&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Electron + Expo](https://img.shields.io/badge/Desktop_%26_Mobile-Electron_%2B_Expo-111112?labelColor=111112&style=for-the-badge&color=6366F1)](./apps/desktop)

![Karli Desktop — Dual-layer icon rail, Main Chat with inline live artifact previews, and Karli Inspector (Soul & Memory)](./docs/screenshots/readme-hero.png)

Karli is an open-source, local-first, BYO-subscription AI agent workspace and companion.

Give Karli persistent memory, soul, skills, routines, apps, and its own virtual computer — running directly on your own machine with the AI subscriptions and models you already use. No token markup, no cloud lock-in, and full privacy over your files and sessions.

Use it on **Desktop** (Electron + React 19) and **Mobile** (iOS & Android via Expo), linked through an end-to-end encrypted Supabase channel.

It is an open-source alternative to **Meta Muse**, **Grok Bot**, **Claude Duet**, and **OpenClaw**.

## Features

- **Persistent Soul, Memory & Skills** — editable identity, Markdown + SQLite FTS5 long-term memory, daily logs, and self-improving skills
- **One continuous Main Chat + Side Chats** — automatic rolling context compaction so long conversations stay fast and coherent
- **Dedicated Computer & Browser Use** — run Karli inside an isolated Linux Virtual Computer (noVNC), directly on your Host Mac (`agent-desktop` & `agent-browser`), or in a lightweight Local Workspace Sandbox
- **Inline "Take Control" Private Sign-In** — when Karli hits a login screen, take control right inside chat, sign in privately while agent tools are paused, and hand control back with one click
- **Sleep-Safe Routines & Background Daemon** — detached host daemon with macOS menubar tray, optional LaunchAgent auto-start, wake-from-sleep catch-up, and proactive multi-message check-ins
- **8 Native Interactive Studios** — Docs, Slides, Sheets, Design, Data Dashboards, Whiteboard, Video Editing, and Interactive Apps powered by [`ui-sdk.dev`](https://ui-sdk.dev/)
- **Bring Your Own Subscriptions** — Claude Code, Antigravity / Gemini CLI, Codex CLI, OpenCode, Ollama, or direct API keys with automatic multi-tier model failover
- **250+ Connected Apps & Custom MCP** — Composio MCP and Vercel `agent-desktop` baked in, native macOS integrations (Messages, Mail, Notes, Reminders, Calendar), plus any custom MCP server
- **End-to-End Encrypted Desktop ↔ Mobile Sync** — X25519 + AES-GCM encrypted Realtime tunnel backed by Supabase Auth and strict Postgres Row Level Security
- **Custom Animated Character Avatars** — generate and switch expressive looping companion avatars directly in Settings

<table>
<tr>
<td width="50%" valign="top">

### Native interactive studios with inline Karli

Edit **Docs, Slides, Sheets, Design, Data Dashboards, Whiteboards, Video Projects, and Interactive Apps** full-canvas or side-by-side in split view — with presentation mode, spatial comments, share links, and an inline Karli bar right inside the studio.

<img src="./docs/screenshots/studio-split.png" alt="Karli Slides Studio showing slide filmstrip, Present mode, Share controls, and inline Ask Karli composer" width="100%">

</td>
<td width="50%" valign="top">

### Spaces & 8 native artifact studios

Browse every artifact and collaborative space from a dedicated full-canvas **Spaces & Artifacts** library with instant 8-studio creation, visual previews, and category filters.

<img src="./docs/screenshots/artifacts.png" alt="Karli Spaces and Artifacts full-canvas library showcasing Docs, Slides, Sheets, Design, Data, Whiteboard, Video Editing, and App" width="100%">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### A dedicated computer with private sign-in

Give Karli a full Linux desktop VM with live noVNC, native macOS automation via `agent-desktop` / `agent-browser`, or a local workspace sandbox. Watch it work, click **Take Control** inline in chat to log into private sites, and hand control back without ever exposing passwords.

<img src="./docs/screenshots/computer.png" alt="Karli's Computer modal with Linux Virtual Computer, Host Mac, and Local Workspace modes" width="100%">

</td>
<td width="50%" valign="top">

### Sleep-safe routines & proactive check-ins

Schedule recurring briefs, release checks, or weekly reviews from the full-canvas **Scheduled tasks** workspace. Karli's detached host daemon catches up after sleep, applies your saved failover chain, and messages you only when something needs attention.

<img src="./docs/screenshots/routines.png" alt="Scheduled Tasks full-canvas workspace in Karli showing active and paused routines" width="100%">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Connected apps, macOS access & custom MCP

Connect GitHub, Linear, Notion, Slack, Google Workspace, Cloudflare, Datadog, native macOS apps (Messages, Mail, Notes, Reminders, Calendar), and custom MCP servers — with Composio and `agent-desktop` built right into the runtime.

<img src="./docs/screenshots/integrations.png" alt="Connect Apps full-canvas catalog showing developer tools, built-in macOS integrations, and Custom MCP" width="100%">

</td>
<td width="50%" valign="top">

### BYO subscriptions & automatic model failover

Bring Claude Code, Antigravity / Gemini CLI, Codex CLI, OpenCode, Ollama, or API keys — and configure a **Primary → Secondary → Tertiary** automatic failover chain right in Settings.

<img src="./docs/screenshots/models.png" alt="Karli Settings AI Model Routing showing Primary, Secondary, and Tertiary automatic failover" width="100%">

</td>
</tr>
</table>

## Quick start

### Prerequisites

- **Node.js `>= 22`** and **pnpm `>= 9`**
- At least one local AI CLI or model provider (**Claude Code**, **Gemini CLI / Antigravity**, **Codex CLI**, **OpenCode**, **Ollama**, or an API key)
- *(Optional)* **Docker Desktop** or Apple `container` CLI for isolated Linux Virtual Computers
- *(Optional)* **Supabase CLI** + Docker for running the local Supabase auth/sync stack

### Install and run

```bash
git clone https://github.com/FroelingDev/Karli.git
cd Karli

pnpm install
cp .env.example .env
pnpm build
```

Launch Karli Desktop (automatically spawns or attaches to the isolated Karli Host Daemon):

```bash
pnpm desktop
```

Launch Karli Mobile (Expo iOS / Android):

```bash
pnpm mobile
```

Run the local Supabase stack (requires Docker):

```bash
pnpm supabase:start
```

> Copy [`.env.example`](./.env.example) to `.env` (and `apps/desktop/.env.local` / `apps/mobile/.env.local` as documented inside) to configure Supabase, Composio, or avatar generation keys. No secrets are committed to this repository.

## BYO AI providers & model routing

Karli never forces a proprietary API proxy. Connect whichever CLI subscriptions or local/cloud models you already have, and configure a **Primary → Secondary → Fallback** chain with automatic failover:

| Provider | How it runs | Best for |
| --- | --- | --- |
| **Claude Code** | Local `claude` CLI driver | Deep reasoning, tool use, coding & artifacts |
| **Antigravity / Gemini CLI** | Local ACP / `gemini` CLI driver | Fast multimodal & long-context workflows |
| **Codex CLI** | Local `codex` CLI driver | Autonomous software engineering tasks |
| **OpenCode** | Auto-discovered local OpenCode V2 server | Flexible multi-provider local orchestration |
| **Ollama / Local Models** | Local OpenAI-compatible endpoint | 100% offline & free local execution |
| **Direct API Keys** | Stored locally in Settings → Secrets | Direct Anthropic / OpenAI / Google API access |

See [docs/free-local-coding.md](./docs/free-local-coding.md) for zero-cost local model setups.

## Virtual computer & private browser sign-in

Karli supports three execution modes selectable anytime from **Karli's Computer**:

1. **Linux Virtual Computer (`linux-vm`)** — Isolated Ubuntu 24.04 container running Xvfb, Openbox, AT-SPI, Vercel `agent-desktop` + `agent-browser`, and a live noVNC desktop screen. Each chat gets a persistent, isolated browser profile so cookies survive across turns.
2. **Host Mac (`host-desktop`)** — Drives native macOS apps via accessibility trees (`agent-desktop`) and opens a local headed Chromium window (`agent-browser --headed`) with per-chat profiles when Docker is not running.
3. **Local Workspace Sandbox (`local-workspace`)** — Fast folder-scoped shell and file tools with zero container startup overhead.

When Karli needs access to an authenticated website (such as LinkedIn, GitHub, or Notion):
1. Karli calls `karli_computer_request_sign_in`, which pauses all agent desktop, browser, shell, and screenshot tools (`humanControl = true`).
2. An inline **Take Control** browser card appears right inside the chat stream (with live noVNC in Linux VM mode, or a headed browser window in Host Mac mode).
3. You sign in privately — Karli never sees your password or screenshots while paused — and click **I'm signed in** to hand control back.

## Background daemon & persistence

- **Isolated host process:** `apps/daemon` owns SQLite state, local CLI drivers, OAuth tokens, files, virtual computer sandboxes, and scheduled routines — keeping Electron's main process fast and thin.
- **Background & menubar mode:** Closing the Karli window keeps Karli running in the macOS menubar tray; reopening the window re-attaches seamlessly to the running daemon.
- **Launch at login & wake catch-up:** Enable **Start Karli daemon at login** in **Settings → General** to install a macOS LaunchAgent (`com.karli.daemon`). When your Mac wakes from sleep, Karli immediately ticks overdue schedules and delivers missed check-ins.

## Architecture & workspace layout

```text
karli/
├── apps/
│   ├── daemon/              # Host runtime: SQLite + FTS5 memory, Karli MCP, sleep-safe scheduler, sandbox, BYO drivers, E2EE tunnel
│   ├── desktop/             # Electron + React 19 + @ui-sdk/react (Main Chat, Inspector, 8 Studios, Computer live screen, Tray)
│   └── mobile/              # Expo (React Native) + NativeWind + React Native Reusables + interactive artifact WebView sheet
├── packages/
│   ├── protocol/            # @karli/protocol — Zod contracts, RPC/events, X25519 + AES-GCM E2EE crypto
│   ├── client-runtime/      # @karli/client-runtime — Supabase Realtime channel client & reactive store
│   ├── agents/              # @karli/agents — Claude Code / Antigravity / Codex / OpenCode / Direct drivers + Karli MCP server
│   ├── sandbox/             # @karli/sandbox — Local Workspace, Host Mac, and Linux Virtual Computer (noVNC + agent-browser)
│   ├── artifacts/           # @karli/artifacts — Sandboxed interactive artifact runtime & postMessage bridge
│   ├── dashboard/           # @karli/dashboard — Interactive data & chart studio primitives
│   ├── design/              # @karli/design — Vector/canvas design studio engine
│   ├── sheets/              # @karli/sheets — Formula-capable spreadsheet studio & XLSX export
│   └── ui-desktop/          # @karli/ui-desktop — Muse-inspired React 19 design tokens & @ui-sdk/react components
├── supabase/
│   ├── config.toml          # Local Supabase stack configuration
│   ├── migrations/          # Postgres schema + strict Row Level Security (auth.uid() = user_id)
│   └── functions/           # Edge Functions (push-notify, pair-device)
└── docs/                    # Architecture plans, design specs, and guides
```

## Development

Common workspace commands (powered by pnpm + Turborepo):

```bash
pnpm build          # Build all packages, daemon, and desktop bundles
pnpm typecheck      # Run TypeScript checks across all 12 packages
pnpm test           # Run Vitest unit & integration test suites
pnpm dev            # Run packages in watch mode
pnpm daemon         # Run the host daemon standalone
pnpm desktop        # Launch Karli Desktop (Electron)
pnpm mobile         # Launch Karli Mobile (Expo)
```

## Documentation

- [Architecture & Roadmap](./docs/plan.md)
- [Design System (`DESIGN.md`)](./DESIGN.md)
- [One Main Chat Product Model](./docs/product-model-one-chat.md)
- [Character System & Soul/Memory](./docs/karli-character.md)
- [Avatar Generation Pipeline](./docs/avatar-generation.md)
- [Free & Local Coding Models](./docs/free-local-coding.md)
- [Agent Guidelines (`AGENTS.md`)](./AGENTS.md)

## Stack

- **TypeScript 5.8**, **pnpm**, and **Turborepo**
- **Electron**, **React 19**, **Vite**, and **[`ui-sdk.dev`](https://ui-sdk.dev/)**
- **Expo (React Native)**, **NativeWind**, and **React Native Reusables**
- **Node.js SQLite (`node:sqlite` + FTS5)** and **Model Context Protocol (MCP)**
- **Supabase** (Auth, Postgres + RLS, Realtime Presence/Broadcast, Storage, Edge Functions) + **X25519 / AES-GCM E2EE**
- **Docker / Apple `container`**, **noVNC**, **Vercel Labs `agent-desktop` & `agent-browser`**, and **Composio**

## Contributing

Issues and pull requests are welcome. Before opening a PR:

1. Run `pnpm typecheck` and `pnpm test` and make sure all packages pass.
2. Follow [`DESIGN.md`](./DESIGN.md) for visual changes and [`AGENTS.md`](./AGENTS.md) for architectural boundaries.
3. Never commit real credentials, tokens, or `.env` files.

## License

Karli is licensed under the [MIT License](./LICENSE).

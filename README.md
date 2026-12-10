# Karli

A calm, persistent, cross-platform AI agent companion where you bring your own AI subscriptions (Claude Code, Gemini CLI, Codex, OpenCode, Ollama, or API keys) and connect your desktop and phone through an encrypted Supabase channel.

- **Desktop:** Electron + React 19 + [`ui-sdk.dev`](https://ui-sdk.dev/) (Muse-inspired chat + Claude Desktop-style interactive artifacts)
- **Mobile:** Expo (React Native) + shadcn/ui for mobile (React Native Reusables)
- **Backend & Channels:** Supabase (Auth, Postgres + RLS, Realtime Presence/Broadcast, Storage, Edge Functions)
- **Local Runtime:** Karli Host Daemon (SQLite, built-in Karli MCP server, virtual computer sandbox, sleep-safe scheduler)

## Workspace Layout

```text
karli/
├── apps/
│   ├── daemon/              # Host runtime: SQLite, Karli MCP, sleep-safe scheduler, sandbox, BYO drivers, Supabase E2EE tunnel
│   ├── desktop/             # Electron + React 19 + @ui-sdk/react (bundles daemon, split-pane artifacts, schedules, mobile channel)
│   └── mobile/              # Expo (React Native) + NativeWind + shadcn/ui for mobile + interactive artifact WebView sheet
├── supabase/
│   ├── config.toml          # Local Supabase stack configuration
│   ├── migrations/          # Postgres schema + Row Level Security policies
│   └── functions/           # Edge Functions (push-notify, pair-device)
├── packages/
│   ├── protocol/            # @karli/protocol — Zod contracts, RPC/events, X25519+AES-GCM E2EE
│   ├── client-runtime/      # @karli/client-runtime — Supabase Realtime channel client & reactive store
│   ├── agents/              # @karli/agents — Claude Code / Gemini / Codex / Direct drivers + Karli MCP
│   ├── sandbox/             # @karli/sandbox — Tier 1 local workspace + Tier 2 Docker/Podman virtual computer
│   ├── artifacts/           # @karli/artifacts — Sandboxed interactive artifact runtime & postMessage bridge
│   └── ui-desktop/          # @karli/ui-desktop — Muse-inspired React 19 + @ui-sdk/react primitives
└── docs/
    └── plan.md              # Full architecture and phased roadmap
```

## Quick Start

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test

# Launch Karli Desktop (auto-starts Karli Daemon in an isolated child process)
pnpm desktop

# Launch Karli Mobile (Expo iOS / Android)
pnpm mobile
```

To run the local Supabase stack (requires Docker):
```bash
pnpm supabase:start
```

Copy `.env.example` to `.env` and fill in your own credentials. No secrets are committed to this repository.

## Contributing

Issues and pull requests are welcome. Please run `pnpm typecheck` and `pnpm test` before opening a PR, and never commit real credentials, tokens or `.env` files.

## License

[MIT](./LICENSE) © Karli Contributors

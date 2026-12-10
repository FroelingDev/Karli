# Karli — Agent Guidelines

Karli is a cross-platform, BYO-subscription AI agent workspace built as a pnpm + Turborepo TypeScript monorepo.

## Architecture Boundaries

- **Host Daemon (`apps/daemon`) owns execution:** Local CLI drivers (Claude Code, Gemini CLI, Codex, OpenCode), OAuth credentials, files, virtual computer sandboxes, SQLite state, and scheduled jobs always live on the host machine.
- **Clients stay thin:** Desktop (`apps/desktop`) and Mobile (`apps/mobile`) share `@karli/protocol` and `@karli/client-runtime` and never embed provider execution logic.
- **Electron process isolation:** Never import heavy native modules on Electron's main startup path; isolate `apps/daemon` in a child process.
- **Supabase is the auth, sync, and channel layer:** All Postgres tables enforce strict Row Level Security (`auth.uid() = user_id`), and mobile↔desktop Realtime tunnel payloads are end-to-end encrypted using `@karli/protocol` crypto primitives.

## UI SDK (`ui-sdk.dev`) & Design System Rules

- **Design Source of Truth:** Read [`DESIGN.md`](./DESIGN.md) before making visual, layout, color, typography, icon, or component changes in `apps/desktop` or `packages/ui-desktop`.
- Before using `ui-sdk` (`@ui-sdk/core`, `@ui-sdk/react`, `@ui-sdk/react/agent`) in `packages/ui-desktop`, `packages/artifacts`, or `apps/desktop`:
1. Follow the `ui-sdk` skill if installed.
2. Read `node_modules/@ui-sdk/react/docs/llms.txt` (resolved from the package using `@ui-sdk/react`).
3. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading and read `rendering.md` next to it.

## Mobile UI Rules

- `apps/mobile` uses Expo (React Native) + NativeWind + React Native Reusables (shadcn/ui for mobile on `@rn-primitives`) for 100% native mobile UI.
- Interactive `ui-sdk` artifacts on mobile render inside a sandboxed `react-native-webview` loading `@karli/artifacts`.

## Reference Projects (Architecture & Inspiration)

Use these open-source projects as architectural references when researching or implementing computer use, sandboxes, plugins, or credential isolation:
- **Rakazo** (`https://github.com/elie222/rakazo`) — Per-bot computers (Shared Team vs Private), Apple `container` CLI (Docker-free macOS 26+ Virtualization.framework), Docker/E2B/Daytona/Boat/Railway `SandboxProvider`, portable persistent homes & Chrome profiles, View/Take-Control/Hand-Back noVNC screen leases, credential proxy, and Composio/MCP integrations.
- **Vercel Labs `agent-desktop`** (`https://github.com/vercel-labs/agent-desktop`) & **`agent-browser`** (`https://github.com/vercel-labs/agent-browser`) — Accessibility-tree desktop and browser automation CLIs/MCPs.

## Verification

Before concluding changes, run:
```bash
pnpm typecheck
pnpm test
```

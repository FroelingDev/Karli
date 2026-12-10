import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DetectedAgent } from "@karli/protocol";
import { buildKarliSystemPrompt, formatRecentHistory } from "../prompt.js";
import type { AgentDriver, AgentTurnContext, AgentTurnResult } from "../types.js";
import { buildCleanCliEnv, detectCliBinary } from "./cli-utils.js";

const execFileAsync = promisify(execFile);

const FALLBACK_OPENCODE_MODELS = [
  "openrouter/google/gemini-4-neon",
  "anthropic/claude-opus-5-5",
  "anthropic/claude-sonnet-5-5",
  "openai/gpt-6-luna",
  "google/gemini-4-neon",
];

const PREFERRED_PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "opencode",
  "zai-coding-plan",
  "zai",
  "ollama-cloud",
];

export interface OpenCodeModelRef {
  providerID: string;
  id: string;
  variant?: string;
}

export interface OpenCodeEndpoint {
  url: string;
  password?: string;
  username?: string;
  version?: string;
  source: "env" | "service";
}

export interface OpenCodeServerInfo {
  version?: string;
  pid?: number;
  hostname?: string;
}

export interface OpenCodeDriverOptions {
  /** Optional explicit server URL override (defaults to OPENCODE_SERVER_URL or local service.json). */
  serverUrl?: string;
  /** Optional explicit server password override (defaults to OPENCODE_SERVER_PASSWORD or service.json). */
  serverPassword?: string;
  /** Optional explicit server username (defaults to OPENCODE_SERVER_USERNAME or "opencode"). */
  serverUsername?: string;
  /** Custom path to OpenCode V2 service.json (used in tests). */
  serviceFilePath?: string;
  /** Disable auto-starting `opencode service start` when no server is running. */
  disableAutoStart?: boolean;
}

export interface ParsedOpenCodeEvent {
  sessionId?: string;
  delta?: string;
  toolCallId?: string;
  toolName?: string;
  toolStatus?: {
    toolName: string;
    label: string;
    state: "running" | "completed" | "failed";
  };
  permissionRequest?: {
    id: string;
    action: string;
  };
  done?: boolean;
  interrupted?: boolean;
  error?: string;
  connected?: boolean;
}

/**
 * Parses an OpenCode model identifier in `providerID/modelID` or `providerID/modelID#variant` format.
 * Supports nested model IDs containing slashes (e.g. `openrouter/google/gemini-4-neon#high`).
 */
export function parseOpenCodeModelRef(rawModel?: string): OpenCodeModelRef | null {
  if (!rawModel) return null;
  const trimmed = rawModel.trim();
  if (!trimmed) return null;

  const slashIdx = trimmed.indexOf("/");
  if (slashIdx <= 0 || slashIdx >= trimmed.length - 1) {
    return null;
  }

  const providerID = trimmed.slice(0, slashIdx).trim();
  const rest = trimmed.slice(slashIdx + 1).trim();
  if (!providerID || !rest) return null;

  const hashIdx = rest.indexOf("#");
  if (hashIdx > 0 && hashIdx < rest.length - 1) {
    return {
      providerID,
      id: rest.slice(0, hashIdx).trim(),
      variant: rest.slice(hashIdx + 1).trim(),
    };
  }

  return { providerID, id: rest };
}

export function formatOpenCodeModelRef(ref: {
  providerID?: string;
  id?: string;
  variant?: string;
}): string | null {
  if (!ref.providerID || !ref.id) return null;
  return ref.variant
    ? `${ref.providerID}/${ref.id}#${ref.variant}`
    : `${ref.providerID}/${ref.id}`;
}

export function getOpenCodeServiceFilePath(override?: string): string {
  if (override) return override;
  const xdgState = process.env.XDG_STATE_HOME?.trim();
  const stateDir = xdgState || join(homedir(), ".local", "state");
  return join(stateDir, "opencode", "service.json");
}

export function buildOpenCodeAuthHeaders(endpoint: {
  password?: string;
  username?: string;
}): Record<string, string> {
  if (!endpoint.password) return {};
  const user = endpoint.username || "opencode";
  const encoded = Buffer.from(`${user}:${endpoint.password}`, "utf8").toString("base64");
  return { Authorization: `Basic ${encoded}` };
}

function mapToolLabel(toolName: string, state: "running" | "completed" | "failed"): string {
  const lower = toolName.toLowerCase();
  if (lower.includes("artifact")) {
    return state === "running" ? "Creating artifact…" : state === "completed" ? "Updated artifact" : "Artifact failed";
  }
  if (lower.includes("memory")) {
    return state === "running" ? "Checking memory…" : state === "completed" ? "Updated memory" : "Memory check failed";
  }
  if (lower.includes("skill")) {
    return state === "running" ? "Using skill…" : state === "completed" ? "Applied skill" : "Skill failed";
  }
  if (lower.includes("schedule")) {
    return state === "running" ? "Updating schedule…" : state === "completed" ? "Updated schedule" : "Schedule failed";
  }
  if (lower.includes("web") || lower.includes("browser") || lower.includes("fetch")) {
    return state === "running" ? "Browsing…" : state === "completed" ? "Finished browsing" : "Browse failed";
  }
  if (lower.includes("shell") || lower.includes("bash") || lower.includes("exec")) {
    return state === "running" ? "Running command…" : state === "completed" ? "Command finished" : "Command failed";
  }
  if (lower.includes("edit") || lower.includes("write")) {
    return state === "running" ? "Editing files…" : state === "completed" ? "Edited files" : "Edit failed";
  }
  if (lower.includes("read") || lower.includes("grep") || lower.includes("glob")) {
    return state === "running" ? "Reading workspace…" : state === "completed" ? "Read workspace" : "Read failed";
  }
  return state === "running"
    ? `Running ${toolName}…`
    : state === "completed"
      ? `Completed ${toolName}`
      : `${toolName} failed`;
}

/**
 * Parses a single OpenCode V2 SSE `data:` JSON payload into a normalized Karli update.
 */
export function parseOpenCodeEvent(
  rawJson: string,
  toolNames: Map<string, string>,
): ParsedOpenCodeEvent | null {
  let evt: Record<string, unknown>;
  try {
    evt = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    return null;
  }

  const type = typeof evt.type === "string" ? evt.type : "";
  const data =
    typeof evt.data === "object" && evt.data !== null
      ? (evt.data as Record<string, unknown>)
      : {};

  if (type === "server.connected") {
    return { connected: true };
  }

  const sessionId = typeof data.sessionID === "string" ? data.sessionID : undefined;

  if (type === "session.text.delta" && typeof data.delta === "string") {
    return { sessionId, delta: data.delta };
  }

  if (type === "session.reasoning.started" || type === "session.reasoning.delta") {
    return {
      sessionId,
      toolStatus: {
        toolName: "thinking",
        label: "Active thinking…",
        state: "running",
      },
    };
  }

  if (type === "session.tool.input.started") {
    const id = typeof data.id === "string" ? data.id : undefined;
    const name = typeof data.name === "string" ? data.name : "tool";
    if (id) toolNames.set(id, name);
    return {
      sessionId,
      toolCallId: id,
      toolName: name,
      toolStatus: {
        toolName: name,
        label: mapToolLabel(name, "running"),
        state: "running",
      },
    };
  }

  if (type === "session.tool.called") {
    const id = typeof data.id === "string" ? data.id : undefined;
    const name = (id && toolNames.get(id)) || "tool";
    return {
      sessionId,
      toolCallId: id,
      toolName: name,
      toolStatus: {
        toolName: name,
        label: mapToolLabel(name, "running"),
        state: "running",
      },
    };
  }

  if (type === "session.tool.success") {
    const id = typeof data.id === "string" ? data.id : undefined;
    const name = (id && toolNames.get(id)) || "tool";
    return {
      sessionId,
      toolCallId: id,
      toolName: name,
      toolStatus: {
        toolName: name,
        label: mapToolLabel(name, "completed"),
        state: "completed",
      },
    };
  }

  if (type === "session.tool.failed") {
    const id = typeof data.id === "string" ? data.id : undefined;
    const name = (id && toolNames.get(id)) || "tool";
    return {
      sessionId,
      toolCallId: id,
      toolName: name,
      toolStatus: {
        toolName: name,
        label: mapToolLabel(name, "failed"),
        state: "failed",
      },
    };
  }

  if (type === "permission.asked" && typeof data.id === "string") {
    return {
      sessionId,
      permissionRequest: {
        id: data.id,
        action: typeof data.action === "string" ? data.action : "permission",
      },
    };
  }

  if (type === "session.execution.succeeded") {
    return { sessionId, done: true };
  }

  if (type === "session.execution.interrupted") {
    return { sessionId, interrupted: true };
  }

  if (type === "session.execution.failed") {
    const errObj =
      typeof data.error === "object" && data.error !== null
        ? (data.error as Record<string, unknown>)
        : {};
    const message =
      typeof errObj.message === "string" && errObj.message
        ? errObj.message
        : "OpenCode execution failed";
    return { sessionId, error: message };
  }

  return null;
}

/**
 * Incremental Server-Sent Events (SSE) parser returning each complete `data` payload.
 */
export function createSseParser(onData: (payload: string) => void): {
  push: (chunk: string) => void;
  flush: () => void;
} {
  let buffer = "";
  let dataLines: string[] = [];

  const emitIfReady = () => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join("\n").trim();
    dataLines = [];
    if (payload) onData(payload);
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line === "") {
      emitIfReady();
      return;
    }
    if (line.startsWith(":")) return;
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      let idx = buffer.indexOf("\n");
      while (idx !== -1) {
        processLine(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
        idx = buffer.indexOf("\n");
      }
    },
    flush() {
      if (buffer.length > 0) {
        processLine(buffer);
        buffer = "";
      }
      emitIfReady();
    },
  };
}

function readServiceFile(filePath: string): OpenCodeEndpoint | null {
  if (!existsSync(filePath)) return null;
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as {
      url?: string;
      password?: string;
      version?: string;
    };
    if (typeof raw.url !== "string" || !raw.url.trim()) return null;
    return {
      url: raw.url.trim().replace(/\/+$/, ""),
      password: typeof raw.password === "string" ? raw.password : undefined,
      username: "opencode",
      version: typeof raw.version === "string" ? raw.version : undefined,
      source: "service",
    };
  } catch {
    return null;
  }
}

async function probeOpenCodeServer(
  endpoint: OpenCodeEndpoint,
  timeoutMs = 2_500,
): Promise<OpenCodeServerInfo | null> {
  try {
    const res = await fetch(`${endpoint.url}/api/info`, {
      headers: buildOpenCodeAuthHeaders(endpoint),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as OpenCodeServerInfo;
  } catch {
    return null;
  }
}

function buildLocationQuery(directory?: string): string {
  if (!directory) return "";
  return `location%5Bdirectory%5D=${encodeURIComponent(directory)}`;
}

interface RawMcpConfigEntry {
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}

function loadMcpEntriesForOpenCode(
  mcpConfigPath: string | undefined,
  threadId: string,
  runId: string,
): Array<{
  serverName: string;
  ephemeral: boolean;
  config:
    | {
        type: "local";
        command: string[];
        environment?: Record<string, string>;
      }
    | {
        type: "remote";
        url: string;
        headers?: Record<string, string>;
      };
}> {
  if (!mcpConfigPath || !existsSync(mcpConfigPath)) return [];
  try {
    const raw = JSON.parse(readFileSync(mcpConfigPath, "utf8")) as {
      mcpServers?: Record<string, RawMcpConfigEntry>;
    };
    const out: Array<{
      serverName: string;
      ephemeral: boolean;
      config:
        | { type: "local"; command: string[]; environment?: Record<string, string> }
        | { type: "remote"; url: string; headers?: Record<string, string> };
    }> = [];

    const threadKey = threadId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "main";

    for (const [rawName, cfg] of Object.entries(raw.mcpServers ?? {})) {
      if (cfg.url) {
        const safeName = `karli-${rawName.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
        out.push({
          serverName: safeName,
          ephemeral: false,
          config: {
            type: "remote",
            url: cfg.url,
            ...(cfg.headers && Object.keys(cfg.headers).length > 0
              ? { headers: cfg.headers }
              : {}),
          },
        });
        continue;
      }

      if (!cfg.command) continue;

      if (rawName === "karli") {
        // Thread-scoped Karli MCP server matching T3 Code's per-thread `t3-code-<id>` pattern
        out.push({
          serverName: `karli-${threadKey}`,
          ephemeral: true,
          config: {
            type: "local",
            command: [cfg.command, ...(cfg.args ?? [])],
            environment: {
              ELECTRON_RUN_AS_NODE: "1",
              ...(cfg.env ?? {}),
              KARLI_THREAD_ID: threadId,
              KARLI_RUN_ID: runId,
            },
          },
        });
      } else {
        const safeName = `karli-${rawName.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
        out.push({
          serverName: safeName,
          ephemeral: false,
          config: {
            type: "local",
            command: [cfg.command, ...(cfg.args ?? [])],
            ...(cfg.env && Object.keys(cfg.env).length > 0 ? { environment: cfg.env } : {}),
          },
        });
      }
    }

    return out;
  } catch {
    return [];
  }
}

/**
 * OpenCode V2 BYO-subscription driver modeled directly on T3 Code's OpenCode architecture:
 * - Connects to an explicit `OPENCODE_SERVER_URL` (+ `OPENCODE_SERVER_PASSWORD`) or discovers/starts
 *   the local OpenCode V2 background service (`~/.local/state/opencode/service.json`)
 * - Fetches live entitled models (`GET /api/model`) & active default model (`GET /api/model/default`)
 * - Registers Karli's thread-scoped MCP tool server (`PUT /api/experimental/mcp/{server}`)
 * - Manages durable per-thread OpenCode sessions (`POST /api/session`), attaches Karli's Soul/Memory
 *   instructions (`PUT /api/experimental/session/{id}/instructions/entries/karli`), streams live
 *   SSE deltas & tool statuses (`GET /api/event`), auto-handles `permission.asked`, and interrupts cleanly.
 */
export class OpenCodeDriver implements AgentDriver {
  readonly id = "opencode" as const;
  readonly label = "OpenCode";
  private readonly options: OpenCodeDriverOptions;
  private readonly opencodeSessions = new Map<string, string>();

  constructor(options: OpenCodeDriverOptions = {}) {
    this.options = options;
  }

  private getExplicitEndpoint(): OpenCodeEndpoint | null {
    const rawUrl = (this.options.serverUrl ?? process.env.OPENCODE_SERVER_URL ?? "").trim();
    if (!rawUrl) return null;
    return {
      url: rawUrl.replace(/\/+$/, ""),
      password:
        (this.options.serverPassword ?? process.env.OPENCODE_SERVER_PASSWORD ?? "").trim() ||
        undefined,
      username:
        (this.options.serverUsername ?? process.env.OPENCODE_SERVER_USERNAME ?? "").trim() ||
        "opencode",
      source: "env",
    };
  }

  async discoverEndpoint(): Promise<{
    endpoint: OpenCodeEndpoint;
    info: OpenCodeServerInfo;
  } | null> {
    const explicit = this.getExplicitEndpoint();
    if (explicit) {
      const info = await probeOpenCodeServer(explicit);
      if (info) return { endpoint: explicit, info };
    }

    const servicePath = getOpenCodeServiceFilePath(this.options.serviceFilePath);
    const serviceEndpoint = readServiceFile(servicePath);
    if (serviceEndpoint) {
      const info = await probeOpenCodeServer(serviceEndpoint);
      if (info) return { endpoint: serviceEndpoint, info };
    }

    return null;
  }

  async ensureEndpoint(): Promise<{
    endpoint: OpenCodeEndpoint;
    info: OpenCodeServerInfo;
  }> {
    const existing = await this.discoverEndpoint();
    if (existing) return existing;

    const explicit = this.getExplicitEndpoint();
    if (explicit) {
      throw new Error(
        `Could not reach OpenCode server at ${explicit.url}. Check OPENCODE_SERVER_URL and OPENCODE_SERVER_PASSWORD.`,
      );
    }

    if (this.options.disableAutoStart) {
      throw new Error("OpenCode server is not running.");
    }

    const bin = await detectCliBinary("opencode");
    if (!bin.found || !bin.path) {
      throw new Error(
        "OpenCode CLI (`opencode`) is not installed. Install it from https://opencode.ai and run `opencode auth login`.",
      );
    }

    try {
      await execFileAsync(bin.path, ["service", "start"], {
        timeout: 12_000,
        env: buildCleanCliEnv(),
      });
    } catch {
      // Service may already be starting; fall through to poll service.json
    }

    const servicePath = getOpenCodeServiceFilePath(this.options.serviceFilePath);
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      const candidate = readServiceFile(servicePath);
      if (candidate) {
        const info = await probeOpenCodeServer(candidate, 2_000);
        if (info) return { endpoint: candidate, info };
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    throw new Error(
      "OpenCode background service did not become healthy. Run `opencode service status` in Terminal to diagnose.",
    );
  }

  private async fetchLiveCatalog(
    endpoint: OpenCodeEndpoint,
    directory?: string,
  ): Promise<{ models: string[]; providersCount: number }> {
    const headers = buildOpenCodeAuthHeaders(endpoint);
    const locQuery = buildLocationQuery(directory);
    const modelsUrl = locQuery
      ? `${endpoint.url}/api/model?${locQuery}&types=chat`
      : `${endpoint.url}/api/model?types=chat`;
    const defaultUrl = locQuery
      ? `${endpoint.url}/api/model/default?${locQuery}`
      : `${endpoint.url}/api/model/default`;
    const providersUrl = locQuery
      ? `${endpoint.url}/api/provider?${locQuery}`
      : `${endpoint.url}/api/provider`;

    const [modelsRes, defaultRes, providersRes] = await Promise.allSettled([
      fetch(modelsUrl, { headers, signal: AbortSignal.timeout(4_000) }),
      fetch(defaultUrl, { headers, signal: AbortSignal.timeout(4_000) }),
      fetch(providersUrl, { headers, signal: AbortSignal.timeout(4_000) }),
    ]);

    let defaultModelRef: string | null = null;
    if (defaultRes.status === "fulfilled" && defaultRes.value.ok) {
      try {
        const json = (await defaultRes.value.json()) as {
          data?: { providerID?: string; id?: string };
        };
        if (json.data) {
          defaultModelRef = formatOpenCodeModelRef(json.data);
        }
      } catch {
        // Ignore parse failures
      }
    }

    let providersCount = 0;
    if (providersRes.status === "fulfilled" && providersRes.value.ok) {
      try {
        const json = (await providersRes.value.json()) as { data?: unknown[] };
        if (Array.isArray(json.data)) {
          providersCount = json.data.length;
        }
      } catch {
        // Ignore parse failures
      }
    }

    type RawModel = {
      id?: string;
      providerID?: string;
      enabled?: boolean;
      status?: string;
      time?: { released?: number };
    };

    const rawModels: RawModel[] = [];
    if (modelsRes.status === "fulfilled" && modelsRes.value.ok) {
      try {
        const json = (await modelsRes.value.json()) as { data?: RawModel[] };
        if (Array.isArray(json.data)) {
          rawModels.push(...json.data);
        }
      } catch {
        // Ignore parse failures
      }
    }

    // Prioritize active/enabled models from preferred providers, newest releases first
    const scored = rawModels
      .filter((m) => m.providerID && m.id && m.enabled !== false && m.status !== "deprecated")
      .map((m) => {
        const ref = `${m.providerID}/${m.id}`;
        const providerRank = PREFERRED_PROVIDERS.indexOf(m.providerID!);
        const rank = providerRank === -1 ? 99 : providerRank;
        const released = typeof m.time?.released === "number" ? m.time.released : 0;
        return { ref, rank, released };
      })
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        if (a.released !== b.released) return b.released - a.released;
        return a.ref.localeCompare(b.ref);
      });

    const ordered: string[] = [];
    const seen = new Set<string>();

    if (defaultModelRef) {
      seen.add(defaultModelRef);
      ordered.push(defaultModelRef);
    }

    for (const item of scored) {
      if (seen.has(item.ref)) continue;
      seen.add(item.ref);
      ordered.push(item.ref);
      if (ordered.length >= 120) break;
    }

    return { models: ordered, providersCount };
  }

  async detect(): Promise<DetectedAgent> {
    const discovered = await this.discoverEndpoint();
    const bin = await detectCliBinary("opencode");

    if (!discovered && (!bin.found || !bin.path)) {
      return {
        driver: this.id,
        label: this.label,
        authenticated: false,
        models: [],
      };
    }

    if (discovered) {
      const { models, providersCount } = await this.fetchLiveCatalog(
        discovered.endpoint,
        process.cwd(),
      );
      const authenticated = providersCount > 0 || models.length > 0;
      const version = discovered.info.version
        ? `v${discovered.info.version.replace(/^v/i, "")}`
        : bin.version;
      return {
        driver: this.id,
        label: this.label,
        authenticated,
        version,
        models: authenticated
          ? models.length > 0
            ? models
            : [...FALLBACK_OPENCODE_MODELS]
          : [],
      };
    }

    // Fallback when binary is installed but background service hasn't started yet
    let authenticated = false;
    let models: string[] = [];
    if (bin.path) {
      try {
        const { stdout } = await execFileAsync(bin.path, ["auth", "list"], {
          timeout: 4_000,
          env: buildCleanCliEnv(),
        });
        authenticated = /stored|oauth|api key|openrouter/i.test(stdout);
      } catch {
        authenticated = false;
      }

      if (authenticated) {
        try {
          const { stdout } = await execFileAsync(bin.path, ["models"], {
            timeout: 5_000,
            env: buildCleanCliEnv(),
          });
          models = stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l.includes("/"))
            .slice(0, 120);
        } catch {
          models = [...FALLBACK_OPENCODE_MODELS];
        }
      }
    }

    return {
      driver: this.id,
      label: this.label,
      authenticated,
      version: bin.version,
      models: authenticated
        ? models.length > 0
          ? models
          : [...FALLBACK_OPENCODE_MODELS]
        : [],
    };
  }

  async runTurn(context: AgentTurnContext): Promise<AgentTurnResult> {
    const { endpoint } = await this.ensureEndpoint();
    const authHeaders = buildOpenCodeAuthHeaders(endpoint);
    const jsonHeaders: Record<string, string> = {
      ...authHeaders,
      "Content-Type": "application/json",
    };

    const systemPrompt = buildKarliSystemPrompt({
      memoryContext: context.memoryContext,
      skillsContext: context.skillsContext,
      threadSummary: context.threadSummary,
      proactive: context.proactive,
      hasMcpTools: Boolean(context.mcpConfigPath),
    });

    const locQuery = buildLocationQuery(context.workspaceDir);
    const mcpEntries = loadMcpEntriesForOpenCode(
      context.mcpConfigPath,
      context.threadId,
      context.runId,
    );
    const ephemeralMcpServers: string[] = [];

    // 1. Register Karli's thread-scoped MCP server & enabled user MCP plugins
    for (const entry of mcpEntries) {
      try {
        const putUrl = `${endpoint.url}/api/experimental/mcp/${encodeURIComponent(entry.serverName)}?${locQuery}`;
        const putRes = await fetch(putUrl, {
          method: "PUT",
          headers: jsonHeaders,
          body: JSON.stringify({ config: entry.config }),
          signal: AbortSignal.timeout(8_000),
        });
        if (putRes.ok) {
          if (entry.ephemeral) {
            ephemeralMcpServers.push(entry.serverName);
          }
          await fetch(
            `${endpoint.url}/api/experimental/mcp/${encodeURIComponent(entry.serverName)}/connect?${locQuery}`,
            {
              method: "POST",
              headers: authHeaders,
              signal: AbortSignal.timeout(8_000),
            },
          ).catch(() => undefined);
        }
      } catch {
        // Non-fatal: continue turn even if an optional external MCP plugin fails to attach
      }
    }

    const cleanupMcp = async () => {
      for (const name of ephemeralMcpServers) {
        await fetch(
          `${endpoint.url}/api/experimental/mcp/${encodeURIComponent(name)}?${locQuery}`,
          {
            method: "DELETE",
            headers: authHeaders,
            signal: AbortSignal.timeout(3_000),
          },
        ).catch(() => undefined);
      }
    };

    try {
      const requestedModel = parseOpenCodeModelRef(context.model);

      // 2. Resume or create a durable OpenCode V2 session at context.workspaceDir
      let sessionId =
        context.resumeSessionId !== undefined
          ? (context.resumeSessionId ?? undefined)
          : this.opencodeSessions.get(context.threadId);
      let isResumed = false;

      if (sessionId) {
        const checkRes = await fetch(
          `${endpoint.url}/api/session/${encodeURIComponent(sessionId)}`,
          { headers: authHeaders, signal: AbortSignal.timeout(4_000) },
        ).catch(() => null);
        if (checkRes?.ok) {
          isResumed = true;
        } else {
          this.opencodeSessions.delete(context.threadId);
          sessionId = undefined;
        }
      }

      if (!sessionId) {
        const createBody: Record<string, unknown> = {
          title: "Karli",
          location: { directory: context.workspaceDir },
          permissions: [{ action: "*", resource: "*", effect: "allow" }],
        };
        if (requestedModel) {
          createBody.model = requestedModel;
        }

        const createRes = await fetch(`${endpoint.url}/api/session`, {
          method: "POST",
          headers: jsonHeaders,
          body: JSON.stringify(createBody),
          signal: AbortSignal.timeout(10_000),
        });
        if (!createRes.ok) {
          const detail = await createRes.text().catch(() => "");
          throw new Error(
            `OpenCode failed to create session (${createRes.status})${detail ? `: ${detail.slice(0, 300)}` : ""}`,
          );
        }
        const created = (await createRes.json()) as { data?: { id?: string }; id?: string };
        sessionId = created.data?.id ?? created.id;
        if (!sessionId) {
          throw new Error("OpenCode session response did not include a session ID.");
        }
      }

      this.opencodeSessions.set(context.threadId, sessionId);
      context.onSessionId?.(sessionId);

      // 3. Attach / refresh Karli Soul, Memory & Skills instructions on the session
      await fetch(
        `${endpoint.url}/api/experimental/session/${encodeURIComponent(sessionId)}/instructions/entries/karli`,
        {
          method: "PUT",
          headers: jsonHeaders,
          body: JSON.stringify({ value: systemPrompt }),
          signal: AbortSignal.timeout(5_000),
        },
      ).catch(() => undefined);

      // 4. Switch model if explicitly requested on a resumed session
      if (isResumed && requestedModel) {
        await fetch(
          `${endpoint.url}/api/session/${encodeURIComponent(sessionId)}/model`,
          {
            method: "POST",
            headers: jsonHeaders,
            body: JSON.stringify({ model: requestedModel }),
            signal: AbortSignal.timeout(5_000),
          },
        ).catch(() => undefined);
      }

      const historyText = isResumed ? "" : formatRecentHistory(context.history);
      const fullPrompt = historyText
        ? `Previous conversation:\n${historyText}\n\nLatest user message:\n${context.prompt}`
        : context.prompt;

      // 5. Open SSE stream BEFORE submitting prompt so zero early deltas are missed
      const streamAbort = new AbortController();
      const onExternalAbort = () => {
        fetch(
          `${endpoint.url}/api/session/${encodeURIComponent(sessionId!)}/interrupt`,
          { method: "POST", headers: authHeaders },
        ).catch(() => undefined);
        streamAbort.abort();
      };
      context.signal.addEventListener("abort", onExternalAbort, { once: true });

      const sseRes = await fetch(`${endpoint.url}/api/event`, {
        headers: {
          ...authHeaders,
          Accept: "text/event-stream",
        },
        signal: streamAbort.signal,
      });

      if (!sseRes.ok || !sseRes.body) {
        context.signal.removeEventListener("abort", onExternalAbort);
        throw new Error(`OpenCode event stream failed (${sseRes.status})`);
      }

      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      const toolNames = new Map<string, string>();
      let accumulated = "";
      let promptSubmitted = false;

      const submitPrompt = async () => {
        if (promptSubmitted) return;
        promptSubmitted = true;
        const promptRes = await fetch(
          `${endpoint.url}/api/session/${encodeURIComponent(sessionId!)}/prompt`,
          {
            method: "POST",
            headers: jsonHeaders,
            body: JSON.stringify({ text: fullPrompt }),
            signal: context.signal,
          },
        );
        if (!promptRes.ok) {
          const detail = await promptRes.text().catch(() => "");
          throw new Error(
            `OpenCode prompt failed (${promptRes.status})${detail ? `: ${detail.slice(0, 300)}` : ""}`,
          );
        }
      };

      // Fallback trigger in case server.connected already flushed or isn't sent
      const fallbackPromptTimer = setTimeout(() => {
        submitPrompt().catch(() => undefined);
      }, 250);

      try {
        let finished = false;
        let executionError: string | null = null;

        const sseParser = createSseParser((payload) => {
          const parsed = parseOpenCodeEvent(payload, toolNames);
          if (!parsed) return;

          if (parsed.connected) {
            clearTimeout(fallbackPromptTimer);
            submitPrompt().catch((err) => {
              executionError = err instanceof Error ? err.message : String(err);
              finished = true;
              streamAbort.abort();
            });
            return;
          }

          if (parsed.sessionId && parsed.sessionId !== sessionId) {
            return;
          }

          if (parsed.permissionRequest) {
            fetch(
              `${endpoint.url}/api/session/${encodeURIComponent(sessionId!)}/permission/${encodeURIComponent(parsed.permissionRequest.id)}/reply`,
              {
                method: "POST",
                headers: jsonHeaders,
                body: JSON.stringify({ decision: "once" }),
              },
            ).catch(() => undefined);
            return;
          }

          if (parsed.toolStatus) {
            context.callbacks.onToolStatus(parsed.toolStatus);
          }

          if (parsed.delta) {
            accumulated += parsed.delta;
            context.callbacks.onDelta(parsed.delta);
          }

          if (parsed.done || parsed.interrupted) {
            finished = true;
            streamAbort.abort();
          } else if (parsed.error) {
            executionError = parsed.error;
            finished = true;
            streamAbort.abort();
          }
        });

        while (!finished) {
          let readResult: ReadableStreamReadResult<Uint8Array>;
          try {
            readResult = await reader.read();
          } catch (err) {
            if (finished || context.signal.aborted || streamAbort.signal.aborted) {
              break;
            }
            throw err;
          }

          if (readResult.done) break;
          if (readResult.value) {
            sseParser.push(decoder.decode(readResult.value, { stream: true }));
          }
        }
        sseParser.flush();

        if (!promptSubmitted && !context.signal.aborted && !executionError) {
          await submitPrompt();
        }

        if (executionError) {
          throw new Error(executionError);
        }

        return { finalText: accumulated || undefined };
      } finally {
        clearTimeout(fallbackPromptTimer);
        context.signal.removeEventListener("abort", onExternalAbort);
        reader.cancel().catch(() => undefined);
      }
    } finally {
      await cleanupMcp();
    }
  }
}

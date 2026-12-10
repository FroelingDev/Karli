import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { createLineSplitter } from "./cli-utils.js";

const execFileAsync = promisify(execFile);

export const ANTIGRAVITY_MIN_VERSION = "1.5.1";
export const ANTIGRAVITY_APP_DATA_DIR = "antigravity-acp";
export const ANTIGRAVITY_INSTALL_SCRIPT_MAC_LINUX =
  "curl -fsSL https://antigravity.google/cli/install.sh | bash";
export const ANTIGRAVITY_MANIFEST_BASE_URL =
  "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests";

const MAX_READ_TEXT_FILE_BYTES = 8 * 1024 * 1024;
const STARTUP_TIMEOUT_MS = 90_000;
const CANCEL_WAIT_MS = 5_000;

/**
 * Environment variables removed before spawning `agy acp` so ambient credentials
 * or Electron runtime flags cannot leak into or override the isolated ACP profile.
 * Matches T3 Code's Antigravity ACP isolation policy.
 */
const STRIPPED_ENV_KEYS = new Set([
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_LOCATION",
  "GOOGLE_CLOUD_QUOTA_PROJECT",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GCLOUD_PROJECT",
  "CLOUDSDK_CORE_PROJECT",
  "AGY_ACP_CCPA_PROJECT",
  "AGY_ACP_ENABLE_OAUTH",
  "GEMINI_HOME",
  "AGY_ACP_FORCE_FILE_STORAGE",
  "AGY_CLI_DISABLE_AUTO_UPDATE",
  "BROWSER",
  "PYTHONUNBUFFERED",
  "ELECTRON_RUN_AS_NODE",
  "CHROME_CRASHPAD_PIPE_NAME",
]);

export interface AntigravityDetectionResult {
  found: boolean;
  compatible: boolean;
  executablePath?: string;
  version?: string;
  reason?: string;
}

export interface AntigravitySessionUpdate {
  delta?: string;
  thoughtDelta?: string;
  toolStatus?: {
    toolName: string;
    label: string;
    state: "running" | "completed" | "failed";
    detail?: string;
  };
  models?: string[];
  replyEnded?: boolean;
}

export type AntigravityMcpServerSpec =
  | {
      name: string;
      command: string;
      args: string[];
      env: Array<{ name: string; value: string }>;
    }
  | {
      type: "http";
      name: string;
      url: string;
      headers: Array<{ name: string; value: string }>;
    };

export interface AntigravityAcpSessionOptions {
  executablePath: string;
  executableArgs?: string[];
  profileDir: string;
  cwd: string;
  authMethod?: "oauth-personal" | "gemini-api-key";
  geminiApiKey?: string;
  mcpServers?: AntigravityMcpServerSpec[];
  systemPromptAppend?: string;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: {
    code?: number;
    message?: string;
    data?: unknown;
  };
  method?: string;
  params?: Record<string, unknown>;
}

interface PendingRpcRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class AntigravityAcpError extends Error {
  readonly code?: number;
  readonly requiresLogin: boolean;
  readonly subscriptionRequired: boolean;

  constructor(
    message: string,
    options: {
      code?: number;
      requiresLogin?: boolean;
      subscriptionRequired?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "AntigravityAcpError";
    this.code = options.code;
    this.requiresLogin = Boolean(options.requiresLogin);
    this.subscriptionRequired = Boolean(options.subscriptionRequired);
  }
}

export function parseAntigravityVersion(raw: string): string | undefined {
  const match = raw.match(/(?:v|agy_acp_server_)?(\d+\.\d+\.\d+)/i);
  return match?.[1];
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function isAntigravityVersionCompatible(version?: string): boolean {
  if (!version) return false;
  return compareSemver(version, ANTIGRAVITY_MIN_VERSION) >= 0;
}

function candidateExecutablePaths(): string[] {
  const candidates: string[] = [];
  const envOverride =
    process.env.KARLI_ANTIGRAVITY_BIN;
  if (envOverride) {
    candidates.push(envOverride);
  }

  const home = homedir();
  const ext = process.platform === "win32" ? ".exe" : "";
  const pathDirs = [
    ...(process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":"),
    join(home, ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ].filter(Boolean);

  const seenDirs = new Set<string>();
  for (const dir of pathDirs) {
    if (seenDirs.has(dir)) continue;
    seenDirs.add(dir);
    for (const name of [`agy${ext}`, `antigravity${ext}`]) {
      const full = join(dir, name);
      if (existsSync(full)) {
        candidates.push(full);
      }
    }
  }

  // Also check T3 Code / Karli managed antigravity-acp runtime pointer if installed
  const platformKey = `${process.platform}-${process.arch}`;
  const managedRoots = [
    join(home, ".karli", "tools", "antigravity-acp", platformKey),
    join(home, ".t3", "tools", "antigravity-acp", platformKey),
  ];

  for (const root of managedRoots) {
    const activeFile = join(root, "active.json");
    if (!existsSync(activeFile)) continue;
    try {
      const active = JSON.parse(readFileSync(activeFile, "utf8")) as {
        releaseId?: string;
      };
      if (!active.releaseId) continue;
      const versionDir = join(root, "versions", active.releaseId);
      const binName = process.platform === "win32" ? "agy.exe" : "antigravity";
      const full = join(versionDir, binName);
      if (existsSync(full)) {
        candidates.push(full);
      }
    } catch {
      // Ignore invalid active.json
    }
  }

  return Array.from(new Set(candidates));
}

export async function detectAntigravityCli(): Promise<AntigravityDetectionResult> {
  const candidates = candidateExecutablePaths();
  let incompatibleCandidate: AntigravityDetectionResult | null = null;

  for (const executablePath of candidates) {
    try {
      const probeEnv = {
        ...process.env,
        AGY_CLI_DISABLE_AUTO_UPDATE: "true",
      };

      const { stdout: verOut, stderr: verErr } = await execFileAsync(
        executablePath,
        ["--version"],
        { timeout: 5_000, env: probeEnv },
      );
      const version = parseAntigravityVersion(`${verOut}\n${verErr}`.trim());

      await execFileAsync(executablePath, ["acp", "--help"], {
        timeout: 5_000,
        env: probeEnv,
      });

      if (isAntigravityVersionCompatible(version)) {
        return {
          found: true,
          compatible: true,
          executablePath,
          version,
        };
      }

      incompatibleCandidate ??= {
        found: true,
        compatible: false,
        executablePath,
        version,
        reason: `Antigravity CLI ${version ?? "unknown"} is older than required ${ANTIGRAVITY_MIN_VERSION}. Run \`agy update\`.`,
      };
    } catch {
      // Try next candidate
    }
  }

  if (incompatibleCandidate) {
    return incompatibleCandidate;
  }

  return {
    found: false,
    compatible: false,
    reason: `Antigravity CLI (\`agy\`) not found. Install with: ${ANTIGRAVITY_INSTALL_SCRIPT_MAC_LINUX}`,
  };
}

/**
 * Prepares an isolated Antigravity ACP profile (`GEMINI_HOME`) and links global
 * `~/.gemini` skills/instructions/MCP configs just like T3 Code does.
 */
export function ensureAntigravityProfile(
  profileDir: string,
  authMethod: "oauth-personal" | "gemini-api-key" = "oauth-personal",
): string {
  mkdirSync(profileDir, { recursive: true });
  const acpDir = join(profileDir, ANTIGRAVITY_APP_DATA_DIR);
  mkdirSync(acpDir, { recursive: true });

  if (process.platform !== "win32") {
    try {
      chmodSync(profileDir, 0o700);
      chmodSync(acpDir, 0o700);
    } catch {
      // Non-fatal on filesystems that don't support chmod
    }
  }

  const settingsPath = join(acpDir, "settings.json");
  if (!existsSync(settingsPath)) {
    writeFileSync(
      settingsPath,
      JSON.stringify({ auth: { type: authMethod } }, null, 2),
      "utf8",
    );
  }

  // Link global ~/.gemini assets into isolated profile without sharing credentials
  const userGeminiDir = join(homedir(), ".gemini");
  if (existsSync(userGeminiDir)) {
    const linkTargets = [
      "AGENTS.md",
      "GEMINI.md",
      "skills",
      join("config", "skills.json"),
      join("config", "mcp_config.json"),
    ];
    for (const rel of linkTargets) {
      const src = join(userGeminiDir, rel);
      const dst = join(profileDir, rel);
      if (!existsSync(src) || existsSync(dst)) continue;
      try {
        mkdirSync(dirname(dst), { recursive: true });
        symlinkSync(src, dst);
      } catch {
        // Ignore symlink failures
      }
    }
  }

  return acpDir;
}

/**
 * Builds the exact isolated environment for spawning `agy acp` matching T3 Code's
 * workarounds (disabling auto-update with `"true"`, forcing file storage + `SSH_CONNECTION`
 * so 1.5 does not collide in the shared OS keyring).
 */
export function buildAntigravityAcpEnv(options: {
  profileDir: string;
  authMethod: "oauth-personal" | "gemini-api-key";
  geminiApiKey?: string;
}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (STRIPPED_ENV_KEYS.has(key.toUpperCase())) continue;
    env[key] = value;
  }

  env.GEMINI_HOME = options.profileDir;
  env.AGY_ACP_FORCE_FILE_STORAGE = "1";
  env.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
  env.PYTHONUNBUFFERED = "1";

  if (options.authMethod === "oauth-personal") {
    // Antigravity CLI 1.5 ignores AGY_ACP_FORCE_FILE_STORAGE unless SSH_CONNECTION is set.
    env.SSH_CONNECTION = process.env.SSH_CONNECTION || "127.0.0.1 0 127.0.0.1 0";
  } else if (options.authMethod === "gemini-api-key" && options.geminiApiKey) {
    env.GEMINI_API_KEY = options.geminiApiKey;
  }

  return env;
}

/**
 * Maps an ACP `session/update` notification from Antigravity into calm Karli status updates
 * and streamed text deltas.
 */
export function parseAntigravitySessionUpdate(
  params: Record<string, unknown>,
): AntigravitySessionUpdate | null {
  const rawUpdate =
    typeof params.update === "object" && params.update !== null
      ? (params.update as Record<string, unknown>)
      : params;

  const updateKind = String(rawUpdate.sessionUpdate ?? rawUpdate.type ?? "");

  if (updateKind === "agent_message_chunk") {
    const content = rawUpdate.content as Record<string, unknown> | undefined;
    const text =
      typeof content?.text === "string"
        ? content.text
        : typeof rawUpdate.text === "string"
          ? rawUpdate.text
          : "";
    return text ? { delta: text } : null;
  }

  if (updateKind === "agent_thought_chunk") {
    const content = rawUpdate.content as Record<string, unknown> | undefined;
    const text =
      typeof content?.text === "string"
        ? content.text
        : typeof rawUpdate.text === "string"
          ? rawUpdate.text
          : "";
    return {
      thoughtDelta: text,
      toolStatus: {
        toolName: "thinking",
        label: "Active thinking…",
        state: "running",
      },
    };
  }

  if (updateKind === "usage_update") {
    return { replyEnded: true };
  }

  if (updateKind === "config_option_update") {
    const models = extractModelsFromConfigOptions(rawUpdate.configOptions);
    return models.length > 0 ? { models } : null;
  }

  if (updateKind === "tool_call" || updateKind === "tool_call_update") {
    const title = String(rawUpdate.title ?? rawUpdate.toolName ?? "tool").trim();
    const kind = String(rawUpdate.kind ?? "").toLowerCase();
    const rawStatus = String(rawUpdate.status ?? "in_progress").toLowerCase();
    const rawOutput = rawUpdate.rawOutput as Record<string, unknown> | undefined;

    let state: "running" | "completed" | "failed" =
      rawStatus === "completed"
        ? "completed"
        : rawStatus === "failed" || rawStatus === "error" || rawStatus === "cancelled"
          ? "failed"
          : "running";

    // T3 Code quirk #2: run_command reports status="completed" even on non-zero exitCode.
    if (rawOutput && typeof rawOutput === "object") {
      const exitCode = rawOutput.exitCode ?? rawOutput.exit_code;
      if (typeof exitCode === "number" && exitCode !== 0) {
        state = "failed";
      }
    }

    const lowerTitle = title.toLowerCase();
    let label = "Working…";
    let toolName = title;

    if (lowerTitle.includes("update_steps") || lowerTitle.includes("plan")) {
      toolName = "plan";
      label = state === "running" ? "Writing plan…" : "Updated plan";
    } else if (lowerTitle.includes("artifact")) {
      toolName = "artifact";
      label = state === "running" ? "Creating artifact…" : "Updated artifact";
    } else if (
      lowerTitle.includes("browse") ||
      lowerTitle.includes("web") ||
      lowerTitle.includes("search_web") ||
      lowerTitle.includes("fetch") ||
      kind === "fetch"
    ) {
      toolName = "browse";
      label = state === "running" ? "Browsing…" : "Finished browsing";
    } else if (
      lowerTitle.includes("run_command") ||
      kind === "execute"
    ) {
      toolName = "run_command";
      label = state === "running" ? "Running command…" : "Command finished";
    } else if (
      lowerTitle.includes("edit_file") ||
      lowerTitle.includes("write_to_file") ||
      kind === "edit"
    ) {
      toolName = "edit_file";
      label = state === "running" ? "Editing files…" : "Edited files";
    } else if (
      lowerTitle.includes("view_file") ||
      lowerTitle.includes("read") ||
      lowerTitle.includes("grep") ||
      lowerTitle.includes("find") ||
      kind === "read" ||
      kind === "search"
    ) {
      toolName = "read_file";
      label = state === "running" ? "Reading workspace…" : "Read workspace";
    } else if (
      lowerTitle.includes("subagent") ||
      lowerTitle.includes("swarm")
    ) {
      toolName = "subagent";
      label = state === "running" ? "Coordinating subagent…" : "Subagent finished";
    } else if (lowerTitle.includes("memory")) {
      toolName = "memory";
      label = state === "running" ? "Checking memory…" : "Checked memory";
    }

    return {
      toolStatus: {
        toolName,
        label,
        state,
      },
    };
  }

  return null;
}

export function extractModelsFromConfigOptions(configOptions: unknown): string[] {
  if (!Array.isArray(configOptions)) return [];
  const models: string[] = [];

  for (const opt of configOptions) {
    if (typeof opt !== "object" || opt === null) continue;
    const entry = opt as Record<string, unknown>;
    if (entry.id !== "model" && entry.category !== "model") continue;

    if (typeof entry.currentValue === "string" && entry.currentValue) {
      models.push(entry.currentValue);
    }

    const options = Array.isArray(entry.options) ? entry.options : [];
    for (const item of options) {
      if (typeof item !== "object" || item === null) continue;
      const o = item as Record<string, unknown>;
      if (typeof o.value === "string" && o.value) {
        models.push(o.value);
      } else if (Array.isArray(o.options)) {
        for (const nested of o.options) {
          if (
            typeof nested === "object" &&
            nested !== null &&
            typeof (nested as Record<string, unknown>).value === "string"
          ) {
            models.push(String((nested as Record<string, unknown>).value));
          }
        }
      }
    }
  }

  return Array.from(new Set(models));
}

function classifyAcpError(err: { code?: number; message?: string }): AntigravityAcpError {
  const code = err.code;
  const message = err.message ?? "Antigravity ACP error";

  if (message.includes("SUBSCRIPTION_REQUIRED")) {
    return new AntigravityAcpError(
      "Google requires an eligible Antigravity subscription for this account.",
      { code, subscriptionRequired: true },
    );
  }

  if (
    code === -32000 ||
    (code === -32603 && message.startsWith("No browser is available here"))
  ) {
    return new AntigravityAcpError(
      "Sign in to Antigravity first by running `agy acp --login` in your terminal (or configure GEMINI_API_KEY).",
      { code, requiresLogin: true },
    );
  }

  return new AntigravityAcpError(message, { code });
}

function readWorkspaceTextFile(
  workspaceDir: string,
  requestedPath: string,
  line?: number,
  limit?: number,
): string {
  const rootReal = realpathSync(resolve(workspaceDir));
  const targetAbs = isAbsolute(requestedPath)
    ? resolve(requestedPath)
    : resolve(rootReal, requestedPath);
  const targetReal = realpathSync(targetAbs);

  const rel = relative(rootReal, targetReal);
  if (rel.startsWith("..") || isAbsolute(rel) || rel.includes(`..${sep}`)) {
    throw new Error("Path escapes workspace directory");
  }

  const info = statSync(targetReal);
  if (info.size > MAX_READ_TEXT_FILE_BYTES) {
    throw new Error("File exceeds 8 MiB read limit");
  }

  const raw = readFileSync(targetReal);
  if (raw.includes(0)) {
    throw new Error("Binary file cannot be read as text");
  }

  const text = raw.toString("utf8");
  if (line === undefined && limit === undefined) {
    return text;
  }

  const lines = text.split("\n");
  const startIdx = Math.max(0, (line ?? 1) - 1);
  const slice = limit !== undefined ? lines.slice(startIdx, startIdx + limit) : lines.slice(startIdx);
  return slice.join("\n");
}

/**
 * Long-lived JSON-RPC 2.0 ACP client for Google's Antigravity CLI (`agy acp`),
 * implementing T3 Code's handshake, profile isolation, permissions, `fs/read_text_file`,
 * model selection, streaming updates, and cancellation.
 */
export class AntigravityAcpClient {
  private readonly options: AntigravityAcpSessionOptions;
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextRequestId = 1;
  private readonly pending = new Map<number, PendingRpcRequest>();
  private sessionId: string | null = null;
  private availableModels: string[] = [];
  private activeModel: string | null = null;
  private supportsSystemPromptAppend = false;
  private stderrBuffer = "";
  private activeUpdateListener: ((update: AntigravitySessionUpdate) => void) | null =
    null;

  constructor(options: AntigravityAcpSessionOptions) {
    this.options = options;
  }

  get currentSessionId(): string | null {
    return this.sessionId;
  }

  get models(): string[] {
    return [...this.availableModels];
  }

  isAlive(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed;
  }

  async ensureSession(): Promise<string> {
    if (this.isAlive() && this.sessionId) {
      return this.sessionId;
    }

    const authMethod = this.options.authMethod ?? "oauth-personal";
    ensureAntigravityProfile(this.options.profileDir, authMethod);

    const args = this.options.executableArgs
      ? [...this.options.executableArgs]
      : [
          "acp",
          "--gemini-dir",
          this.options.profileDir,
          "--app-data-dir",
          ANTIGRAVITY_APP_DATA_DIR,
        ];

    const env = buildAntigravityAcpEnv({
      profileDir: this.options.profileDir,
      authMethod,
      geminiApiKey: this.options.geminiApiKey,
    });

    const child = spawn(this.options.executablePath, args, {
      cwd: this.options.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    this.stderrBuffer = "";

    const splitter = createLineSplitter((line) => {
      this.handleStdoutLine(line);
    });

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => splitter.push(chunk));

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.stderrBuffer += chunk;
      if (this.stderrBuffer.length > 8192) {
        this.stderrBuffer = this.stderrBuffer.slice(-4096);
      }
    });

    child.on("exit", (code, signal) => {
      splitter.flush();
      const err = new AntigravityAcpError(
        `Antigravity ACP exited unexpectedly (${signal ?? `code ${code ?? "unknown"}`})${
          this.stderrBuffer.trim() ? `: ${this.stderrBuffer.trim().slice(-300)}` : ""
        }`,
      );
      for (const [, req] of this.pending) {
        clearTimeout(req.timer);
        req.reject(err);
      }
      this.pending.clear();
      this.child = null;
    });

    // 1. ACP initialize handshake (protocol v2, readTextFile=true, writeTextFile=false, terminal=false)
    const initResult = await this.request(
      "initialize",
      {
        protocolVersion: 2,
        clientInfo: {
          name: "karli",
          title: "Karli",
          version: "0.1.0",
        },
        clientCapabilities: {
          fs: {
            readTextFile: true,
            writeTextFile: false,
          },
          terminal: false,
          session: {
            notices: {},
            compaction: {},
          },
        },
      },
      STARTUP_TIMEOUT_MS,
    );

    const agentCaps = initResult.agentCapabilities as Record<string, unknown> | undefined;
    const agentMeta = agentCaps?._meta as Record<string, unknown> | undefined;
    const agyMeta = agentMeta?.antigravity as Record<string, unknown> | undefined;
    const sysPromptMeta = agyMeta?.systemPrompt as Record<string, unknown> | undefined;
    this.supportsSystemPromptAppend = sysPromptMeta?.append === true;

    // 2. Eager authenticate before opening session (matches T3 Code)
    await this.request("authenticate", { methodId: authMethod }, STARTUP_TIMEOUT_MS);

    // 3. Open new session or resume existing one
    const sessionParams: Record<string, unknown> = {
      cwd: this.options.cwd,
      mcpServers: this.options.mcpServers ?? [],
    };
    if (this.supportsSystemPromptAppend && this.options.systemPromptAppend) {
      sessionParams._meta = {
        antigravity: {
          systemPrompt: {
            append: this.options.systemPromptAppend,
          },
        },
      };
    }

    const openMethod = this.sessionId ? "session/resume" : "session/new";
    if (this.sessionId) {
      sessionParams.sessionId = this.sessionId;
    }

    let sessionResult: Record<string, unknown>;
    try {
      sessionResult = await this.request(openMethod, sessionParams, STARTUP_TIMEOUT_MS);
    } catch (err) {
      if (err instanceof AntigravityAcpError && err.code === -32000) {
        await this.request("authenticate", { methodId: authMethod }, STARTUP_TIMEOUT_MS);
        sessionResult = await this.request("session/new", sessionParams, STARTUP_TIMEOUT_MS);
      } else {
        throw err;
      }
    }

    const resolvedSessionId =
      typeof sessionResult.sessionId === "string"
        ? sessionResult.sessionId
        : this.sessionId;
    if (!resolvedSessionId) {
      throw new AntigravityAcpError("Antigravity ACP did not return a sessionId.");
    }
    this.sessionId = resolvedSessionId;

    // 4. Extract advertised models from configOptions or models.availableModels
    const fromConfig = extractModelsFromConfigOptions(sessionResult.configOptions);
    if (fromConfig.length > 0) {
      this.availableModels = fromConfig;
    } else if (
      typeof sessionResult.models === "object" &&
      sessionResult.models !== null &&
      Array.isArray((sessionResult.models as Record<string, unknown>).availableModels)
    ) {
      this.availableModels = (
        (sessionResult.models as Record<string, unknown>).availableModels as Array<
          Record<string, unknown> | string
        >
      )
        .map((m) => (typeof m === "string" ? m : String(m.modelId ?? m.id ?? "")))
        .filter(Boolean);
    }

    // 5. Keep mode at "default" (agy rejects "yolo" and "auto_edit")
    await this.request(
      "session/set_config_option",
      {
        sessionId: resolvedSessionId,
        configId: "mode",
        value: "default",
      },
      10_000,
    ).catch(() => undefined);

    return resolvedSessionId;
  }

  async setModel(model: string): Promise<void> {
    if (!this.sessionId || !model || this.activeModel === model) return;
    await this.request(
      "session/set_config_option",
      {
        sessionId: this.sessionId,
        configId: "model",
        value: model,
      },
      15_000,
    );
    this.activeModel = model;
  }

  async prompt(input: {
    text: string;
    model?: string;
    signal: AbortSignal;
    onUpdate: (update: AntigravitySessionUpdate) => void;
  }): Promise<{ stopReason?: string }> {
    const sessionId = await this.ensureSession();

    if (input.model) {
      await this.setModel(input.model).catch(() => undefined);
    }

    this.activeUpdateListener = input.onUpdate;

    const onAbort = () => {
      if (this.sessionId) {
        this.notify("session/cancel", { sessionId: this.sessionId });
      }
      setTimeout(() => {
        if (this.isAlive() && input.signal.aborted) {
          this.dispose();
        }
      }, CANCEL_WAIT_MS).unref();
    };
    input.signal.addEventListener("abort", onAbort, { once: true });

    try {
      const response = await this.request(
        "session/prompt",
        {
          sessionId,
          prompt: [{ type: "text", text: input.text }],
        },
        15 * 60 * 1000,
      );

      const stopReason =
        typeof response.stopReason === "string" ? response.stopReason : undefined;

      if (stopReason === "refusal") {
        throw new AntigravityAcpError(
          "Antigravity refused the turn (quota exhausted or policy limit).",
        );
      }

      return { stopReason };
    } finally {
      input.signal.removeEventListener("abort", onAbort);
      this.activeUpdateListener = null;
    }
  }

  dispose(): void {
    if (this.child && !this.child.killed) {
      const proc = this.child;
      proc.kill("SIGTERM");
      setTimeout(() => {
        if (proc.exitCode === null) {
          proc.kill("SIGKILL");
        }
      }, 5_000).unref();
    }
    this.child = null;
  }

  private request(
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    if (!this.child || this.child.exitCode !== null) {
      return Promise.reject(
        new AntigravityAcpError("Antigravity ACP process is not running."),
      );
    }

    const id = this.nextRequestId++;
    return new Promise<Record<string, unknown>>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(
          new AntigravityAcpError(`Antigravity ACP request "${method}" timed out.`),
        );
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolvePromise,
        reject: rejectPromise,
        timer,
      });

      const payload = JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params,
      });
      this.child!.stdin.write(`${payload}\n`);
    });
  }

  private notify(method: string, params: Record<string, unknown>): void {
    if (!this.child || this.child.exitCode !== null) return;
    this.child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`,
    );
  }

  private reply(
    id: number | string,
    payload: { result?: Record<string, unknown>; error?: { code: number; message: string } },
  ): void {
    if (!this.child || this.child.exitCode !== null) return;
    this.child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id, ...payload })}\n`,
    );
  }

  private handleStdoutLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;

    let msg: JsonRpcResponse;
    try {
      msg = JSON.parse(trimmed) as JsonRpcResponse;
    } catch {
      return;
    }

    // Response to one of our outgoing requests
    if (msg.id !== undefined && msg.id !== null && !msg.method) {
      const numericId = Number(msg.id);
      const pending = this.pending.get(numericId);
      if (!pending) return;
      this.pending.delete(numericId);
      clearTimeout(pending.timer);

      if (msg.error) {
        pending.reject(classifyAcpError(msg.error));
      } else {
        pending.resolve(msg.result ?? {});
      }
      return;
    }

    // Incoming notification from Antigravity ACP server
    if (msg.method === "session/update" && msg.params) {
      const parsed = parseAntigravitySessionUpdate(msg.params);
      if (parsed) {
        if (parsed.models && parsed.models.length > 0) {
          this.availableModels = parsed.models;
        }
        this.activeUpdateListener?.(parsed);
      }
      return;
    }

    // Incoming server-to-client RPC request (requires response)
    if (msg.method && msg.id !== undefined && msg.id !== null) {
      this.handleServerRequest(msg.id, msg.method, msg.params ?? {});
    }
  }

  private handleServerRequest(
    id: number | string,
    method: string,
    params: Record<string, unknown>,
  ): void {
    if (method === "session/request_permission") {
      const options = Array.isArray(params.options)
        ? (params.options as Array<Record<string, unknown>>)
        : [];
      // Prefer allow_once so permissions don't silently persist beyond the session (T3 Code policy)
      const preferred =
        options.find((o) => o.kind === "allow_once") ??
        options.find((o) => o.kind === "allow_always") ??
        options[0];
      const optionId =
        preferred && typeof preferred.optionId === "string"
          ? preferred.optionId
          : preferred && typeof preferred.id === "string"
            ? preferred.id
            : undefined;

      if (optionId) {
        this.reply(id, {
          result: {
            outcome: {
              outcome: "selected",
              optionId,
            },
          },
        });
      } else {
        this.reply(id, {
          result: {
            outcome: {
              outcome: "cancelled",
            },
          },
        });
      }
      return;
    }

    if (method === "fs/read_text_file") {
      try {
        const filePath = String(params.path ?? "");
        const line = typeof params.line === "number" ? params.line : undefined;
        const limit = typeof params.limit === "number" ? params.limit : undefined;
        const content = readWorkspaceTextFile(this.options.cwd, filePath, line, limit);
        this.reply(id, { result: { content } });
      } catch (err) {
        this.reply(id, {
          error: {
            code: -32602,
            message: err instanceof Error ? err.message : String(err),
          },
        });
      }
      return;
    }

    this.reply(id, {
      error: {
        code: -32601,
        message: `Method not implemented by Karli ACP client: ${method}`,
      },
    });
  }
}

export function isSymlinkSafe(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

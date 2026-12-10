import { execFile, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DetectedAgent } from "@karli/protocol";
import { buildKarliSystemPrompt, formatRecentHistory } from "../prompt.js";
import type { AgentDriver, AgentTurnContext, AgentTurnResult } from "../types.js";
import {
  buildCleanCliEnv,
  createLineSplitter,
  detectCliBinary,
} from "./cli-utils.js";

const execFileAsync = promisify(execFile);

const FALLBACK_CLAUDE_MODELS = [
  "claude-opus-5-5",
  "claude-fable-5-2",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-fable-5-1",
  "claude-opus-5",
  "claude-sonnet-5",
  "claude-opus-4-8",
  "claude-opus-4-6",
  "claude-sonnet-4-6",
];

/**
 * Reads the user's live organization-entitled model catalog cached by Claude Code CLI
 * at `~/.claude/cache/model-catalog/tok-*-cc.json`, ordering main (latest) models first.
 */
export function readUserClaudeModels(orgId?: string): string[] {
  const catalogDir = join(homedir(), ".claude", "cache", "model-catalog");
  if (!existsSync(catalogDir)) return [...FALLBACK_CLAUDE_MODELS];

  try {
    const files = readdirSync(catalogDir).filter(
      (f) => f.endsWith("-cc.json") || f.endsWith(".json"),
    );

    const parsedCatalogs: Array<{
      fetchedAt: number;
      orgMatch: boolean;
      models: string[];
    }> = [];

    for (const file of files) {
      try {
        const raw = JSON.parse(readFileSync(join(catalogDir, file), "utf8")) as {
          fetchedAt?: number;
          organizationUuid?: string;
          catalog?: {
            config?: {
              models?: Array<{ id?: string; section?: string }>;
            };
          };
        };
        const rawModels = raw.catalog?.config?.models;
        if (!Array.isArray(rawModels) || rawModels.length === 0) continue;

        const mainIds = rawModels
          .filter((m) => m.section === "main" && typeof m.id === "string" && m.id)
          .map((m) => m.id!);
        const otherIds = rawModels
          .filter((m) => m.section !== "main" && typeof m.id === "string" && m.id)
          .map((m) => m.id!);
        const ordered = Array.from(new Set([...mainIds, ...otherIds]));
        if (ordered.length === 0) continue;

        parsedCatalogs.push({
          fetchedAt: Number(raw.fetchedAt ?? 0),
          orgMatch: Boolean(orgId && raw.organizationUuid === orgId),
          models: ordered,
        });
      } catch {
        // Skip unreadable cache file
      }
    }

    if (parsedCatalogs.length === 0) return [...FALLBACK_CLAUDE_MODELS];

    parsedCatalogs.sort((a, b) => {
      if (a.orgMatch !== b.orgMatch) return a.orgMatch ? -1 : 1;
      return b.fetchedAt - a.fetchedAt;
    });

    return parsedCatalogs[0]!.models;
  } catch {
    return [...FALLBACK_CLAUDE_MODELS];
  }
}

export interface ParsedClaudeEvent {
  delta?: string;
  finalText?: string;
  sessionId?: string;
  toolStatus?: {
    toolName: string;
    label: string;
    state: "running" | "completed" | "failed";
  };
}

/**
 * Parses a single NDJSON line emitted by `claude -p --output-format stream-json --verbose --include-partial-messages`.
 */
export function parseClaudeStreamLine(line: string): ParsedClaudeEvent | null {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }

  const type = json.type;
  const sessionId =
    typeof json.session_id === "string" && json.session_id.length > 0
      ? json.session_id
      : undefined;

  if (type === "system" && sessionId) {
    return { sessionId };
  }

  // Incremental content block delta (when --include-partial-messages is active)
  if (type === "stream_event" && typeof json.event === "object" && json.event !== null) {
    const evt = json.event as Record<string, unknown>;
    if (
      evt.type === "content_block_delta" &&
      typeof evt.delta === "object" &&
      evt.delta !== null
    ) {
      const delta = evt.delta as Record<string, unknown>;
      if (delta.type === "text_delta" && typeof delta.text === "string") {
        return { delta: delta.text, sessionId };
      }
      if (delta.type === "thinking_delta") {
        return {
          sessionId,
          toolStatus: {
            toolName: "thinking",
            label: "Active thinking…",
            state: "running",
          },
        };
      }
    }
  }

  // Assistant message with text or tool_use blocks
  if (type === "assistant" && typeof json.message === "object" && json.message !== null) {
    const msg = json.message as Record<string, unknown>;
    const content = Array.isArray(msg.content) ? msg.content : [];
    for (const block of content) {
      if (typeof block !== "object" || block === null) continue;
      const b = block as Record<string, unknown>;
      if (b.type === "tool_use" && typeof b.name === "string") {
        return {
          sessionId,
          toolStatus: {
            toolName: b.name,
            label: `Running ${b.name}…`,
            state: "running",
          },
        };
      }
      if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
        return { delta: b.text, sessionId };
      }
    }
  }

  // Final turn result
  if (type === "result" && typeof json.result === "string") {
    return { finalText: json.result, sessionId };
  }

  return null;
}

/**
 * Claude Code BYO-subscription driver modeled on T3 Code:
 * - Verifies live subscription login via `claude auth status`
 * - Strips ambient `ANTHROPIC_API_KEY` so the user's Claude Pro/Max/Team subscription is used
 * - Streams partial deltas (`--include-partial-messages`), resumes per-thread sessions (`--resume`),
 *   and connects Karli's MCP tool server with full app control.
 */
export class ClaudeCodeDriver implements AgentDriver {
  readonly id = "claude-code" as const;
  readonly label = "Claude Code";
  private readonly claudeSessions = new Map<string, string>();
  private loggedInViaSubscription = false;

  async detect(): Promise<DetectedAgent> {
    const bin = await detectCliBinary("claude");
    if (!bin.found || !bin.path) {
      return {
        driver: this.id,
        label: this.label,
        authenticated: false,
        models: [],
      };
    }

    let authenticated = false;
    let orgId: string | undefined;
    try {
      const { stdout } = await execFileAsync(bin.path, ["auth", "status"], {
        timeout: 4_000,
        env: buildCleanCliEnv({ stripKeys: ["ANTHROPIC_API_KEY"] }),
      });
      const parsed = JSON.parse(stdout) as {
        loggedIn?: boolean;
        authMethod?: string;
        orgId?: string;
      };
      authenticated = Boolean(parsed.loggedIn);
      orgId = typeof parsed.orgId === "string" ? parsed.orgId : undefined;
      this.loggedInViaSubscription =
        authenticated && parsed.authMethod === "claude.ai";
    } catch {
      // Fallback: if ANTHROPIC_API_KEY is explicitly configured, allow it
      authenticated = Boolean(process.env.ANTHROPIC_API_KEY);
    }

    return {
      driver: this.id,
      label: this.label,
      authenticated,
      version: bin.version,
      models: authenticated ? readUserClaudeModels(orgId) : [],
    };
  }

  async runTurn(context: AgentTurnContext): Promise<AgentTurnResult> {
    const bin = await detectCliBinary("claude");
    const executable = bin.path ?? "claude";

    const systemPrompt = buildKarliSystemPrompt({
      memoryContext: context.memoryContext,
      skillsContext: context.skillsContext,
      threadSummary: context.threadSummary,
      proactive: context.proactive,
      hasMcpTools: Boolean(context.mcpConfigPath),
    });

    const existingSessionId =
      context.resumeSessionId !== undefined
        ? (context.resumeSessionId ?? undefined)
        : this.claudeSessions.get(context.threadId);
    const historyText = existingSessionId ? "" : formatRecentHistory(context.history);
    const fullPrompt = historyText
      ? `Previous conversation:\n${historyText}\n\nLatest user message:\n${context.prompt}`
      : context.prompt;

    const args = [
      "-p",
      fullPrompt,
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--permission-mode",
      "bypassPermissions",
      "--allow-dangerously-skip-permissions",
      "--append-system-prompt",
      systemPrompt,
    ];

    if (existingSessionId) {
      args.push("--resume", existingSessionId);
    }

    if (context.model) {
      args.push("--model", context.model);
    }

    if (context.mcpConfigPath) {
      args.push("--mcp-config", context.mcpConfigPath);
    }

    // Prefer user's Claude.ai BYO subscription over ambient ANTHROPIC_API_KEY
    const stripKeys = this.loggedInViaSubscription ? ["ANTHROPIC_API_KEY"] : [];

    return new Promise<AgentTurnResult>((resolve, reject) => {
      const child = spawn(executable, args, {
        cwd: context.workspaceDir,
        stdio: ["ignore", "pipe", "pipe"],
        env: buildCleanCliEnv({
          stripKeys,
          extra: {
            KARLI_THREAD_ID: context.threadId,
            KARLI_RUN_ID: context.runId,
          },
        }),
      });

      let accumulated = "";
      let finalText: string | undefined;
      let stderr = "";

      const onAbort = () => {
        child.kill("SIGTERM");
      };
      context.signal.addEventListener("abort", onAbort, { once: true });

      const splitter = createLineSplitter((line) => {
        const parsed = parseClaudeStreamLine(line);
        if (!parsed) return;
        if (parsed.sessionId) {
          this.claudeSessions.set(context.threadId, parsed.sessionId);
          context.onSessionId?.(parsed.sessionId);
        }
        if (parsed.toolStatus) {
          context.callbacks.onToolStatus(parsed.toolStatus);
        }
        if (parsed.delta) {
          accumulated += parsed.delta;
          context.callbacks.onDelta(parsed.delta);
        }
        if (parsed.finalText) {
          finalText = parsed.finalText;
        }
      });

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => splitter.push(chunk));

      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });

      child.on("error", (err) => {
        context.signal.removeEventListener("abort", onAbort);
        reject(new Error(`Failed to start Claude Code CLI: ${err.message}`));
      });

      child.on("close", (code) => {
        splitter.flush();
        context.signal.removeEventListener("abort", onAbort);

        if (context.signal.aborted) {
          resolve({ finalText: accumulated || undefined });
          return;
        }
        if (code !== 0) {
          // If resume failed (e.g. stale session), clear stored sessionId for next attempt
          if (existingSessionId) {
            this.claudeSessions.delete(context.threadId);
          }
          reject(
            new Error(
              `Claude Code exited with code ${code}${stderr ? `: ${stderr.trim()}` : ""}`,
            ),
          );
          return;
        }
        resolve({ finalText: finalText ?? (accumulated || undefined) });
      });
    });
  }
}

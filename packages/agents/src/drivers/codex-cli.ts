import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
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

const FALLBACK_CODEX_MODELS = ["gpt-6-luna", "gpt-5.6-luna", "gpt-5-codex", "o4-mini"];

/**
 * Reads the user's live visible Codex models from `~/.codex/models_cache.json`.
 */
export function readUserCodexModels(): string[] {
  const cachePath = join(homedir(), ".codex", "models_cache.json");
  if (!existsSync(cachePath)) return [...FALLBACK_CODEX_MODELS];
  try {
    const raw = JSON.parse(readFileSync(cachePath, "utf8")) as {
      models?: Array<{ slug?: string; visibility?: string; priority?: number }>;
    };
    const visible = (raw.models ?? [])
      .filter((m) => m.slug && m.visibility !== "hide")
      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
      .map((m) => m.slug!);
    return visible.length > 0 ? Array.from(new Set(visible)) : [...FALLBACK_CODEX_MODELS];
  } catch {
    return [...FALLBACK_CODEX_MODELS];
  }
}

/**
 * Parses a JSON line emitted by `codex exec --json`.
 */
export function parseCodexStreamLine(line: string): {
  delta?: string;
  finalText?: string;
  codexThreadId?: string;
  toolStatus?: {
    toolName: string;
    label: string;
    state: "running" | "completed" | "failed";
  };
} | null {
  try {
    const json = JSON.parse(line) as Record<string, unknown>;
    if (json.type === "thread.started" && typeof json.thread_id === "string") {
      return { codexThreadId: json.thread_id };
    }
    if (json.type === "item.completed" && typeof json.item === "object" && json.item !== null) {
      const item = json.item as Record<string, unknown>;
      if (item.type === "agent_message" && typeof item.text === "string") {
        return { finalText: item.text, delta: item.text };
      }
      if (item.type === "command_execution" && typeof item.command === "string") {
        return {
          toolStatus: {
            toolName: "shell",
            label: `Ran ${item.command}`,
            state: item.exit_code === 0 ? "completed" : "failed",
          },
        };
      }
      if (item.type === "mcp_tool_call" && typeof item.tool === "string") {
        return {
          toolStatus: {
            toolName: item.tool,
            label: `Completed ${item.tool}`,
            state: item.status === "failed" ? "failed" : "completed",
          },
        };
      }
    }
    if (json.type === "item.started" && typeof json.item === "object" && json.item !== null) {
      const item = json.item as Record<string, unknown>;
      if (item.type === "command_execution" && typeof item.command === "string") {
        return {
          toolStatus: {
            toolName: "shell",
            label: `Running ${item.command}…`,
            state: "running",
          },
        };
      }
      if (item.type === "mcp_tool_call" && typeof item.tool === "string") {
        return {
          toolStatus: {
            toolName: item.tool,
            label: `Running ${item.tool}…`,
            state: "running",
          },
        };
      }
      if (item.type === "reasoning") {
        return {
          toolStatus: {
            toolName: "thinking",
            label: "Active thinking…",
            state: "running",
          },
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function toTomlString(value: string): string {
  return JSON.stringify(value);
}

function buildCodexMcpConfigArgs(
  mcpConfigPath: string | undefined,
  threadId: string,
  runId: string,
): string[] {
  if (!mcpConfigPath) return [];
  try {
    const raw = JSON.parse(readFileSync(mcpConfigPath, "utf8")) as {
      mcpServers?: Record<
        string,
        {
          type?: string;
          url?: string;
          headers?: Record<string, string>;
          command?: string;
          args?: string[];
          env?: Record<string, string>;
        }
      >;
    };
    const out: string[] = [];
    for (const [rawName, cfg] of Object.entries(raw.mcpServers ?? {})) {
      const serverKey = rawName === "karli" ? "karli" : rawName.replace(/[^a-zA-Z0-9_-]/g, "_");
      if (cfg.url) {
        out.push("-c", `mcp_servers.${serverKey}.url=${toTomlString(cfg.url)}`);
        if (cfg.headers && Object.keys(cfg.headers).length > 0) {
          const hdrToml = `{ ${Object.entries(cfg.headers)
            .map(([k, v]) => `${toTomlString(k)} = ${toTomlString(String(v))}`)
            .join(", ")} }`;
          out.push("-c", `mcp_servers.${serverKey}.http_headers=${hdrToml}`);
        }
        continue;
      }
      if (!cfg.command) continue;

      const envEntries: Record<string, string> =
        rawName === "karli"
          ? {
              ELECTRON_RUN_AS_NODE: "1",
              ...(cfg.env ?? {}),
              KARLI_THREAD_ID: threadId,
              KARLI_RUN_ID: runId,
            }
          : { ...(cfg.env ?? {}) };

      const argsToml = `[${(cfg.args ?? []).map((a) => toTomlString(a)).join(", ")}]`;
      out.push(
        "-c",
        `mcp_servers.${serverKey}.command=${toTomlString(cfg.command)}`,
        "-c",
        `mcp_servers.${serverKey}.args=${argsToml}`,
      );
      if (Object.keys(envEntries).length > 0) {
        const envToml = `{ ${Object.entries(envEntries)
          .map(([k, v]) => `${k} = ${toTomlString(String(v))}`)
          .join(", ")} }`;
        out.push("-c", `mcp_servers.${serverKey}.env=${envToml}`);
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Codex CLI BYO-subscription driver modeled on T3 Code:
 * - Verifies live ChatGPT subscription sign-in via `codex login status`
 * - Strips ambient `OPENAI_API_KEY` when signed in with ChatGPT so the subscription is used
 * - Registers Karli's MCP tool server via `-c mcp_servers.karli.*`
 * - Uses `--skip-git-repo-check --trust --sandbox workspace-write --approve-for-me` and resumes per-thread sessions
 */
export class CodexCliDriver implements AgentDriver {
  readonly id = "codex-cli" as const;
  readonly label = "Codex CLI";
  private readonly codexThreads = new Map<string, string>();
  private loggedInViaChatGpt = false;

  async detect(): Promise<DetectedAgent> {
    const bin = await detectCliBinary("codex");
    if (!bin.found || !bin.path) {
      return {
        driver: this.id,
        label: this.label,
        authenticated: false,
        models: [],
      };
    }

    let authenticated = false;
    try {
      const { stdout, stderr } = await execFileAsync(bin.path, ["login", "status"], {
        timeout: 4_000,
        env: buildCleanCliEnv({ stripKeys: ["OPENAI_API_KEY"] }),
      });
      const combined = `${stdout}\n${stderr}`;
      authenticated = /logged in/i.test(combined);
      this.loggedInViaChatGpt = authenticated && /chatgpt/i.test(combined);
    } catch {
      authenticated = Boolean(process.env.OPENAI_API_KEY);
    }

    return {
      driver: this.id,
      label: this.label,
      authenticated,
      version: bin.version,
      models: authenticated ? readUserCodexModels() : [],
    };
  }

  async runTurn(context: AgentTurnContext): Promise<AgentTurnResult> {
    const bin = await detectCliBinary("codex");
    const executable = bin.path ?? "codex";

    const systemPrompt = buildKarliSystemPrompt({
      memoryContext: context.memoryContext,
      skillsContext: context.skillsContext,
      threadSummary: context.threadSummary,
      proactive: context.proactive,
      hasMcpTools: Boolean(context.mcpConfigPath),
    });

    const existingCodexThreadId =
      context.resumeSessionId !== undefined
        ? (context.resumeSessionId ?? undefined)
        : this.codexThreads.get(context.threadId);
    const historyText = existingCodexThreadId ? "" : formatRecentHistory(context.history);
    const fullPrompt = existingCodexThreadId
      ? context.prompt
      : [
          systemPrompt,
          historyText ? `Previous conversation:\n${historyText}` : "",
          `User: ${context.prompt}`,
        ]
          .filter(Boolean)
          .join("\n\n");

    const mcpArgs = buildCodexMcpConfigArgs(
      context.mcpConfigPath,
      context.threadId,
      context.runId,
    );

    const args: string[] = ["exec"];
    if (existingCodexThreadId) {
      args.push("resume", existingCodexThreadId);
    }
    args.push(
      "--json",
      "--skip-git-repo-check",
      "--trust",
      "--sandbox",
      "workspace-write",
      "--approve-for-me",
      ...mcpArgs,
    );
    if (context.model) {
      args.push("-m", context.model);
    }
    args.push(fullPrompt);

    const stripKeys = this.loggedInViaChatGpt ? ["OPENAI_API_KEY"] : [];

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

      const onAbort = () => child.kill("SIGTERM");
      context.signal.addEventListener("abort", onAbort, { once: true });

      const splitter = createLineSplitter((line) => {
        const parsed = parseCodexStreamLine(line);
        if (!parsed) return;
        if (parsed.codexThreadId) {
          this.codexThreads.set(context.threadId, parsed.codexThreadId);
          context.onSessionId?.(parsed.codexThreadId);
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
        reject(new Error(`Failed to start Codex CLI: ${err.message}`));
      });

      child.on("close", (code) => {
        splitter.flush();
        context.signal.removeEventListener("abort", onAbort);

        if (context.signal.aborted) {
          resolve({ finalText: accumulated || undefined });
          return;
        }
        if (code !== 0) {
          if (existingCodexThreadId) {
            this.codexThreads.delete(context.threadId);
          }
          reject(
            new Error(
              `Codex CLI exited with code ${code}${stderr ? `: ${stderr.trim()}` : ""}`,
            ),
          );
          return;
        }
        resolve({ finalText: finalText ?? (accumulated.trim() || undefined) });
      });
    });
  }
}

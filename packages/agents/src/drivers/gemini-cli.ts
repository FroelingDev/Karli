import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DetectedAgent } from "@karli/protocol";
import { buildKarliSystemPrompt, formatRecentHistory } from "../prompt.js";
import type { AgentDriver, AgentTurnContext, AgentTurnResult } from "../types.js";
import {
  ANTIGRAVITY_INSTALL_SCRIPT_MAC_LINUX,
  AntigravityAcpClient,
  detectAntigravityCli,
  type AntigravityMcpServerSpec,
} from "./antigravity-acp.js";

/**
 * Legacy parser preserved for compatibility with older Gemini CLI NDJSON output.
 */
export function parseGeminiStreamLine(
  line: string,
): { delta?: string; finalText?: string } | null {
  try {
    const json = JSON.parse(line) as Record<string, unknown>;
    if (
      json.type === "message" &&
      json.role === "assistant" &&
      typeof json.content === "string"
    ) {
      return { delta: json.content };
    }
    if (json.type === "result" && typeof json.response === "string") {
      return { finalText: json.response };
    }
    if (typeof json.text === "string") {
      return { delta: json.text };
    }
    return null;
  } catch {
    return { delta: `${line}\n` };
  }
}

function loadMcpServerSpecs(
  mcpConfigPath: string | undefined,
  threadId: string,
  runId: string,
): AntigravityMcpServerSpec[] {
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
    const specs: AntigravityMcpServerSpec[] = [];
    for (const [name, cfg] of Object.entries(raw.mcpServers ?? {})) {
      if (cfg.url) {
        specs.push({
          type: "http",
          name,
          url: cfg.url,
          headers: Object.entries(cfg.headers ?? {}).map(([k, v]) => ({
            name: k,
            value: String(v),
          })),
        });
        continue;
      }
      if (!cfg.command) continue;
      const mergedEnv: Record<string, string> =
        name === "karli"
          ? {
              ELECTRON_RUN_AS_NODE: "1",
              ...(cfg.env ?? {}),
              KARLI_THREAD_ID: threadId,
              KARLI_RUN_ID: runId,
            }
          : { ...(cfg.env ?? {}) };
      specs.push({
        name,
        command: cfg.command,
        args: Array.isArray(cfg.args) ? cfg.args : [],
        env: Object.entries(mergedEnv).map(([k, v]) => ({
          name: k,
          value: String(v),
        })),
      });
    }
    return specs;
  } catch {
    return [];
  }
}

/**
 * Antigravity CLI (`agy`) driver powered by the Agent Client Protocol (ACP)
 * over JSON-RPC 2.0 stdio — matching T3 Code's architecture:
 * - Long-lived `agy acp --gemini-dir <profile> --app-data-dir antigravity-acp` per thread
 * - Isolated profile with `~/.gemini` symlinks and `SSH_CONNECTION` keyring separation
 * - Eager `initialize` + `authenticate` + `session/new` / `session/resume`
 * - Native `session/set_config_option` model selection, `session/request_permission`, and `fs/read_text_file`
 */
export class GeminiCliDriver implements AgentDriver {
  readonly id = "gemini-cli" as const;
  readonly label = "Antigravity CLI (ACP)";
  private readonly sessions = new Map<string, AntigravityAcpClient>();
  private readonly profileRoot: string;

  constructor(options: { profileRoot?: string } = {}) {
    this.profileRoot =
      options.profileRoot ?? join(homedir(), ".karli", "antigravity-profile");
  }

  async detect(): Promise<DetectedAgent> {
    const detected = await detectAntigravityCli();
    return {
      driver: this.id,
      label: this.label,
      authenticated: detected.found && detected.compatible,
      version: detected.version,
      models:
        detected.found && detected.compatible
          ? ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-3-pro"]
          : [],
    };
  }

  async runTurn(context: AgentTurnContext): Promise<AgentTurnResult> {
    const detected = await detectAntigravityCli();
    if (!detected.found || !detected.executablePath) {
      throw new Error(
        `Antigravity CLI (\`agy\`) is not installed. Install it with: ${ANTIGRAVITY_INSTALL_SCRIPT_MAC_LINUX}`,
      );
    }
    if (!detected.compatible) {
      throw new Error(
        detected.reason ??
          "Antigravity CLI version is too old for ACP. Run `agy update`.",
      );
    }

    const systemPrompt = buildKarliSystemPrompt({
      memoryContext: context.memoryContext,
      skillsContext: context.skillsContext,
      threadSummary: context.threadSummary,
      proactive: context.proactive,
      hasMcpTools: Boolean(context.mcpConfigPath),
    });

    const authMethod = process.env.GEMINI_API_KEY
      ? ("gemini-api-key" as const)
      : ("oauth-personal" as const);

    let client = this.sessions.get(context.threadId);
    const isFreshSession = !client || !client.isAlive();

    if (isFreshSession) {
      client?.dispose();
      client = new AntigravityAcpClient({
        executablePath: detected.executablePath,
        profileDir: this.profileRoot,
        cwd: context.workspaceDir,
        authMethod,
        geminiApiKey: process.env.GEMINI_API_KEY,
        mcpServers: loadMcpServerSpecs(
          context.mcpConfigPath,
          context.threadId,
          context.runId,
        ),
        systemPromptAppend: systemPrompt,
      });
      this.sessions.set(context.threadId, client);
    }

    const historyText = isFreshSession ? formatRecentHistory(context.history) : "";
    const promptText = historyText
      ? `Previous conversation:\n${historyText}\n\nLatest user message:\n${context.prompt}`
      : context.prompt;

    let accumulated = "";

    await client!.prompt({
      text: promptText,
      model: context.model,
      signal: context.signal,
      onUpdate: (update) => {
        if (update.toolStatus) {
          context.callbacks.onToolStatus(update.toolStatus);
        }
        if (update.delta) {
          accumulated += update.delta;
          context.callbacks.onDelta(update.delta);
        }
      },
    });

    return {
      finalText: accumulated.trim() || undefined,
    };
  }

  disposeAll(): void {
    for (const client of this.sessions.values()) {
      client.dispose();
    }
    this.sessions.clear();
  }
}

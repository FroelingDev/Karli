import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentDriverRegistry,
  AntigravityAcpClient,
  KARLI_MCP_TOOLS,
  DirectApiDriver,
  OpenCodeDriver,
  buildKarliSystemPrompt,
  createSseParser,
  isAntigravityVersionCompatible,
  parseAntigravitySessionUpdate,
  parseAntigravityVersion,
  parseClaudeStreamLine,
  parseCodexStreamLine,
  parseGeminiStreamLine,
  parseOpenCodeEvent,
  parseOpenCodeModelRef,
} from "../index.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("@karli/agents", () => {
  it("builds a calm Karli system prompt with memory and MCP instructions", () => {
    const prompt = buildKarliSystemPrompt({
      memoryContext: "User prefers TypeScript and concise answers.",
      hasMcpTools: true,
      proactive: true,
    });

    expect(prompt).toContain("You are Karli");
    expect(prompt).toContain("karli_send_message");
    expect(prompt).toContain("Conversational Pacing");
    expect(prompt).toContain("karli_no_reply");
    expect(prompt).toContain("User prefers TypeScript");
  });

  it("parses Claude Code stream-json lines", () => {
    const delta = parseClaudeStreamLine(
      JSON.stringify({
        type: "stream_event",
        event: {
          type: "content_block_delta",
          delta: { type: "text_delta", text: "Hello " },
        },
      }),
    );
    expect(delta?.delta).toBe("Hello ");

    const tool = parseClaudeStreamLine(
      JSON.stringify({
        type: "assistant",
        message: {
          content: [{ type: "tool_use", name: "karli_memory_search" }],
        },
      }),
    );
    expect(tool?.toolStatus?.toolName).toBe("karli_memory_search");

    const final = parseClaudeStreamLine(
      JSON.stringify({ type: "result", result: "All set." }),
    );
    expect(final?.finalText).toBe("All set.");
  });

  it("parses Antigravity ACP session updates and version compatibility", () => {
    expect(parseAntigravityVersion("agy_acp_server_1.5.22")).toBe("1.5.22");
    expect(isAntigravityVersionCompatible("1.5.22")).toBe(true);
    expect(isAntigravityVersionCompatible("1.4.9")).toBe(false);

    const thought = parseAntigravitySessionUpdate({
      update: { sessionUpdate: "agent_thought_chunk", content: { text: "Planning…" } },
    });
    expect(thought?.toolStatus?.label).toBe("Active thinking…");

    const plan = parseAntigravitySessionUpdate({
      update: { sessionUpdate: "tool_call", title: "Run update_steps", status: "in_progress" },
    });
    expect(plan?.toolStatus?.label).toBe("Writing plan…");

    const browse = parseAntigravitySessionUpdate({
      update: { sessionUpdate: "tool_call", title: "search_web", kind: "fetch", status: "in_progress" },
    });
    expect(browse?.toolStatus?.label).toBe("Browsing…");

    const failedCmd = parseAntigravitySessionUpdate({
      update: {
        sessionUpdate: "tool_call_update",
        title: "run_command",
        kind: "execute",
        status: "completed",
        rawOutput: { exitCode: 1 },
      },
    });
    expect(failedCmd?.toolStatus?.state).toBe("failed");
  });

  it("completes a full Antigravity ACP JSON-RPC handshake, permission, fs/read_text_file, and prompt turn", async () => {
    const dir = mkdtempSync(join(tmpdir(), "karli-agy-acp-test-"));
    tempDirs.push(dir);

    const workspaceDir = join(dir, "workspace");
    const profileDir = join(dir, "profile");
    const mockServerPath = join(dir, "mock-agy-acp.mjs");

    writeFileSync(join(dir, "note.txt"), "Hello from workspace\nLine 2\n", "utf8");
    // Put note.txt inside workspaceDir
    const wsNotePath = join(workspaceDir, "note.txt");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(workspaceDir, { recursive: true });
    writeFileSync(wsNotePath, "Hello from workspace\nLine 2\n", "utf8");

    const mockServer = `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");

let nextServerId = 100;
let pendingPromptId = null;
let readFileReqId = null;
let permReqId = null;

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);

  if (msg.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: 2,
        agentInfo: { name: "Antigravity ACP Server", version: "1.5.22" },
        agentCapabilities: { _meta: { antigravity: { systemPrompt: { append: true } } } },
      },
    });
    return;
  }

  if (msg.method === "authenticate") {
    send({ jsonrpc: "2.0", id: msg.id, result: {} });
    return;
  }

  if (msg.method === "session/new") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        sessionId: "sess-test-1",
        configOptions: [
          {
            id: "model",
            category: "model",
            currentValue: "gemini-2.5-pro",
            options: [{ value: "gemini-2.5-pro", name: "Gemini 2.5 Pro" }, { value: "gemini-3-pro", name: "Gemini 3 Pro" }],
          },
        ],
      },
    });
    return;
  }

  if (msg.method === "session/set_config_option") {
    send({ jsonrpc: "2.0", id: msg.id, result: {} });
    return;
  }

  if (msg.method === "session/prompt") {
    pendingPromptId = msg.id;
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: { update: { sessionUpdate: "agent_thought_chunk", content: { text: "Thinking" } } },
    });
    permReqId = nextServerId++;
    send({
      jsonrpc: "2.0",
      id: permReqId,
      method: "session/request_permission",
      params: {
        options: [
          { optionId: "allow-once-id", kind: "allow_once" },
          { optionId: "reject-id", kind: "reject_once" },
        ],
      },
    });
    return;
  }

  if (msg.id === permReqId) {
    readFileReqId = nextServerId++;
    send({
      jsonrpc: "2.0",
      id: readFileReqId,
      method: "fs/read_text_file",
      params: { path: "note.txt", line: 1, limit: 1 },
    });
    return;
  }

  if (msg.id === readFileReqId && pendingPromptId !== null) {
    const content = msg.result?.content ?? "";
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { text: "Read: " + content },
        },
      },
    });
    send({
      jsonrpc: "2.0",
      id: pendingPromptId,
      result: { stopReason: "end_turn" },
    });
    pendingPromptId = null;
  }
});
`;
    writeFileSync(mockServerPath, mockServer, "utf8");

    const client = new AntigravityAcpClient({
      executablePath: process.execPath,
      executableArgs: [mockServerPath],
      profileDir,
      cwd: workspaceDir,
      authMethod: "oauth-personal",
    });

    const deltas: string[] = [];
    const statuses: string[] = [];
    const ac = new AbortController();

    try {
      const res = await client.prompt({
        text: "Check note.txt",
        model: "gemini-3-pro",
        signal: ac.signal,
        onUpdate: (update) => {
          if (update.delta) deltas.push(update.delta);
          if (update.toolStatus) statuses.push(update.toolStatus.label);
        },
      });

      expect(res.stopReason).toBe("end_turn");
      expect(client.models).toEqual(["gemini-2.5-pro", "gemini-3-pro"]);
      expect(statuses).toContain("Active thinking…");
      expect(deltas.join("")).toBe("Read: Hello from workspace");
    } finally {
      client.dispose();
    }
  });

  it("parses legacy Gemini CLI and Codex CLI stream lines", () => {
    const gem = parseGeminiStreamLine(
      JSON.stringify({ type: "message", role: "assistant", content: "Hi from Gemini" }),
    );
    expect(gem?.delta).toBe("Hi from Gemini");

    const codexMsg = parseCodexStreamLine(
      JSON.stringify({
        type: "item.completed",
        item: { type: "agent_message", text: "Fixed the test." },
      }),
    );
    expect(codexMsg?.finalText).toBe("Fixed the test.");

    const codexCmd = parseCodexStreamLine(
      JSON.stringify({
        type: "item.completed",
        item: { type: "command_execution", command: "pnpm test", exit_code: 0 },
      }),
    );
    expect(codexCmd?.toolStatus?.state).toBe("completed");
  });

  it("exposes all core and app-control Karli MCP tools and default drivers", () => {
    expect(KARLI_MCP_TOOLS.map((t) => t.name)).toEqual([
      "karli_send_message",
      "karli_no_reply",
      "karli_memory_read",
      "karli_memory_write",
      "karli_memory_search",
      "karli_space_list",
      "karli_space_create",
      "karli_space_get",
      "karli_artifact_create",
      "karli_artifact_update",
      "karli_artifact_get",
      "karli_data_read",
      "karli_data_update",
      "karli_design_read",
      "karli_design_update",
      "karli_app_read",
      "karli_app_update",
      "karli_sheet_read",
      "karli_sheet_update",
      "karli_artifact_list",
      "karli_exec",
      "karli_read_file",
      "karli_write_file",
      "karli_list_files",
      "karli_schedule_create",
      "karli_schedule_list",
      "karli_schedule_toggle",
      "karli_schedule_run_now",
      "karli_schedule_delete",
      "karli_thread_create",
      "karli_thread_list",
      "karli_thread_rename",
      "karli_thread_switch",
      "karli_thread_switch_driver",
      "karli_settings_get",
      "karli_settings_update_models",
      "karli_ui_navigate",
      "karli_computer_status",
      "karli_computer_desktop",
      "karli_computer_browser",
      "karli_computer_request_sign_in",
      "karli_secret_list",
      "karli_secret_request",
      "karli_request_approval",
      "karli_plugin_list",
      "karli_skill_list",
      "karli_skill_read",
      "karli_skill_save",
      "karli_mac_notes",
      "karli_mac_reminders",
      "karli_mac_calendar",
      "karli_mac_mail",
      "karli_mac_messages",
    ]);

    const registry = new AgentDriverRegistry();
    expect(registry.list().map((d) => d.id)).toEqual([
      "claude-code",
      "gemini-cli",
      "codex-cli",
      "opencode",
      "direct-api",
    ]);
    expect(registry.get("gemini-cli")?.label).toBe("Antigravity CLI (ACP)");
    expect(registry.get("opencode")?.label).toBe("OpenCode");
  });

  it("routes Direct API turns to a keyless local endpoint (ThinkPad Ollama)", async () => {
    const keys = ["KARLI_API_KEY", "OPENAI_API_KEY", "KARLI_API_MODEL", "KARLI_API_URL"] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    delete process.env.KARLI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.KARLI_API_MODEL;
    process.env.KARLI_API_URL = "http://thinkpad.tailnet:11434/v1/chat/completions";

    let seenUrl = "";
    let seenBody: { model?: string } = {};
    let seenAuth: unknown;
    vi.stubGlobal(
      "fetch",
      async (url: string | URL, init?: { body?: string; headers?: Record<string, string> }) => {
        seenUrl = String(url);
        seenBody = JSON.parse(init?.body ?? "{}") as { model?: string };
        seenAuth = init?.headers?.Authorization;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "local ok" } }] }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    );

    try {
      const driver = new DirectApiDriver();
      const result = await driver.runTurn({
        threadId: "thread-local",
        runId: "run-local",
        prompt: "Say hi",
        model: "qwen3-coder:30b",
        history: [],
        memoryContext: "",
        workspaceDir: "/tmp",
        signal: new AbortController().signal,
        callbacks: { onDelta: () => {}, onMessage: () => {}, onToolStatus: () => {} },
      });
      expect(result.finalText).toBe("local ok");
      expect(seenUrl).toBe("http://thinkpad.tailnet:11434/v1/chat/completions");
      expect(seenBody.model).toBe("qwen3-coder:30b");
      expect(seenAuth).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it("parses OpenCode model refs and SSE events accurately", () => {
    expect(parseOpenCodeModelRef("openrouter/google/gemini-4-neon#high")).toEqual({
      providerID: "openrouter",
      id: "google/gemini-4-neon",
      variant: "high",
    });
    expect(parseOpenCodeModelRef("anthropic/claude-opus-5-5")).toEqual({
      providerID: "anthropic",
      id: "claude-opus-5-5",
    });
    expect(parseOpenCodeModelRef("invalid")).toBeNull();

    const payloads: string[] = [];
    const sse = createSseParser((p) => payloads.push(p));
    sse.push('data: {"type":"server.connected"}\n\n');
    sse.push('data: {"type":"session.text.delta","data":{"sessionID":"ses_1","delta":"Hi"}}\n\n');
    sse.flush();
    expect(payloads).toHaveLength(2);

    const toolNames = new Map<string, string>();
    const started = parseOpenCodeEvent(
      JSON.stringify({
        type: "session.tool.input.started",
        data: { sessionID: "ses_1", id: "call_1", name: "karli_artifact_create" },
      }),
      toolNames,
    );
    expect(started?.toolStatus?.label).toBe("Creating artifact…");

    const doneTool = parseOpenCodeEvent(
      JSON.stringify({
        type: "session.tool.success",
        data: { sessionID: "ses_1", id: "call_1" },
      }),
      toolNames,
    );
    expect(doneTool?.toolStatus?.state).toBe("completed");
    expect(doneTool?.toolStatus?.toolName).toBe("karli_artifact_create");
  });

  it("connects OpenCodeDriver to an OpenCode V2 server with Basic auth, MCP registration, instructions, SSE streaming, and permission auto-reply", async () => {
    const dir = mkdtempSync(join(tmpdir(), "karli-opencode-test-"));
    tempDirs.push(dir);
    const mcpPath = join(dir, "mcp-config.json");
    writeFileSync(
      mcpPath,
      JSON.stringify({
        mcpServers: {
          karli: { command: "node", args: ["mcp.js"], env: { KARLI_DAEMON_URL: "http://127.0.0.1:4821" } },
        },
      }),
      "utf8",
    );

    const password = "test-opencode-secret";
    const expectedAuth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
    const seenRequests: string[] = [];
    let sseRes: import("node:http").ServerResponse | null = null;
    let repliedPermission = false;

    const server = createServer((req, res) => {
      if (req.headers.authorization !== expectedAuth) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Authentication required" }));
        return;
      }

      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      seenRequests.push(`${req.method} ${url.pathname}`);

      if (req.method === "GET" && url.pathname === "/api/info") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ version: "2.5.0", pid: 1234 }));
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/model/default") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { providerID: "openrouter", id: "google/gemini-4-neon" } }));
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/model") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              { providerID: "anthropic", id: "claude-opus-5-5", enabled: true, status: "active" },
              { providerID: "openrouter", id: "google/gemini-4-neon", enabled: true, status: "active" },
            ],
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/provider") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "openrouter" }, { id: "anthropic" }] }));
        return;
      }

      if (req.method === "PUT" && url.pathname.startsWith("/api/experimental/mcp/")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      if (req.method === "POST" && url.pathname.endsWith("/connect")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      if (req.method === "DELETE" && url.pathname.startsWith("/api/experimental/mcp/")) {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/session") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: { id: "ses_opencode_123" } }));
        return;
      }

      if (req.method === "PUT" && url.pathname.includes("/instructions/entries/")) {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/event") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        sseRes = res;
        res.write(`data: ${JSON.stringify({ type: "server.connected", data: { stream: "s1" } })}\n\n`);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/session/ses_opencode_123/prompt") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        setTimeout(() => {
          sseRes?.write(
            `data: ${JSON.stringify({
              type: "permission.asked",
              data: { id: "perm_1", sessionID: "ses_opencode_123", action: "read", resources: ["."] },
            })}\n\n`,
          );
          sseRes?.write(
            `data: ${JSON.stringify({
              type: "session.text.delta",
              data: { sessionID: "ses_opencode_123", assistantMessageID: "m1", ordinal: 0, delta: "Hello from " },
            })}\n\n`,
          );
          sseRes?.write(
            `data: ${JSON.stringify({
              type: "session.text.delta",
              data: { sessionID: "ses_opencode_123", assistantMessageID: "m1", ordinal: 1, delta: "OpenCode!" },
            })}\n\n`,
          );
          sseRes?.write(
            `data: ${JSON.stringify({
              type: "session.execution.succeeded",
              data: { sessionID: "ses_opencode_123" },
            })}\n\n`,
          );
        }, 15);
        return;
      }

      if (
        req.method === "POST" &&
        url.pathname === "/api/session/ses_opencode_123/permission/perm_1/reply"
      ) {
        repliedPermission = true;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const driver = new OpenCodeDriver({
        serverUrl: `http://127.0.0.1:${port}`,
        serverPassword: password,
        disableAutoStart: true,
      });

      const detected = await driver.detect();
      expect(detected.authenticated).toBe(true);
      expect(detected.version).toBe("v2.5.0");
      expect(detected.models[0]).toBe("openrouter/google/gemini-4-neon");
      expect(detected.models).toContain("anthropic/claude-opus-5-5");

      const deltas: string[] = [];
      let capturedSessionId: string | undefined;
      const result = await driver.runTurn({
        threadId: "thread-abc12345",
        runId: "run-1",
        prompt: "Say hello",
        model: "openrouter/google/gemini-4-neon",
        history: [],
        memoryContext: "",
        workspaceDir: dir,
        mcpConfigPath: mcpPath,
        signal: new AbortController().signal,
        onSessionId: (id) => {
          capturedSessionId = id;
        },
        callbacks: {
          onDelta: (d) => deltas.push(d),
          onMessage: () => undefined,
          onToolStatus: () => undefined,
        },
      });

      expect(capturedSessionId).toBe("ses_opencode_123");
      expect(deltas.join("")).toBe("Hello from OpenCode!");
      expect(result.finalText).toBe("Hello from OpenCode!");
      expect(repliedPermission).toBe(true);
      expect(seenRequests).toContain("PUT /api/experimental/mcp/karli-thread-abc12");
      expect(seenRequests).toContain("DELETE /api/experimental/mcp/karli-thread-abc12");
      expect(seenRequests).toContain("PUT /api/experimental/session/ses_opencode_123/instructions/entries/karli");
    } finally {
      server.close();
    }
  });
});

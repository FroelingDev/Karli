import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChannelMessage } from "@karli/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { KarliMemoryStore } from "../memory/memory-store.js";
import { KarliSecretsVault } from "../secrets/vault.js";
import { startKarliDaemon, type KarliDaemonInstance } from "../server.js";
import { KarliDatabase } from "../storage/db.js";

const tempDirs: string[] = [];
const daemons: KarliDaemonInstance[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-daemon-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.close();
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("@karli/daemon SQLite & Memory", () => {
  it("persists threads, monotonic event seqs, and searches Markdown memory via FTS5", () => {
    const dir = makeTempDir();
    const db = new KarliDatabase(join(dir, "karli.sqlite"));
    const memory = new KarliMemoryStore(dir, db);

    const thread = db.createThread({ title: "Architecture Chat" });
    const e1 = db.appendEvent(thread.id, "user_message", {
      text: "Remember I love clean Muse interfaces",
      attachments: [],
    });
    const e2 = db.appendEvent(thread.id, "karli_message", {
      text: "Saved to your profile!",
      driver: "direct-api",
      proactive: false,
    });

    expect(e1.seq).toBe(1);
    expect(e2.seq).toBe(2);
    expect(db.getEventsSince(thread.id, 1)).toHaveLength(1);

    memory.write("USER.md", "- Prefers calm Muse-inspired interfaces and TypeScript.", "append");
    const found = memory.search("Muse");
    expect(found.matches.length).toBeGreaterThan(0);
    expect(found.matches[0]?.file).toBe("USER.md");

    db.close();
  });
});

describe("@karli/daemon HTTP + WebSocket RPC", () => {
  it("handles thread creation, send_prompt multi-message turn, and live WS broadcast", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({ port: 0, dataDir: dir });
    daemons.push(daemon);

    const healthResp = await fetch(`${daemon.url}/health`);
    expect(healthResp.status).toBe(200);
    const health = (await healthResp.json()) as { ok: boolean; detectedAgents: unknown[] };
    expect(health.ok).toBe(true);
    expect(health.detectedAgents.length).toBeGreaterThanOrEqual(1);

    const threadsResp = await fetch(`${daemon.url}/api/threads`);
    const { threads } = (await threadsResp.json()) as { threads: Array<{ id: string }> };
    const threadId = threads[0]!.id;

    const received: ChannelMessage[] = [];
    const ws = new WebSocket(daemon.wsUrl);
    await new Promise<void>((resolve) => ws.once("open", () => resolve()));

    ws.on("message", (data) => {
      received.push(JSON.parse(data.toString("utf8")) as ChannelMessage);
    });

    ws.send(
      JSON.stringify({
        type: "send_prompt",
        requestId: crypto.randomUUID(),
        threadId,
        text: "Hello Karli!",
        driver: "direct-api",
        attachments: [],
      }),
    );

    // Wait for local preview driver's 2 multi-messages to arrive
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out waiting for Karli messages")), 4000);
      const check = setInterval(() => {
        const karliMsgs = received.filter(
          (m) => m.type === "event" && m.event.kind === "karli_message",
        );
        if (karliMsgs.length >= 2) {
          clearTimeout(timeout);
          clearInterval(check);
          resolve();
        }
      }, 25);
    });

    const karliMsgs = received.filter(
      (m) => m.type === "event" && m.event.kind === "karli_message",
    );
    expect(karliMsgs.length).toBe(2);

    // Verify interactive artifact creation, versioning, and Virtual Computer MCP callbacks
    const created = (await daemon.orchestrator.handleMcpCallback({
      action: "artifact_create",
      threadId,
      runId: "test-run",
      params: {
        title: "Budget Canvas",
        kind: "html",
        sourceCode: "<div>v1</div>",
      },
    })) as { id: string; version: number };
    expect(created.version).toBe(1);

    const updated = (await daemon.orchestrator.handleMcpCallback({
      action: "artifact_update",
      threadId,
      runId: "test-run",
      params: {
        artifactId: created.id,
        sourceCode: "<div>v2</div>",
      },
    })) as { id: string; version: number };
    expect(updated.version).toBe(2);

    const versionsResp = await fetch(`${daemon.url}/api/artifacts/${created.id}/versions`);
    const { versions } = (await versionsResp.json()) as {
      versions: Array<{ version: number; sourceCode: string }>;
    };
    expect(versions.map((v) => v.version)).toEqual([2, 1]);

    // Virtual computer MCP write + exec
    await daemon.orchestrator.handleMcpCallback({
      action: "sandbox_write_file",
      threadId,
      runId: "test-run",
      params: { path: "hello.txt", content: "Karli Sandbox OK" },
    });
    const execOut = (await daemon.orchestrator.handleMcpCallback({
      action: "sandbox_exec",
      threadId,
      runId: "test-run",
      params: { command: "cat hello.txt" },
    })) as { stdout: string; exitCode: number };
    expect(execOut.exitCode).toBe(0);
    expect(execOut.stdout.trim()).toBe("Karli Sandbox OK");

    // Verify model routing settings persistence (default, secondary, tertiary)
    const getModelsResp = await fetch(`${daemon.url}/api/settings/models`);
    expect(getModelsResp.status).toBe(200);
    const initialModels = (await getModelsResp.json()) as {
      settings: { primary: { driver: string; model: string } };
    };
    expect(initialModels.settings.primary.driver).toBe("claude-code");

    const updateModelsResp = await fetch(`${daemon.url}/api/settings/models`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        primary: { driver: "gemini-cli", model: "gemini-2.5-pro" },
        secondary: { driver: "claude-code", model: "claude-opus-4-6" },
        tertiary: { driver: "codex-cli", model: "gpt-5-codex" },
        autoFallback: true,
      }),
    });
    expect(updateModelsResp.status).toBe(200);
    const savedModels = (await updateModelsResp.json()) as {
      settings: {
        primary: { driver: string; model: string };
        secondary: { driver: string; model: string } | null;
        tertiary: { driver: string; model: string } | null;
        autoFallback: boolean;
      };
    };
    expect(savedModels.settings.primary).toEqual({
      driver: "gemini-cli",
      model: "gemini-2.5-pro",
    });
    expect(savedModels.settings.secondary).toEqual({
      driver: "claude-code",
      model: "claude-opus-4-6",
    });
    expect(savedModels.settings.tertiary).toEqual({
      driver: "codex-cli",
      model: "gpt-5-codex",
    });

    // Verify full app-control MCP callbacks (threads, models, schedules, UI navigation)
    const createdSession = (await daemon.orchestrator.handleMcpCallback({
      action: "thread_create",
      threadId,
      runId: "test-run",
      params: { title: "Launch Plan", driver: "claude-code", switchTo: true },
    })) as { id: string; title: string; activeDriver: string };
    expect(createdSession.title).toBe("Launch Plan");
    expect(createdSession.activeDriver).toBe("claude-code");

    // Verify PATCH (rename, pin, archive) and DELETE /api/threads/:id
    const patchThreadResp = await fetch(`${daemon.url}/api/threads/${createdSession.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Q4 Launch Plan", pinned: true, archived: false }),
    });
    expect(patchThreadResp.status).toBe(200);
    const patchedThreadJson = (await patchThreadResp.json()) as {
      thread: { id: string; title: string; pinned: boolean; archived: boolean };
    };
    expect(patchedThreadJson.thread.title).toBe("Q4 Launch Plan");
    expect(patchedThreadJson.thread.pinned).toBe(true);
    expect(patchedThreadJson.thread.archived).toBe(false);

    const archiveThreadResp = await fetch(`${daemon.url}/api/threads/${createdSession.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: true, pinned: false }),
    });
    expect(archiveThreadResp.status).toBe(200);
    const archivedThreadJson = (await archiveThreadResp.json()) as {
      thread: { archived: boolean; pinned: boolean };
    };
    expect(archivedThreadJson.thread.archived).toBe(true);

    const deleteThreadResp = await fetch(`${daemon.url}/api/threads/${createdSession.id}`, {
      method: "DELETE",
    });
    expect(deleteThreadResp.status).toBe(200);
    const afterDeleteThreads = (await (await fetch(`${daemon.url}/api/threads`)).json()) as {
      threads: Array<{ id: string }>;
    };
    expect(afterDeleteThreads.threads.some((t) => t.id === createdSession.id)).toBe(false);

    const updatedViaMcp = (await daemon.orchestrator.handleMcpCallback({
      action: "settings_update_models",
      threadId,
      runId: "test-run",
      params: {
        primary: { driver: "claude-code", model: "claude-opus-4-6" },
        autoFallback: false,
      },
    })) as { ok: boolean; settings: { primary: { model: string }; autoFallback: boolean } };
    expect(updatedViaMcp.ok).toBe(true);
    expect(updatedViaMcp.settings.primary.model).toBe("claude-opus-4-6");
    expect(updatedViaMcp.settings.autoFallback).toBe(false);

    const navRes = (await daemon.orchestrator.handleMcpCallback({
      action: "ui_navigate",
      threadId,
      runId: "test-run",
      params: { page: "settings" },
    })) as { ok: boolean };
    expect(navRes.ok).toBe(true);

    // Verify universal file attachment upload endpoint
    const uploadResp = await fetch(`${daemon.url}/api/attachments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "contract.pdf",
        mimeType: "application/pdf",
        contentBase64: Buffer.from("%PDF-1.4 sample").toString("base64"),
      }),
    });
    expect(uploadResp.status).toBe(201);
    const uploaded = (await uploadResp.json()) as {
      attachment: { id: string; name: string; mimeType: string; storagePath: string; sizeBytes: number };
    };
    expect(uploaded.attachment.name).toBe("contract.pdf");
    expect(uploaded.attachment.mimeType).toBe("application/pdf");
    expect(uploaded.attachment.sizeBytes).toBe(15);

    // Verify Composio is connected & enabled by default on fresh daemon startup
    const initialPluginsResp = await fetch(`${daemon.url}/api/plugins`);
    expect(initialPluginsResp.status).toBe(200);
    const initialPluginsJson = (await initialPluginsResp.json()) as {
      plugins: Array<{ slug: string; enabled: boolean; url?: string }>;
      composioReady: boolean;
    };
    const defaultComposio = initialPluginsJson.plugins.find((p) => p.slug === "composio");
    expect(defaultComposio?.enabled).toBe(true);
    expect(defaultComposio?.url).toBe("https://mcp.composio.dev/composio/server");

    // Verify encrypted Secrets Vault (no plaintext on disk) + Composio MCP plugin injection
    const secretResp = await fetch(`${daemon.url}/api/secrets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "COMPOSIO_API_KEY",
        value: "ak_super_secret_9876",
        category: "api-key",
        service: "Composio",
      }),
    });
    expect(secretResp.status).toBe(201);
    const rawVaultFile = readFileSync(join(dir, "secrets.vault.json"), "utf8");
    expect(rawVaultFile).not.toContain("ak_super_secret_9876");

    // Verify 1-click connecting additional apps through Composio
    const composioAppResp = await fetch(`${daemon.url}/api/plugins/composio/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "hubspot", name: "HubSpot" }),
    });
    expect(composioAppResp.status).toBe(201);
    const composioAppJson = (await composioAppResp.json()) as {
      plugin: { slug: string; url?: string; enabled: boolean };
      composioReady: boolean;
    };
    expect(composioAppJson.plugin.slug).toBe("hubspot");
    expect(composioAppJson.plugin.url).toBe("https://mcp.composio.dev/hubspot");
    expect(composioAppJson.plugin.enabled).toBe(true);
    expect(composioAppJson.composioReady).toBe(true);

    const pluginResp = await fetch(`${daemon.url}/api/plugins`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: "composio",
        name: "Composio MCP",
        transport: "http",
        url: "https://mcp.composio.dev/composio/server",
        headers: { "x-api-key": "{{SECRET:COMPOSIO_API_KEY}}" },
        enabled: true,
      }),
    });
    expect(pluginResp.status).toBe(201);

    const mcpConfig = JSON.parse(readFileSync(join(dir, "mcp-config.json"), "utf8")) as {
      mcpServers: Record<string, { url?: string; headers?: Record<string, string> }>;
    };
    expect(mcpConfig.mcpServers.composio?.url).toBe(
      "https://mcp.composio.dev/composio/server",
    );
    expect(mcpConfig.mcpServers.composio?.headers?.["x-api-key"]).toBe(
      "ak_super_secret_9876",
    );

    // Verify Virtual Computer status & mode switching API
    const compModeResp = await fetch(`${daemon.url}/api/computer/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "host-desktop" }),
    });
    expect(compModeResp.status).toBe(200);
    const compModeJson = (await compModeResp.json()) as {
      status: { mode: string };
    };
    expect(compModeJson.status.mode).toBe("host-desktop");

    // Verify KarliSecretsVault placeholder resolution & output redaction directly
    const vault = new KarliSecretsVault(dir, { disableKeychain: true });
    expect(vault.resolvePlaceholders("Bearer {{SECRET:COMPOSIO_API_KEY}}")).toBe(
      "Bearer ak_super_secret_9876",
    );
    expect(vault.redactSecrets("leaked token: ak_super_secret_9876 here")).toBe(
      "leaked token: [REDACTED:COMPOSIO_API_KEY] here",
    );

    // Verify human control pauses agent access until released
    const controlResp = await fetch(`${daemon.url}/api/computer/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ humanControl: true }),
    });
    expect(controlResp.status).toBe(200);
    const controlJson = (await controlResp.json()) as { status: { humanControl: boolean } };
    expect(controlJson.status.humanControl).toBe(true);

    const pausedBrowser = await daemon.orchestrator.handleMcpCallback({
      action: "computer_browser",
      threadId,
      runId: "test-run",
      params: { args: ["snapshot"] },
    });
    expect(pausedBrowser.exitCode).toBe(1);
    expect(String(pausedBrowser.stderr)).toMatch(/paused/i);

    await fetch(`${daemon.url}/api/computer/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ humanControl: false }),
    });

    // Verify karli_computer_request_sign_in validates URLs and rejects local-workspace mode
    await expect(
      daemon.orchestrator.handleMcpCallback({
        action: "computer_request_sign_in",
        threadId,
        runId: "test-run",
        params: { url: "ftp://example.com" },
      }),
    ).rejects.toThrow(/http/i);

    await fetch(`${daemon.url}/api/computer/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "local-workspace" }),
    });

    const signInInLocalMode = await daemon.orchestrator.handleMcpCallback({
      action: "computer_request_sign_in",
      threadId,
      runId: "test-run",
      params: { url: "https://github.com/login", service: "GitHub" },
    });
    expect(signInInLocalMode.ok).toBe(false);
    expect(signInInLocalMode.status).toBe("open_failed");
    expect(String(signInInLocalMode.stderr)).toMatch(/Linux Virtual Computer or Host Mac/i);

    // Verify Host Mac mode supports headed sign-in + blocking pause + hand-back completion
    await fetch(`${daemon.url}/api/computer/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "host-desktop" }),
    });

    const capturedBrowserCalls: Array<{ args: string[]; headed?: boolean }> = [];
    const origRunBrowser = daemon.orchestrator.virtualComputer!.runAgentBrowser.bind(
      daemon.orchestrator.virtualComputer!,
    );
    daemon.orchestrator.virtualComputer!.runAgentBrowser = async (args, tId, opts) => {
      capturedBrowserCalls.push({ args, headed: opts?.headed });
      return { stdout: "opened", stderr: "", exitCode: 0, timedOut: false, durationMs: 1 };
    };

    const signInPromise = daemon.orchestrator.handleMcpCallback({
      action: "computer_request_sign_in",
      threadId,
      runId: "test-run",
      params: { url: "https://www.linkedin.com/login", service: "LinkedIn" },
    });

    // Wait for pendingSignInRequest to be registered (getStatus checks Docker/binaries)
    let pendingReq = daemon.orchestrator.pendingSignInRequest;
    const deadline = Date.now() + 3_000;
    while (!pendingReq && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
      pendingReq = daemon.orchestrator.pendingSignInRequest;
    }
    expect(pendingReq?.service).toBe("LinkedIn");
    expect(daemon.orchestrator.virtualComputer!.getHumanControl()).toBe(true);
    expect(capturedBrowserCalls[0]).toEqual({
      args: ["open", "https://www.linkedin.com/login"],
      headed: true,
    });

    // Complete sign-in via HTTP API (simulating user clicking "I'm signed in" on inline chat card)
    const completeResp = await fetch(
      `${daemon.url}/api/computer/sign-in/${encodeURIComponent(pendingReq!.requestId)}/complete`,
      { method: "POST" },
    );
    expect(completeResp.status).toBe(200);

    const signInResult = await signInPromise;
    expect(signInResult).toMatchObject({
      ok: true,
      status: "signed_in",
      service: "LinkedIn",
    });
    expect(daemon.orchestrator.virtualComputer!.getHumanControl()).toBe(false);
    expect(daemon.orchestrator.pendingSignInRequest).toBeNull();

    daemon.orchestrator.virtualComputer!.runAgentBrowser = origRunBrowser;

    ws.close();
  });

  it("supports all 7 artifact templates, team workspaces, live multiplayer presence, comments, and collab web room", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({ port: 0, dataDir: dir });
    daemons.push(daemon);

    const threadsResp = await fetch(`${daemon.url}/api/threads`);
    const { threads } = (await threadsResp.json()) as { threads: Array<{ id: string }> };
    const threadId = threads[0]!.id;

    // 1. Create a Team & invite a teammate via invite code
    const createTeamResp = await fetch(`${daemon.url}/api/teams`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Product Launch Squad",
        description: "Docs, Slides, Sheets & Whiteboards for Q1 launch",
        ownerName: "Nicolas",
      }),
    });
    expect(createTeamResp.status).toBe(201);
    const { team } = (await createTeamResp.json()) as {
      team: { id: string; name: string; inviteCode: string; members: Array<{ name: string }> };
    };
    expect(team.inviteCode).toMatch(/^KARLI-/);

    const joinResp = await fetch(`${daemon.url}/api/teams/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inviteCode: team.inviteCode,
        memberName: "Maya",
        email: "maya@team.dev",
      }),
    });
    expect(joinResp.status).toBe(200);
    const joinedData = (await joinResp.json()) as {
      team: { members: Array<{ name: string }> };
    };
    expect(joinedData.team.members.map((m) => m.name)).toEqual(["Nicolas", "Maya"]);

    // 2. Create multiple categorized artifacts in the Team workspace (Docs, Slides, Sheets, Whiteboard)
    const createdIds: string[] = [];
    let sheetShareCode = "";
    for (const category of ["docs", "slides", "sheets", "whiteboard"] as const) {
      const resp = await fetch(`${daemon.url}/api/artifacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId,
          category,
          title: `Q1 ${category}`,
          teamId: team.id,
          createdByName: "Nicolas",
        }),
      });
      expect(resp.status).toBe(201);
      const { artifact } = (await resp.json()) as {
        artifact: { id: string; category: string; teamId: string; shareCode: string; sharedWithTeam: boolean };
      };
      expect(artifact.category).toBe(category);
      expect(artifact.teamId).toBe(team.id);
      expect(artifact.sharedWithTeam).toBe(true);
      expect(artifact.shareCode).toMatch(/^ART-/);
      createdIds.push(artifact.id);
      if (category === "sheets") sheetShareCode = artifact.shareCode;
    }

    const sheetId = createdIds[2]!;

    // 3. Verify live multiplayer WebSocket presence & state sync across two simultaneous clients
    const wsA = new WebSocket(daemon.wsUrl);
    const wsB = new WebSocket(daemon.wsUrl);
    await Promise.all([
      new Promise<void>((resolve) => wsA.once("open", () => resolve())),
      new Promise<void>((resolve) => wsB.once("open", () => resolve())),
    ]);

    const bMessages: ChannelMessage[] = [];
    wsB.on("message", (raw) => {
      bMessages.push(JSON.parse(raw.toString("utf8")) as ChannelMessage);
    });

    wsA.send(
      JSON.stringify({
        type: "artifact_collab_join",
        requestId: crypto.randomUUID(),
        artifactId: sheetId,
        participantId: "user-nicolas",
        displayName: "Nicolas",
        color: "#0e9f84",
      }),
    );
    wsB.send(
      JSON.stringify({
        type: "artifact_collab_join",
        requestId: crypto.randomUUID(),
        artifactId: sheetId,
        participantId: "user-maya",
        displayName: "Maya",
        color: "#2563eb",
      }),
    );

    // Wait for presence message containing both participants
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out waiting for collab presence")), 3000);
      const timer = setInterval(() => {
        const hit = bMessages.find(
          (m) =>
            m.type === "artifact_presence" &&
            m.artifactId === sheetId &&
            m.collaborators.length === 2,
        );
        if (hit) {
          clearTimeout(timeout);
          clearInterval(timer);
          resolve();
        }
      }, 20);
    });

    // Update source code live via WS and verify version bump reaches wsB
    wsA.send(
      JSON.stringify({
        type: "artifact_update_source",
        requestId: crypto.randomUUID(),
        threadId,
        artifactId: sheetId,
        sourceCode: "<div>Updated live by Nicolas</div>",
      }),
    );

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out waiting for live source sync")), 3000);
      const timer = setInterval(() => {
        const hit = bMessages.find(
          (m) =>
            m.type === "event" &&
            m.event.kind === "artifact_updated" &&
            m.event.payload.artifact.id === sheetId &&
            m.event.payload.artifact.version === 2,
        );
        if (hit) {
          clearTimeout(timeout);
          clearInterval(timer);
          resolve();
        }
      }, 20);
    });

    // 4. Restore v1, post a team comment, and verify MCP `artifact_get` reads comments + latest state
    const restoreResp = await fetch(`${daemon.url}/api/artifacts/${sheetId}/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: 1 }),
    });
    expect(restoreResp.status).toBe(200);
    const restoredJson = (await restoreResp.json()) as { artifact: { version: number } };
    expect(restoredJson.artifact.version).toBe(3);

    const commentResp = await fetch(`${daemon.url}/api/artifacts/${sheetId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorName: "Maya",
        authorColor: "#2563eb",
        quote: "Total Forecast",
        body: "Looks great — let's add a Q2 column!",
      }),
    });
    expect(commentResp.status).toBe(201);

    const mcpGet = (await daemon.orchestrator.handleMcpCallback({
      action: "artifact_get",
      threadId,
      runId: "test-run",
      params: { artifactId: sheetId },
    })) as { found: boolean; comments: Array<{ authorName: string; body: string }> };
    expect(mcpGet.found).toBe(true);
    expect(mcpGet.comments[0]?.authorName).toBe("Maya");

    // 5. Verify default "only-you" privacy lock, video-editing & design-system artifact creation, and People With Access sharing
    const privateWbResp = await fetch(`${daemon.url}/api/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId,
        category: "whiteboard",
        title: "Private Board",
        createdByName: "Nico",
      }),
    });
    expect(privateWbResp.status).toBe(201);
    const privateWb = (await privateWbResp.json()) as {
      artifact: {
        id: string;
        accessLevel: string;
        peopleWithAccess: Array<{ name: string; role: string }>;
      };
    };
    expect(privateWb.artifact.accessLevel).toBe("only-you");
    expect(privateWb.artifact.peopleWithAccess[0]?.role).toBe("owner");

    const dsResp = await fetch(`${daemon.url}/api/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId,
        category: "design-system",
        title: "Fluos Design System",
      }),
    });
    expect(dsResp.status).toBe(201);
    const dsJson = (await dsResp.json()) as { artifact: { id: string; category: string } };
    expect(dsJson.artifact.category).toBe("design-system");

    const vidResp = await fetch(`${daemon.url}/api/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId,
        category: "video-editing",
        title: "LinkedIn Launch Clip",
        designSystemId: dsJson.artifact.id,
      }),
    });
    expect(vidResp.status).toBe(201);
    const vidJson = (await vidResp.json()) as {
      artifact: { category: string; designSystemId: string };
    };
    expect(vidJson.artifact.category).toBe("video-editing");
    expect(vidJson.artifact.designSystemId).toBe(dsJson.artifact.id);

    // 6. Verify live multiplayer browser page (`GET /collab/:shareCode`) renders cleanly with team tabs
    const collabHtmlResp = await fetch(`${daemon.url}/collab/${encodeURIComponent(sheetShareCode)}`);
    expect(collabHtmlResp.status).toBe(200);
    const collabHtml = await collabHtmlResp.text();
    expect(collabHtml).toContain("Karli Live");
    expect(collabHtml).toContain("Product Launch Squad");
    expect(collabHtml).toContain("Q1 docs");
    expect(collabHtml).toContain("Q1 whiteboard");

    wsA.close();
    wsB.close();
  });

  it("emits both a quick karli_send_message heads-up and the full finalText while deduplicating repeats", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({ port: 0, dataDir: dir });
    daemons.push(daemon);

    const threadsResp = await fetch(`${daemon.url}/api/threads`);
    const { threads } = (await threadsResp.json()) as { threads: Array<{ id: string }> };
    const threadId = threads[0]!.id;

    // Register a custom driver that sends a quick heads-up via karli_send_message and then returns a full finalText
    daemon.orchestrator.registry.register({
      id: "claude-code",
      label: "Mock Multi-Message Driver",
      async detect() {
        return { driver: "claude-code", label: "Mock", authenticated: true, models: [] };
      },
      async runTurn(ctx) {
        await daemon.orchestrator.handleMcpCallback({
          action: "send_message",
          threadId: ctx.threadId,
          runId: ctx.runId,
          params: { text: "On it — checking that for you now." },
        });
        if (ctx.prompt.includes("duplicate")) {
          return { finalText: "On it — checking that for you now." };
        }
        return { finalText: "Here is the full detailed answer after checking everything." };
      },
    });

    await daemon.orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId,
      text: "Check my deployment status",
      driver: "claude-code",
      attachments: [],
    });

    // Wait for turn completion
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out waiting for multi-message turn")), 3000);
      const timer = setInterval(() => {
        const events = daemon.orchestrator.db.getEventsSince(threadId, 0);
        const done = events.some(
          (e) => e.kind === "tool_status" && e.payload.toolName === "turn" && e.payload.state === "completed",
        );
        if (done) {
          clearTimeout(timeout);
          clearInterval(timer);
          resolve();
        }
      }, 20);
    });

    const karliMessages = daemon.orchestrator.db
      .getEventsSince(threadId, 0)
      .filter((e) => e.kind === "karli_message")
      .map((e) => e.payload.text);
    expect(karliMessages).toEqual([
      "On it — checking that for you now.",
      "Here is the full detailed answer after checking everything.",
    ]);

    // Second turn: if finalText matches the already-sent MCP message, it is not duplicated
    const beforeCount = daemon.orchestrator.db.getEventsSince(threadId, 0).length;
    await daemon.orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId,
      text: "Trigger duplicate check",
      driver: "claude-code",
      attachments: [],
    });

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timed out waiting for duplicate check turn")), 3000);
      const timer = setInterval(() => {
        const events = daemon.orchestrator.db.getEventsSince(threadId, 0).slice(beforeCount);
        const done = events.some(
          (e) => e.kind === "tool_status" && e.payload.toolName === "turn" && e.payload.state === "completed",
        );
        if (done) {
          clearTimeout(timeout);
          clearInterval(timer);
          resolve();
        }
      }, 20);
    });

    const secondTurnMessages = daemon.orchestrator.db
      .getEventsSince(threadId, 0)
      .slice(beforeCount)
      .filter((e) => e.kind === "karli_message")
      .map((e) => e.payload.text);
    expect(secondTurnMessages).toEqual(["On it — checking that for you now."]);
  });

  it("handles design_read and design_update atomically through MCP callbacks", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({ port: 0, dataDir: dir });
    daemons.push(daemon);

    const threadsResp = await fetch(`${daemon.url}/api/threads`);
    const { threads } = (await threadsResp.json()) as { threads: Array<{ id: string }> };
    const threadId = threads[0]!.id;

    const createResp = await fetch(`${daemon.url}/api/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadId, category: "design", title: "Pricing Exploration" }),
    });
    expect(createResp.status).toBe(201);
    const { artifact } = (await createResp.json()) as { artifact: { id: string } };

    const overview0 = (await daemon.orchestrator.handleMcpCallback({
      action: "design_read",
      threadId,
      runId: "test-run",
      params: { artifactId: artifact.id, payload: { kind: "overview" } },
    })) as { revision: number; boards: unknown[] };
    expect(overview0.revision).toBe(0);
    expect(overview0.boards).toEqual([]);

    const update1 = (await daemon.orchestrator.handleMcpCallback({
      action: "design_update",
      threadId,
      runId: "test-run",
      params: {
        artifactId: artifact.id,
        payload: {
          base: 0,
          ops: [
            {
              op: "set_board",
              id: "main",
              title: "Pricing Page",
              w: 1280,
              h: 820,
              isInteractive: true,
              html: `<section><h1>Simple pricing</h1><button data-nav="checkout">Start trial</button></section>`,
            },
            {
              op: "set_board",
              id: "checkout",
              title: "Checkout",
              w: 440,
              h: 640,
              html: `<section><h1>Checkout</h1></section>`,
            },
          ],
        },
      },
    })) as { revision: number; changed: string[] };
    expect(update1.revision).toBe(1);
    expect(update1.changed).toContain("board:+main");
    expect(update1.changed).toContain("board:+checkout");

    const stale = (await daemon.orchestrator.handleMcpCallback({
      action: "design_update",
      threadId,
      runId: "test-run",
      params: {
        artifactId: artifact.id,
        payload: { base: 0, ops: [{ op: "set_meta", title: "Stale" }] },
      },
    })) as { refusal: string };
    expect(stale.refusal).toBe("baseIsNotTheRevision");

    const boardRead = (await daemon.orchestrator.handleMcpCallback({
      action: "design_read",
      threadId,
      runId: "test-run",
      params: { artifactId: artifact.id, payload: { kind: "get_board", id: "main" } },
    })) as { revision: number; board: { title: string; html: string } };
    expect(boardRead.revision).toBe(1);
    expect(boardRead.board.title).toBe("Pricing Page");
    expect(boardRead.board.html).toContain("Simple pricing");
  });

  it("handles app_read / app_update surgical str_replace and marks user HTTP artifact creation with origin=user", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({ port: 0, dataDir: dir });
    daemons.push(daemon);

    const threadsResp = await fetch(`${daemon.url}/api/threads`);
    const { threads } = (await threadsResp.json()) as { threads: Array<{ id: string }> };
    const threadId = threads[0]!.id;

    const createResp = await fetch(`${daemon.url}/api/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId,
        category: "app",
        title: "Budget Calc",
        sourceCode: "<h1>Budget</h1><p>Total: 0</p>",
      }),
    });
    expect(createResp.status).toBe(201);
    const { artifact } = (await createResp.json()) as { artifact: { id: string; version: number } };

    // Verify user-created artifact event carries origin: "user" so UI never sticks on "Karli is working…"
    const events = daemon.orchestrator.db.getEventsSince(threadId, 0);
    const createdEvent = events.find((e) => e.kind === "artifact_updated");
    expect(createdEvent?.payload.origin).toBe("user");

    const ov = (await daemon.orchestrator.handleMcpCallback({
      action: "app_read",
      threadId,
      runId: "test-run",
      params: { artifactId: artifact.id, payload: { kind: "overview" } },
    })) as { version: number; lineCount: number };
    expect(ov.version).toBe(artifact.version);
    expect(ov.lineCount).toBe(1);

    const upd = (await daemon.orchestrator.handleMcpCallback({
      action: "app_update",
      threadId,
      runId: "test-run",
      params: {
        artifactId: artifact.id,
        payload: {
          baseVersion: artifact.version,
          ops: [{ op: "str_replace", old: "Total: 0", new: "Total: $420" }],
        },
      },
    })) as { version: number; changed: string[] };
    expect(upd.version).toBe(artifact.version + 1);
    expect(upd.changed).toEqual(["source:patch"]);

    const src = (await daemon.orchestrator.handleMcpCallback({
      action: "app_read",
      threadId,
      runId: "test-run",
      params: { artifactId: artifact.id, payload: { kind: "source" } },
    })) as { sourceCode: string };
    expect(src.sourceCode).toContain("Total: $420");
  });
});

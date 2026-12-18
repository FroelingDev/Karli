import { chmodSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import {
  AgentDriverRegistry,
  type KarliMemoryFile,
} from "@karli/agents";
import {
  ModelRoutingSettingsSchema,
  type AgentDriverId,
  type ApprovalCategory,
  type ApprovalDecision,
  type ApprovalRequest,
  type ApprovalRiskLevel,
  type Artifact,
  type ArtifactCategory,
  type ChannelCommand,
  type ChannelMessage,
  type DetectedAgent,
  type MisfirePolicy,
  type ModelSlot,
  type PendingSecretRequest,
  type ComputerSignInRequest,
  type Schedule,
  type SecretCategory,
  type Thread,
} from "@karli/protocol";
import type { WebSocket } from "ws";
import type { ArtifactCollabHub } from "./collab-hub.js";
import type { LinuxVirtualComputer, SandboxProvider } from "@karli/sandbox";
import {
  compactConversationEvents,
  MAX_CLI_SESSION_TURNS,
  type CompactionResult,
} from "./memory/context-compactor.js";
import type { KarliMemoryStore } from "./memory/memory-store.js";
import type { KarliScheduler } from "./scheduler.js";
import type { KarliSecretsVault } from "./secrets/vault.js";
import { KarliSkillsStore } from "./skills/skills-store.js";
import { sheetRead, sheetUpdate } from "./sheets.js";
import { dataRead, dataUpdate } from "./dashboard.js";
import { designReadArtifact, designUpdateArtifact } from "./design.js";
import { appReadArtifact, appUpdateArtifact } from "./app-artifact.js";
import { ApprovalManager } from "./approvals/approval-manager.js";
import { runMacConnector, type MacConnectorApp } from "./macos/connectors.js";
import type { KarliDatabase } from "./storage/db.js";

export type BroadcastFn = (message: ChannelMessage) => void;

interface ActiveRun {
  runId: string;
  driver: AgentDriverId;
  proactive: boolean;
  abortController: AbortController;
  messagesSentViaMcp: number;
  sentMcpTexts: string[];
  silent: boolean;
  readyEmitted: boolean;
}

interface TurnAttachment {
  id: string;
  name: string;
  mimeType: string;
  storagePath: string;
  sizeBytes?: number;
}

interface PendingTurn {
  prompt: string;
  overrideDriver?: AgentDriverId;
  attachments: TurnAttachment[];
  userEventId: string;
  generation: number;
}

function normalizeMessageText(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function resolveFinalTextToEmit(
  activeRun: ActiveRun,
  result: { finalText?: string; silent?: boolean; messagesSentViaTool?: boolean } | null | undefined,
): string | null {
  if (!result || activeRun.silent || result.silent || result.messagesSentViaTool) {
    return null;
  }
  const trimmed = result.finalText?.trim() ?? "";
  if (!trimmed) return null;
  const normalized = normalizeMessageText(trimmed);
  if (activeRun.sentMcpTexts.some((sent) => normalizeMessageText(sent) === normalized)) {
    return null;
  }
  return trimmed;
}

/**
 * Serializes turns per thread, runs BYO AgentDrivers, handles Karli MCP tool callbacks,
 * and broadcasts persisted events + live deltas to connected clients.
 */
export class KarliOrchestrator {
  readonly db: KarliDatabase;
  readonly memory: KarliMemoryStore;
  readonly skills: KarliSkillsStore;
  readonly registry: AgentDriverRegistry;
  readonly sandbox: SandboxProvider;
  readonly virtualComputer?: LinuxVirtualComputer;
  readonly vault?: KarliSecretsVault;
  readonly collabHub?: ArtifactCollabHub;
  readonly approvalManager: ApprovalManager;
  private readonly dataDir: string;
  private readonly workspaceDir: string;
  private readonly broadcast: BroadcastFn;
  private readonly activeRuns = new Map<string, ActiveRun>();
  private readonly threadQueues = new Map<string, Promise<void>>();
  private readonly pendingTurns = new Map<string, PendingTurn[]>();
  private readonly threadRunGeneration = new Map<string, number>();
  private readonly pendingSecretRequests = new Map<
    string,
    {
      request: PendingSecretRequest;
      resolve: (outcome: { saved: boolean }) => void;
    }
  >();
  private readonly pendingSignIns = new Map<
    string,
    {
      request: ComputerSignInRequest;
      resolve: (outcome: { completed: boolean }) => void;
    }
  >();
  private mcpConfigPath?: string;
  private mcpDaemonUrl?: string;
  private mcpToken?: string;
  private scheduler?: KarliScheduler;
  private hostId?: string;

  constructor(options: {
    db: KarliDatabase;
    memory: KarliMemoryStore;
    skills?: KarliSkillsStore;
    sandbox: SandboxProvider;
    virtualComputer?: LinuxVirtualComputer;
    vault?: KarliSecretsVault;
    collabHub?: ArtifactCollabHub;
    registry?: AgentDriverRegistry;
    dataDir: string;
    workspaceDir: string;
    broadcast: BroadcastFn;
  }) {
    this.db = options.db;
    this.memory = options.memory;
    this.skills = options.skills ?? new KarliSkillsStore(options.workspaceDir, options.dataDir);
    this.sandbox = options.sandbox;
    this.virtualComputer = options.virtualComputer;
    this.vault = options.vault;
    this.collabHub = options.collabHub;
    this.registry = options.registry ?? new AgentDriverRegistry();
    this.dataDir = options.dataDir;
    this.workspaceDir = options.workspaceDir;
    this.broadcast = options.broadcast;
    this.approvalManager = new ApprovalManager({
      onRequested: (request) => {
        this.broadcast({ type: "approval_requested", request });
      },
      onResolved: (request) => {
        this.broadcast({ type: "approval_resolved", request });
      },
    });
  }

  attachScheduler(scheduler: KarliScheduler): void {
    this.scheduler = scheduler;
  }

  /**
   * Writes an MCP config JSON file pointing spawned BYO CLIs to Karli's stdio bridge
   * PLUS all enabled MCP plugins (Composio, agent-desktop, GitHub, Notion, Linear, Slack, custom),
   * resolving `{{SECRET:NAME}}` placeholders from the OS Keychain-backed vault strictly at generation time.
   */
  writeMcpConfig(daemonUrl: string, mcpToken: string): string {
    this.mcpDaemonUrl = daemonUrl;
    this.mcpToken = mcpToken;
    const require = createRequire(import.meta.url);
    const mcpEntry = require.resolve("@karli/agents/mcp-stdio");
    const configPath = join(this.dataDir, "mcp-config.json");

    const mcpServers: Record<string, Record<string, unknown>> = {
      karli: {
        command: process.execPath,
        args: ["--no-warnings", mcpEntry],
        env: {
          ELECTRON_RUN_AS_NODE: "1",
          KARLI_DAEMON_URL: daemonUrl,
          KARLI_MCP_TOKEN: mcpToken,
        },
      },
    };

    const resolveSecret = (raw: string): string =>
      this.vault ? this.vault.resolvePlaceholders(raw) : raw;

    for (const plugin of this.db.listPlugins()) {
      if (!plugin.enabled) continue;
      if (plugin.slug === "karli") continue;

      if (plugin.transport === "http" && plugin.url) {
        const resolvedHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(plugin.headers ?? {})) {
          const val = resolveSecret(v).trim();
          if (val) resolvedHeaders[k] = val;
        }
        mcpServers[plugin.slug] = {
          type: "http",
          url: resolveSecret(plugin.url),
          ...(Object.keys(resolvedHeaders).length > 0
            ? { headers: resolvedHeaders }
            : {}),
        };
      } else if (plugin.transport === "stdio" && plugin.command) {
        const resolvedEnv: Record<string, string> = {};
        for (const [k, v] of Object.entries(plugin.env ?? {})) {
          resolvedEnv[k] = resolveSecret(v);
        }
        mcpServers[plugin.slug] = {
          command: plugin.command,
          args: plugin.args ?? [],
          ...(Object.keys(resolvedEnv).length > 0 ? { env: resolvedEnv } : {}),
        };
      }
    }

    writeFileSync(configPath, JSON.stringify({ mcpServers }, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    try {
      chmodSync(configPath, 0o600);
    } catch {
      // Non-fatal
    }
    this.mcpConfigPath = configPath;
    return configPath;
  }

  refreshMcpConfig(): void {
    if (this.mcpDaemonUrl && this.mcpToken) {
      this.writeMcpConfig(this.mcpDaemonUrl, this.mcpToken);
    }
  }

  resolvePendingSecretRequest(requestId: string, saved: boolean): void {
    const entry = this.pendingSecretRequests.get(requestId);
    if (!entry) return;
    this.pendingSecretRequests.delete(requestId);
    this.broadcast({ type: "app_state_sync", secretRequest: null });
    entry.resolve({ saved });
  }

  get pendingSignInRequest(): ComputerSignInRequest | null {
    return this.pendingSignIns.values().next().value?.request ?? null;
  }

  listApprovals(threadId?: string): ApprovalRequest[] {
    return this.approvalManager.listApprovals(threadId);
  }

  resolveApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): ApprovalRequest | null {
    return this.approvalManager.resolveApproval(approvalId, decision);
  }

  async resolvePendingSignIn(requestId: string, completed: boolean): Promise<boolean> {
    const entry = this.pendingSignIns.get(requestId);
    if (!entry) return false;
    this.pendingSignIns.delete(requestId);
    this.virtualComputer?.setHumanControl(false);
    const computerStatus = await this.virtualComputer?.getStatus();
    this.broadcast({
      type: "app_state_sync",
      signInRequest: null,
      ...(computerStatus ? { computerStatus } : {}),
    });
    entry.resolve({ completed });
    return true;
  }

  async detectAgents(): Promise<DetectedAgent[]> {
    return this.registry.detectAll();
  }

  ensureDefaultThread(hostId: string, defaultDriver: AgentDriverId = "direct-api"): Thread {
    this.hostId = hostId;
    const existing = this.db.listThreads();
    if (existing.length > 0) return existing[0]!;
    return this.db.createThread({
      hostId,
      activeDriver: defaultDriver,
      title: "Main Chat",
    });
  }

  async handleCommand(
    command: ChannelCommand,
    context?: { socket?: WebSocket },
  ): Promise<ChannelMessage | null> {
    switch (command.type) {
      case "ping":
        return {
          type: "pong",
          requestId: command.requestId,
          sentAt: command.sentAt,
          receivedAt: Date.now(),
        };

      case "sync_request": {
        const events = this.db.getEventsSince(command.threadId, command.sinceSeq);
        const artifacts = this.db.listArtifacts(command.threadId);
        return {
          type: "sync_response",
          requestId: command.requestId,
          threadId: command.threadId,
          events,
          artifacts,
        };
      }

      case "switch_driver": {
        this.db.updateThreadDriver(command.threadId, command.driver);
        const event = this.db.appendEvent(command.threadId, "system_notice", {
          level: "info",
          message: `Switched agent driver to ${command.driver}`,
        });
        this.broadcast({ type: "event", event });
        return null;
      }

      case "cancel_run": {
        const nextGeneration = (this.threadRunGeneration.get(command.threadId) ?? 0) + 1;
        this.threadRunGeneration.set(command.threadId, nextGeneration);
        this.pendingTurns.delete(command.threadId);
        this.approvalManager.cancelPendingForThread(command.threadId);

        const active = this.activeRuns.get(command.threadId);
        if (active) {
          active.abortController.abort();
          active.readyEmitted = true;
        }

        if (this.db.getThread(command.threadId)) {
          const readyEvent = this.db.appendEvent(command.threadId, "tool_status", {
            runId: active?.runId ?? "cancel",
            toolName: "turn",
            label: "Ready",
            state: "completed",
          });
          this.broadcast({ type: "event", event: readyEvent });
        }
        return null;
      }

      case "resolve_approval": {
        this.approvalManager.resolveApproval(command.approvalId, command.decision);
        return null;
      }

      case "send_prompt": {
        this.enqueueTurn(
          command.threadId,
          command.text,
          command.driver,
          command.attachments,
        );
        return null;
      }

      case "artifact_update_state": {
        const updated = this.db.updateArtifactState(
          command.artifactId,
          command.uiState,
        );
        const event = this.db.appendEvent(command.threadId, "artifact_updated", {
          artifact: updated,
          origin: "user",
        });
        this.broadcast({ type: "event", event });
        return null;
      }

      case "artifact_update_source": {
        const updated = this.db.updateArtifact({
          artifactId: command.artifactId,
          title: command.title,
          sourceCode: command.sourceCode,
          uiState: command.uiState,
        });
        const event = this.db.appendEvent(command.threadId, "artifact_updated", {
          artifact: updated,
          origin: "user",
        });
        this.broadcast({ type: "event", event });
        return null;
      }

      case "artifact_collab_join": {
        this.collabHub?.join({
          artifactId: command.artifactId,
          participantId: command.participantId,
          displayName: command.displayName,
          color: command.color,
          role: command.role,
          socket: context?.socket,
        });
        return null;
      }

      case "artifact_collab_leave": {
        this.collabHub?.leave(command.artifactId, command.participantId);
        return null;
      }

      case "artifact_collab_presence": {
        this.collabHub?.updatePresence({
          artifactId: command.artifactId,
          participantId: command.participantId,
          status: command.status,
          cursor: command.cursor,
        });
        return null;
      }

      case "schedule_toggle": {
        this.scheduler?.toggle(command.scheduleId, command.enabled);
        return null;
      }

      default:
        return {
          type: "error",
          requestId: command.requestId,
          code: "UNSUPPORTED_COMMAND",
          message: `Command ${command.type} will be enabled in upcoming phases.`,
        };
    }
  }

  /**
   * Handles callbacks arriving from spawned BYO CLIs via the Karli MCP stdio bridge.
   */
  async handleMcpCallback(input: {
    action: string;
    threadId: string;
    runId: string;
    params: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    const { action, threadId, runId, params } = input;
    const active = this.activeRuns.get(threadId);

    switch (action) {
      case "send_message": {
        if (active?.abortController.signal.aborted) {
          return { ok: false, aborted: true };
        }
        const text = String(params.text ?? "").trim();
        if (!text) return { ok: false };
        const driver = active?.driver ?? this.db.getThread(threadId)?.activeDriver ?? "direct-api";
        const isProactive = Boolean(params.proactive) || Boolean(active?.proactive);
        const event = this.db.appendEvent(threadId, "karli_message", {
          text,
          driver,
          artifactId: typeof params.artifactId === "string" ? params.artifactId : undefined,
          proactive: isProactive,
        });
        if (active) {
          active.messagesSentViaMcp += 1;
          active.sentMcpTexts.push(text);
        }
        this.broadcast({ type: "event", event });
        return { ok: true, seq: event.seq };
      }

      case "no_reply": {
        if (active) active.silent = true;
        return { ok: true };
      }

      case "memory_read":
        return this.memory.read(
          (params.file as KarliMemoryFile | undefined) ?? "MEMORY.md",
          typeof params.spaceId === "string" ? params.spaceId : null,
        );

      case "memory_write":
        return this.memory.write(
          (params.file as KarliMemoryFile) ?? "MEMORY.md",
          String(params.content ?? ""),
          params.mode === "replace" ? "replace" : "append",
          typeof params.spaceId === "string" ? params.spaceId : null,
        );

      case "memory_search":
        return this.memory.search(String(params.query ?? ""));

      case "space_list":
        this.memory.ensureSpaceMemories();
        return { spaces: this.db.listSpaces() };

      case "space_create": {
        const name = String(params.name ?? "").trim();
        if (!name) return { error: "name is required" };
        const space = this.db.createSpace({
          name,
          description:
            typeof params.description === "string" ? params.description : "",
          color: typeof params.color === "string" ? params.color : undefined,
          computerLabel:
            typeof params.computerLabel === "string"
              ? params.computerLabel
              : undefined,
        });
        this.memory.ensureSpaceMemories([space]);
        if (typeof params.seedMemory === "string" && params.seedMemory.trim()) {
          this.memory.write("MEMORY.md", params.seedMemory.trim(), "append", space.id);
        }
        // Keep Main MEMORY.md space index fresh
        this.memory.write(
          "MEMORY.md",
          `- Space created: **${space.name}** (${space.id}) — ${space.description || space.computerLabel}`,
          "append",
        );
        this.broadcast({ type: "app_state_sync", spaces: this.db.listSpaces() });
        return { space };
      }

      case "space_get": {
        const spaceId = String(params.spaceId ?? "");
        const space = this.db.getSpace(spaceId);
        if (!space) return { error: "Space not found" };
        return {
          space,
          memory: this.memory.read("MEMORY.md", space.id),
        };
      }

      case "artifact_create": {
        const teamId = typeof params.teamId === "string" && params.teamId ? params.teamId : null;
        const artifact = this.db.createArtifact({
          threadId,
          title: String(params.title ?? "Untitled Artifact"),
          kind: (params.kind as Artifact["kind"]) ?? "html",
          category:
            typeof params.category === "string"
              ? (params.category as ArtifactCategory)
              : undefined,
          sourceCode: String(params.sourceCode ?? ""),
          uiState:
            typeof params.uiState === "object" && params.uiState !== null
              ? (params.uiState as Record<string, unknown>)
              : {},
          teamId,
          sharedWithTeam: Boolean(teamId),
          createdByName: "Karli",
        });
        this.collabHub?.markKarliEditing(artifact.id, true);
        const event = this.db.appendEvent(threadId, "artifact_updated", { artifact });
        this.broadcast({ type: "event", event });
        setTimeout(() => this.collabHub?.markKarliEditing(artifact.id, false), 1500);
        return {
          id: artifact.id,
          version: artifact.version,
          title: artifact.title,
          category: artifact.category,
          shareCode: artifact.shareCode,
        };
      }

      case "artifact_update": {
        const artifactId = String(params.artifactId ?? "");
        const existing = this.db.getArtifact(artifactId);
        if (!existing) {
          return { error: "Artifact not found", id: artifactId };
        }
        this.collabHub?.markKarliEditing(artifactId, true);
        const nextSourceCode =
          typeof params.sourceCode === "string" && params.sourceCode.length > 0
            ? params.sourceCode
            : existing.sourceCode;
        const nextUiState =
          typeof params.uiState === "object" && params.uiState !== null
            ? { ...existing.uiState, ...(params.uiState as Record<string, unknown>) }
            : existing.uiState;
        const artifact = this.db.updateArtifact({
          artifactId,
          title: typeof params.title === "string" ? params.title : undefined,
          category:
            typeof params.category === "string"
              ? (params.category as ArtifactCategory)
              : undefined,
          sourceCode: nextSourceCode,
          uiState: nextUiState,
        });
        const event = this.db.appendEvent(threadId, "artifact_updated", { artifact });
        this.broadcast({ type: "event", event });

        // Optionally reply to / resolve a spatial comment pin and clear working indicators
        const reply =
          typeof params.commentReply === "object" && params.commentReply !== null
            ? (params.commentReply as { commentId?: string; body?: string; resolve?: boolean })
            : null;
        let commentsChanged = false;
        if (reply?.commentId && reply.body) {
          this.db.updateArtifactComment(reply.commentId, {
            addReply: { authorName: "Karli", authorColor: "#0e9f84", body: reply.body },
            resolved: typeof reply.resolve === "boolean" ? reply.resolve : undefined,
            aiStatus: "done",
          });
          commentsChanged = true;
        }
        const currentComments = this.db.listArtifactComments(artifactId);
        for (const c of currentComments) {
          if (c.aiStatus === "working" || c.aiStatus === "queued") {
            this.db.updateArtifactComment(c.id, { aiStatus: "done" });
            commentsChanged = true;
          }
        }
        if (commentsChanged) {
          this.broadcast({
            type: "artifact_comments",
            artifactId,
            comments: this.db.listArtifactComments(artifactId),
          });
        }

        setTimeout(() => this.collabHub?.markKarliEditing(artifact.id, false), 1500);
        return {
          id: artifact.id,
          version: artifact.version,
          title: artifact.title,
          category: artifact.category,
        };
      }

      case "sheet_read": {
        const artifact = this.db.getArtifact(String(params.artifactId ?? ""));
        if (!artifact) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        return sheetRead(artifact.uiState, payload);
      }

      case "sheet_update": {
        const artifactId = String(params.artifactId ?? "");
        const existing = this.db.getArtifact(artifactId);
        if (!existing) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        const result = sheetUpdate(existing.uiState, payload);
        if (!result.ok) return result.response;
        this.collabHub?.markKarliEditing(artifactId, true);
        const artifact = this.db.updateArtifact({
          artifactId,
          sourceCode: existing.sourceCode,
          uiState: result.uiState,
        });
        // The sheet may belong to another chat than the one Karli is working in.
        const event = this.db.appendEvent(threadId || existing.threadId, "artifact_updated", { artifact });
        this.broadcast({ type: "event", event });
        setTimeout(() => this.collabHub?.markKarliEditing(artifactId, false), 1500);
        return result.response;
      }

      case "data_read": {
        const artifact = this.db.getArtifact(String(params.artifactId ?? ""));
        if (!artifact) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        return dataRead(artifact, payload, (id) => this.db.getArtifact(id));
      }

      case "data_update": {
        const artifactId = String(params.artifactId ?? "");
        const existing = this.db.getArtifact(artifactId);
        if (!existing) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        const result = dataUpdate(existing, payload);
        if (!result.ok) return result.response;
        this.collabHub?.markKarliEditing(artifactId, true);
        const artifact = this.db.updateArtifact({
          artifactId,
          sourceCode: existing.sourceCode,
          uiState: result.uiState,
        });
        // The dashboard may belong to another chat than the one Karli is working in.
        const event = this.db.appendEvent(threadId || existing.threadId, "artifact_updated", { artifact });
        this.broadcast({ type: "event", event });
        setTimeout(() => this.collabHub?.markKarliEditing(artifactId, false), 1500);
        return result.response;
      }

      case "design_read": {
        const artifact = this.db.getArtifact(String(params.artifactId ?? ""));
        if (!artifact) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        return designReadArtifact(artifact, payload);
      }

      case "design_update": {
        const artifactId = String(params.artifactId ?? "");
        const existing = this.db.getArtifact(artifactId);
        if (!existing) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        const result = designUpdateArtifact(existing, payload);
        if (!result.ok) return result.response;
        this.collabHub?.markKarliEditing(artifactId, true);
        const artifact = this.db.updateArtifact({
          artifactId,
          sourceCode: existing.sourceCode,
          uiState: result.uiState,
        });
        const event = this.db.appendEvent(threadId || existing.threadId, "artifact_updated", { artifact });
        this.broadcast({ type: "event", event });
        setTimeout(() => this.collabHub?.markKarliEditing(artifactId, false), 1500);
        return result.response;
      }

      case "app_read": {
        const artifact = this.db.getArtifact(String(params.artifactId ?? ""));
        if (!artifact) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        return appReadArtifact(artifact, payload);
      }

      case "app_update": {
        const artifactId = String(params.artifactId ?? "");
        const existing = this.db.getArtifact(artifactId);
        if (!existing) return { refusal: "noSuchArtifact", detail: "There is no artifact with that id." };
        const payload = (typeof params.payload === "object" && params.payload !== null ? params.payload : {}) as Record<string, unknown>;
        const result = appUpdateArtifact(existing, payload);
        if (!result.ok) return result.response;
        this.collabHub?.markKarliEditing(artifactId, true);
        const artifact = this.db.updateArtifact({
          artifactId,
          title: result.title,
          sourceCode: result.sourceCode,
          uiState: result.uiState,
        });
        const event = this.db.appendEvent(threadId || existing.threadId, "artifact_updated", { artifact });
        this.broadcast({ type: "event", event });
        setTimeout(() => this.collabHub?.markKarliEditing(artifactId, false), 1500);
        return result.response;
      }

      case "artifact_get": {
        const artifact = this.db.getArtifact(String(params.artifactId ?? ""));
        if (!artifact) return { found: false };
        const comments = this.db.listArtifactComments(artifact.id);
        return {
          found: true,
          artifact,
          comments,
        };
      }

      case "artifact_list": {
        const list =
          params.scope === "all"
            ? this.db.listAllArtifacts()
            : this.db.listArtifacts(threadId);
        const artifacts = list.map((a) => ({
          id: a.id,
          title: a.title,
          kind: a.kind,
          category: a.category,
          version: a.version,
          teamId: a.teamId,
          shareCode: a.shareCode,
        }));
        return { artifacts };
      }

      case "sandbox_exec": {
        const command = String(params.command ?? "");
        const startEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "karli_exec",
          label: `Running \`${command.slice(0, 60)}\``,
          state: "running",
        });
        this.broadcast({ type: "event", event: startEvent });

        const vcStatus = this.virtualComputer
          ? await this.virtualComputer.getStatus()
          : null;
        const canRunInLinuxVm =
          this.virtualComputer &&
          vcStatus?.mode === "linux-vm" &&
          (vcStatus.state === "running" || vcStatus.runtime !== null);
        const result = canRunInLinuxVm
          ? await this.virtualComputer!.execInLinuxVm(command, {
              cwd: typeof params.cwd === "string" ? params.cwd : undefined,
              timeoutMs:
                typeof params.timeoutMs === "number" ? params.timeoutMs : undefined,
            })
          : await this.sandbox.exec(command, {
              cwd: typeof params.cwd === "string" ? params.cwd : undefined,
              timeoutMs:
                typeof params.timeoutMs === "number" ? params.timeoutMs : undefined,
            });

        const safeStdout = this.vault ? this.vault.redactSecrets(result.stdout) : result.stdout;
        const safeStderr = this.vault ? this.vault.redactSecrets(result.stderr) : result.stderr;
        const safeResult = { ...result, stdout: safeStdout, stderr: safeStderr };

        const endEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "karli_exec",
          label:
            safeResult.exitCode === 0
              ? `Ran \`${command.slice(0, 60)}\``
              : `Command failed (${safeResult.exitCode})`,
          state: safeResult.exitCode === 0 ? "completed" : "failed",
          detail: (safeResult.stdout || safeResult.stderr || "(no output)").slice(0, 4000),
        });
        this.broadcast({ type: "event", event: endEvent });
        return safeResult as unknown as Record<string, unknown>;
      }

      case "sandbox_read_file": {
        const relPath = String(params.path ?? "");
        const content = await this.sandbox.readFile(relPath);
        return { path: relPath, content };
      }

      case "sandbox_write_file": {
        const relPath = String(params.path ?? "");
        const res = await this.sandbox.writeFile(relPath, String(params.content ?? ""));
        return res;
      }

      case "sandbox_list_files": {
        const entries = await this.sandbox.listFiles(
          typeof params.path === "string" ? params.path : ".",
        );
        return { entries };
      }

      case "schedule_create": {
        if (!this.scheduler) {
          throw new Error("Scheduler is not attached on this host");
        }
        const schedule = this.scheduler.create({
          threadId: threadId || null,
          name: String(params.name ?? "Scheduled task"),
          goal: String(params.goal ?? ""),
          cronExpression:
            typeof params.cronExpression === "string" ? params.cronExpression : null,
          runAt: typeof params.runAt === "string" ? params.runAt : null,
          timezone: typeof params.timezone === "string" ? params.timezone : undefined,
          misfirePolicy:
            params.misfirePolicy === "skip" ? ("skip" as MisfirePolicy) : "run_once",
        });
        this.broadcast({
          type: "app_state_sync",
          schedules: this.db.listSchedules(),
        });
        return {
          id: schedule.id,
          name: schedule.name,
          nextRunAt: schedule.nextRunAt ?? null,
        };
      }

      case "schedule_list": {
        const schedules = this.db.listSchedules().map((s) => ({
          id: s.id,
          name: s.name,
          cronExpression: s.cronExpression ?? null,
          runAt: s.runAt ?? null,
          enabled: s.enabled,
          nextRunAt: s.nextRunAt ?? null,
        }));
        return { schedules };
      }

      case "schedule_toggle": {
        if (!this.scheduler) {
          throw new Error("Scheduler is not attached on this host");
        }
        const updated = this.scheduler.toggle(
          String(params.scheduleId ?? ""),
          Boolean(params.enabled),
        );
        this.broadcast({
          type: "app_state_sync",
          schedules: this.db.listSchedules(),
        });
        return { ok: Boolean(updated), enabled: updated?.enabled };
      }

      case "schedule_run_now": {
        if (!this.scheduler) {
          throw new Error("Scheduler is not attached on this host");
        }
        const updated = await this.scheduler.runNow(String(params.scheduleId ?? ""));
        this.broadcast({
          type: "app_state_sync",
          schedules: this.db.listSchedules(),
        });
        return { ok: Boolean(updated) };
      }

      case "schedule_delete": {
        const ok = this.db.deleteSchedule(String(params.scheduleId ?? ""));
        this.broadcast({
          type: "app_state_sync",
          schedules: this.db.listSchedules(),
        });
        return { ok };
      }

      case "thread_create": {
        const settings = this.db.getModelRoutingSettings();
        const driver =
          typeof params.driver === "string"
            ? (params.driver as AgentDriverId)
            : settings.primary.driver;
        const created = this.db.createThread({
          hostId: this.hostId ?? null,
          title:
            typeof params.title === "string" && params.title.trim()
              ? params.title.trim()
              : "New conversation",
          activeDriver: driver,
        });
        this.broadcast({
          type: "app_state_sync",
          threads: this.db.listThreads(),
          ...(params.switchTo ? { selectThreadId: created.id, openPage: "chat" as const } : {}),
        });
        return {
          id: created.id,
          title: created.title,
          activeDriver: created.activeDriver,
        };
      }

      case "thread_list": {
        return {
          threads: this.db.listThreads().map((t) => ({
            id: t.id,
            title: t.title,
            activeDriver: t.activeDriver,
            updatedAt: t.updatedAt,
          })),
        };
      }

      case "thread_rename": {
        const targetId =
          typeof params.threadId === "string" && params.threadId
            ? params.threadId
            : threadId;
        const title = String(params.title ?? "").trim();
        if (!targetId || !title) {
          throw new Error("threadId and title are required");
        }
        this.db.updateThreadTitle(targetId, title);
        this.broadcast({
          type: "app_state_sync",
          threads: this.db.listThreads(),
        });
        return { ok: true, threadId: targetId, title };
      }

      case "thread_switch": {
        const targetId = String(params.threadId ?? "");
        const exists = this.db.getThread(targetId);
        if (!exists) {
          throw new Error(`Thread not found: ${targetId}`);
        }
        this.broadcast({
          type: "app_state_sync",
          selectThreadId: targetId,
          openPage: "chat",
        });
        return { ok: true, threadId: targetId };
      }

      case "thread_switch_driver": {
        const targetId =
          typeof params.threadId === "string" && params.threadId
            ? params.threadId
            : threadId;
        const driver = String(params.driver ?? "claude-code") as AgentDriverId;
        this.db.updateThreadDriver(targetId, driver);
        this.broadcast({
          type: "app_state_sync",
          threads: this.db.listThreads(),
        });
        return { ok: true, threadId: targetId, driver };
      }

      case "settings_get": {
        const [detectedAgents, modelSettings] = await Promise.all([
          this.detectAgents(),
          Promise.resolve(this.db.getModelRoutingSettings()),
        ]);
        return {
          modelSettings,
          detectedAgents,
          activeSandboxTier: this.sandbox.tier,
        };
      }

      case "settings_update_models": {
        const current = this.db.getModelRoutingSettings();
        const next = ModelRoutingSettingsSchema.parse({
          primary:
            typeof params.primary === "object" && params.primary !== null
              ? (params.primary as ModelSlot)
              : current.primary,
          secondary:
            params.secondary === undefined
              ? current.secondary
              : params.secondary === null
                ? null
                : (params.secondary as ModelSlot),
          tertiary:
            params.tertiary === undefined
              ? current.tertiary
              : params.tertiary === null
                ? null
                : (params.tertiary as ModelSlot),
          autoFallback:
            typeof params.autoFallback === "boolean"
              ? params.autoFallback
              : current.autoFallback,
        });
        const saved = this.db.saveModelRoutingSettings(next);
        this.broadcast({
          type: "app_state_sync",
          modelSettings: saved,
        });
        return { ok: true, settings: saved };
      }

      case "ui_navigate": {
        const openPage =
          params.page === "settings" ||
          params.page === "chat" ||
          params.page === "plugins" ||
          params.page === "artifacts" ||
          params.page === "schedules"
            ? params.page
            : undefined;
        const openArtifactId =
          params.artifactId === null
            ? null
            : typeof params.artifactId === "string"
              ? params.artifactId
              : undefined;
        this.broadcast({
          type: "app_state_sync",
          ...(openPage ? { openPage } : {}),
          ...(openArtifactId !== undefined ? { openArtifactId } : {}),
        });
        return { ok: true };
      }

      case "computer_status": {
        if (!this.virtualComputer) {
          return { mode: "local-workspace", state: "running" };
        }
        return (await this.virtualComputer.getStatus()) as unknown as Record<string, unknown>;
      }

      case "computer_desktop": {
        if (!this.virtualComputer) {
          throw new Error("Virtual computer is not configured on this host");
        }
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        const startEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "agent_desktop",
          label: `Using computer (${args[0] ?? "snapshot"})…`,
          state: "running",
        });
        this.broadcast({ type: "event", event: startEvent });
        const result = await this.virtualComputer.runAgentDesktop(args);
        const safeResult = {
          ...result,
          stdout: this.vault ? this.vault.redactSecrets(result.stdout) : result.stdout,
          stderr: this.vault ? this.vault.redactSecrets(result.stderr) : result.stderr,
        };
        const endEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "agent_desktop",
          label: safeResult.exitCode === 0 ? "Desktop action complete" : "Desktop action failed",
          state: safeResult.exitCode === 0 ? "completed" : "failed",
        });
        this.broadcast({ type: "event", event: endEvent });
        return safeResult as unknown as Record<string, unknown>;
      }

      case "computer_browser": {
        if (!this.virtualComputer) {
          throw new Error("Virtual computer is not configured on this host");
        }
        const args = Array.isArray(params.args) ? params.args.map(String) : [];
        const startEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "browse",
          label: "Browsing…",
          state: "running",
        });
        this.broadcast({ type: "event", event: startEvent });
        const result = await this.virtualComputer.runAgentBrowser(args, threadId || undefined);
        const safeResult = {
          ...result,
          stdout: this.vault ? this.vault.redactSecrets(result.stdout) : result.stdout,
          stderr: this.vault ? this.vault.redactSecrets(result.stderr) : result.stderr,
        };
        const endEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "browse",
          label: safeResult.exitCode === 0 ? "Finished browsing" : "Browser action failed",
          state: safeResult.exitCode === 0 ? "completed" : "failed",
        });
        this.broadcast({ type: "event", event: endEvent });
        return safeResult as unknown as Record<string, unknown>;
      }

      case "computer_request_sign_in": {
        if (!this.virtualComputer) {
          throw new Error("Virtual computer is not configured on this host");
        }
        const rawUrl = String(params.url ?? "").trim();
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(rawUrl);
        } catch {
          throw new Error("A valid http(s) sign-in URL is required.");
        }
        if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
          throw new Error("Sign-in URL must use http or https.");
        }

        const service =
          typeof params.service === "string" && params.service.trim()
            ? params.service.trim()
            : parsedUrl.hostname;
        const reason =
          typeof params.reason === "string" && params.reason.trim()
            ? params.reason.trim()
            : `Sign in to ${service} in Karli's Computer so this chat can continue.`;

        const startEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "sign_in",
          label: `Waiting for you to sign in to ${service}…`,
          state: "running",
        });
        this.broadcast({ type: "event", event: startEvent });

        const openResult = await this.virtualComputer.openSignInPage(parsedUrl.toString(), threadId);
        if (openResult.exitCode !== 0 || openResult.timedOut) {
          const failEvent = this.db.appendEvent(threadId, "tool_status", {
            runId: runId || "mcp",
            toolName: "sign_in",
            label: `Could not open ${service} sign-in`,
            state: "failed",
          });
          this.broadcast({ type: "event", event: failEvent });
          return {
            ok: false,
            status: "open_failed",
            stderr: openResult.stderr || "Could not open sign-in page in Linux Virtual Computer.",
          };
        }

        const request: ComputerSignInRequest = {
          requestId: crypto.randomUUID(),
          threadId,
          url: parsedUrl.toString(),
          service,
          reason,
          createdAt: new Date().toISOString(),
        };
        const computerStatus = await this.virtualComputer.getStatus();

        const outcome = await new Promise<{ completed: boolean }>((resolvePromise) => {
          const timer = setTimeout(() => {
            this.pendingSignIns.delete(request.requestId);
            void this.virtualComputer?.setHumanControl(false);
            void this.virtualComputer?.getStatus().then((status) => {
              this.broadcast({
                type: "app_state_sync",
                signInRequest: null,
                computerStatus: status,
              });
            });
            resolvePromise({ completed: false });
          }, 10 * 60 * 1000);

          this.pendingSignIns.set(request.requestId, {
            request,
            resolve: (res) => {
              clearTimeout(timer);
              resolvePromise(res);
            },
          });

          this.broadcast({
            type: "app_state_sync",
            signInRequest: request,
            computerStatus,
          });
        });

        const endEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "sign_in",
          label: outcome.completed ? `Signed in to ${service}` : `Sign-in cancelled (${service})`,
          state: outcome.completed ? "completed" : "failed",
        });
        this.broadcast({ type: "event", event: endEvent });

        return {
          ok: outcome.completed,
          status: outcome.completed ? "signed_in" : "cancelled_or_timed_out",
          service,
          url: parsedUrl.toString(),
        };
      }

      case "secret_list": {
        return { secrets: this.vault ? this.vault.list() : [] };
      }

      case "secret_request": {
        const name = String(params.name ?? "").trim();
        const reason = String(params.reason ?? "Karli requested a credential").trim();
        if (!name) throw new Error("Secret name is required");
        const request: PendingSecretRequest = {
          requestId: crypto.randomUUID(),
          name,
          service: typeof params.service === "string" ? params.service : "",
          reason,
          category: (params.category as SecretCategory | undefined) ?? "password",
          usernameHint:
            typeof params.usernameHint === "string" ? params.usernameHint : undefined,
          createdAt: new Date().toISOString(),
        };

        const outcome = await new Promise<{ saved: boolean }>((resolvePromise) => {
          const timer = setTimeout(() => {
            this.pendingSecretRequests.delete(request.requestId);
            this.broadcast({ type: "app_state_sync", secretRequest: null });
            resolvePromise({ saved: false });
          }, 5 * 60 * 1000);

          this.pendingSecretRequests.set(request.requestId, {
            request,
            resolve: (res) => {
              clearTimeout(timer);
              resolvePromise(res);
            },
          });

          this.broadcast({ type: "app_state_sync", secretRequest: request });
        });

        return {
          ok: outcome.saved,
          status: outcome.saved ? "stored_in_vault" : "cancelled_or_timed_out",
          name,
        };
      }

      case "request_approval": {
        const actionName = String(params.action ?? "").trim() || "sensitive_action";
        const title = String(params.title ?? "").trim() || actionName;
        const description = String(params.description ?? "").trim() || title;
        const target =
          typeof params.target === "string" && params.target.trim()
            ? params.target.trim()
            : undefined;
        const rawRisk = String(params.risk ?? "medium");
        const risk: ApprovalRiskLevel =
          rawRisk === "low" || rawRisk === "high" ? rawRisk : "medium";
        const rawCategory = String(params.category ?? "external");
        const category: ApprovalCategory =
          rawCategory === "communication" ||
          rawCategory === "purchase" ||
          rawCategory === "destructive" ||
          rawCategory === "system"
            ? rawCategory
            : "external";
        const details =
          params.details && typeof params.details === "object"
            ? Object.fromEntries(
                Object.entries(params.details as Record<string, unknown>).map(([k, v]) => [
                  k,
                  String(v ?? ""),
                ]),
              )
            : undefined;

        const statusEv = this.db.appendEvent(threadId, "tool_status", {
          runId,
          toolName: "karli_request_approval",
          label: `Waiting for approval: ${title}`,
          state: "running",
        });
        this.broadcast({ type: "event", event: statusEv });

        const resolved = await this.approvalManager.requestApproval({
          threadId,
          action: actionName,
          title,
          description,
          target,
          risk,
          category,
          details,
        });

        const approved =
          resolved.status === "approved" || resolved.status === "approved_for_thread";

        const doneEv = this.db.appendEvent(threadId, "tool_status", {
          runId,
          toolName: "karli_request_approval",
          label: approved ? `Approved: ${title}` : `Not approved: ${title}`,
          state: "completed",
        });
        this.broadcast({ type: "event", event: doneEv });

        return {
          approved,
          status: resolved.status,
          approvalId: resolved.id,
        };
      }

      case "plugin_list": {
        return { plugins: this.db.listPlugins() };
      }

      case "skill_list": {
        return {
          skills: this.skills.list().map((s) => ({
            slug: s.slug,
            name: s.name,
            description: s.description,
            version: s.version,
            updatedAt: s.updatedAt,
          })),
        };
      }

      case "skill_read": {
        const name = String(params.name ?? "").trim();
        const found = name ? this.skills.read(name) : null;
        if (!found) return { found: false };
        return {
          found: true,
          slug: found.slug,
          name: found.name,
          description: found.description,
          version: found.version,
          content: found.content,
        };
      }

      case "skill_save": {
        const saved = this.skills.save({
          slug: String(params.slug ?? ""),
          name: String(params.name ?? ""),
          description: String(params.description ?? ""),
          instructions: String(params.instructions ?? ""),
          triggers: Array.isArray(params.triggers)
            ? params.triggers.map(String)
            : undefined,
        });
        const statusEvent = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: "skill_save",
          label: `Saved skill: ${saved.name} (v${saved.version})`,
          state: "completed",
        });
        this.broadcast({ type: "event", event: statusEvent });
        return {
          ok: true,
          slug: saved.slug,
          name: saved.name,
          version: saved.version,
          path: saved.path,
        };
      }

      case "mac_app_action": {
        const rawApp = String(params.app ?? "").trim().toLowerCase();
        const validApps: MacConnectorApp[] = [
          "notes",
          "reminders",
          "calendar",
          "mail",
          "messages",
        ];
        if (!validApps.includes(rawApp as MacConnectorApp)) {
          return {
            ok: false,
            error: `Unknown macOS app "${rawApp}". Expected one of: ${validApps.join(", ")}.`,
          };
        }
        const macApp = rawApp as MacConnectorApp;
        const macAction = String(params.action ?? "").trim();
        const actionParams =
          params.params && typeof params.params === "object" && !Array.isArray(params.params)
            ? (params.params as Record<string, unknown>)
            : {};

        const startEv = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: `mac_${macApp}`,
          label: `Apple ${macApp.charAt(0).toUpperCase() + macApp.slice(1)} · ${macAction || "action"}…`,
          state: "running",
        });
        this.broadcast({ type: "event", event: startEv });

        const result = await runMacConnector(macApp, macAction, actionParams);
        const endEv = this.db.appendEvent(threadId, "tool_status", {
          runId: runId || "mcp",
          toolName: `mac_${macApp}`,
          label: result.ok
            ? `Apple ${macApp.charAt(0).toUpperCase() + macApp.slice(1)} · ${macAction}`
            : `Apple ${macApp.charAt(0).toUpperCase() + macApp.slice(1)} · permission or action error`,
          state: result.ok ? "completed" : "failed",
        });
        this.broadcast({ type: "event", event: endEv });
        return result as unknown as Record<string, unknown>;
      }

      default:
        throw new Error(`Unknown MCP callback action: ${action}`);
    }
  }

  /**
   * Automatically compacts older messages in a thread into `threads.summary` so
   * the Main Chat can run endlessly without overflowing context or losing preferences.
   */
  compactThreadIfNeeded(threadId: string, force = false): CompactionResult {
    const state = this.db.getThreadCompactionState(threadId);
    const events = this.db.getEventsSince(threadId, 0);
    const result = compactConversationEvents({
      existingSummary: state.summary,
      compactedThroughSeq: state.compactedThroughSeq,
      events,
      force,
    });

    if (result.compacted) {
      this.db.updateThreadSummary(threadId, result.summary, result.compactedThroughSeq);
      // Reset persisted CLI sessions so the next turn picks up the clean compacted summary
      this.db.clearThreadCliSession(threadId);
      if (result.dailyNote) {
        this.memory.write("daily", result.dailyNote, "append");
      }
      this.broadcast({ type: "app_state_sync", threads: this.db.listThreads() });
    }

    return result;
  }

  /**
   * Queues a proactive scheduled turn on the target thread's serialized lane
   * so it never collides with an active user message.
   */
  triggerScheduledRun(schedule: Schedule): Promise<void> {
    const targetThreadId =
      schedule.threadId ?? this.ensureDefaultThread(schedule.hostId).id;
    const prev = this.threadQueues.get(targetThreadId) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(() => this.runScheduledTurn(targetThreadId, schedule));
    this.threadQueues.set(targetThreadId, next);
    return next;
  }

  private buildCandidateChain(
    driverId: AgentDriverId,
  ): Array<{ driver: AgentDriverId; model?: string; tier: string }> {
    const settings = this.db.getModelRoutingSettings();
    const resolveModelForDriver = (targetDriver: AgentDriverId): string | undefined => {
      const slots = [settings.primary, settings.secondary, settings.tertiary];
      return slots.find((slot) => slot?.driver === targetDriver)?.model;
    };

    const candidateChain: Array<{ driver: AgentDriverId; model?: string; tier: string }> = [
      { driver: driverId, model: resolveModelForDriver(driverId), tier: "primary" },
    ];

    if (settings.autoFallback && driverId === settings.primary.driver) {
      if (settings.secondary && settings.secondary.driver !== driverId) {
        candidateChain.push({
          driver: settings.secondary.driver,
          model: settings.secondary.model,
          tier: "secondary",
        });
      }
      if (
        settings.tertiary &&
        !candidateChain.some((c) => c.driver === settings.tertiary!.driver)
      ) {
        candidateChain.push({
          driver: settings.tertiary.driver,
          model: settings.tertiary.model,
          tier: "tertiary",
        });
      }
    }

    return candidateChain;
  }

  private async runScheduledTurn(threadId: string, schedule: Schedule): Promise<void> {
    const thread =
      this.db.getThread(threadId) ??
      this.db.createThread({
        id: threadId,
        hostId: schedule.hostId,
        activeDriver: "direct-api",
        title: schedule.name,
      });

    const settings = this.db.getModelRoutingSettings();
    const driverId: AgentDriverId =
      this.db.hasSavedModelRoutingSettings() && this.registry.get(settings.primary.driver)
        ? settings.primary.driver
        : thread.activeDriver;

    const candidateChain = this.buildCandidateChain(driverId);
    const firstCandidate = candidateChain[0]!;
    if (!this.registry.get(firstCandidate.driver)) return;

    const runId = crypto.randomUUID();
    const abortController = new AbortController();
    const activeRun: ActiveRun = {
      runId,
      driver: driverId,
      proactive: true,
      abortController,
      messagesSentViaMcp: 0,
      sentMcpTexts: [],
      silent: false,
      readyEmitted: false,
    };
    this.activeRuns.set(threadId, activeRun);

    const statusStartEvent = this.db.appendEvent(threadId, "tool_status", {
      runId,
      toolName: "schedule",
      label: `Running ${schedule.name}…`,
      state: "running",
    });
    this.broadcast({ type: "event", event: statusStartEvent });

    try {
      this.compactThreadIfNeeded(threadId);
      const compactionState = this.db.getThreadCompactionState(threadId);
      const history = this.db.getEventsSince(threadId, 0);
      let result: Awaited<ReturnType<NonNullable<ReturnType<AgentDriverRegistry["get"]>>["runTurn"]>> | null = null;
      let lastError: unknown = null;
      let executedDriverId: AgentDriverId = driverId;

      for (let i = 0; i < candidateChain.length; i += 1) {
        const candidate = candidateChain[i]!;
        const candidateDriver = this.registry.get(candidate.driver);
        if (!candidateDriver) continue;

        activeRun.driver = candidate.driver;
        executedDriverId = candidate.driver;

        if (i > 0) {
          const fallbackNotice = this.db.appendEvent(threadId, "system_notice", {
            level: "info",
            message: `Scheduled run "${schedule.name}" falling back to ${candidate.tier} model (${candidate.driver} · ${candidate.model ?? "default"})`,
          });
          this.broadcast({ type: "event", event: fallbackNotice });
        }

        try {
          result = await candidateDriver.runTurn({
            threadId,
            runId,
            prompt: schedule.goal,
            model: candidate.model,
            history,
            memoryContext: this.memory.getPromptContext(),
            skillsContext: this.skills.getPromptIndex(),
            threadSummary: compactionState.summary,
            resumeSessionId: null,
            workspaceDir: this.workspaceDir,
            mcpConfigPath: this.mcpConfigPath,
            proactive: true,
            signal: abortController.signal,
            callbacks: {
              onDelta: (delta) => {
                if (abortController.signal.aborted) return;
                this.broadcast({ type: "stream_delta", threadId, runId, delta });
              },
              onMessage: (text, opts) => {
                if (abortController.signal.aborted) return;
                activeRun.messagesSentViaMcp += 1;
                activeRun.sentMcpTexts.push(text);
                const msgEvent = this.db.appendEvent(threadId, "karli_message", {
                  text,
                  driver: candidate.driver,
                  artifactId: opts?.artifactId,
                  proactive: true,
                });
                this.broadcast({ type: "event", event: msgEvent });
              },
              onToolStatus: (status) => {
                if (abortController.signal.aborted) return;
                const statusEvent = this.db.appendEvent(threadId, "tool_status", {
                  runId,
                  toolName: status.toolName,
                  label: status.label,
                  state: status.state,
                  detail: status.detail,
                });
                this.broadcast({ type: "event", event: statusEvent });
              },
              onArtifact: (incoming) => {
                if (abortController.signal.aborted) return;
                const existing = this.db.getArtifact(incoming.id);
                const persisted = existing
                  ? this.db.updateArtifact({
                      artifactId: existing.id,
                      title: incoming.title,
                      category: incoming.category,
                      sourceCode: incoming.sourceCode,
                      uiState: incoming.uiState,
                    })
                  : this.db.createArtifact({
                      id: incoming.id,
                      threadId,
                      title: incoming.title,
                      kind: incoming.kind,
                      category: incoming.category,
                      sourceCode: incoming.sourceCode,
                      uiState: incoming.uiState,
                      teamId: incoming.teamId,
                      sharedWithTeam: incoming.sharedWithTeam,
                      createdByName: incoming.createdByName ?? "Karli",
                    });
                const artifactEvent = this.db.appendEvent(threadId, "artifact_updated", {
                  artifact: persisted,
                });
                this.broadcast({ type: "event", event: artifactEvent });
              },
              onNoReply: () => {
                activeRun.silent = true;
              },
            },
          });
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          if (abortController.signal.aborted) break;
        }
      }

      if (abortController.signal.aborted) {
        return;
      }

      if (lastError) {
        throw lastError;
      }

      const isSilent = activeRun.silent || Boolean(result?.silent);
      const scheduledFinalText = resolveFinalTextToEmit(activeRun, result);
      if (scheduledFinalText) {
        const finalEvent = this.db.appendEvent(threadId, "karli_message", {
          text: scheduledFinalText,
          driver: executedDriverId,
          proactive: true,
        });
        this.broadcast({ type: "event", event: finalEvent });
      }

      const firedEvent = this.db.appendEvent(threadId, "schedule_fired", {
        scheduleId: schedule.id,
        scheduleName: schedule.name,
        silent: isSilent,
      });
      this.broadcast({ type: "event", event: firedEvent });
      this.compactThreadIfNeeded(threadId);
    } catch (err) {
      if (!abortController.signal.aborted) {
        const notice = this.db.appendEvent(threadId, "system_notice", {
          level: "error",
          message: `Scheduled run "${schedule.name}" failed: ${err instanceof Error ? err.message : String(err)}`,
        });
        this.broadcast({ type: "event", event: notice });
      }
    } finally {
      if (!activeRun.readyEmitted && this.db.getThread(threadId)) {
        activeRun.readyEmitted = true;
        const doneEvent = this.db.appendEvent(threadId, "tool_status", {
          runId,
          toolName: "turn",
          label: "Ready",
          state: "completed",
        });
        this.broadcast({ type: "event", event: doneEvent });
      }
      if (this.activeRuns.get(threadId) === activeRun) {
        this.activeRuns.delete(threadId);
      }
    }
  }

  private enqueueTurn(
    threadId: string,
    prompt: string,
    overrideDriver?: AgentDriverId,
    attachments: TurnAttachment[] = [],
  ): void {
    let thread = this.db.getThread(threadId);
    if (!thread) {
      thread = this.db.createThread({
        id: threadId,
        activeDriver: overrideDriver ?? "direct-api",
        title: prompt.slice(0, 48),
      });
    } else if (thread.lastSeq === 0 && thread.title === "New conversation") {
      this.db.updateThreadTitle(threadId, prompt.slice(0, 48));
    }

    if (overrideDriver && overrideDriver !== thread.activeDriver) {
      this.db.updateThreadDriver(threadId, overrideDriver);
    }

    // Persist and broadcast user_message immediately before waiting on any active turn
    // so mid-run follow-ups appear in the chat stream without blocking.
    const userEvent = this.db.appendEvent(threadId, "user_message", {
      text: prompt,
      attachments,
    });
    this.broadcast({ type: "event", event: userEvent });

    const generation = this.threadRunGeneration.get(threadId) ?? 0;
    const queue = this.pendingTurns.get(threadId) ?? [];
    queue.push({
      prompt,
      overrideDriver,
      attachments,
      userEventId: userEvent.id,
      generation,
    });
    this.pendingTurns.set(threadId, queue);

    const prev = this.threadQueues.get(threadId) ?? Promise.resolve();
    const next: Promise<void> = prev
      .catch(() => undefined)
      .then(() => this.drainPendingTurns(threadId, generation))
      .finally(() => {
        if (this.threadQueues.get(threadId) === next) {
          this.threadQueues.delete(threadId);
        }
      });

    this.threadQueues.set(threadId, next);
  }

  private async drainPendingTurns(
    threadId: string,
    scheduledGeneration: number,
  ): Promise<void> {
    const currentGeneration = this.threadRunGeneration.get(threadId) ?? 0;
    if (currentGeneration !== scheduledGeneration) {
      return;
    }

    const queued = this.pendingTurns.get(threadId);
    if (!queued || queued.length === 0) {
      return;
    }

    const matching = queued.filter((item) => item.generation === currentGeneration);
    this.pendingTurns.delete(threadId);
    if (matching.length === 0) {
      return;
    }

    const combinedPrompt = matching.map((item) => item.prompt).join("\n\n");
    const combinedAttachments = matching.flatMap((item) => item.attachments);
    let overrideDriver: AgentDriverId | undefined;
    for (const item of matching) {
      if (item.overrideDriver) {
        overrideDriver = item.overrideDriver;
      }
    }

    await this.runTurn(threadId, combinedPrompt, overrideDriver, combinedAttachments, {
      persistedUserEventId: matching[matching.length - 1]!.userEventId,
      generation: currentGeneration,
    });
  }

  private async runTurn(
    threadId: string,
    prompt: string,
    overrideDriver?: AgentDriverId,
    attachments: TurnAttachment[] = [],
    options?: {
      persistedUserEventId?: string;
      generation?: number;
    },
  ): Promise<void> {
    if (
      options?.generation !== undefined &&
      (this.threadRunGeneration.get(threadId) ?? 0) !== options.generation
    ) {
      return;
    }

    let thread = this.db.getThread(threadId);
    if (!thread) {
      if (options?.persistedUserEventId) {
        return;
      }
      thread = this.db.createThread({
        id: threadId,
        activeDriver: overrideDriver ?? "direct-api",
        title: prompt.slice(0, 48),
      });
    } else if (
      !options?.persistedUserEventId &&
      thread.lastSeq === 0 &&
      thread.title === "New conversation"
    ) {
      this.db.updateThreadTitle(threadId, prompt.slice(0, 48));
    }

    const driverId = overrideDriver ?? thread.activeDriver;
    if (overrideDriver && overrideDriver !== thread.activeDriver) {
      this.db.updateThreadDriver(threadId, overrideDriver);
    }

    if (!options?.persistedUserEventId) {
      const userEvent = this.db.appendEvent(threadId, "user_message", {
        text: prompt,
        attachments,
      });
      this.broadcast({ type: "event", event: userEvent });
    }

    const candidateChain = this.buildCandidateChain(driverId);

    const firstCandidate = candidateChain[0]!;
    if (!this.registry.get(firstCandidate.driver)) {
      const errEvent = this.db.appendEvent(threadId, "system_notice", {
        level: "error",
        message: `Agent driver "${driverId}" is not registered on this host.`,
      });
      this.broadcast({ type: "event", event: errEvent });
      return;
    }

    const runId = crypto.randomUUID();
    const abortController = new AbortController();
    const activeRun: ActiveRun = {
      runId,
      driver: driverId,
      proactive: false,
      abortController,
      messagesSentViaMcp: 0,
      sentMcpTexts: [],
      silent: false,
      readyEmitted: false,
    };
    this.activeRuns.set(threadId, activeRun);

    const thinkingEvent = this.db.appendEvent(threadId, "tool_status", {
      runId,
      toolName: "thinking",
      label: "Active thinking…",
      state: "running",
    });
    this.broadcast({ type: "event", event: thinkingEvent });

    const threadArtifacts = this.db.listArtifacts(threadId);
    const artifactContextLines =
      threadArtifacts.length > 0
        ? [
            "",
            "[Active artifacts in this chat — call karli_artifact_get(artifact_id) before editing and karli_artifact_update(artifact_id, ui_state=...) to apply live edits:]",
            ...threadArtifacts.slice(0, 6).map((a) => {
              const openComments = this.db
                .listArtifactComments(a.id)
                .filter((c) => !c.resolved).length;
              return `- "${a.title}" (id: ${a.id}, category: ${a.category ?? a.kind}, v${a.version}${openComments > 0 ? `, ${openComments} open comment${openComments === 1 ? "" : "s"}` : ""})`;
            }),
          ]
        : [];

    const promptWithAttachments = [
      prompt,
      ...(attachments.length > 0
        ? [
            "",
            "[Attached files saved in workspace — you can read or inspect them directly:]",
            ...attachments.map(
              (a) =>
                `- ${a.name} (${a.mimeType}${a.sizeBytes !== undefined ? `, ${a.sizeBytes} bytes` : ""}): ${a.storagePath}`,
            ),
          ]
        : []),
      ...artifactContextLines,
    ].join("\n");

    try {
      // Keep long Main Chat sessions cleanly compacted before every turn
      this.compactThreadIfNeeded(threadId);
      let compactionState = this.db.getThreadCompactionState(threadId);
      const history = this.db.getEventsSince(threadId, 0);
      let result: Awaited<ReturnType<NonNullable<ReturnType<AgentDriverRegistry["get"]>>["runTurn"]>> | null = null;
      let lastError: unknown = null;
      let executedDriverId: AgentDriverId = driverId;

      for (let i = 0; i < candidateChain.length; i += 1) {
        const candidate = candidateChain[i]!;
        const candidateDriver = this.registry.get(candidate.driver);
        if (!candidateDriver) continue;

        activeRun.driver = candidate.driver;
        executedDriverId = candidate.driver;

        if (i > 0) {
          const fallbackNotice = this.db.appendEvent(threadId, "system_notice", {
            level: "info",
            message: `Falling back to ${candidate.tier} model (${candidate.driver} · ${candidate.model ?? "default"})`,
          });
          this.broadcast({ type: "event", event: fallbackNotice });
        }

        // Rotate persisted CLI sessions cleanly once they reach MAX_CLI_SESSION_TURNS
        let savedCliSession = this.db.getThreadCliSession(threadId, candidate.driver);
        if (savedCliSession && savedCliSession.turns >= MAX_CLI_SESSION_TURNS) {
          this.compactThreadIfNeeded(threadId, true);
          compactionState = this.db.getThreadCompactionState(threadId);
          this.db.clearThreadCliSession(threadId, candidate.driver);
          savedCliSession = null;
        }
        const prevTurns = savedCliSession?.turns ?? 0;

        try {
          result = await candidateDriver.runTurn({
            threadId,
            runId,
            prompt: promptWithAttachments,
            model: candidate.model,
            history,
            memoryContext: this.memory.getPromptContext(),
            skillsContext: this.skills.getPromptIndex(),
            threadSummary: compactionState.summary,
            resumeSessionId: savedCliSession?.sessionId ?? null,
            onSessionId: (sessionId) => {
              this.db.saveThreadCliSession(
                threadId,
                candidate.driver,
                sessionId,
                prevTurns + 1,
              );
            },
            workspaceDir: this.workspaceDir,
            mcpConfigPath: this.mcpConfigPath,
            signal: abortController.signal,
            callbacks: {
              onDelta: (delta) => {
                if (abortController.signal.aborted) return;
                this.broadcast({
                  type: "stream_delta",
                  threadId,
                  runId,
                  delta,
                });
              },
              onMessage: (text, opts) => {
                if (abortController.signal.aborted) return;
                activeRun.messagesSentViaMcp += 1;
                activeRun.sentMcpTexts.push(text);
                const msgEvent = this.db.appendEvent(threadId, "karli_message", {
                  text,
                  driver: candidate.driver,
                  artifactId: opts?.artifactId,
                  proactive: Boolean(opts?.proactive),
                });
                this.broadcast({ type: "event", event: msgEvent });
              },
              onToolStatus: (status) => {
                if (abortController.signal.aborted) return;
                const statusEvent = this.db.appendEvent(threadId, "tool_status", {
                  runId,
                  toolName: status.toolName,
                  label: status.label,
                  state: status.state,
                  detail: status.detail,
                });
                this.broadcast({ type: "event", event: statusEvent });
              },
              onArtifact: (incoming) => {
                if (abortController.signal.aborted) return;
                const existing = this.db.getArtifact(incoming.id);
                const persisted = existing
                  ? this.db.updateArtifact({
                      artifactId: existing.id,
                      title: incoming.title,
                      category: incoming.category,
                      sourceCode: incoming.sourceCode,
                      uiState: incoming.uiState,
                    })
                  : this.db.createArtifact({
                      id: incoming.id,
                      threadId,
                      title: incoming.title,
                      kind: incoming.kind,
                      category: incoming.category,
                      sourceCode: incoming.sourceCode,
                      uiState: incoming.uiState,
                      teamId: incoming.teamId,
                      sharedWithTeam: incoming.sharedWithTeam,
                      createdByName: incoming.createdByName ?? "Karli",
                    });
                const artifactEvent = this.db.appendEvent(threadId, "artifact_updated", {
                  artifact: persisted,
                });
                this.broadcast({ type: "event", event: artifactEvent });
              },
              onNoReply: () => {
                activeRun.silent = true;
              },
            },
          });
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          if (abortController.signal.aborted) break;
        }
      }

      if (abortController.signal.aborted) {
        return;
      }

      if (lastError) {
        throw lastError;
      }

      const finalTextToEmit = resolveFinalTextToEmit(activeRun, result);
      if (finalTextToEmit) {
        const finalEvent = this.db.appendEvent(threadId, "karli_message", {
          text: finalTextToEmit,
          driver: executedDriverId,
          proactive: false,
        });
        this.broadcast({ type: "event", event: finalEvent });
      }
      this.compactThreadIfNeeded(threadId);
    } catch (err) {
      if (!abortController.signal.aborted) {
        const notice = this.db.appendEvent(threadId, "system_notice", {
          level: "error",
          message: err instanceof Error ? err.message : String(err),
        });
        this.broadcast({ type: "event", event: notice });
      }
    } finally {
      if (!activeRun.readyEmitted && this.db.getThread(threadId)) {
        activeRun.readyEmitted = true;
        const doneEvent = this.db.appendEvent(threadId, "tool_status", {
          runId,
          toolName: "turn",
          label: "Ready",
          state: "completed",
        });
        this.broadcast({ type: "event", event: doneEvent });
      }
      if (this.activeRuns.get(threadId) === activeRun) {
        this.activeRuns.delete(threadId);
      }
    }
  }
}

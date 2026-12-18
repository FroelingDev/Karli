import { randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, hostname } from "node:os";
import { basename, extname, join, resolve, sep } from "node:path";
import type { KarliMemoryFile } from "@karli/agents";
import {
  buildArtifactSrcDoc,
  createArtifactTemplateSource,
} from "@karli/artifacts";
import {
  ArtifactAccessEntrySchema,
  ArtifactAccessLevelSchema,
  ArtifactCategorySchema,
  ArtifactKindSchema,
  ChannelCommandSchema,
  ModelRoutingSettingsSchema,
  TeamRoleSchema,
  VirtualComputerModeSchema,
  VirtualComputerScopeSchema,
  type AgentDriverId,
  type ArtifactAccessEntry,
  type ArtifactAccessLevel,
  type ArtifactCategory,
  type ChannelMessage,
  type HostOs,
  type MisfirePolicy,
  type SandboxTier,
  type SecretCategory,
  type TeamRole,
} from "@karli/protocol";
import {
  LinuxVirtualComputer,
  createSandboxProvider,
  detectAvailableSandboxTiers,
} from "@karli/sandbox";
import { WebSocketServer, type WebSocket } from "ws";
import { AvatarPipeline } from "./avatars/pipeline.js";
import { createAvatarProviderResolver } from "./avatars/resolve.js";
import { handleAvatarRequest } from "./avatars/routes.js";
import { AvatarStore } from "./avatars/store.js";
import { KarliSupabaseTunnel, loadOrCreateHostIdentity } from "./channel-tunnel.js";
import { ArtifactCollabHub, renderLiveCollabHtml } from "./collab-hub.js";
import { KarliMemoryStore } from "./memory/memory-store.js";
import { testMacConnectorAccess, type MacConnectorApp } from "./macos/connectors.js";
import { KarliOrchestrator } from "./orchestrator.js";
import {
  DEFAULT_COMPOSIO_PLUGIN_CONFIG,
  PLUGIN_CATALOG_TEMPLATES,
  buildComposioToolkitUrl,
} from "./plugins/catalog.js";
import { KarliScheduler } from "./scheduler.js";
import { KarliSecretsVault } from "./secrets/vault.js";
import { KarliDatabase } from "./storage/db.js";

export interface KarliDaemonOptions {
  port?: number;
  host?: string;
  authToken?: string;
  dataDir: string;
  workspaceDir?: string;
  hostId?: string;
  preferredSandboxTier?: SandboxTier;
  defaultDriver?: AgentDriverId;
  schedulerTickMs?: number;
}

export interface KarliDaemonInstance {
  port: number;
  url: string;
  wsUrl: string;
  hostId: string;
  orchestrator: KarliOrchestrator;
  scheduler: KarliScheduler;
  tunnel: KarliSupabaseTunnel;
  close(): Promise<void>;
}

function detectHostOs(): HostOs {
  if (process.platform === "darwin") return "macos";
  if (process.platform === "win32") return "windows";
  return "linux";
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

const ATTACHMENT_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".pdf": "application/pdf",
};

function serveAttachmentFile(
  req: IncomingMessage,
  res: ServerResponse,
  fullPath: string,
): void {
  const stat = statSync(fullPath);
  const size = stat.size;
  const contentType =
    ATTACHMENT_MIME_BY_EXT[extname(fullPath).toLowerCase()] ?? "application/octet-stream";
  const baseHeaders: Record<string, string | number> = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Range",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
  };

  const rangeHeader = typeof req.headers.range === "string" ? req.headers.range.trim() : "";
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (!match || (!match[1] && !match[2]) || size === 0) {
      res.writeHead(416, {
        ...baseHeaders,
        "Content-Range": `bytes */${size}`,
      });
      res.end();
      return;
    }

    let start: number;
    let end: number;
    if (!match[1] && match[2]) {
      const suffixLength = Number(match[2]);
      if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
        res.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${size}` });
        res.end();
        return;
      }
      start = Math.max(0, size - suffixLength);
      end = size - 1;
    } else {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || start > end) {
      res.writeHead(416, {
        ...baseHeaders,
        "Content-Range": `bytes */${size}`,
      });
      res.end();
      return;
    }

    res.writeHead(206, {
      ...baseHeaders,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": end - start + 1,
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(fullPath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    ...baseHeaders,
    "Content-Length": size,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(fullPath).pipe(res);
}

export async function startKarliDaemon(
  options: KarliDaemonOptions,
): Promise<KarliDaemonInstance> {
  const dataDir = options.dataDir;
  const workspaceDir = options.workspaceDir ?? join(dataDir, "workspace");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(workspaceDir, { recursive: true });

  const identity = await loadOrCreateHostIdentity(dataDir, options.hostId);
  const hostId = identity.hostId;

  const db = new KarliDatabase(join(dataDir, "karli.sqlite"));
  const memory = new KarliMemoryStore(dataDir, db);
  const vault = new KarliSecretsVault(dataDir);

  // Connect Composio gateway by default so users can add any SaaS app via Composio in 1 click
  db.ensureDefaultComposioPlugin();
  const hasStoredComposioKey = (): boolean =>
    vault.list().some((s) => s.name === "COMPOSIO_API_KEY");
  if (process.env.COMPOSIO_API_KEY?.trim() && !hasStoredComposioKey()) {
    vault.set({
      name: "COMPOSIO_API_KEY",
      value: process.env.COMPOSIO_API_KEY.trim(),
      category: "api-key",
      service: "Composio",
    });
  }

  const isComposioManagedByEnv = (): boolean =>
    Boolean(process.env.COMPOSIO_API_KEY?.trim());

  const isComposioReady = (): boolean =>
    Boolean(hasStoredComposioKey() || isComposioManagedByEnv());
  const preferredTier =
    options.preferredSandboxTier ??
    (process.env.KARLI_SANDBOX_TIER as SandboxTier | undefined) ??
    "local-workspace";
  const sandbox = await createSandboxProvider({
    preferredTier,
    workspaceDir,
    containerName: `karli-sandbox-${hostId.slice(0, 8)}`,
  });
  const virtualComputer = new LinuxVirtualComputer({
    workspaceDir,
    containerName: `karli-linux-${hostId.slice(0, 8)}`,
    initialMode: db.getVirtualComputerMode(),
    onLifecycleChange: () => {
      virtualComputer
        .getStatus()
        .then((status) => broadcast({ type: "app_state_sync", computerStatus: status }))
        .catch(() => undefined);
    },
  });
  const mcpToken = randomBytes(24).toString("hex");
  const sockets = new Set<WebSocket>();
  let tunnelRef: KarliSupabaseTunnel | null = null;

  const broadcast = (message: ChannelMessage) => {
    const serialized = JSON.stringify(message);
    for (const ws of sockets) {
      if (ws.readyState === ws.OPEN) {
        ws.send(serialized);
      }
    }
    tunnelRef?.broadcastMessage(message).catch(() => undefined);
  };

  const collabHub = new ArtifactCollabHub(broadcast);

  const orchestrator = new KarliOrchestrator({
    db,
    memory,
    sandbox,
    virtualComputer,
    vault,
    collabHub,
    dataDir,
    workspaceDir,
    broadcast,
  });

  const tunnel = new KarliSupabaseTunnel({
    hostId,
    os: detectHostOs(),
    keyPair: identity.keyPair,
    publicKeyBase64: identity.publicKeyBase64,
    onCommand: (command) => orchestrator.handleCommand(command),
    getHostMetadata: async () => {
      const [detectedAgents, sandboxTiers] = await Promise.all([
        orchestrator.detectAgents(),
        detectAvailableSandboxTiers(),
      ]);
      return {
        detectedAgents,
        capabilities: {
          sandboxTiers,
          supportsLanUpgrade: true,
          supportsMcp: true,
          supportsScheduler: true,
        },
      };
    },
  });
  tunnelRef = tunnel;

  const scheduler = new KarliScheduler({
    db,
    hostId,
    tickIntervalMs: options.schedulerTickMs,
    onTrigger: (schedule) => orchestrator.triggerScheduledRun(schedule),
  });
  orchestrator.attachScheduler(scheduler);

  let preferredByoDriver: AgentDriverId = options.defaultDriver ?? "direct-api";
  if (!options.defaultDriver && !process.env.VITEST) {
    const initialDetected = await orchestrator.detectAgents().catch(() => []);
    preferredByoDriver =
      (["claude-code", "gemini-cli", "codex-cli"] as const).find((id) =>
        initialDetected.some((a) => a.driver === id && a.authenticated),
      ) ?? "direct-api";
  }

  orchestrator.ensureDefaultThread(hostId, preferredByoDriver);

  const avatarStore = new AvatarStore(db.db, dataDir);
  const resolveAvatarProvider = createAvatarProviderResolver({
    getSecret: (name) => vault.reveal(name),
  });
  const avatarPipeline = new AvatarPipeline({
    store: avatarStore,
    resolveProvider: resolveAvatarProvider,
    onUpdate: (avatar) => broadcast({ type: "avatar_update", avatar }),
    onDelete: (avatarId) => broadcast({ type: "avatar_deleted", avatarId }),
    log: (message) => console.warn(message),
  });
  avatarPipeline.resume();

  const bindHost = options.host?.trim() || "127.0.0.1";
  const authToken = options.authToken?.trim() || null;

  const isTokenValid = (candidate: string | null | undefined): boolean => {
    if (!authToken) return true;
    if (!candidate) return false;
    const expectedBuf = Buffer.from(authToken, "utf8");
    const actualBuf = Buffer.from(candidate, "utf8");
    if (expectedBuf.length !== actualBuf.length) return false;
    return timingSafeEqual(expectedBuf, actualBuf);
  };

  const extractBearerToken = (req: IncomingMessage, url: URL): string | null => {
    const header = req.headers.authorization;
    if (typeof header === "string" && header.startsWith("Bearer ")) {
      return header.slice("Bearer ".length).trim();
    }
    const queryToken = url.searchParams.get("token");
    return queryToken ? queryToken.trim() : null;
  };

  const server = createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }

    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    // Enforce Bearer token auth for all /api/* endpoints when running in remote/24-7 mode
    if (authToken && url.pathname.startsWith("/api/")) {
      const provided = extractBearerToken(req, url);
      if (!isTokenValid(provided)) {
        sendJson(res, 401, { error: "Unauthorized: valid KARLI_DAEMON_TOKEN required" });
        return;
      }
    }

    try {
      if (
        await handleAvatarRequest(req, res, url, {
          store: avatarStore,
          pipeline: avatarPipeline,
          resolveProvider: resolveAvatarProvider,
          readJsonBody,
          sendJson,
        })
      ) {
        return;
      }

      if (req.method === "GET" && url.pathname === "/health") {
        const [detectedAgents, sandboxTiers] = await Promise.all([
          orchestrator.detectAgents(),
          detectAvailableSandboxTiers(),
        ]);
        sendJson(res, 200, {
          ok: true,
          pid: process.pid,
          hostId,
          hostName: hostname(),
          os: detectHostOs(),
          bindHost,
          authRequired: Boolean(authToken),
          activeSandboxTier: sandbox.tier,
          sandboxTiers,
          detectedAgents,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/macos/test") {
        const body = await readJsonBody(req);
        const app = String(body.app ?? "").trim().toLowerCase() as MacConnectorApp;
        const valid: MacConnectorApp[] = [
          "notes",
          "reminders",
          "calendar",
          "mail",
          "messages",
        ];
        if (!valid.includes(app)) {
          sendJson(res, 400, { error: "Invalid macOS app name" });
          return;
        }
        const result = await testMacConnectorAccess(app);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/attachments") {
        const body = await readJsonBody(req);
        const rawName = String(body.name ?? "attachment").trim() || "attachment";
        const safeName = basename(rawName).replace(/[^a-zA-Z0-9._-]/g, "_");
        const mimeType =
          typeof body.mimeType === "string" && body.mimeType.trim()
            ? body.mimeType.trim()
            : "application/octet-stream";
        const contentBase64 = String(body.contentBase64 ?? "");
        const buffer = Buffer.from(contentBase64, "base64");
        if (buffer.byteLength > 25 * 1024 * 1024) {
          sendJson(res, 413, { error: "File exceeds 25 MB attachment limit" });
          return;
        }
        const attachmentsDir = join(workspaceDir, "attachments");
        mkdirSync(attachmentsDir, { recursive: true });
        const id = crypto.randomUUID();
        const storagePath = join(attachmentsDir, `${id.slice(0, 8)}-${safeName}`);
        writeFileSync(storagePath, buffer);
        sendJson(res, 201, {
          attachment: {
            id,
            name: rawName,
            mimeType,
            storagePath,
            sizeBytes: buffer.byteLength,
          },
        });
        return;
      }

      const attachmentFileMatch = /^\/api\/attachments\/([^/]+)$/.exec(url.pathname);
      if ((req.method === "GET" || req.method === "HEAD") && attachmentFileMatch) {
        let decodedName: string;
        try {
          decodedName = decodeURIComponent(attachmentFileMatch[1]!);
        } catch {
          sendJson(res, 400, { error: "Invalid attachment filename" });
          return;
        }
        if (
          !decodedName ||
          decodedName === "." ||
          decodedName === ".." ||
          decodedName.includes("..") ||
          decodedName.includes("/") ||
          decodedName.includes("\\") ||
          decodedName.includes("\0") ||
          basename(decodedName) !== decodedName
        ) {
          sendJson(res, 400, { error: "Invalid attachment filename" });
          return;
        }
        const attachmentsRoot = resolve(workspaceDir, "attachments");
        const targetPath = resolve(attachmentsRoot, decodedName);
        if (!targetPath.startsWith(`${attachmentsRoot}${sep}`)) {
          sendJson(res, 400, { error: "Invalid attachment path" });
          return;
        }
        if (!existsSync(targetPath)) {
          sendJson(res, 404, { error: "Attachment not found" });
          return;
        }
        const stat = statSync(targetPath);
        if (!stat.isFile()) {
          sendJson(res, 404, { error: "Attachment not found" });
          return;
        }
        serveAttachmentFile(req, res, targetPath);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/computer/status") {
        sendJson(res, 200, {
          status: await virtualComputer.getStatus(),
          signInRequest: orchestrator.pendingSignInRequest,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/computer/mode") {
        const body = await readJsonBody(req);
        const mode = VirtualComputerModeSchema.parse(body.mode);
        db.saveVirtualComputerMode(mode);
        virtualComputer.setMode(mode);
        const status = await virtualComputer.getStatus();
        broadcast({ type: "app_state_sync", computerStatus: status });
        sendJson(res, 200, { status });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/computer/control") {
        const body = await readJsonBody(req);
        virtualComputer.setHumanControl(Boolean(body.humanControl));
        const status = await virtualComputer.getStatus();
        broadcast({ type: "app_state_sync", computerStatus: status });
        sendJson(res, 200, { status });
        return;
      }

      const signInCompleteMatch = url.pathname.match(
        /^\/api\/computer\/sign-in\/([^/]+)\/complete$/,
      );
      if (req.method === "POST" && signInCompleteMatch) {
        const requestId = decodeURIComponent(signInCompleteMatch[1]!);
        const ok = await orchestrator.resolvePendingSignIn(requestId, true);
        sendJson(res, ok ? 200 : 404, { ok });
        return;
      }

      const signInCancelMatch = url.pathname.match(
        /^\/api\/computer\/sign-in\/([^/]+)\/cancel$/,
      );
      if (req.method === "POST" && signInCancelMatch) {
        const requestId = decodeURIComponent(signInCancelMatch[1]!);
        const ok = await orchestrator.resolvePendingSignIn(requestId, false);
        sendJson(res, ok ? 200 : 404, { ok });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/computer/start") {
        const status = await virtualComputer.start();
        db.saveVirtualComputerMode(status.mode);
        broadcast({ type: "app_state_sync", computerStatus: status });
        sendJson(res, 200, { status });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/computer/stop") {
        const status = await virtualComputer.stop();
        broadcast({ type: "app_state_sync", computerStatus: status });
        sendJson(res, 200, { status });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/computer/restart") {
        const status = await virtualComputer.restart();
        broadcast({ type: "app_state_sync", computerStatus: status });
        sendJson(res, 200, { status });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/computer/screenshot") {
        const shot = await virtualComputer.captureScreenshot();
        sendJson(res, 200, { screenshot: shot });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/plugins") {
        sendJson(res, 200, {
          plugins: db.listPlugins(),
          catalog: PLUGIN_CATALOG_TEMPLATES,
          composioReady: isComposioReady(),
          composioManagedByEnv: isComposioManagedByEnv(),
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/plugins/composio/connect") {
        const body = await readJsonBody(req);
        if (typeof body.apiKey === "string" && body.apiKey.trim()) {
          vault.set({
            name: "COMPOSIO_API_KEY",
            value: body.apiKey.trim(),
            category: "api-key",
            service: "Composio",
          });
        }

        // Ensure the core Composio gateway plugin is connected & enabled
        db.clearComposioOptOut();
        const existingComposio = db.listPlugins().find((p) => p.slug === "composio");
        if (!existingComposio) {
          db.upsertPlugin(DEFAULT_COMPOSIO_PLUGIN_CONFIG);
        } else if (!existingComposio.enabled) {
          db.togglePlugin(existingComposio.id, true);
        }

        const rawSlug = String(body.slug ?? body.toolkit ?? body.name ?? "").trim();
        const slug = rawSlug.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
        if (!slug) {
          sendJson(res, 400, { error: "App name or toolkit slug is required" });
          return;
        }

        const template = PLUGIN_CATALOG_TEMPLATES.find((t) => t.slug === slug);
        const toolkit = String(
          body.toolkit ?? template?.composioToolkit ?? slug,
        )
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "-");
        const displayName =
          typeof body.name === "string" && body.name.trim()
            ? body.name.trim()
            : (template?.name ??
              slug
                .split(/[-_]+/)
                .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                .join(" "));
        const description =
          typeof body.description === "string" && body.description.trim()
            ? body.description.trim()
            : (template?.description ??
              `Connected via Composio MCP gateway (${toolkit}).`);

        const plugin = db.upsertPlugin({
          slug,
          name: displayName,
          description,
          category:
            typeof body.category === "string" && body.category.trim()
              ? body.category.trim()
              : (template?.category ?? "automation"),
          transport: "http",
          enabled: true,
          url: buildComposioToolkitUrl(toolkit),
          headers: {
            "x-api-key": "{{SECRET:COMPOSIO_API_KEY}}",
          },
        });

        orchestrator.refreshMcpConfig();
        const plugins = db.listPlugins();
        const secrets = vault.list();
        broadcast({ type: "app_state_sync", plugins, secrets });
        sendJson(res, 201, {
          plugin,
          plugins,
          secrets,
          composioReady: isComposioReady(),
          composioManagedByEnv: isComposioManagedByEnv(),
          connectUrl: `https://app.composio.dev/apps/${encodeURIComponent(toolkit)}`,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/plugins") {
        const body = await readJsonBody(req);
        if (
          typeof body.secretName === "string" &&
          body.secretName.trim() &&
          typeof body.secretValue === "string" &&
          body.secretValue.trim()
        ) {
          vault.set({
            name: body.secretName.trim(),
            value: body.secretValue.trim(),
            category: "mcp-token",
            service: String(body.name ?? body.slug ?? "MCP Plugin"),
          });
        }
        const slug = String(body.slug ?? body.name ?? "custom-mcp");
        if (slug.trim().toLowerCase() === "composio") {
          db.clearComposioOptOut();
        }
        const plugin = db.upsertPlugin({
          slug,
          name: String(body.name ?? body.slug ?? "Custom MCP"),
          description: typeof body.description === "string" ? body.description : "",
          category: typeof body.category === "string" ? body.category : "connector",
          transport: body.transport === "stdio" ? "stdio" : "http",
          enabled: body.enabled === undefined ? true : Boolean(body.enabled),
          command: typeof body.command === "string" ? body.command : undefined,
          args: Array.isArray(body.args) ? body.args.map(String) : [],
          env:
            typeof body.env === "object" && body.env !== null
              ? (body.env as Record<string, string>)
              : {},
          url: typeof body.url === "string" ? body.url : undefined,
          headers:
            typeof body.headers === "object" && body.headers !== null
              ? (body.headers as Record<string, string>)
              : {},
        });
        orchestrator.refreshMcpConfig();
        const plugins = db.listPlugins();
        const secrets = vault.list();
        broadcast({ type: "app_state_sync", plugins, secrets });
        sendJson(res, 201, {
          plugin,
          plugins,
          secrets,
          composioReady: isComposioReady(),
          composioManagedByEnv: isComposioManagedByEnv(),
        });
        return;
      }

      const pluginToggleMatch = url.pathname.match(/^\/api\/plugins\/([^/]+)\/toggle$/);
      if (req.method === "POST" && pluginToggleMatch) {
        const id = decodeURIComponent(pluginToggleMatch[1]!);
        const body = await readJsonBody(req);
        const plugin = db.togglePlugin(id, Boolean(body.enabled));
        if (!plugin) {
          sendJson(res, 404, { error: "Plugin not found" });
          return;
        }
        orchestrator.refreshMcpConfig();
        const plugins = db.listPlugins();
        broadcast({ type: "app_state_sync", plugins });
        sendJson(res, 200, { plugin, plugins });
        return;
      }

      const pluginDeleteMatch = url.pathname.match(/^\/api\/plugins\/([^/]+)$/);
      if (req.method === "DELETE" && pluginDeleteMatch) {
        const id = decodeURIComponent(pluginDeleteMatch[1]!);
        const ok = db.deletePlugin(id);
        orchestrator.refreshMcpConfig();
        const plugins = db.listPlugins();
        broadcast({ type: "app_state_sync", plugins });
        sendJson(res, ok ? 200 : 404, { ok, plugins });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/approvals") {
        const threadId = url.searchParams.get("threadId") ?? undefined;
        sendJson(res, 200, {
          approvals: orchestrator.listApprovals(threadId),
        });
        return;
      }

      const approvalResolveMatch = url.pathname.match(/^\/api\/approvals\/([^/]+)\/resolve$/);
      if (req.method === "POST" && approvalResolveMatch) {
        const approvalId = decodeURIComponent(approvalResolveMatch[1]!);
        const body = await readJsonBody(req);
        const rawDecision = String(body.decision ?? "deny");
        const decision =
          rawDecision === "approve" || rawDecision === "approve_for_thread"
            ? rawDecision
            : "deny";
        const resolved = orchestrator.resolveApproval(approvalId, decision);
        if (!resolved) {
          sendJson(res, 404, { error: "Approval request not found" });
          return;
        }
        sendJson(res, 200, { approval: resolved });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/secrets") {
        sendJson(res, 200, {
          secrets: vault.list(),
          storageBackend: vault.backend,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/secrets") {
        const body = await readJsonBody(req);
        const secret = vault.set({
          name: String(body.name ?? ""),
          value: String(body.value ?? ""),
          category: (body.category as SecretCategory | undefined) ?? "api-key",
          service: typeof body.service === "string" ? body.service : "",
          username: typeof body.username === "string" ? body.username : undefined,
        });
        orchestrator.refreshMcpConfig();
        if (typeof body.requestId === "string" && body.requestId) {
          orchestrator.resolvePendingSecretRequest(body.requestId, true);
        }
        const secrets = vault.list();
        broadcast({ type: "app_state_sync", secrets });
        sendJson(res, 201, { secret, secrets });
        return;
      }

      const secretRevealMatch = url.pathname.match(/^\/api\/secrets\/([^/]+)\/reveal$/);
      if (req.method === "POST" && secretRevealMatch) {
        const id = decodeURIComponent(secretRevealMatch[1]!);
        const value = vault.reveal(id);
        if (value === null) {
          sendJson(res, 404, { error: "Secret not found" });
          return;
        }
        sendJson(res, 200, { value });
        return;
      }

      const secretCancelMatch = url.pathname.match(
        /^\/api\/secrets\/requests\/([^/]+)\/cancel$/,
      );
      if (req.method === "POST" && secretCancelMatch) {
        const requestId = decodeURIComponent(secretCancelMatch[1]!);
        orchestrator.resolvePendingSecretRequest(requestId, false);
        sendJson(res, 200, { ok: true });
        return;
      }

      const secretDeleteMatch = url.pathname.match(/^\/api\/secrets\/([^/]+)$/);
      if (req.method === "DELETE" && secretDeleteMatch) {
        const id = decodeURIComponent(secretDeleteMatch[1]!);
        const ok = vault.delete(id);
        orchestrator.refreshMcpConfig();
        const secrets = vault.list();
        broadcast({ type: "app_state_sync", secrets });
        sendJson(res, ok ? 200 : 404, { ok, secrets });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/settings/models") {
        sendJson(res, 200, { settings: db.getModelRoutingSettings() });
        return;
      }

      if (
        (req.method === "PUT" || req.method === "POST") &&
        url.pathname === "/api/settings/models"
      ) {
        const body = await readJsonBody(req);
        const parsed = ModelRoutingSettingsSchema.parse(body);
        const settings = db.saveModelRoutingSettings(parsed);
        broadcast({ type: "app_state_sync", modelSettings: settings });
        sendJson(res, 200, { settings });
        return;
      }

      // Live Multiplayer Web Collaboration Room (`GET /collab/:shareCode`)
      const collabPageMatch = url.pathname.match(/^\/collab\/([^/]+)$/);
      if (req.method === "GET" && collabPageMatch) {
        const shareCode = decodeURIComponent(collabPageMatch[1]!);
        const artifact = db.getArtifactByShareCode(shareCode);
        if (!artifact) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Shared Karli artifact not found.");
          return;
        }
        const team = artifact.teamId ? db.getTeam(artifact.teamId) : null;
        const teamArtifacts = artifact.teamId
          ? db.listAllArtifacts().filter((a) => a.teamId === artifact.teamId)
          : [artifact];
        const comments = db.listArtifactComments(artifact.id);
        const html = renderLiveCollabHtml({
          artifact,
          srcDoc: buildArtifactSrcDoc(artifact),
          team,
          teamArtifacts,
          comments,
        });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/artifacts") {
        sendJson(res, 200, { artifacts: db.listAllArtifacts() });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/artifacts") {
        const body = await readJsonBody(req);
        const threads = db.listThreads();
        const fallbackThreadId = threads[0]?.id;
        const threadId =
          typeof body.threadId === "string" && body.threadId
            ? body.threadId
            : fallbackThreadId;
        if (!threadId) {
          sendJson(res, 400, { error: "No thread available for artifact" });
          return;
        }

        const rawCategory =
          typeof body.category === "string"
            ? ArtifactCategorySchema.safeParse(body.category)
            : null;
        const category: ArtifactCategory | undefined = rawCategory?.success
          ? rawCategory.data
          : undefined;
        const teamId =
          typeof body.teamId === "string" && body.teamId.trim() ? body.teamId.trim() : null;
        const createdByName =
          typeof body.createdByName === "string" && body.createdByName.trim()
            ? body.createdByName.trim()
            : "You";

        let title = typeof body.title === "string" ? body.title.trim() : "";
        let kind =
          typeof body.kind === "string" && ArtifactKindSchema.safeParse(body.kind).success
            ? ArtifactKindSchema.parse(body.kind)
            : "html";
        let sourceCode = typeof body.sourceCode === "string" ? body.sourceCode : "";

        if (!sourceCode && category) {
          const tpl = createArtifactTemplateSource(category, title || undefined);
          title = tpl.title;
          kind = tpl.kind;
          sourceCode = tpl.sourceCode;
        }
        if (!title) title = "Untitled Artifact";

        const accessParsed =
          typeof body.accessLevel === "string"
            ? ArtifactAccessLevelSchema.safeParse(body.accessLevel)
            : null;
        const accessLevel: ArtifactAccessLevel | undefined = accessParsed?.success
          ? accessParsed.data
          : undefined;
        const peopleWithAccess: ArtifactAccessEntry[] | undefined = Array.isArray(
          body.peopleWithAccess,
        )
          ? body.peopleWithAccess
              .map((entry) => ArtifactAccessEntrySchema.safeParse(entry))
              .filter((r) => r.success)
              .map((r) => r.data)
          : undefined;
        const designSystemId =
          typeof body.designSystemId === "string" && body.designSystemId.trim()
            ? body.designSystemId.trim()
            : null;

        const artifact = db.createArtifact({
          threadId,
          title,
          kind,
          category,
          sourceCode,
          uiState:
            typeof body.uiState === "object" && body.uiState !== null
              ? (body.uiState as Record<string, unknown>)
              : {},
          teamId,
          sharedWithTeam:
            typeof body.sharedWithTeam === "boolean"
              ? body.sharedWithTeam
              : Boolean(teamId),
          createdByName,
          accessLevel,
          peopleWithAccess,
          designSystemId,
        });
        const event = db.appendEvent(threadId, "artifact_updated", { artifact, origin: "user" });
        broadcast({ type: "event", event });
        sendJson(res, 201, { artifact });
        return;
      }

      const artifactSrcDocMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/srcdoc$/);
      if (req.method === "GET" && artifactSrcDocMatch) {
        const artifact = db.getArtifact(decodeURIComponent(artifactSrcDocMatch[1]!));
        if (!artifact) {
          sendJson(res, 404, { error: "Artifact not found" });
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(buildArtifactSrcDoc(artifact));
        return;
      }

      const artifactDupMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/duplicate$/);
      if (req.method === "POST" && artifactDupMatch) {
        const artifactId = decodeURIComponent(artifactDupMatch[1]!);
        const body = await readJsonBody(req);
        const copy = db.duplicateArtifact(artifactId, {
          title: typeof body.title === "string" ? body.title : undefined,
          teamId:
            body.teamId === null
              ? null
              : typeof body.teamId === "string"
                ? body.teamId
                : undefined,
        });
        if (!copy) {
          sendJson(res, 404, { error: "Artifact not found" });
          return;
        }
        const event = db.appendEvent(copy.threadId, "artifact_updated", { artifact: copy, origin: "user" });
        broadcast({ type: "event", event });
        sendJson(res, 201, { artifact: copy });
        return;
      }

      const artifactRestoreMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/restore$/);
      if (req.method === "POST" && artifactRestoreMatch) {
        const artifactId = decodeURIComponent(artifactRestoreMatch[1]!);
        const body = await readJsonBody(req);
        const version = Number(body.version);
        const restored = db.restoreArtifactVersion(artifactId, version);
        if (!restored) {
          sendJson(res, 404, { error: "Artifact or version not found" });
          return;
        }
        const event = db.appendEvent(restored.threadId, "artifact_updated", {
          artifact: restored,
          origin: "user",
        });
        broadcast({ type: "event", event });
        sendJson(res, 200, { artifact: restored });
        return;
      }

      const artifactCommentsMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/comments$/);
      if (req.method === "GET" && artifactCommentsMatch) {
        const artifactId = decodeURIComponent(artifactCommentsMatch[1]!);
        sendJson(res, 200, { comments: db.listArtifactComments(artifactId) });
        return;
      }

      if (req.method === "POST" && artifactCommentsMatch) {
        const artifactId = decodeURIComponent(artifactCommentsMatch[1]!);
        const body = await readJsonBody(req);
        const text = typeof body.body === "string" ? body.body.trim() : "";
        if (!text) {
          sendJson(res, 400, { error: "Comment body is required" });
          return;
        }
        const comment = db.addArtifactComment({
          artifactId,
          authorName: typeof body.authorName === "string" ? body.authorName : "You",
          authorColor: typeof body.authorColor === "string" ? body.authorColor : "#0e9f84",
          quote: typeof body.quote === "string" ? body.quote : undefined,
          body: text,
          anchor:
            typeof body.anchor === "object" && body.anchor !== null
              ? (body.anchor as import("@karli/protocol").ArtifactCommentAnchor)
              : undefined,
          aiStatus:
            body.aiStatus === "queued" || body.aiStatus === "working" || body.aiStatus === "done"
              ? body.aiStatus
              : undefined,
        });
        const comments = db.listArtifactComments(artifactId);
        broadcast({ type: "artifact_comments", artifactId, comments });
        sendJson(res, 201, { comment, comments });
        return;
      }

      const artifactCommentItemMatch = url.pathname.match(
        /^\/api\/artifacts\/([^/]+)\/comments\/([^/]+)$/,
      );
      if (req.method === "PATCH" && artifactCommentItemMatch) {
        const artifactId = decodeURIComponent(artifactCommentItemMatch[1]!);
        const commentId = decodeURIComponent(artifactCommentItemMatch[2]!);
        const body = await readJsonBody(req);
        const updated = db.updateArtifactComment(commentId, {
          resolved: typeof body.resolved === "boolean" ? body.resolved : undefined,
          body: typeof body.body === "string" ? body.body : undefined,
          anchor:
            typeof body.anchor === "object" && body.anchor !== null
              ? (body.anchor as import("@karli/protocol").ArtifactCommentAnchor)
              : undefined,
          aiStatus:
            body.aiStatus === "idle" ||
            body.aiStatus === "queued" ||
            body.aiStatus === "working" ||
            body.aiStatus === "done"
              ? body.aiStatus
              : undefined,
          addReply:
            typeof body.addReply === "object" && body.addReply !== null
              ? (body.addReply as { authorName: string; authorColor?: string; body: string })
              : undefined,
          toggleReaction:
            typeof body.toggleReaction === "object" && body.toggleReaction !== null
              ? (body.toggleReaction as { emoji: string; authorName: string })
              : undefined,
        });
        if (!updated) {
          sendJson(res, 404, { error: "Comment not found" });
          return;
        }
        const comments = db.listArtifactComments(artifactId);
        broadcast({ type: "artifact_comments", artifactId, comments });
        sendJson(res, 200, { comment: updated, comments });
        return;
      }

      if (req.method === "DELETE" && artifactCommentItemMatch) {
        const artifactId = decodeURIComponent(artifactCommentItemMatch[1]!);
        const commentId = decodeURIComponent(artifactCommentItemMatch[2]!);
        const ok = db.deleteArtifactComment(commentId);
        const comments = db.listArtifactComments(artifactId);
        broadcast({ type: "artifact_comments", artifactId, comments });
        sendJson(res, ok ? 200 : 404, { ok, comments });
        return;
      }

      const artifactItemMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)$/);
      if (req.method === "GET" && artifactItemMatch) {
        const artifact = db.getArtifact(decodeURIComponent(artifactItemMatch[1]!));
        if (!artifact) {
          sendJson(res, 404, { error: "Artifact not found" });
          return;
        }
        sendJson(res, 200, {
          artifact,
          collaborators: collabHub.listCollaborators(artifact.id),
          comments: db.listArtifactComments(artifact.id),
        });
        return;
      }

      if (req.method === "PATCH" && artifactItemMatch) {
        const artifactId = decodeURIComponent(artifactItemMatch[1]!);
        const body = await readJsonBody(req);
        let updated = db.getArtifact(artifactId);
        if (!updated) {
          sendJson(res, 404, { error: "Artifact not found" });
          return;
        }

        if (typeof body.sourceCode === "string") {
          updated = db.updateArtifact({
            artifactId,
            title: typeof body.title === "string" ? body.title : undefined,
            category:
              typeof body.category === "string"
                ? (body.category as ArtifactCategory)
                : undefined,
            sourceCode: body.sourceCode,
            uiState:
              typeof body.uiState === "object" && body.uiState !== null
                ? (body.uiState as Record<string, unknown>)
                : undefined,
          });
        } else {
          const accessParsed =
            typeof body.accessLevel === "string"
              ? ArtifactAccessLevelSchema.safeParse(body.accessLevel)
              : null;
          const peopleParsed: ArtifactAccessEntry[] | undefined = Array.isArray(
            body.peopleWithAccess,
          )
            ? body.peopleWithAccess
                .map((entry) => ArtifactAccessEntrySchema.safeParse(entry))
                .filter((r) => r.success)
                .map((r) => r.data)
            : undefined;
          updated =
            db.updateArtifactMeta(artifactId, {
              title: typeof body.title === "string" ? body.title : undefined,
              category:
                typeof body.category === "string"
                  ? (body.category as ArtifactCategory)
                  : undefined,
              teamId:
                body.teamId === null
                  ? null
                  : typeof body.teamId === "string"
                    ? body.teamId
                    : undefined,
              sharedWithTeam:
                typeof body.sharedWithTeam === "boolean" ? body.sharedWithTeam : undefined,
              ensureShareCode: Boolean(body.ensureShareCode),
              accessLevel: accessParsed?.success ? accessParsed.data : undefined,
              peopleWithAccess: peopleParsed,
              designSystemId:
                body.designSystemId === null
                  ? null
                  : typeof body.designSystemId === "string"
                    ? body.designSystemId
                    : undefined,
            }) ?? updated;
        }

        const event = db.appendEvent(updated.threadId, "artifact_updated", {
          artifact: updated,
          origin: "user",
        });
        broadcast({ type: "event", event });
        sendJson(res, 200, { artifact: updated });
        return;
      }

      if (req.method === "DELETE" && artifactItemMatch) {
        const artifactId = decodeURIComponent(artifactItemMatch[1]!);
        const deleted = db.deleteArtifact(artifactId);
        if (!deleted) {
          sendJson(res, 404, { error: "Artifact not found" });
          return;
        }
        broadcast({ type: "artifact_deleted", artifactId });
        sendJson(res, 200, { ok: true, deletedId: artifactId });
        return;
      }

      // Teams & Real-Time Shared Workspaces
      if (req.method === "GET" && url.pathname === "/api/teams") {
        sendJson(res, 200, { teams: db.listTeams() });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/teams") {
        const body = await readJsonBody(req);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name) {
          sendJson(res, 400, { error: "Team name is required" });
          return;
        }
        const team = db.createTeam({
          name,
          description: typeof body.description === "string" ? body.description : "",
          ownerName: typeof body.ownerName === "string" ? body.ownerName : "You",
          ownerEmail: typeof body.ownerEmail === "string" ? body.ownerEmail : undefined,
        });
        const teams = db.listTeams();
        broadcast({ type: "app_state_sync", teams });
        sendJson(res, 201, { team, teams });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/teams/join") {
        const body = await readJsonBody(req);
        const inviteCode = typeof body.inviteCode === "string" ? body.inviteCode.trim() : "";
        const memberName = typeof body.memberName === "string" ? body.memberName.trim() : "Teammate";
        if (!inviteCode) {
          sendJson(res, 400, { error: "Invite code is required" });
          return;
        }
        const existing = db.getTeamByInviteCode(inviteCode);
        if (!existing) {
          sendJson(res, 404, { error: `No team found with invite code "${inviteCode}"` });
          return;
        }
        const team = db.addTeamMember({
          teamId: existing.id,
          name: memberName,
          email: typeof body.email === "string" ? body.email : undefined,
          role: "editor",
          online: true,
        });
        const teams = db.listTeams();
        broadcast({ type: "app_state_sync", teams });
        sendJson(res, 200, { team, teams });
        return;
      }

      const teamMembersMatch = url.pathname.match(/^\/api\/teams\/([^/]+)\/members$/);
      if (req.method === "POST" && teamMembersMatch) {
        const teamId = decodeURIComponent(teamMembersMatch[1]!);
        const body = await readJsonBody(req);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name) {
          sendJson(res, 400, { error: "Member name is required" });
          return;
        }
        const roleParsed = TeamRoleSchema.safeParse(body.role);
        const role: TeamRole = roleParsed.success ? roleParsed.data : "editor";
        const team = db.addTeamMember({
          teamId,
          name,
          email: typeof body.email === "string" ? body.email : undefined,
          role,
          online: Boolean(body.online),
        });
        if (!team) {
          sendJson(res, 404, { error: "Team not found" });
          return;
        }
        const teams = db.listTeams();
        broadcast({ type: "app_state_sync", teams });
        sendJson(res, 201, { team, teams });
        return;
      }

      const teamMemberDeleteMatch = url.pathname.match(
        /^\/api\/teams\/([^/]+)\/members\/([^/]+)$/,
      );
      if (req.method === "DELETE" && teamMemberDeleteMatch) {
        const teamId = decodeURIComponent(teamMemberDeleteMatch[1]!);
        const memberId = decodeURIComponent(teamMemberDeleteMatch[2]!);
        const team = db.removeTeamMember(teamId, memberId);
        const teams = db.listTeams();
        broadcast({ type: "app_state_sync", teams });
        sendJson(res, team ? 200 : 404, { team, teams });
        return;
      }

      const teamItemMatch = url.pathname.match(/^\/api\/teams\/([^/]+)$/);
      if (req.method === "DELETE" && teamItemMatch) {
        const teamId = decodeURIComponent(teamItemMatch[1]!);
        const ok = db.deleteTeam(teamId);
        const teams = db.listTeams();
        broadcast({ type: "app_state_sync", teams, artifacts: db.listAllArtifacts() });
        sendJson(res, ok ? 200 : 404, { ok, teams });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/spaces") {
        memory.ensureSpaceMemories();
        sendJson(res, 200, { spaces: db.listSpaces() });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/spaces") {
        const body = await readJsonBody(req);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name) {
          sendJson(res, 400, { error: "Space name is required" });
          return;
        }
        const space = db.createSpace({
          name,
          description: typeof body.description === "string" ? body.description : "",
          color: typeof body.color === "string" ? body.color : undefined,
          computerLabel:
            typeof body.computerLabel === "string" ? body.computerLabel : undefined,
        });
        memory.ensureSpaceMemories([space]);
        if (typeof body.seedMemory === "string" && body.seedMemory.trim()) {
          memory.write("MEMORY.md", body.seedMemory.trim(), "append", space.id);
        }
        const spaces = db.listSpaces();
        broadcast({ type: "app_state_sync", spaces });
        sendJson(res, 201, { space, spaces });
        return;
      }

      const spaceMatch = url.pathname.match(/^\/api\/spaces\/([^/]+)$/);
      if (spaceMatch) {
        const spaceId = decodeURIComponent(spaceMatch[1]!);
        if (req.method === "GET") {
          const space = db.getSpace(spaceId);
          if (!space) {
            sendJson(res, 404, { error: "Space not found" });
            return;
          }
          sendJson(res, 200, {
            space,
            memoryFiles: memory.listFiles(spaceId),
          });
          return;
        }
        if (req.method === "PATCH" || req.method === "PUT") {
          const body = await readJsonBody(req);
          const space = db.updateSpace(spaceId, {
            name: typeof body.name === "string" ? body.name : undefined,
            description:
              typeof body.description === "string" ? body.description : undefined,
            color: typeof body.color === "string" ? body.color : undefined,
            computerLabel:
              typeof body.computerLabel === "string" ? body.computerLabel : undefined,
          });
          if (!space) {
            sendJson(res, 404, { error: "Space not found" });
            return;
          }
          const spaces = db.listSpaces();
          broadcast({ type: "app_state_sync", spaces });
          sendJson(res, 200, { space, spaces });
          return;
        }
        if (req.method === "DELETE") {
          const ok = db.deleteSpace(spaceId);
          const spaces = db.listSpaces();
          broadcast({ type: "app_state_sync", spaces });
          sendJson(res, ok ? 200 : 404, { ok, spaces });
          return;
        }
      }

      if (req.method === "GET" && url.pathname === "/api/memory") {
        const spaceId = url.searchParams.get("spaceId");
        sendJson(res, 200, { files: memory.listFiles(spaceId) });
        return;
      }

      if (
        (req.method === "PUT" || req.method === "POST") &&
        url.pathname === "/api/memory"
      ) {
        const body = await readJsonBody(req);
        const rawFile = String(body.file ?? "MEMORY.md");
        const allowed: KarliMemoryFile[] = ["SOUL.md", "USER.md", "MEMORY.md", "daily"];
        if (!allowed.includes(rawFile as KarliMemoryFile)) {
          sendJson(res, 400, { error: "Invalid memory file" });
          return;
        }
        const content = typeof body.content === "string" ? body.content : "";
        const mode = body.mode === "append" ? "append" : "replace";
        const spaceId =
          typeof body.spaceId === "string" && body.spaceId.trim()
            ? body.spaceId.trim()
            : null;
        memory.write(rawFile as KarliMemoryFile, content, mode, spaceId);
        sendJson(res, 200, {
          ok: true,
          files: memory.listFiles(spaceId),
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/skills") {
        const discovered: Array<{
          id: string;
          slug: string;
          name: string;
          description: string;
          source: string;
          path: string;
          version?: number;
          instructions?: string;
          editable?: boolean;
          updatedAt?: string;
        }> = [];
        const seen = new Set<string>();

        // 1. Karli's self-improving workspace skills (editable & versioned)
        for (const sk of orchestrator.skills.list()) {
          const key = `karli:${sk.slug}`;
          seen.add(key);
          seen.add(`karli workspace:${sk.name.toLowerCase()}`);
          discovered.push({
            id: sk.slug,
            slug: sk.slug,
            name: sk.name,
            description: sk.description,
            source: "Karli",
            path: sk.path,
            version: sk.version,
            instructions: sk.instructions,
            editable: true,
            updatedAt: sk.updatedAt,
          });
        }

        // 2. External discovered skills on this Mac
        const skillDirs = [
          { source: "Karli Global", dir: join(homedir(), ".karli", "skills") },
          { source: "Claude Code", dir: join(homedir(), ".claude", "skills") },
          { source: "Antigravity / Gemini", dir: join(homedir(), ".gemini", "skills") },
        ];

        for (const entry of skillDirs) {
          if (!existsSync(entry.dir)) continue;
          try {
            const items = readdirSync(entry.dir, { withFileTypes: true });
            for (const item of items) {
              let skillFile: string | null = null;
              let fallbackName = item.name;
              if (item.isDirectory()) {
                const candidate = join(entry.dir, item.name, "SKILL.md");
                if (existsSync(candidate)) skillFile = candidate;
              } else if (item.isFile() && item.name.endsWith(".md")) {
                skillFile = join(entry.dir, item.name);
                fallbackName = item.name.replace(/\.md$/i, "");
              }
              if (!skillFile) continue;
              const raw = readFileSync(skillFile, "utf8");
              const nameMatch = raw.match(/^name:\s*(.+)$/m);
              const descMatch = raw.match(/^description:\s*(.+)$/m);
              const titleMatch = raw.match(/^#\s+(.+)$/m);
              const name = (nameMatch?.[1] ?? titleMatch?.[1] ?? fallbackName)
                .trim()
                .replace(/^["']|["']$/g, "");
              const description = (
                descMatch?.[1] ??
                raw
                  .replace(/^---[\s\S]*?---/, "")
                  .replace(/^#.*$/gm, "")
                  .trim()
                  .split("\n")[0] ??
                "Custom Karli skill"
              )
                .trim()
                .replace(/^["']|["']$/g, "")
                .slice(0, 180);

              const key = `${entry.source}:${name.toLowerCase()}`;
              if (seen.has(key)) continue;
              seen.add(key);
              discovered.push({
                id: key,
                slug: fallbackName.toLowerCase(),
                name,
                description,
                source: entry.source,
                path: skillFile,
                instructions: raw.replace(/^---[\s\S]*?---\s*/, "").trim(),
                editable: false,
              });
            }
          } catch {
            // Skip unreadable directories
          }
        }
        sendJson(res, 200, { skills: discovered });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/skills") {
        const body = await readJsonBody(req);
        const saved = orchestrator.skills.save({
          slug: String(body.slug ?? body.name ?? ""),
          name: String(body.name ?? ""),
          description: String(body.description ?? ""),
          instructions: String(body.instructions ?? ""),
          triggers: Array.isArray(body.triggers) ? body.triggers.map(String) : undefined,
        });
        sendJson(res, 201, { skill: saved });
        return;
      }

      const skillDeleteMatch = url.pathname.match(/^\/api\/skills\/([^/]+)$/);
      if (req.method === "DELETE" && skillDeleteMatch) {
        const slug = decodeURIComponent(skillDeleteMatch[1]!);
        const ok = orchestrator.skills.delete(slug);
        sendJson(res, ok ? 200 : 404, { ok });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/threads") {
        sendJson(res, 200, { threads: db.listThreads() });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/threads") {
        const body = await readJsonBody(req);
        const thread = db.createThread({
          hostId,
          title: typeof body.title === "string" ? body.title : "New conversation",
          activeDriver:
            typeof body.activeDriver === "string"
              ? (body.activeDriver as AgentDriverId)
              : "direct-api",
        });
        broadcast({ type: "app_state_sync", threads: db.listThreads() });
        sendJson(res, 201, { thread });
        return;
      }

      const threadItemMatch = url.pathname.match(/^\/api\/threads\/([^/]+)$/);
      if (req.method === "PATCH" && threadItemMatch) {
        const threadId = threadItemMatch[1]!;
        const body = await readJsonBody(req);
        const updated = db.updateThread(threadId, {
          title: typeof body.title === "string" ? body.title : undefined,
          pinned: typeof body.pinned === "boolean" ? body.pinned : undefined,
          archived: typeof body.archived === "boolean" ? body.archived : undefined,
          activeDriver:
            typeof body.activeDriver === "string"
              ? (body.activeDriver as AgentDriverId)
              : undefined,
        });
        if (!updated) {
          sendJson(res, 404, { error: "Thread not found" });
          return;
        }
        broadcast({ type: "app_state_sync", threads: db.listThreads() });
        sendJson(res, 200, { thread: updated });
        return;
      }

      if (req.method === "DELETE" && threadItemMatch) {
        const threadId = threadItemMatch[1]!;
        const deleted = db.deleteThread(threadId);
        if (!deleted) {
          sendJson(res, 404, { error: "Thread not found" });
          return;
        }
        broadcast({ type: "app_state_sync", threads: db.listThreads() });
        sendJson(res, 200, { ok: true, deletedId: threadId });
        return;
      }

      const compactMatch = url.pathname.match(/^\/api\/threads\/([^/]+)\/compact$/);
      if (req.method === "POST" && compactMatch) {
        const threadId = compactMatch[1]!;
        const result = orchestrator.compactThreadIfNeeded(threadId, true);
        const thread = db.getThread(threadId);
        sendJson(res, 200, { result, thread });
        return;
      }

      const eventsMatch = url.pathname.match(/^\/api\/threads\/([^/]+)\/events$/);
      if (req.method === "GET" && eventsMatch) {
        const threadId = eventsMatch[1]!;
        const since = Number(url.searchParams.get("since") ?? "0");
        const events = db.getEventsSince(threadId, Number.isFinite(since) ? since : 0);
        const artifacts = db.listArtifacts(threadId);
        sendJson(res, 200, { events, artifacts });
        return;
      }

      const artifactsMatch = url.pathname.match(/^\/api\/threads\/([^/]+)\/artifacts$/);
      if (req.method === "GET" && artifactsMatch) {
        const threadId = artifactsMatch[1]!;
        sendJson(res, 200, { artifacts: db.listArtifacts(threadId) });
        return;
      }

      const versionsMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/versions$/);
      if (req.method === "GET" && versionsMatch) {
        const artifactId = versionsMatch[1]!;
        sendJson(res, 200, { versions: db.getArtifactVersions(artifactId) });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/channel/status") {
        sendJson(res, 200, tunnel.getStatus());
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/channel/connect") {
        const body = await readJsonBody(req);
        const status = await tunnel.connect({
          supabaseUrl: String(body.supabaseUrl ?? ""),
          supabaseAnonKey: String(body.supabaseAnonKey ?? ""),
          accessToken: String(body.accessToken ?? ""),
          refreshToken: String(body.refreshToken ?? ""),
          userId: String(body.userId ?? ""),
        });
        sendJson(res, 200, status);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/channel/disconnect") {
        await tunnel.disconnect();
        sendJson(res, 200, tunnel.getStatus());
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/schedules") {
        sendJson(res, 200, { schedules: db.listSchedules() });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/schedules") {
        const body = await readJsonBody(req);
        const schedule = scheduler.create({
          threadId: typeof body.threadId === "string" ? body.threadId : null,
          name: String(body.name ?? "Scheduled task"),
          goal: String(body.goal ?? ""),
          cronExpression:
            typeof body.cronExpression === "string" ? body.cronExpression : null,
          runAt: typeof body.runAt === "string" ? body.runAt : null,
          timezone: typeof body.timezone === "string" ? body.timezone : undefined,
          misfirePolicy:
            body.misfirePolicy === "skip" ? ("skip" as MisfirePolicy) : "run_once",
        });
        sendJson(res, 201, { schedule });
        return;
      }

      const scheduleToggleMatch = url.pathname.match(/^\/api\/schedules\/([^/]+)\/toggle$/);
      if (req.method === "POST" && scheduleToggleMatch) {
        const scheduleId = scheduleToggleMatch[1]!;
        const body = await readJsonBody(req);
        const schedule = scheduler.toggle(scheduleId, Boolean(body.enabled));
        if (!schedule) {
          sendJson(res, 404, { error: "Schedule not found" });
          return;
        }
        sendJson(res, 200, { schedule });
        return;
      }

      const scheduleRunMatch = url.pathname.match(/^\/api\/schedules\/([^/]+)\/run-now$/);
      if (req.method === "POST" && scheduleRunMatch) {
        const scheduleId = scheduleRunMatch[1]!;
        const schedule = await scheduler.runNow(scheduleId);
        sendJson(res, 200, { schedule });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/schedules/tick") {
        const result = await scheduler.tick();
        sendJson(res, 200, result);
        return;
      }

      const scheduleDeleteMatch = url.pathname.match(/^\/api\/schedules\/([^/]+)$/);
      if (req.method === "DELETE" && scheduleDeleteMatch) {
        const scheduleId = scheduleDeleteMatch[1]!;
        const ok = db.deleteSchedule(scheduleId);
        sendJson(res, ok ? 200 : 404, { ok });
        return;
      }

      if (req.method === "POST" && url.pathname === "/mcp-callback") {
        const auth = req.headers.authorization;
        if (auth !== `Bearer ${mcpToken}`) {
          sendJson(res, 401, { error: "Unauthorized MCP callback" });
          return;
        }
        const body = await readJsonBody(req);
        const result = await orchestrator.handleMcpCallback({
          action: String(body.action ?? ""),
          threadId: String(body.threadId ?? ""),
          runId: String(body.runId ?? ""),
          params: (body.params as Record<string, unknown>) ?? {},
        });
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (ws, req) => {
    if (authToken) {
      const wsReqUrl = new URL(req.url ?? "/ws", "http://127.0.0.1");
      const provided = extractBearerToken(req, wsReqUrl);
      if (!isTokenValid(provided)) {
        ws.close(4001, "Unauthorized");
        return;
      }
    }
    sockets.add(ws);

    Promise.all([orchestrator.detectAgents(), detectAvailableSandboxTiers()])
      .then(([detectedAgents, sandboxTiers]) => {
        if (ws.readyState === ws.OPEN) {
          const statusMsg: ChannelMessage = {
            type: "host_status",
            hostId,
            detectedAgents,
            capabilities: {
              sandboxTiers,
              supportsLanUpgrade: true,
              supportsMcp: true,
              supportsScheduler: true,
            },
          };
          ws.send(JSON.stringify(statusMsg));
        }
      })
      .catch(() => undefined);

    ws.on("message", async (raw) => {
      try {
        const parsed = ChannelCommandSchema.parse(JSON.parse(raw.toString("utf8")));
        const reply = await orchestrator.handleCommand(parsed, { socket: ws });
        if (reply && ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(reply));
        }
      } catch (err) {
        const errMsg: ChannelMessage = {
          type: "error",
          code: "INVALID_COMMAND",
          message: err instanceof Error ? err.message : String(err),
        };
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(errMsg));
        }
      }
    });

    ws.on("close", () => {
      sockets.delete(ws);
      collabHub.removeSocket(ws);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(options.port ?? 4821, bindHost, () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const port = addr.port;
  const publicHost = bindHost === "0.0.0.0" || bindHost === "::" ? "127.0.0.1" : bindHost;
  const baseUrl = `http://${publicHost}:${port}`;
  const wsUrl = `ws://${publicHost}:${port}/ws`;

  orchestrator.writeMcpConfig(baseUrl, mcpToken);
  scheduler.start();

  return {
    port,
    url: baseUrl,
    wsUrl,
    hostId,
    orchestrator,
    scheduler,
    tunnel,
    async close() {
      scheduler.stop();
      await virtualComputer.stop();
      await tunnel.disconnect();
      for (const ws of sockets) {
        ws.close();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await sandbox.dispose();
      db.close();
    },
  };
}

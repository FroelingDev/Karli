import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import {
  probeDaemonHealth,
  type ProvisionedRailwayService,
  type RailwayProvisioningClient,
} from "./railway-client.js";
import type {
  CloudInstanceRecord,
  CloudInstanceStore,
} from "./supabase-store.js";

export interface KarliCloudServerConfig {
  store: CloudInstanceStore | null;
  railway: Pick<
    RailwayProvisioningClient,
    "provisionUserDaemon" | "deleteService"
  > | null;
  railwayProjectId: string;
  railwayEnvironmentId: string;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  /** Optional default self-hosted daemon URL pre-filled in web UI when Supabase auth isn't active. */
  defaultDaemonUrl?: string;
  /** Optional directory containing built `@karli/desktop` web assets (`index.html`, `assets/*`). */
  webDistDir?: string;
  /** Optional managed AI/integration env vars forwarded to newly provisioned user daemons. */
  managedDaemonEnv?: Record<string, string>;
  /** Allowed CORS origin (defaults to `*`). */
  corsOrigin?: string;
  /** Custom health probe function (overridable in unit tests). */
  healthProbe?: (daemonUrl: string) => Promise<boolean>;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".map": "application/json; charset=utf-8",
};

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  corsOrigin: string,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": corsOrigin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  });
  res.end(payload);
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token || null;
}

function serializeInstanceForClient(record: CloudInstanceRecord) {
  return {
    id: record.id,
    provider: record.provider,
    daemonUrl: record.daemon_url,
    daemonToken: record.daemon_token,
    status: record.status,
    errorMessage: record.error_message,
    railwayServiceId: record.railway_service_id,
    hasPersistentVolume: Boolean(record.railway_volume_id),
    createdAt: record.created_at,
    updatedAt: record.updated_at,
  };
}

function injectRuntimeConfig(
  html: string,
  config: {
    cloudEnabled: boolean;
    supabaseUrl: string | null;
    supabaseAnonKey: string | null;
    defaultDaemonUrl?: string;
  },
): string {
  const safeJson = JSON.stringify(config).replace(/</g, "\\u003c");
  const scriptTag = `<script>window.__KARLI_RUNTIME_CONFIG__=${safeJson};</script>`;
  if (html.includes("</head>")) {
    return html.replace("</head>", `${scriptTag}</head>`);
  }
  return `${scriptTag}${html}`;
}

export function createKarliCloudServer(config: KarliCloudServerConfig): http.Server {
  const corsOrigin = config.corsOrigin ?? "*";
  const healthProbe = config.healthProbe ?? ((url: string) => probeDaemonHealth(url));
  const cloudProvisioningReady = Boolean(config.store && config.railway);
  const provisioningInFlight = new Map<string, Promise<CloudInstanceRecord>>();

  const resolvedWebDir =
    config.webDistDir && existsSync(config.webDistDir)
      ? path.resolve(config.webDistDir)
      : null;

  const runtimeClientConfig = {
    cloudEnabled: cloudProvisioningReady,
    supabaseUrl: config.supabaseUrl || null,
    supabaseAnonKey: config.supabaseAnonKey || null,
    ...(config.defaultDaemonUrl?.trim()
      ? { defaultDaemonUrl: config.defaultDaemonUrl.trim().replace(/\/+$/, "") }
      : {}),
  };

  async function requireAuth(req: IncomingMessage, res: ServerResponse) {
    if (!config.store) {
      sendJson(
        res,
        503,
        { error: "Karli Cloud control plane is not configured on this server." },
        corsOrigin,
      );
      return null;
    }
    const token = extractBearerToken(req);
    if (!token) {
      sendJson(res, 401, { error: "Missing Bearer access token." }, corsOrigin);
      return null;
    }
    const user = await config.store.verifyUserToken(token);
    if (!user) {
      sendJson(res, 401, { error: "Invalid or expired session token." }, corsOrigin);
      return null;
    }
    return user;
  }

  async function refreshInstanceHealth(
    record: CloudInstanceRecord,
  ): Promise<CloudInstanceRecord> {
    if (!config.store || !record.daemon_url) return record;
    const healthy = await healthProbe(record.daemon_url);
    if (healthy && record.status !== "ready") {
      const updated = await config.store.updateStatus(record.user_id, "ready", null);
      return updated ?? { ...record, status: "ready", error_message: null };
    }
    return record;
  }

  async function provisionForUser(userId: string): Promise<CloudInstanceRecord> {
    if (!config.store || !config.railway) {
      throw new Error("Railway provisioning is not configured on this server.");
    }

    const existing = await config.store.getByUserId(userId);
    if (existing && existing.status !== "error" && existing.status !== "stopped") {
      return refreshInstanceHealth(existing);
    }

    const active = provisioningInFlight.get(userId);
    if (active) {
      return active;
    }

    const task = (async () => {
      const daemonToken = randomBytes(32).toString("hex");
      let provisioned: ProvisionedRailwayService;
      try {
        provisioned = await config.railway!.provisionUserDaemon({
          userId,
          daemonToken,
          extraEnv: config.managedDaemonEnv,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (existing) {
          await config.store!.updateStatus(userId, "error", message).catch(() => {});
        }
        throw err;
      }

      const healthy = await healthProbe(provisioned.daemonUrl);
      return config.store!.upsertInstance({
        user_id: userId,
        railway_project_id: config.railwayProjectId,
        railway_environment_id: config.railwayEnvironmentId,
        railway_service_id: provisioned.serviceId,
        railway_volume_id: provisioned.volumeId,
        daemon_url: provisioned.daemonUrl,
        daemon_token: daemonToken,
        status: healthy ? "ready" : "provisioning",
        error_message: null,
      });
    })();

    provisioningInFlight.set(userId, task);
    try {
      return await task;
    } finally {
      provisioningInFlight.delete(userId);
    }
  }

  function tryServeStatic(req: IncomingMessage, reqPath: string, res: ServerResponse): boolean {
    if (!resolvedWebDir) return false;

    const cleanPath = decodeURIComponent(reqPath.split("?")[0] || "/");
    const relPath = cleanPath === "/" ? "index.html" : cleanPath.replace(/^\/+/, "");
    const candidate = path.resolve(resolvedWebDir, relPath);

    // Block path traversal outside webDistDir
    if (candidate !== resolvedWebDir && !candidate.startsWith(`${resolvedWebDir}${path.sep}`)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return true;
    }

    let targetFile: string | null = null;
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      targetFile = candidate;
    } else if (!path.extname(relPath)) {
      const indexFile = path.join(resolvedWebDir, "index.html");
      if (existsSync(indexFile)) {
        targetFile = indexFile;
      }
    }

    if (!targetFile) return false;

    const ext = path.extname(targetFile).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";

    if (ext === ".html") {
      const html = injectRuntimeConfig(readFileSync(targetFile, "utf-8"), runtimeClientConfig);
      res.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "no-cache",
      });
      res.end(req.method?.toUpperCase() === "HEAD" ? undefined : html);
      return true;
    }

    const isHashedAsset = relPath.startsWith("assets/");
    const cacheControl = isHashedAsset
      ? "public, max-age=31536000, immutable"
      : "public, max-age=300";
    const fileSize = statSync(targetFile).size;
    const rangeHeader = req.headers.range;

    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startRaw, endRaw] = rangeHeader.replace(/^bytes=/, "").split("-");
      const start = startRaw ? Number.parseInt(startRaw, 10) : 0;
      const end = endRaw ? Math.min(Number.parseInt(endRaw, 10), fileSize - 1) : fileSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
        res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
        res.end();
        return true;
      }
      res.writeHead(206, {
        "Content-Type": contentType,
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(end - start + 1),
        "Cache-Control": cacheControl,
      });
      if (req.method?.toUpperCase() === "HEAD") {
        res.end();
      } else {
        createReadStream(targetFile, { start, end }).pipe(res);
      }
      return true;
    }

    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": String(fileSize),
      "Accept-Ranges": "bytes",
      "Cache-Control": cacheControl,
    });
    if (req.method?.toUpperCase() === "HEAD") {
      res.end();
    } else {
      createReadStream(targetFile).pipe(res);
    }
    return true;
  }

  return http.createServer(async (req, res) => {
    try {
      const method = (req.method ?? "GET").toUpperCase();
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      const pathname = url.pathname;

      if (method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
        });
        res.end();
        return;
      }

      if (method === "GET" && pathname === "/health") {
        sendJson(
          res,
          200,
          {
            ok: true,
            service: "karli-cloud",
            provider: "railway",
            cloudProvisioningReady,
            servingWebApp: Boolean(resolvedWebDir),
          },
          corsOrigin,
        );
        return;
      }

      if (method === "GET" && pathname === "/api/cloud/config") {
        sendJson(res, 200, runtimeClientConfig, corsOrigin);
        return;
      }

      if (method === "GET" && pathname === "/api/cloud/instance") {
        const user = await requireAuth(req, res);
        if (!user) return;
        const record = await config.store!.getByUserId(user.id);
        if (!record) {
          sendJson(res, 200, { instance: null }, corsOrigin);
          return;
        }
        const refreshed = await refreshInstanceHealth(record);
        sendJson(
          res,
          200,
          { instance: serializeInstanceForClient(refreshed) },
          corsOrigin,
        );
        return;
      }

      if (method === "POST" && pathname === "/api/cloud/provision") {
        const user = await requireAuth(req, res);
        if (!user) return;
        if (!config.railway) {
          sendJson(
            res,
            503,
            { error: "Railway provisioning credentials are not configured." },
            corsOrigin,
          );
          return;
        }
        const record = await provisionForUser(user.id);
        sendJson(
          res,
          200,
          { instance: serializeInstanceForClient(record) },
          corsOrigin,
        );
        return;
      }

      if (method === "DELETE" && pathname === "/api/cloud/instance") {
        const user = await requireAuth(req, res);
        if (!user) return;
        const existing = await config.store!.getByUserId(user.id);
        if (!existing) {
          sendJson(res, 200, { deleted: false }, corsOrigin);
          return;
        }
        if (config.railway && existing.railway_service_id) {
          try {
            await config.railway.deleteService(existing.railway_service_id);
          } catch {
            // If already deleted in Railway, still clean up our DB row
          }
        }
        await config.store!.deleteByUserId(user.id);
        sendJson(res, 200, { deleted: true }, corsOrigin);
        return;
      }

      if (pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: "Not found" }, corsOrigin);
        return;
      }

      if (method === "GET" || method === "HEAD") {
        if (tryServeStatic(req, pathname, res)) {
          return;
        }
      }

      sendJson(res, 404, { error: "Not found" }, corsOrigin);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal server error";
      sendJson(res, 500, { error: message }, corsOrigin);
    }
  });
}

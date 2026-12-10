import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import { AvatarSpecSchema, AvatarStateSchema } from "@karli/protocol";
import { estimateAvatarCost, type AvatarPipeline } from "./pipeline.js";
import { AvatarProviderUnavailableError, type AvatarGenerationProvider } from "./provider.js";
import type { AvatarStore } from "./store.js";

export interface AvatarRouteContext {
  store: AvatarStore;
  pipeline: AvatarPipeline;
  resolveProvider: (preferredId?: string) => AvatarGenerationProvider;
  readJsonBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  sendJson: (res: ServerResponse, status: number, body: unknown) => void;
}

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

function serveFile(req: IncomingMessage, res: ServerResponse, fullPath: string): void {
  const size = statSync(fullPath).size;
  const type = MIME[extname(fullPath).toLowerCase()] ?? "application/octet-stream";
  const headers = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
  };
  // Range support so <video> elements can seek and loop smoothly.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (range && size > 0) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      ...headers,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": end - start + 1,
    });
    createReadStream(fullPath, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, "Content-Length": size });
  createReadStream(fullPath).pipe(res);
}

/**
 * Handles /api/avatars routes. Returns false when the request is not an avatar route.
 *
 *   GET    /api/avatars                         list + active id
 *   GET    /api/avatars/estimate                cost estimate for the configured provider
 *   POST   /api/avatars                         { name, description, style } -> draft candidates
 *   GET    /api/avatars/:id
 *   POST   /api/avatars/:id/redraft             { name?, description?, style? } -> new candidates
 *   POST   /api/avatars/:id/select              { candidateId } -> anchor + animate states
 *   POST   /api/avatars/:id/clips/:state/regenerate
 *   POST   /api/avatars/:id/activate
 *   POST   /api/avatars/default                 use the built-in character again
 *   DELETE /api/avatars/:id
 *   GET    /api/avatars/:id/files/*             media (supports Range)
 */
export async function handleAvatarRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  ctx: AvatarRouteContext,
): Promise<boolean> {
  const path = url.pathname;
  if (path !== "/api/avatars" && !path.startsWith("/api/avatars/")) return false;
  const { store, pipeline, sendJson } = ctx;

  try {
    if (req.method === "GET" && path === "/api/avatars") {
      sendJson(res, 200, { avatars: store.list(), activeId: store.getActive()?.id ?? null });
      return true;
    }

    if (req.method === "GET" && path === "/api/avatars/estimate") {
      sendJson(res, 200, { estimate: estimateAvatarCost(ctx.resolveProvider()) });
      return true;
    }

    if (req.method === "POST" && path === "/api/avatars") {
      const spec = AvatarSpecSchema.parse(await ctx.readJsonBody(req));
      sendJson(res, 202, { avatar: pipeline.create(spec) });
      return true;
    }

    if (req.method === "POST" && path === "/api/avatars/default") {
      pipeline.useDefault();
      sendJson(res, 200, { ok: true, activeId: null });
      return true;
    }

    const fileMatch = /^\/api\/avatars\/([0-9a-f-]{36})\/files\/(.+)$/i.exec(path);
    if (req.method === "GET" && fileMatch) {
      const rel = decodeURIComponent(fileMatch[2]!);
      const full = store.resolveFile(fileMatch[1]!, rel);
      if (!full || !store.fileExists(fileMatch[1]!, rel)) {
        sendJson(res, 404, { error: "File not found" });
      } else {
        serveFile(req, res, full);
      }
      return true;
    }

    const clipMatch = /^\/api\/avatars\/([0-9a-f-]{36})\/clips\/([a-z]+)\/regenerate$/i.exec(path);
    if (req.method === "POST" && clipMatch) {
      const state = AvatarStateSchema.parse(clipMatch[2]);
      const avatar = pipeline.regenerateClip(clipMatch[1]!, state);
      sendJson(res, avatar ? 202 : 404, avatar ? { avatar } : { error: "Avatar has no anchor yet" });
      return true;
    }

    const actionMatch = /^\/api\/avatars\/([0-9a-f-]{36})(?:\/(redraft|select|activate))?$/i.exec(path);
    if (!actionMatch) {
      sendJson(res, 404, { error: "Unknown avatar route" });
      return true;
    }
    const id = actionMatch[1]!;
    const action = actionMatch[2];
    const existing = store.get(id);
    if (!existing) {
      sendJson(res, 404, { error: "Avatar not found" });
      return true;
    }

    if (req.method === "GET" && !action) {
      sendJson(res, 200, { avatar: existing });
    } else if (req.method === "DELETE" && !action) {
      sendJson(res, 200, { ok: pipeline.delete(id) });
    } else if (req.method === "POST" && action === "redraft") {
      const body = await ctx.readJsonBody(req);
      const spec = AvatarSpecSchema.parse({ ...existing.spec, ...body });
      sendJson(res, 202, { avatar: pipeline.redraft(id, spec) });
    } else if (req.method === "POST" && action === "select") {
      const body = await ctx.readJsonBody(req);
      const candidateId = typeof body.candidateId === "string" ? body.candidateId : "";
      sendJson(res, 202, { avatar: pipeline.select(id, candidateId) });
    } else if (req.method === "POST" && action === "activate") {
      const avatar = pipeline.activate(id);
      sendJson(res, avatar ? 200 : 409, avatar ? { avatar } : { error: "Pick a candidate first" });
    } else {
      sendJson(res, 405, { error: "Method not allowed" });
    }
    return true;
  } catch (err) {
    if (err instanceof AvatarProviderUnavailableError) {
      sendJson(res, 412, { error: err.message, code: "AVATAR_PROVIDER_UNAVAILABLE" });
    } else if (err instanceof Error && err.name === "ZodError") {
      sendJson(res, 400, { error: "Invalid avatar request", details: err.message });
    } else {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }
}

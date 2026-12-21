import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RailwayProvisioningClient } from "./railway-client.js";
import { createKarliCloudServer } from "./server.js";
import { SupabaseCloudInstanceStore } from "./supabase-store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function collectManagedDaemonEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const keys = [
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "OPENROUTER_API_KEY",
    "GEMINI_API_KEY",
    "COMPOSIO_API_KEY",
    "TAVILY_API_KEY",
    "FIRECRAWL_API_KEY",
    "KARLI_CLOUD_DEFAULT_MODEL",
  ];
  const out: Record<string, string> = {};
  for (const key of keys) {
    const val = env[key]?.trim();
    if (val) out[key] = val;
  }
  return out;
}

function resolveDefaultWebDistDir(): string | undefined {
  const candidates = [
    process.env.KARLI_WEB_DIST_DIR,
    path.resolve(__dirname, "../public"),
    path.resolve(__dirname, "../../desktop/dist"),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return undefined;
}

const port = Number(process.env.PORT || process.env.KARLI_CLOUD_PORT || 8080);
const host = process.env.HOST || "0.0.0.0";

const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").trim();
const supabaseAnonKey = (
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  ""
).trim();
const supabaseServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

const railwayApiToken = (process.env.RAILWAY_API_TOKEN || "").trim();
const railwayProjectId = (process.env.RAILWAY_PROJECT_ID || "").trim();
const railwayEnvironmentId = (process.env.RAILWAY_ENVIRONMENT_ID || "").trim();
const daemonImage = (process.env.KARLI_RAILWAY_DAEMON_IMAGE || "").trim() || undefined;
const daemonRepo = (process.env.KARLI_RAILWAY_DAEMON_REPO || "").trim() || undefined;
const daemonBranch = (process.env.KARLI_RAILWAY_DAEMON_BRANCH || "main").trim();
const daemonDockerfilePath = (
  process.env.KARLI_RAILWAY_DAEMON_DOCKERFILE || "infra/daemon/Dockerfile"
).trim();
const defaultDaemonUrl = (process.env.KARLI_DEFAULT_DAEMON_URL || "").trim() || undefined;

const store =
  supabaseUrl && supabaseAnonKey && supabaseServiceRoleKey
    ? new SupabaseCloudInstanceStore({
        supabaseUrl,
        anonKey: supabaseAnonKey,
        serviceRoleKey: supabaseServiceRoleKey,
      })
    : null;

const railway =
  railwayApiToken && railwayProjectId && railwayEnvironmentId && (daemonImage || daemonRepo)
    ? new RailwayProvisioningClient({
        apiToken: railwayApiToken,
        projectId: railwayProjectId,
        environmentId: railwayEnvironmentId,
        daemonImage,
        daemonRepo,
        daemonBranch,
        daemonDockerfilePath,
      })
    : null;

const webDistDir = resolveDefaultWebDistDir();

const server = createKarliCloudServer({
  store,
  railway,
  railwayProjectId,
  railwayEnvironmentId,
  supabaseUrl,
  supabaseAnonKey,
  defaultDaemonUrl,
  webDistDir,
  managedDaemonEnv: collectManagedDaemonEnv(process.env),
  corsOrigin: process.env.KARLI_CLOUD_CORS_ORIGIN || "*",
});

server.listen(port, host, () => {
  const mode = store && railway ? "full Railway provisioning" : "web-only (set Railway + Supabase env vars to enable auto-provisioning)";
  console.log(
    `[karli-cloud] Listening on http://${host}:${port} (${mode}${webDistDir ? `, serving web app from ${webDistDir}` : ""})`,
  );
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

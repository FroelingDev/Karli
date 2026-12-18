import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startKarliDaemon } from "./server.js";
import {
  getEntryMtimeMs,
  removeDaemonStateIfOwned,
  writeDaemonState,
} from "./daemon-state.js";

export * from "./server.js";
export * from "./orchestrator.js";
export * from "./scheduler.js";
export * from "./channel-tunnel.js";
export * from "./daemon-state.js";
export * from "./storage/db.js";
export * from "./memory/memory-store.js";

/**
 * Loads KEY=VALUE pairs from a .env file into process.env without overwriting
 * variables that are already set in the environment.
 */
export function loadEnvFileIfExists(
  filePath: string,
  targetEnv: Record<string, string | undefined> = process.env,
): boolean {
  if (!existsSync(filePath)) return false;
  const content = readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim().replace(/^export\s+/, "");
    if (!key || targetEnv[key] !== undefined) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith("\"") && value.endsWith("\"")) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    targetEnv[key] = value;
  }
  return true;
}

async function runCli(): Promise<void> {
  const dataDir = process.env.KARLI_DATA_DIR || join(homedir(), ".karli");
  const daemonDir = dirname(fileURLToPath(import.meta.url));
  const workspaceRoot = resolve(daemonDir, "../../..");

  for (const candidate of [
    join(dataDir, ".env.local"),
    join(dataDir, ".env"),
    join(process.cwd(), ".env.local"),
    join(process.cwd(), ".env"),
    join(workspaceRoot, ".env.local"),
    join(workspaceRoot, ".env"),
  ]) {
    loadEnvFileIfExists(candidate);
  }

  const port = process.env.KARLI_PORT
    ? Number(process.env.KARLI_PORT)
    : process.env.PORT
      ? Number(process.env.PORT)
      : 4821;
  const host =
    process.env.KARLI_HOST?.trim() ||
    (process.env.RAILWAY_ENVIRONMENT || process.env.PORT ? "0.0.0.0" : "127.0.0.1");
  const authToken = process.env.KARLI_DAEMON_TOKEN?.trim() || undefined;
  const entryPath = fileURLToPath(import.meta.url);

  const daemon = await startKarliDaemon({ port, host, authToken, dataDir });

  writeDaemonState(dataDir, {
    pid: process.pid,
    port: daemon.port,
    url: daemon.url,
    wsUrl: daemon.wsUrl,
    hostId: daemon.hostId,
    entryPath,
    entryMtimeMs: getEntryMtimeMs(entryPath),
    startedAt: new Date().toISOString(),
  });

  // Structured ready line parsed by Electron's main process child spawner
  process.stdout.write(
    `KARLI_DAEMON_READY ${JSON.stringify({
      pid: process.pid,
      port: daemon.port,
      url: daemon.url,
      wsUrl: daemon.wsUrl,
      hostId: daemon.hostId,
    })}\n`,
  );

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    removeDaemonStateIfOwned(dataDir, process.pid);
    await daemon.close();
    process.exit(0);
  };

  // Detached background daemons should stay alive if a parent shell/UI disconnects
  process.on("SIGHUP", () => undefined);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

const isDirectEntry =
  process.argv[1]?.endsWith("index.js") || process.argv[1]?.endsWith("index.ts");

if (isDirectEntry) {
  runCli().catch((err) => {
    process.stderr.write(`Karli daemon failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}

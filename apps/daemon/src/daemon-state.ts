import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const DAEMON_STATE_FILENAME = "daemon-state.json";

export interface DaemonStateRecord {
  pid: number;
  port: number;
  url: string;
  wsUrl: string;
  hostId: string;
  entryPath: string;
  entryMtimeMs: number;
  startedAt: string;
}

export function getDaemonStatePath(dataDir: string): string {
  return join(dataDir, DAEMON_STATE_FILENAME);
}

export function getEntryMtimeMs(entryPath: string): number {
  try {
    return statSync(entryPath).mtimeMs;
  } catch {
    return 0;
  }
}

export function writeDaemonState(dataDir: string, record: DaemonStateRecord): string {
  const filePath = getDaemonStatePath(dataDir);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return filePath;
}

export function readDaemonState(dataDir: string): DaemonStateRecord | null {
  const filePath = getDaemonStatePath(dataDir);
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<DaemonStateRecord>;
    if (
      typeof parsed.pid !== "number" ||
      typeof parsed.port !== "number" ||
      typeof parsed.url !== "string" ||
      typeof parsed.wsUrl !== "string" ||
      typeof parsed.hostId !== "string"
    ) {
      return null;
    }
    return {
      pid: parsed.pid,
      port: parsed.port,
      url: parsed.url,
      wsUrl: parsed.wsUrl,
      hostId: parsed.hostId,
      entryPath: typeof parsed.entryPath === "string" ? parsed.entryPath : "",
      entryMtimeMs: typeof parsed.entryMtimeMs === "number" ? parsed.entryMtimeMs : 0,
      startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
    };
  } catch {
    return null;
  }
}

export function removeDaemonStateIfOwned(dataDir: string, ownerPid: number): void {
  const existing = readDaemonState(dataDir);
  if (!existing || existing.pid !== ownerPid) return;
  try {
    rmSync(getDaemonStatePath(dataDir), { force: true });
  } catch {
    // ignore cleanup errors on shutdown
  }
}

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const LAUNCH_AGENT_LABEL = "com.karli.daemon";
export const DAEMON_STATE_FILENAME = "daemon-state.json";
export const BACKGROUND_PREFS_FILENAME = "background-service.json";

export interface DaemonInfo {
  pid?: number;
  port: number;
  url: string;
  wsUrl: string;
  hostId: string;
  attached?: boolean;
}

export interface PersistedDaemonState {
  pid: number;
  port: number;
  url: string;
  wsUrl: string;
  hostId: string;
  entryPath: string;
  entryMtimeMs: number;
  startedAt: string;
}

export interface BackgroundServicePrefs {
  keepRunningInBackground: boolean;
}

export interface BackgroundServiceStatus {
  platform: NodeJS.Platform;
  launchAgentSupported: boolean;
  launchAgentInstalled: boolean;
  keepRunningInBackground: boolean;
  daemonRunning: boolean;
  daemonPid: number | null;
  plistPath: string;
}

export function getLaunchAgentPlistPath(homeDir: string = homedir()): string {
  return join(homeDir, "Library", "LaunchAgents", `${LAUNCH_AGENT_LABEL}.plist`);
}

export function getBackgroundPrefsPath(dataDir: string): string {
  return join(dataDir, BACKGROUND_PREFS_FILENAME);
}

export function readBackgroundPrefs(
  dataDir: string,
  platform: NodeJS.Platform = process.platform,
): BackgroundServicePrefs {
  const filePath = getBackgroundPrefsPath(dataDir);
  if (!existsSync(filePath)) {
    return { keepRunningInBackground: platform === "darwin" };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<BackgroundServicePrefs>;
    return {
      keepRunningInBackground:
        typeof parsed.keepRunningInBackground === "boolean"
          ? parsed.keepRunningInBackground
          : platform === "darwin",
    };
  } catch {
    return { keepRunningInBackground: platform === "darwin" };
  }
}

export function writeBackgroundPrefs(
  dataDir: string,
  prefs: BackgroundServicePrefs,
): BackgroundServicePrefs {
  const filePath = getBackgroundPrefsPath(dataDir);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(prefs, null, 2)}\n`, "utf8");
  return prefs;
}

export function readPersistedDaemonState(dataDir: string): PersistedDaemonState | null {
  const filePath = join(dataDir, DAEMON_STATE_FILENAME);
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<PersistedDaemonState>;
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

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function probeHealthyDaemon(
  state: PersistedDaemonState,
  timeoutMs = 750,
): Promise<DaemonInfo | null> {
  if (!isProcessAlive(state.pid)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${state.url}/health`, { signal: controller.signal });
    if (!resp.ok) return null;
    const body = (await resp.json()) as { ok?: boolean; hostId?: string; pid?: number };
    if (!body.ok) return null;
    if (body.pid && body.pid !== state.pid) return null;
    return {
      pid: state.pid,
      port: state.port,
      url: state.url,
      wsUrl: state.wsUrl,
      hostId: body.hostId ?? state.hostId,
      attached: true,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function isDaemonBuildCurrent(
  state: PersistedDaemonState,
  expectedEntryPath: string,
): boolean {
  if (!state.entryPath || state.entryPath !== expectedEntryPath) return false;
  try {
    const currentMtimeMs = statSync(expectedEntryPath).mtimeMs;
    return Math.abs(currentMtimeMs - state.entryMtimeMs) < 1;
  } catch {
    return false;
  }
}

export async function stopDaemonPid(pid: number, waitMs = 1500): Promise<void> {
  if (!isProcessAlive(pid)) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // ignore if already exited
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface LaunchAgentConfig {
  label?: string;
  executablePath: string;
  daemonEntryPath: string;
  dataDir: string;
  logDir?: string;
  pathEnv?: string;
  port?: number;
}

export function renderLaunchAgentPlist(config: LaunchAgentConfig): string {
  const label = config.label ?? LAUNCH_AGENT_LABEL;
  const logDir = config.logDir ?? join(config.dataDir, "logs");
  const pathEnv =
    config.pathEnv ??
    process.env.PATH ??
    "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
    `<plist version="1.0">`,
    `<dict>`,
    `  <key>Label</key>`,
    `  <string>${escapeXml(label)}</string>`,
    `  <key>ProgramArguments</key>`,
    `  <array>`,
    `    <string>${escapeXml(config.executablePath)}</string>`,
    `    <string>--no-warnings</string>`,
    `    <string>${escapeXml(config.daemonEntryPath)}</string>`,
    `  </array>`,
    `  <key>EnvironmentVariables</key>`,
    `  <dict>`,
    `    <key>ELECTRON_RUN_AS_NODE</key>`,
    `    <string>1</string>`,
    `    <key>KARLI_DATA_DIR</key>`,
    `    <string>${escapeXml(config.dataDir)}</string>`,
    `    <key>KARLI_PORT</key>`,
    `    <string>${escapeXml(String(config.port ?? 0))}</string>`,
    `    <key>PATH</key>`,
    `    <string>${escapeXml(pathEnv)}</string>`,
    `  </dict>`,
    `  <key>RunAtLoad</key>`,
    `  <true/>`,
    `  <key>KeepAlive</key>`,
    `  <true/>`,
    `  <key>StandardOutPath</key>`,
    `  <string>${escapeXml(join(logDir, "daemon.out.log"))}</string>`,
    `  <key>StandardErrorPath</key>`,
    `  <string>${escapeXml(join(logDir, "daemon.err.log"))}</string>`,
    `</dict>`,
    `</plist>`,
    "",
  ].join("\n");
}

function getGuiDomainTarget(): string {
  const uid = typeof process.getuid === "function" ? process.getuid() : 501;
  return `gui/${uid}`;
}

export function installMacLaunchAgent(
  config: LaunchAgentConfig,
  options: { homeDir?: string; runLaunchctl?: boolean } = {},
): { plistPath: string; loaded: boolean } {
  const plistPath = getLaunchAgentPlistPath(options.homeDir);
  const logDir = config.logDir ?? join(config.dataDir, "logs");
  mkdirSync(dirname(plistPath), { recursive: true });
  mkdirSync(logDir, { recursive: true });
  writeFileSync(plistPath, renderLaunchAgentPlist({ ...config, logDir }), "utf8");

  if (options.runLaunchctl === false || process.platform !== "darwin") {
    return { plistPath, loaded: false };
  }

  const label = config.label ?? LAUNCH_AGENT_LABEL;
  const domain = getGuiDomainTarget();
  try {
    execFileSync("launchctl", ["bootout", `${domain}/${label}`], { stdio: "ignore" });
  } catch {
    // Not previously loaded — safe to ignore
  }
  try {
    execFileSync("launchctl", ["bootstrap", domain, plistPath], { stdio: "ignore" });
    return { plistPath, loaded: true };
  } catch {
    try {
      execFileSync("launchctl", ["load", "-w", plistPath], { stdio: "ignore" });
      return { plistPath, loaded: true };
    } catch {
      return { plistPath, loaded: false };
    }
  }
}

export function uninstallMacLaunchAgent(
  options: { homeDir?: string; label?: string; runLaunchctl?: boolean } = {},
): { plistPath: string; removed: boolean } {
  const label = options.label ?? LAUNCH_AGENT_LABEL;
  const plistPath = getLaunchAgentPlistPath(options.homeDir);

  if (options.runLaunchctl !== false && process.platform === "darwin") {
    const domain = getGuiDomainTarget();
    try {
      execFileSync("launchctl", ["bootout", `${domain}/${label}`], { stdio: "ignore" });
    } catch {
      try {
        execFileSync("launchctl", ["unload", "-w", plistPath], { stdio: "ignore" });
      } catch {
        // Not loaded — ignore
      }
    }
  }

  let removed = false;
  if (existsSync(plistPath)) {
    rmSync(plistPath, { force: true });
    removed = true;
  }
  return { plistPath, removed };
}

export function getBackgroundServiceStatus(
  dataDir: string,
  activeDaemon: DaemonInfo | null,
  options: { homeDir?: string; platform?: NodeJS.Platform } = {},
): BackgroundServiceStatus {
  const platform = options.platform ?? process.platform;
  const plistPath = getLaunchAgentPlistPath(options.homeDir);
  const prefs = readBackgroundPrefs(dataDir, platform);
  const persisted = readPersistedDaemonState(dataDir);
  const pid = activeDaemon?.pid ?? persisted?.pid ?? null;
  const daemonRunning = pid !== null ? isProcessAlive(pid) : Boolean(activeDaemon);

  return {
    platform,
    launchAgentSupported: platform === "darwin",
    launchAgentInstalled: platform === "darwin" && existsSync(plistPath),
    keepRunningInBackground: prefs.keepRunningInBackground,
    daemonRunning,
    daemonPid: daemonRunning ? pid : null,
    plistPath,
  };
}

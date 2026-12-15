import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getBackgroundServiceStatus,
  installMacLaunchAgent,
  isDaemonBuildCurrent,
  readBackgroundPrefs,
  readPersistedDaemonState,
  renderLaunchAgentPlist,
  uninstallMacLaunchAgent,
  writeBackgroundPrefs,
} from "../../../electron/background-service.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-bg-service-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Electron background-service & macOS LaunchAgent", () => {
  it("renders a valid macOS LaunchAgent plist with XML escaping and KeepAlive", () => {
    const plist = renderLaunchAgentPlist({
      executablePath: "/Applications/Karli.app/Contents/MacOS/Karli",
      daemonEntryPath: "/Applications/Karli.app/Resources/daemon/index.js",
      dataDir: "/Users/test/Library/Application Support/Karli & Friends/karli-data",
      port: 0,
    });

    expect(plist).toContain("<string>com.karli.daemon</string>");
    expect(plist).toContain("<key>ELECTRON_RUN_AS_NODE</key>");
    expect(plist).toContain("<key>RunAtLoad</key>\n  <true/>");
    expect(plist).toContain("<key>KeepAlive</key>\n  <true/>");
    expect(plist).toContain("Karli &amp; Friends");
  });

  it("installs, reports status, and uninstalls LaunchAgent plist cleanly", () => {
    const home = makeTempDir();
    const dataDir = join(home, "karli-data");

    const installed = installMacLaunchAgent(
      {
        executablePath: "/usr/local/bin/node",
        daemonEntryPath: "/tmp/daemon.js",
        dataDir,
      },
      { homeDir: home, runLaunchctl: false },
    );

    expect(existsSync(installed.plistPath)).toBe(true);
    expect(readFileSync(installed.plistPath, "utf8")).toContain("com.karli.daemon");

    const status = getBackgroundServiceStatus(
      dataDir,
      { pid: process.pid, port: 4821, url: "http://127.0.0.1:4821", wsUrl: "ws://127.0.0.1:4821/ws", hostId: "h1" },
      { homeDir: home, platform: "darwin" },
    );
    expect(status.launchAgentSupported).toBe(true);
    expect(status.launchAgentInstalled).toBe(true);
    expect(status.daemonRunning).toBe(true);
    expect(status.daemonPid).toBe(process.pid);

    const removed = uninstallMacLaunchAgent({ homeDir: home, runLaunchctl: false });
    expect(removed.removed).toBe(true);
    expect(existsSync(installed.plistPath)).toBe(false);
  });

  it("persists keepRunningInBackground preference and detects daemon build freshness", () => {
    const dir = makeTempDir();
    const fakeEntry = join(dir, "index.js");
    writeFileSync(fakeEntry, "// daemon v1\n", "utf8");

    expect(readBackgroundPrefs(dir, "darwin").keepRunningInBackground).toBe(true);
    writeBackgroundPrefs(dir, { keepRunningInBackground: false });
    expect(readBackgroundPrefs(dir, "darwin").keepRunningInBackground).toBe(false);

    writeFileSync(
      join(dir, "daemon-state.json"),
      JSON.stringify({
        pid: process.pid,
        port: 4900,
        url: "http://127.0.0.1:4900",
        wsUrl: "ws://127.0.0.1:4900/ws",
        hostId: "host-1",
        entryPath: fakeEntry,
        entryMtimeMs: 12345,
        startedAt: new Date().toISOString(),
      }),
      "utf8",
    );

    const state = readPersistedDaemonState(dir);
    expect(state?.pid).toBe(process.pid);
    expect(isDaemonBuildCurrent(state!, fakeEntry)).toBe(false);
  });
});

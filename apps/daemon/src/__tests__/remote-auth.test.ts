import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { startKarliDaemon, type KarliDaemonInstance } from "../server.js";

const dirs: string[] = [];
const daemons: KarliDaemonInstance[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-remote-auth-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.close();
  }
  while (dirs.length > 0) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("24/7 remote daemon Bearer token authentication", () => {
  it("protects /api/* and /ws with KARLI_DAEMON_TOKEN while keeping /health readable", async () => {
    const token = "test-super-secret-token-24-7";
    const daemon = await startKarliDaemon({
      port: 0,
      host: "127.0.0.1",
      authToken: token,
      dataDir: makeTempDir(),
    });
    daemons.push(daemon);

    // /health stays accessible for Docker/systemd health checks and advertises authRequired=true
    const healthResp = await fetch(`${daemon.url}/health`);
    expect(healthResp.status).toBe(200);
    const health = (await healthResp.json()) as { ok: boolean; authRequired: boolean };
    expect(health.ok).toBe(true);
    expect(health.authRequired).toBe(true);

    // Unauthenticated /api/* is rejected with 401
    const unauthResp = await fetch(`${daemon.url}/api/threads`);
    expect(unauthResp.status).toBe(401);

    // Wrong token is rejected with 401
    const wrongResp = await fetch(`${daemon.url}/api/threads`, {
      headers: { Authorization: "Bearer wrong-token" },
    });
    expect(wrongResp.status).toBe(401);

    // Correct Bearer token succeeds
    const okResp = await fetch(`${daemon.url}/api/threads`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(okResp.status).toBe(200);

    // Unauthenticated WebSocket is closed with code 4001
    const unauthCloseCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(daemon.wsUrl);
      ws.on("close", (code) => resolve(code));
    });
    expect(unauthCloseCode).toBe(4001);

    // Authenticated WebSocket (?token=...) connects and receives host_status
    const firstMsgType = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`${daemon.wsUrl}?token=${encodeURIComponent(token)}`);
      ws.on("message", (raw) => {
        const parsed = JSON.parse(raw.toString("utf8")) as { type: string };
        ws.close();
        resolve(parsed.type);
      });
      ws.on("error", reject);
    });
    expect(firstMsgType).toBe("host_status");
  });
});

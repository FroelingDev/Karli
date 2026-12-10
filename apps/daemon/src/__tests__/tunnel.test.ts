import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deriveChannelKey,
  encryptEnvelope,
  exportPublicKey,
  generateIdentityKeyPair,
  importPublicKey,
} from "@karli/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { KarliSupabaseTunnel, loadOrCreateHostIdentity } from "../channel-tunnel.js";

const dirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-tunnel-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("@karli/daemon KarliSupabaseTunnel", () => {
  it("persists a stable host X25519 identity across daemon restarts", async () => {
    const dir = makeTempDir();
    const first = await loadOrCreateHostIdentity(dir);
    const second = await loadOrCreateHostIdentity(dir);

    expect(second.hostId).toBe(first.hostId);
    expect(second.publicKeyBase64).toBe(first.publicKeyBase64);
  });

  it("decrypts E2EE mobile commands and returns typed host responses", async () => {
    const dir = makeTempDir();
    const hostIdentity = await loadOrCreateHostIdentity(dir);
    const mobileIdentity = await generateIdentityKeyPair();
    const mobilePub = await exportPublicKey(mobileIdentity.publicKey);
    const mobileDeviceId = crypto.randomUUID();

    const tunnel = new KarliSupabaseTunnel({
      hostId: hostIdentity.hostId,
      os: "macos",
      keyPair: hostIdentity.keyPair,
      publicKeyBase64: hostIdentity.publicKeyBase64,
      onCommand: async (command) => {
        if (command.type === "ping") {
          return {
            type: "pong",
            requestId: command.requestId,
            sentAt: command.sentAt,
            receivedAt: Date.now(),
          };
        }
        return null;
      },
      getHostMetadata: async () => ({
        detectedAgents: [],
        capabilities: {
          sandboxTiers: ["local-workspace"],
          supportsLanUpgrade: true,
          supportsMcp: true,
          supportsScheduler: true,
        },
      }),
    });

    const sharedKey = await deriveChannelKey(
      mobileIdentity.privateKey,
      await importPublicKey(hostIdentity.publicKeyBase64),
    );

    const requestId = crypto.randomUUID();
    const envelope = await encryptEnvelope(
      { type: "ping", requestId, sentAt: 12345 },
      sharedKey,
      mobileDeviceId,
      mobilePub,
    );

    const reply = await tunnel.handleEncryptedCommand(envelope);
    expect(reply?.type).toBe("pong");
    if (reply?.type === "pong") {
      expect(reply.requestId).toBe(requestId);
    }
    expect(tunnel.getStatus().connectedClients).toBe(1);
  });
});

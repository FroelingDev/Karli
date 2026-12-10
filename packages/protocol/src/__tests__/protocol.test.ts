import { describe, expect, it } from "vitest";
import {
  KarliEventSchema,
  ChannelCommandSchema,
  EncryptedEnvelopeSchema,
  decryptEnvelope,
  deriveChannelKey,
  encryptEnvelope,
  exportPublicKey,
  generateIdentityKeyPair,
  getHostChannelName,
  importPublicKey,
} from "../index.js";

describe("@karli/protocol schemas", () => {
  it("validates a Karli multi-message event", () => {
    const parsed = KarliEventSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      threadId: "22222222-2222-4222-8222-222222222222",
      seq: 4,
      createdAt: "2026-12-09T10:00:00.000Z",
      kind: "karli_message",
      payload: {
        text: "Finished analyzing your repo — I put an interactive plan in the canvas.",
        driver: "claude-code",
        proactive: false,
      },
    });

    expect(parsed.kind).toBe("karli_message");
    expect(parsed.seq).toBe(4);
  });

  it("validates a send_prompt channel command", () => {
    const cmd = ChannelCommandSchema.parse({
      type: "send_prompt",
      requestId: "33333333-3333-4333-8333-333333333333",
      threadId: "22222222-2222-4222-8222-222222222222",
      text: "Check my open PRs every weekday at 8:30am",
      driver: "gemini-cli",
    });

    expect(cmd.type).toBe("send_prompt");
    if (cmd.type === "send_prompt") {
      expect(cmd.attachments).toEqual([]);
    }
  });

  it("formats deterministic Supabase channel names", () => {
    expect(getHostChannelName("u1", "h1")).toBe("karli:user:u1:host:h1");
  });
});

describe("@karli/protocol E2EE channel crypto", () => {
  it("encrypts and decrypts payloads between mobile and host daemon", async () => {
    const mobile = await generateIdentityKeyPair();
    const host = await generateIdentityKeyPair();

    const mobilePubB64 = await exportPublicKey(mobile.publicKey);
    const hostPubB64 = await exportPublicKey(host.publicKey);

    const mobileShared = await deriveChannelKey(
      mobile.privateKey,
      await importPublicKey(hostPubB64),
    );
    const hostShared = await deriveChannelKey(
      host.privateKey,
      await importPublicKey(mobilePubB64),
    );

    const command = {
      type: "send_prompt",
      requestId: "44444444-4444-4444-8444-444444444444",
      threadId: "22222222-2222-4222-8222-222222222222",
      text: "Hello Karli through the encrypted channel!",
    };

    const envelope = await encryptEnvelope(
      command,
      mobileShared,
      "55555555-5555-4555-8555-555555555555",
      mobilePubB64,
    );

    expect(EncryptedEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(envelope.ciphertext).not.toContain("Hello Karli");

    const decrypted = await decryptEnvelope<typeof command>(envelope, hostShared);
    expect(decrypted).toEqual(command);
  });

  it("rejects tampered envelopes or mismatched keys", async () => {
    const alice = await generateIdentityKeyPair();
    const bob = await generateIdentityKeyPair();
    const mallory = await generateIdentityKeyPair();

    const aliceShared = await deriveChannelKey(alice.privateKey, bob.publicKey);
    const wrongShared = await deriveChannelKey(mallory.privateKey, alice.publicKey);
    const alicePub = await exportPublicKey(alice.publicKey);

    const envelope = await encryptEnvelope(
      { secret: "top-secret" },
      aliceShared,
      "66666666-6666-4666-8666-666666666666",
      alicePub,
    );

    await expect(decryptEnvelope(envelope, wrongShared)).rejects.toThrow();

    const bobShared = await deriveChannelKey(bob.privateKey, alice.publicKey);
    const tampered = { ...envelope, senderId: "77777777-7777-4777-8777-777777777777" };
    await expect(decryptEnvelope(tampered, bobShared)).rejects.toThrow();
  });
});

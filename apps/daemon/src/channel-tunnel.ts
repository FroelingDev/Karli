import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { createKarliSupabaseClient } from "@karli/client-runtime";
import {
  ChannelCommandSchema,
  EncryptedEnvelopeSchema,
  decryptEnvelope,
  deriveChannelKey,
  encryptEnvelope,
  exportPublicKey,
  generateIdentityKeyPair,
  getHostChannelName,
  importPublicKey,
  type ChannelCommand,
  type ChannelMessage,
  type DetectedAgent,
  type HostCapabilities,
  type HostOs,
  type IdentityKeyPair,
} from "@karli/protocol";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

interface PersistedHostIdentity {
  hostId: string;
  publicKeyJwk: JsonWebKey;
  privateKeyJwk: JsonWebKey;
  publicKeyBase64: string;
}

export interface TunnelConnectInput {
  supabaseUrl: string;
  supabaseAnonKey: string;
  accessToken: string;
  refreshToken: string;
  userId: string;
}

export interface TunnelStatus {
  connected: boolean;
  hostId: string;
  hostName: string;
  hostPublicKey: string;
  userId: string | null;
  connectedClients: number;
  pairingPayload: string;
}

/**
 * Loads or generates a persistent X25519 host identity so mobile clients keep
 * a stable E2EE key across daemon restarts.
 */
export async function loadOrCreateHostIdentity(
  dataDir: string,
  preferredHostId?: string,
): Promise<{
  hostId: string;
  keyPair: IdentityKeyPair;
  publicKeyBase64: string;
}> {
  const filePath = join(dataDir, "host-identity.json");
  if (existsSync(filePath)) {
    const saved = JSON.parse(readFileSync(filePath, "utf8")) as PersistedHostIdentity;
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      saved.publicKeyJwk,
      { name: "X25519" },
      true,
      [],
    );
    const privateKey = await crypto.subtle.importKey(
      "jwk",
      saved.privateKeyJwk,
      { name: "X25519" },
      true,
      ["deriveBits"],
    );
    return {
      hostId: saved.hostId,
      keyPair: { publicKey, privateKey },
      publicKeyBase64: saved.publicKeyBase64,
    };
  }

  const hostId = preferredHostId ?? crypto.randomUUID();
  const keyPair = await generateIdentityKeyPair();
  const publicKeyBase64 = await exportPublicKey(keyPair.publicKey);
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const privateKeyJwk = await crypto.subtle.exportKey("jwk", keyPair.privateKey);

  mkdirSync(dirname(filePath), { recursive: true });
  const persisted: PersistedHostIdentity = {
    hostId,
    publicKeyJwk,
    privateKeyJwk,
    publicKeyBase64,
  };
  writeFileSync(filePath, JSON.stringify(persisted, null, 2), "utf8");

  return { hostId, keyPair, publicKeyBase64 };
}

/**
 * Manages the outbound E2EE Supabase Realtime Broadcast + Presence tunnel
 * connecting this host daemon to paired mobile/web Karli clients.
 */
export class KarliSupabaseTunnel {
  readonly hostId: string;
  readonly hostName: string;
  readonly os: HostOs;
  readonly publicKeyBase64: string;
  private readonly keyPair: IdentityKeyPair;
  private readonly onCommand: (command: ChannelCommand) => Promise<ChannelMessage | null>;
  private readonly getHostMetadata: () => Promise<{
    detectedAgents: DetectedAgent[];
    capabilities: HostCapabilities;
  }>;

  private supabase: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private userId: string | null = null;
  private connected = false;
  private readonly peerKeys = new Map<string, CryptoKey>();

  constructor(options: {
    hostId: string;
    os: HostOs;
    keyPair: IdentityKeyPair;
    publicKeyBase64: string;
    onCommand: (command: ChannelCommand) => Promise<ChannelMessage | null>;
    getHostMetadata: () => Promise<{
      detectedAgents: DetectedAgent[];
      capabilities: HostCapabilities;
    }>;
  }) {
    this.hostId = options.hostId;
    this.hostName = hostname();
    this.os = options.os;
    this.keyPair = options.keyPair;
    this.publicKeyBase64 = options.publicKeyBase64;
    this.onCommand = options.onCommand;
    this.getHostMetadata = options.getHostMetadata;
  }

  getStatus(): TunnelStatus {
    return {
      connected: this.connected,
      hostId: this.hostId,
      hostName: this.hostName,
      hostPublicKey: this.publicKeyBase64,
      userId: this.userId,
      connectedClients: this.peerKeys.size,
      pairingPayload: JSON.stringify({
        v: 1,
        hostId: this.hostId,
        hostName: this.hostName,
        hostPublicKey: this.publicKeyBase64,
      }),
    };
  }

  async connect(input: TunnelConnectInput): Promise<TunnelStatus> {
    await this.disconnect();

    const supabase = createKarliSupabaseClient({
      supabaseUrl: input.supabaseUrl,
      supabaseAnonKey: input.supabaseAnonKey,
    });

    const { error: authError } = await supabase.auth.setSession({
      access_token: input.accessToken,
      refresh_token: input.refreshToken,
    });
    if (authError) {
      throw new Error(`Supabase session error: ${authError.message}`);
    }

    await supabase.realtime.setAuth(input.accessToken);

    const { detectedAgents, capabilities } = await this.getHostMetadata();

    // Register / heartbeat this host in Postgres (protected by RLS)
    const { error: hostUpsertError } = await supabase.from("hosts").upsert({
      id: this.hostId,
      user_id: input.userId,
      name: this.hostName,
      os: this.os,
      arch: process.arch,
      public_key: this.publicKeyBase64,
      detected_agents: detectedAgents,
      capabilities,
      last_seen_at: new Date().toISOString(),
    });
    if (hostUpsertError) {
      throw new Error(`Failed to register host: ${hostUpsertError.message}`);
    }

    const channelName = getHostChannelName(input.userId, this.hostId);
    const channel = supabase.channel(channelName, {
      config: {
        private: true,
        broadcast: { self: false, ack: true },
        presence: { key: this.hostId },
      },
    });

    channel.on("broadcast", { event: "client_command" }, async ({ payload }) => {
      try {
        const reply = await this.handleEncryptedCommand(payload);
        if (reply) {
          await this.broadcastMessage(reply);
        }
      } catch {
        // Ignore undecryptable or unauthorized frames
      }
    });

    await new Promise<void>((resolve, reject) => {
      channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({
            role: "host",
            hostId: this.hostId,
            hostName: this.hostName,
            detectedAgents,
            capabilities,
            onlineAt: new Date().toISOString(),
          });
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          reject(new Error(`Supabase channel error: ${status}`));
        }
      });
    });

    this.supabase = supabase;
    this.channel = channel;
    this.userId = input.userId;
    this.connected = true;

    return this.getStatus();
  }

  /**
   * Decrypts an incoming client E2EE envelope, remembers the peer's derived channel key,
   * and executes the validated ChannelCommand.
   */
  async handleEncryptedCommand(rawPayload: unknown): Promise<ChannelMessage | null> {
    const envelope = EncryptedEnvelopeSchema.parse(rawPayload);
    const sharedKey = await this.getOrDerivePeerKey(
      envelope.senderId,
      envelope.senderPublicKey,
    );
    const decrypted = await decryptEnvelope(envelope, sharedKey);
    const command = ChannelCommandSchema.parse(decrypted);
    return this.onCommand(command);
  }

  /**
   * Encrypts and broadcasts a ChannelMessage to every connected remote client on the tunnel.
   */
  async broadcastMessage(message: ChannelMessage): Promise<void> {
    if (!this.connected || !this.channel) return;

    for (const [, sharedKey] of this.peerKeys) {
      const envelope = await encryptEnvelope(
        message,
        sharedKey,
        this.hostId,
        this.publicKeyBase64,
      );
      await this.channel.send({
        type: "broadcast",
        event: "host_message",
        payload: envelope,
      });
    }

    // Trigger mobile push notification via Supabase Edge Function on proactive messages
    if (
      this.supabase &&
      message.type === "event" &&
      message.event.kind === "karli_message" &&
      message.event.payload.proactive
    ) {
      await this.supabase.functions
        .invoke("push-notify", {
          body: {
            threadId: message.event.threadId,
            title: "Karli",
            body: message.event.payload.text.slice(0, 140),
            kind: "karli_message",
          },
        })
        .catch(() => undefined);
    }
  }

  private async getOrDerivePeerKey(
    peerId: string,
    peerPublicKeyBase64: string,
  ): Promise<CryptoKey> {
    const existing = this.peerKeys.get(peerId);
    if (existing) return existing;

    const peerKey = await importPublicKey(peerPublicKeyBase64);
    const shared = await deriveChannelKey(this.keyPair.privateKey, peerKey);
    this.peerKeys.set(peerId, shared);
    return shared;
  }

  async disconnect(): Promise<void> {
    if (this.channel && this.supabase) {
      await this.supabase.removeChannel(this.channel).catch(() => undefined);
    }
    this.channel = null;
    this.supabase = null;
    this.connected = false;
    this.userId = null;
    this.peerKeys.clear();
  }
}

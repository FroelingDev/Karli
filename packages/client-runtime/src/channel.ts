import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import {
  ChannelCommandSchema,
  ChannelMessageSchema,
  EncryptedEnvelopeSchema,
  decryptEnvelope,
  deriveChannelKey,
  encryptEnvelope,
  exportPublicKey,
  getHostChannelName,
  importPublicKey,
  type ChannelCommand,
  type ChannelMessage,
  type IdentityKeyPair,
} from "@karli/protocol";
import type { KarliStore } from "./store.js";

export interface KarliChannelOptions {
  supabase: SupabaseClient;
  store: KarliStore;
  userId: string;
  hostId: string;
  hostPublicKey: string;
  deviceId: string;
  deviceKeys: IdentityKeyPair;
  onMessage?: (message: ChannelMessage) => void;
  onError?: (error: Error) => void;
}

/**
 * Manages an E2EE-encrypted Supabase Realtime Broadcast + Presence channel
 * between a Karli client (Desktop or Mobile) and a user's Karli Host Daemon.
 */
export class KarliChannelClient {
  private readonly options: KarliChannelOptions;
  private channel: RealtimeChannel | null = null;
  private sharedKey: CryptoKey | null = null;
  private localPublicKeyB64: string | null = null;

  constructor(options: KarliChannelOptions) {
    this.options = options;
  }

  async connect(): Promise<void> {
    const { supabase, store, userId, hostId, hostPublicKey, deviceId, deviceKeys } =
      this.options;

    store.setConnectionState("connecting");

    const peerKey = await importPublicKey(hostPublicKey);
    this.sharedKey = await deriveChannelKey(deviceKeys.privateKey, peerKey);
    this.localPublicKeyB64 = await exportPublicKey(deviceKeys.publicKey);

    await supabase.realtime.setAuth();

    const channelName = getHostChannelName(userId, hostId);
    const channel = supabase.channel(channelName, {
      config: {
        private: true,
        broadcast: { self: false, ack: true },
        presence: { key: deviceId },
      },
    });

    channel.on("broadcast", { event: "host_message" }, async ({ payload }) => {
      try {
        if (!this.sharedKey) return;
        const envelope = EncryptedEnvelopeSchema.parse(payload);
        const decrypted = await decryptEnvelope(envelope, this.sharedKey);
        const message = ChannelMessageSchema.parse(decrypted);
        store.applyChannelMessage(message);
        this.options.onMessage?.(message);
      } catch (err) {
        this.options.onError?.(
          err instanceof Error ? err : new Error("Failed to decrypt channel message"),
        );
      }
    });

    channel.on("presence", { event: "sync" }, () => {
      const presence = channel.presenceState();
      const hostPresent = Object.keys(presence).includes(hostId);
      store.setHostOnline(hostId, hostPresent);
    });

    await new Promise<void>((resolve, reject) => {
      channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          store.setConnectionState("connected");
          await channel.track({
            role: "client",
            deviceId,
            onlineAt: new Date().toISOString(),
          });
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          store.setConnectionState("reconnecting");
          reject(new Error(`Channel subscription failed: ${status}`));
        } else if (status === "CLOSED") {
          store.setConnectionState("disconnected");
        }
      });
    });

    this.channel = channel;
  }

  async sendCommand(command: ChannelCommand): Promise<void> {
    if (!this.channel || !this.sharedKey || !this.localPublicKeyB64) {
      throw new Error("Karli channel is not connected");
    }

    const validated = ChannelCommandSchema.parse(command);
    const envelope = await encryptEnvelope(
      validated,
      this.sharedKey,
      this.options.deviceId,
      this.localPublicKeyB64,
    );

    const status = await this.channel.send({
      type: "broadcast",
      event: "client_command",
      payload: envelope,
    });

    if (status !== "ok") {
      throw new Error(`Failed to send channel command: ${status}`);
    }
  }

  async requestSync(threadId: string): Promise<void> {
    const sinceSeq = this.options.store.getLastSeq(threadId);
    await this.sendCommand({
      type: "sync_request",
      requestId: crypto.randomUUID(),
      threadId,
      sinceSeq,
    });
  }

  async disconnect(): Promise<void> {
    if (this.channel) {
      await this.options.supabase.removeChannel(this.channel);
      this.channel = null;
    }
    this.sharedKey = null;
    this.options.store.setConnectionState("disconnected");
  }
}

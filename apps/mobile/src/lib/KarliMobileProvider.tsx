import * as React from "react";
import { Platform } from "react-native";
import {
  KarliChannelClient,
  KarliStore,
  createKarliSupabaseClient,
  type KarliStateSnapshot,
} from "@karli/client-runtime";
import {
  ChannelMessageSchema,
  type AgentDriverId,
  type Artifact,
  type KarliEvent,
  type ChannelCommand,
  type DetectedAgent,
  type Host,
  type Thread,
} from "@karli/protocol";
import { getOrCreateMobileIdentity } from "./identity";
import { registerForKarliPushToken } from "./notifications";

type KarliSupabaseClient = ReturnType<typeof createKarliSupabaseClient>;

export type TransportMode = "disconnected" | "lan" | "supabase-channel";

export interface KarliMobileContextValue {
  snapshot: KarliStateSnapshot;
  mode: TransportMode;
  activeHostName: string;
  detectedAgents: DetectedAgent[];
  availableHosts: Host[];
  activeThreadId: string | null;
  setActiveThreadId: (id: string) => void;
  connectLan: (lanUrl: string) => Promise<void>;
  signInSupabase: (input: {
    supabaseUrl: string;
    supabaseAnonKey: string;
    email: string;
    password: string;
    mode?: "signin" | "signup";
  }) => Promise<Host[]>;
  connectToHostChannel: (host: Host) => Promise<void>;
  disconnect: () => Promise<void>;
  sendPrompt: (text: string) => Promise<void>;
  switchDriver: (driver: AgentDriverId) => Promise<void>;
  approveTool: (approvalRequestId: string, approved: boolean) => Promise<void>;
  updateArtifactState: (artifactId: string, uiState: Record<string, unknown>) => Promise<void>;
}

const KarliMobileContext = React.createContext<KarliMobileContextValue | null>(null);

export function KarliMobileProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [store] = React.useState(() => new KarliStore());
  const snapshot = React.useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  const [mode, setMode] = React.useState<TransportMode>("disconnected");
  const [activeHostName, setActiveHostName] = React.useState("Not connected");
  const [detectedAgents, setDetectedAgents] = React.useState<DetectedAgent[]>([]);
  const [availableHosts, setAvailableHosts] = React.useState<Host[]>([]);
  const [activeThreadId, setActiveThreadId] = React.useState<string | null>(null);

  const wsRef = React.useRef<WebSocket | null>(null);
  const channelRef = React.useRef<KarliChannelClient | null>(null);
  const supabaseRef = React.useRef<KarliSupabaseClient | null>(null);
  const userIdRef = React.useRef<string | null>(null);

  const disconnect = React.useCallback(async () => {
    wsRef.current?.close();
    wsRef.current = null;
    if (channelRef.current) {
      await channelRef.current.disconnect();
      channelRef.current = null;
    }
    store.setConnectionState("disconnected");
    setMode("disconnected");
  }, [store]);

  const sendCommand = React.useCallback(async (command: ChannelCommand) => {
    if (channelRef.current) {
      await channelRef.current.sendCommand(command);
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(command));
      return;
    }
    throw new Error("Not connected to a Karli host");
  }, []);

  /**
   * Direct Wi-Fi / LAN connection to a Karli Desktop daemon (`http://<mac-ip>:4821`).
   */
  const connectLan = React.useCallback(
    async (rawUrl: string) => {
      await disconnect();
      const baseUrl = rawUrl.trim().replace(/\/+$/, "");
      const wsUrl = `${baseUrl.replace(/^http/, "ws")}/ws`;
      store.setConnectionState("connecting");

      const [healthResp, threadsResp] = await Promise.all([
        fetch(`${baseUrl}/health`),
        fetch(`${baseUrl}/api/threads`),
      ]);
      if (!healthResp.ok) {
        throw new Error(`Could not reach Karli daemon at ${baseUrl}`);
      }

      const health = (await healthResp.json()) as {
        hostName: string;
        detectedAgents: DetectedAgent[];
      };
      setActiveHostName(health.hostName);
      setDetectedAgents(health.detectedAgents);

      if (threadsResp.ok) {
        const { threads } = (await threadsResp.json()) as { threads: Thread[] };
        for (const t of threads) store.upsertThread(t);
        if (threads[0]) {
          setActiveThreadId(threads[0].id);
          const evResp = await fetch(`${baseUrl}/api/threads/${threads[0].id}/events?since=0`);
          if (evResp.ok) {
            const { events, artifacts } = (await evResp.json()) as {
              events: KarliEvent[];
              artifacts?: Artifact[];
            };
            store.applyChannelMessage({
              type: "sync_response",
              requestId: crypto.randomUUID(),
              threadId: threads[0].id,
              events,
              artifacts: artifacts ?? [],
            });
          }
        }
      }

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        store.setConnectionState("connected");
        setMode("lan");
      };
      ws.onmessage = (event) => {
        try {
          const parsed = ChannelMessageSchema.parse(JSON.parse(String(event.data)));
          if (parsed.type === "host_status") {
            setDetectedAgents(parsed.detectedAgents);
          }
          store.applyChannelMessage(parsed);
        } catch {
          // Ignore invalid payloads
        }
      };
      ws.onclose = () => {
        store.setConnectionState("disconnected");
      };
    },
    [disconnect, store],
  );

  /**
   * Signs into Supabase Auth, registers this mobile device & push token, and fetches user's hosts.
   */
  const signInSupabase = React.useCallback(
    async (input: {
      supabaseUrl: string;
      supabaseAnonKey: string;
      email: string;
      password: string;
      mode?: "signin" | "signup";
    }) => {
      const supabase = createKarliSupabaseClient({
        supabaseUrl: input.supabaseUrl.trim(),
        supabaseAnonKey: input.supabaseAnonKey.trim(),
      });

      const authResult =
        input.mode === "signup"
          ? await supabase.auth.signUp({
              email: input.email.trim(),
              password: input.password,
            })
          : await supabase.auth.signInWithPassword({
              email: input.email.trim(),
              password: input.password,
            });

      if (authResult.error) {
        throw new Error(authResult.error.message);
      }

      if (input.mode === "signup" && !authResult.data.session) {
        throw new Error(
          "Account created! Check your email to confirm your address, then sign in.",
        );
      }

      const user = authResult.data.user;
      if (!user) {
        throw new Error("Supabase authentication failed");
      }

      supabaseRef.current = supabase;
      userIdRef.current = user.id;

      // Register device key + push token in background
      const [identity, pushToken] = await Promise.all([
        getOrCreateMobileIdentity(),
        registerForKarliPushToken(),
      ]);

      await supabase.functions
        .invoke("pair-device", {
          body: {
            deviceId: identity.deviceId,
            name: Platform.OS === "ios" ? "iPhone" : "Android",
            platform: Platform.OS === "ios" ? "ios" : "android",
            publicKey: identity.publicKeyBase64,
            pushToken,
          },
        })
        .catch(() => undefined);

      const { data: hostRows, error: hostErr } = await supabase
        .from("hosts")
        .select("*")
        .eq("user_id", user.id)
        .order("last_seen_at", { ascending: false });

      if (hostErr) {
        throw new Error(hostErr.message);
      }

      const hosts: Host[] = (hostRows ?? []).map((row) => ({
        id: String(row.id),
        userId: String(row.user_id),
        name: String(row.name),
        os: row.os as Host["os"],
        arch: String(row.arch ?? "arm64"),
        publicKey: String(row.public_key),
        detectedAgents: (row.detected_agents as DetectedAgent[]) ?? [],
        capabilities: (row.capabilities as Host["capabilities"]) ?? {
          sandboxTiers: ["local-workspace"],
          supportsLanUpgrade: false,
          supportsMcp: true,
          supportsScheduler: true,
        },
        online: true,
        lastSeenAt: String(row.last_seen_at),
      }));

      setAvailableHosts(hosts);
      for (const h of hosts) store.upsertHost(h);
      return hosts;
    },
    [store],
  );

  /**
   * Opens an E2EE Supabase Realtime channel tunnel to a specific registered desktop/VPS host.
   */
  const connectToHostChannel = React.useCallback(
    async (host: Host) => {
      if (!supabaseRef.current || !userIdRef.current) {
        throw new Error("Sign into Supabase first");
      }
      await disconnect();

      const identity = await getOrCreateMobileIdentity();
      const client = new KarliChannelClient({
        supabase: supabaseRef.current,
        store,
        userId: userIdRef.current,
        hostId: host.id,
        hostPublicKey: host.publicKey,
        deviceId: identity.deviceId,
        deviceKeys: identity.keyPair,
      });

      await client.connect();
      channelRef.current = client;
      setActiveHostName(host.name);
      setDetectedAgents(host.detectedAgents);
      setMode("supabase-channel");

      // Create or reuse a thread for this host channel
      const existingThread = Object.values(store.getSnapshot().threads).find(
        (t) => t.hostId === host.id,
      );
      if (existingThread) {
        setActiveThreadId(existingThread.id);
        await client.requestSync(existingThread.id);
      } else {
        const defaultDriver =
          host.detectedAgents.find((a) => a.authenticated)?.driver ?? "direct-api";
        const thread: Thread = {
          id: crypto.randomUUID(),
          userId: userIdRef.current,
          hostId: host.id,
          activeDriver: defaultDriver,
          title: `${host.name} · Karli`,
          summary: null,
          pinned: false,
          archived: false,
          lastSeq: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        store.upsertThread(thread);
        setActiveThreadId(thread.id);
      }
    },
    [disconnect, store],
  );

  const sendPrompt = React.useCallback(
    async (text: string) => {
      if (!activeThreadId) return;
      const activeThread = store.getSnapshot().threads[activeThreadId];
      await sendCommand({
        type: "send_prompt",
        requestId: crypto.randomUUID(),
        threadId: activeThreadId,
        text,
        driver: activeThread?.activeDriver,
        attachments: [],
      });
    },
    [activeThreadId, sendCommand, store],
  );

  const switchDriver = React.useCallback(
    async (driver: AgentDriverId) => {
      if (!activeThreadId) return;
      const existing = store.getSnapshot().threads[activeThreadId];
      if (existing) {
        store.upsertThread({ ...existing, activeDriver: driver });
      }
      await sendCommand({
        type: "switch_driver",
        requestId: crypto.randomUUID(),
        threadId: activeThreadId,
        driver,
      });
    },
    [activeThreadId, sendCommand, store],
  );

  const approveTool = React.useCallback(
    async (approvalRequestId: string, approved: boolean) => {
      if (!activeThreadId) return;
      await sendCommand({
        type: "approve_tool",
        requestId: crypto.randomUUID(),
        threadId: activeThreadId,
        approvalRequestId,
        approved,
      });
    },
    [activeThreadId, sendCommand],
  );

  const updateArtifactState = React.useCallback(
    async (artifactId: string, uiState: Record<string, unknown>) => {
      if (!activeThreadId) return;
      await sendCommand({
        type: "artifact_update_state",
        requestId: crypto.randomUUID(),
        threadId: activeThreadId,
        artifactId,
        uiState,
      });
    },
    [activeThreadId, sendCommand],
  );

  return (
    <KarliMobileContext.Provider
      value={{
        snapshot,
        mode,
        activeHostName,
        detectedAgents,
        availableHosts,
        activeThreadId,
        setActiveThreadId,
        connectLan,
        signInSupabase,
        connectToHostChannel,
        disconnect,
        sendPrompt,
        switchDriver,
        approveTool,
        updateArtifactState,
      }}
    >
      {children}
    </KarliMobileContext.Provider>
  );
}

export function useKarliMobile(): KarliMobileContextValue {
  const ctx = React.useContext(KarliMobileContext);
  if (!ctx) {
    throw new Error("useKarliMobile must be used within <KarliMobileProvider>");
  }
  return ctx;
}

import * as React from "react";
import { KarliStore, type KarliStateSnapshot } from "@karli/client-runtime";
import {
  ChannelMessageSchema,
  DEFAULT_MODEL_ROUTING_SETTINGS,
  ModelRoutingSettingsSchema,
  type AgentDriverId,
  type ApprovalDecision,
  type ApprovalRequest,
  type Artifact,
  type Avatar,
  type ArtifactAccessEntry,
  type ArtifactAccessLevel,
  type ArtifactCategory,
  type ArtifactComment,
  type ArtifactCommentAnchor,
  type ArtifactKind,
  type AttachmentRef,
  type KarliEvent,
  type ChannelCommand,
  type ComputerSignInRequest,
  type DetectedAgent,
  type MisfirePolicy,
  type ModelRoutingSettings,
  type PendingSecretRequest,
  type PluginConfig,
  type PluginTransport,
  type SandboxTier,
  type Schedule,
  type SecretCategory,
  type SecretMetadata,
  type Space,
  type Team,
  type TeamRole,
  type Thread,
  type VirtualComputerMode,
  type VirtualComputerStatus,
} from "@karli/protocol";

import type { ChannelTunnelStatus } from "../components/ChannelsDialog.js";

interface DaemonInfo {
  port: number;
  url: string;
  wsUrl: string;
  hostId: string;
}

export interface BackgroundServiceStatusInfo {
  platform: string;
  launchAgentSupported: boolean;
  launchAgentInstalled: boolean;
  keepRunningInBackground: boolean;
  daemonRunning: boolean;
  daemonPid: number | null;
  plistPath: string;
}

declare global {
  interface Window {
    karliDesktop?: {
      getDaemonInfo: () => Promise<DaemonInfo | null>;
      notify?: (payload: {
        title?: string;
        body: string;
        threadId?: string;
        silent?: boolean;
      }) => Promise<boolean>;
      setBadgeCount?: (count: number) => Promise<number>;
      onFocusThread?: (callback: (threadId: string) => void) => () => void;
      onWindowFocus?: (callback: () => void) => () => void;
      getBackgroundServiceStatus?: () => Promise<BackgroundServiceStatusInfo>;
      setKeepRunningInBackground?: (enabled: boolean) => Promise<BackgroundServiceStatusInfo>;
      setLaunchAgentEnabled?: (enabled: boolean) => Promise<BackgroundServiceStatusInfo>;
      exportPdf?: (payload: { html: string; fileName: string }) => Promise<
        { status: "saved"; path: string } | { status: "canceled" } | { status: "error"; message: string }
      >;
      /** Photographs pages or single objects of a deck document (see electron/main.ts). */
      captureDeck?: (payload: {
        html: string;
        width: number;
        height: number;
        shots: Array<{ page: number; mode: "page" | "bg" | "el"; id?: string }>;
      }) => Promise<
        | { status: "ok"; shots: Array<{ png: string; rect: { x: number; y: number; width: number; height: number } } | null> }
        | { status: "error"; message: string }
      >;
      saveExport?: (payload: {
        kind: "png" | "pptx";
        baseName: string;
        files: Array<{ name: string; base64: string }>;
      }) => Promise<{ status: "saved"; path: string } | { status: "canceled" } | { status: "error"; message: string }>;
    };
  }
}

export interface KarliSkillInfo {
  id: string;
  slug?: string;
  name: string;
  description: string;
  source: string;
  path: string;
  version?: number;
  instructions?: string;
  editable?: boolean;
  updatedAt?: string;
}

export interface KarliMemoryFileInfo {
  file: "SOUL.md" | "USER.md" | "MEMORY.md" | "daily";
  key: string;
  label: string;
  description: string;
  content: string;
  updatedAt: string | null;
}

export interface PluginSkillItem {
  id: string;
  name: string;
  description: string;
  promptHint?: string;
}

export interface PluginCatalogItem {
  slug: string;
  name: string;
  developer?: string;
  description: string;
  category: string;
  transport: PluginTransport;
  composioToolkit?: string;
  brandSlug?: string;
  tileBg?: string;
  tileKind?: "brand" | "messages" | "mail" | "notes" | "reminders" | "calendar" | "composio";
  featured?: boolean;
  recommended?: boolean;
  nativeBuiltIn?: boolean;
  nativeMacApp?: "notes" | "reminders" | "calendar" | "mail" | "messages";
  command?: string;
  args?: string[];
  defaultUrl?: string;
  skills?: PluginSkillItem[];
  secretHint?: {
    secretName: string;
    label: string;
    placeholder: string;
    injectAs: "header-bearer" | "env" | "header-api-key";
    envKey?: string;
    headerName?: string;
  };
}

export interface DaemonEndpointConfig {
  mode: "local" | "remote";
  remoteUrl: string;
  authToken: string;
}

export interface DaemonEndpointTestResult {
  ok: boolean;
  hostName?: string;
  os?: string;
  authRequired?: boolean;
  error?: string;
}

export interface UseDaemonConnectionResult {
  snapshot: KarliStateSnapshot;
  daemonUrl: string;
  daemonEndpointConfig: DaemonEndpointConfig;
  updateDaemonEndpointConfig: (next: DaemonEndpointConfig) => void;
  testDaemonEndpoint: (url: string, authToken: string) => Promise<DaemonEndpointTestResult>;
  testMacConnector: (
    app: "notes" | "reminders" | "calendar" | "mail" | "messages",
  ) => Promise<{ ok: boolean; error?: string; permissionHint?: string }>;
  hostName: string;
  activeSandboxTier: SandboxTier;
  detectedAgents: DetectedAgent[];
  schedules: Schedule[];
  skills: KarliSkillInfo[];
  memoryFiles: KarliMemoryFileInfo[];
  channelStatus: ChannelTunnelStatus | null;
  modelSettings: ModelRoutingSettings;
  computerStatus: VirtualComputerStatus | null;
  plugins: PluginConfig[];
  pluginCatalog: PluginCatalogItem[];
  composioReady: boolean;
  composioManagedByEnv: boolean;
  secrets: SecretMetadata[];
  secretStorageBackend: "macos-keychain" | "encrypted-file";
  pendingSecretRequest: PendingSecretRequest | null;
  pendingSignInRequest: ComputerSignInRequest | null;
  approvals: ApprovalRequest[];
  resolveApproval: (approvalId: string, decision: ApprovalDecision) => void;
  activeThreadId: string | null;
  setActiveThreadId: (threadId: string) => void;
  createThread: (driver?: AgentDriverId, title?: string) => Promise<Thread | null>;
  updateThread: (
    threadId: string,
    patch: { title?: string; pinned?: boolean; archived?: boolean },
  ) => Promise<void>;
  deleteThread: (threadId: string) => Promise<void>;
  sendPrompt: (
    threadId: string,
    text: string,
    driver?: AgentDriverId,
    attachments?: AttachmentRef[],
  ) => void;
  uploadAttachment: (file: File) => Promise<AttachmentRef>;
  switchDriver: (threadId: string, driver: AgentDriverId) => void;
  saveModelSettings: (settings: ModelRoutingSettings) => Promise<void>;
  refreshAgents: () => Promise<void>;
  setComputerMode: (mode: VirtualComputerMode) => Promise<void>;
  setComputerHumanControl: (humanControl: boolean) => Promise<void>;
  completeComputerSignIn: (requestId: string) => Promise<void>;
  cancelComputerSignIn: (requestId: string) => Promise<void>;
  startComputer: () => Promise<void>;
  stopComputer: () => Promise<void>;
  restartComputer: () => Promise<void>;
  fetchComputerScreenshot: () => Promise<{ dataUrl: string; capturedAt: string } | null>;
  savePlugin: (input: {
    slug: string;
    name: string;
    description?: string;
    category?: string;
    transport: PluginTransport;
    enabled?: boolean;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
    secretName?: string;
    secretValue?: string;
  }) => Promise<void>;
  connectViaComposio: (input: {
    slug: string;
    name?: string;
    toolkit?: string;
    description?: string;
    category?: string;
    apiKey?: string;
  }) => Promise<{ connectUrl?: string }>;
  togglePlugin: (idOrSlug: string, enabled: boolean) => Promise<void>;
  deletePlugin: (idOrSlug: string) => Promise<void>;
  saveSecret: (input: {
    name: string;
    value: string;
    category?: SecretCategory;
    service?: string;
    username?: string;
    requestId?: string;
  }) => Promise<void>;
  revealSecret: (idOrName: string) => Promise<string | null>;
  deleteSecret: (idOrName: string) => Promise<void>;
  cancelSecretRequest: (requestId: string) => Promise<void>;
  updateArtifactState: (
    threadId: string,
    artifactId: string,
    uiState: Record<string, unknown>,
  ) => void;
  createArtifact: (input: {
    threadId?: string;
    title?: string;
    category?: ArtifactCategory;
    kind?: ArtifactKind;
    sourceCode?: string;
    uiState?: Record<string, unknown>;
    teamId?: string | null;
    sharedWithTeam?: boolean;
    createdByName?: string;
    accessLevel?: ArtifactAccessLevel;
    peopleWithAccess?: ArtifactAccessEntry[];
    designSystemId?: string | null;
  }) => Promise<Artifact | null>;
  updateArtifactMeta: (
    artifactId: string,
    patch: {
      title?: string;
      category?: ArtifactCategory;
      teamId?: string | null;
      sharedWithTeam?: boolean;
      ensureShareCode?: boolean;
      accessLevel?: ArtifactAccessLevel;
      peopleWithAccess?: ArtifactAccessEntry[];
      designSystemId?: string | null;
    },
  ) => Promise<Artifact | null>;
  updateArtifactSource: (
    threadId: string,
    artifactId: string,
    input: {
      title?: string;
      sourceCode: string;
      uiState?: Record<string, unknown>;
    },
  ) => void;
  deleteArtifact: (artifactId: string) => Promise<void>;
  duplicateArtifact: (
    artifactId: string,
    options?: { title?: string; teamId?: string | null },
  ) => Promise<Artifact | null>;
  restoreArtifactVersion: (artifactId: string, version: number) => Promise<Artifact | null>;
  fetchArtifactVersions: (artifactId: string) => Promise<Artifact[]>;
  fetchArtifactComments: (artifactId: string) => Promise<ArtifactComment[]>;
  addArtifactComment: (
    artifactId: string,
    input: {
      authorName?: string;
      authorColor?: string;
      quote?: string;
      body: string;
      anchor?: ArtifactCommentAnchor;
      aiStatus?: ArtifactComment["aiStatus"];
    },
  ) => Promise<ArtifactComment | null>;
  updateArtifactComment: (
    artifactId: string,
    commentId: string,
    patch: {
      resolved?: boolean;
      body?: string;
      anchor?: ArtifactCommentAnchor;
      aiStatus?: ArtifactComment["aiStatus"];
      addReply?: { authorName: string; authorColor?: string; body: string };
      toggleReaction?: { emoji: string; authorName: string };
    },
  ) => Promise<void>;
  toggleResolveArtifactComment: (
    artifactId: string,
    commentId: string,
    resolved: boolean,
  ) => Promise<void>;
  deleteArtifactComment: (artifactId: string, commentId: string) => Promise<void>;
  createTeam: (input: {
    name: string;
    description?: string;
    ownerName?: string;
  }) => Promise<Team | null>;
  joinTeam: (input: {
    inviteCode: string;
    memberName?: string;
    email?: string;
  }) => Promise<Team>;
  addTeamMember: (
    teamId: string,
    input: { name: string; email?: string; role?: TeamRole },
  ) => Promise<Team | null>;
  removeTeamMember: (teamId: string, memberId: string) => Promise<void>;
  deleteTeam: (teamId: string) => Promise<void>;
  joinArtifactRoom: (
    artifactId: string,
    participant: { id: string; name: string; color?: string; role?: TeamRole },
  ) => void;
  leaveArtifactRoom: (artifactId: string, participantId: string) => void;
  sendArtifactPresence: (
    artifactId: string,
    participantId: string,
    presence: {
      status?: "viewing" | "editing";
      cursor?: { x: number; y: number; section?: string };
    },
  ) => void;
  createSchedule: (input: {
    threadId?: string | null;
    name: string;
    cronExpression: string;
    goal: string;
    misfirePolicy?: MisfirePolicy;
  }) => Promise<void>;
  toggleSchedule: (scheduleId: string, enabled: boolean) => Promise<void>;
  runScheduleNow: (scheduleId: string) => Promise<void>;
  deleteSchedule: (scheduleId: string) => Promise<void>;
  refreshMemory: () => Promise<void>;
  saveMemoryFile: (
    file: KarliMemoryFileInfo["file"],
    content: string,
  ) => Promise<void>;
  refreshSkills: () => Promise<void>;
  saveSkill: (input: {
    slug: string;
    name: string;
    description: string;
    instructions: string;
  }) => Promise<void>;
  deleteSkill: (slug: string) => Promise<void>;
  compactThread: (threadId: string) => Promise<void>;
  connectChannel: (input: {
    supabaseUrl: string;
    supabaseAnonKey: string;
    accessToken: string;
    refreshToken: string;
    userId: string;
  }) => Promise<void>;
  disconnectChannel: () => Promise<void>;
  cancelRun: (threadId: string) => void;
  createSpace: (input: {
    name: string;
    description?: string;
    color?: string;
    computerLabel?: string;
    seedMemory?: string;
  }) => Promise<Space | null>;
  updateSpace: (
    spaceId: string,
    patch: {
      name?: string;
      description?: string;
      color?: string;
      computerLabel?: string;
    },
  ) => Promise<Space | null>;
  deleteSpace: (spaceId: string) => Promise<void>;
  refreshSpaces: () => Promise<void>;
}

const DEFAULT_DAEMON_URL = "http://127.0.0.1:4821";
const DEFAULT_WS_URL = "ws://127.0.0.1:4821/ws";
const MODEL_SETTINGS_STORAGE_KEY = "karli_model_routing_settings_v1";
const DAEMON_ENDPOINT_STORAGE_KEY = "karli_daemon_endpoint_v1";

export const DEFAULT_DAEMON_ENDPOINT_CONFIG: DaemonEndpointConfig = {
  mode: "local",
  remoteUrl: "",
  authToken: "",
};

export function normalizeDaemonBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function buildDaemonWsUrl(httpBaseUrl: string, authToken?: string): string {
  const clean = normalizeDaemonBaseUrl(httpBaseUrl);
  const wsBase = clean.startsWith("https://")
    ? `wss://${clean.slice("https://".length)}`
    : clean.startsWith("http://")
      ? `ws://${clean.slice("http://".length)}`
      : `ws://${clean}`;
  const url = new URL(`${wsBase}/ws`);
  if (authToken && authToken.trim()) {
    url.searchParams.set("token", authToken.trim());
  }
  return url.toString();
}

export function loadDaemonEndpointConfig(): DaemonEndpointConfig {
  try {
    const raw = localStorage.getItem(DAEMON_ENDPOINT_STORAGE_KEY);
    if (!raw) return DEFAULT_DAEMON_ENDPOINT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<DaemonEndpointConfig>;
    return {
      mode: parsed.mode === "remote" ? "remote" : "local",
      remoteUrl: typeof parsed.remoteUrl === "string" ? parsed.remoteUrl : "",
      authToken: typeof parsed.authToken === "string" ? parsed.authToken : "",
    };
  } catch {
    return DEFAULT_DAEMON_ENDPOINT_CONFIG;
  }
}

export function saveDaemonEndpointConfig(config: DaemonEndpointConfig): void {
  try {
    localStorage.setItem(DAEMON_ENDPOINT_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

function loadCachedModelSettings(): ModelRoutingSettings {
  try {
    const raw = localStorage.getItem(MODEL_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_MODEL_ROUTING_SETTINGS;
    return ModelRoutingSettingsSchema.parse(JSON.parse(raw));
  } catch {
    return DEFAULT_MODEL_ROUTING_SETTINGS;
  }
}

export interface UseDaemonConnectionOptions {
  onNavigatePage?: (
    page: "chat" | "settings" | "plugins" | "artifacts" | "schedules" | "spaces",
  ) => void;
  onOpenArtifact?: (artifactId: string | null) => void;
}

export function useDaemonConnection(
  options: UseDaemonConnectionOptions = {},
): UseDaemonConnectionResult {
  const [store] = React.useState(() => new KarliStore());
  const snapshot = React.useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const onNavigatePageRef = React.useRef(options.onNavigatePage);
  const onOpenArtifactRef = React.useRef(options.onOpenArtifact);
  onNavigatePageRef.current = options.onNavigatePage;
  onOpenArtifactRef.current = options.onOpenArtifact;

  const [daemonEndpointConfig, setDaemonEndpointConfig] =
    React.useState<DaemonEndpointConfig>(() => loadDaemonEndpointConfig());
  const [daemonUrl, setDaemonUrl] = React.useState(DEFAULT_DAEMON_URL);
  const daemonAuthTokenRef = React.useRef<string>(
    daemonEndpointConfig.mode === "remote" ? daemonEndpointConfig.authToken.trim() : "",
  );

  const daemonFetch = React.useCallback((input: string, init?: RequestInit) => {
    const token = daemonAuthTokenRef.current;
    if (!token) return globalThis.fetch(input, init);
    const headers = new Headers(init?.headers ?? {});
    if (!headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return globalThis.fetch(input, { ...init, headers });
  }, []);
  const [hostName, setHostName] = React.useState("Local Host");
  const [activeSandboxTier, setActiveSandboxTier] =
    React.useState<SandboxTier>("local-workspace");
  const [detectedAgents, setDetectedAgents] = React.useState<DetectedAgent[]>([]);
  const [schedules, setSchedules] = React.useState<Schedule[]>([]);
  const [skills, setSkills] = React.useState<KarliSkillInfo[]>([]);
  const [memoryFiles, setMemoryFiles] = React.useState<KarliMemoryFileInfo[]>([]);
  const [channelStatus, setChannelStatus] = React.useState<ChannelTunnelStatus | null>(null);
  const [modelSettings, setModelSettings] = React.useState<ModelRoutingSettings>(() =>
    loadCachedModelSettings(),
  );
  const [computerStatus, setComputerStatus] =
    React.useState<VirtualComputerStatus | null>(null);
  const [plugins, setPlugins] = React.useState<PluginConfig[]>([]);
  const [pluginCatalog, setPluginCatalog] = React.useState<PluginCatalogItem[]>([]);
  const [composioReady, setComposioReady] = React.useState<boolean>(false);
  const [composioManagedByEnv, setComposioManagedByEnv] = React.useState<boolean>(false);
  const [secrets, setSecrets] = React.useState<SecretMetadata[]>([]);
  const [secretStorageBackend, setSecretStorageBackend] = React.useState<
    "macos-keychain" | "encrypted-file"
  >("macos-keychain");
  const [pendingSecretRequest, setPendingSecretRequest] =
    React.useState<PendingSecretRequest | null>(null);
  const [pendingSignInRequest, setPendingSignInRequest] =
    React.useState<ComputerSignInRequest | null>(null);
  const [approvals, setApprovals] = React.useState<ApprovalRequest[]>([]);
  const [activeThreadId, setActiveThreadId] = React.useState<string | null>(null);
  const daemonUrlRef = React.useRef<string>(DEFAULT_DAEMON_URL);
  const wsRef = React.useRef<WebSocket | null>(null);

  const sendCommand = React.useCallback((command: ChannelCommand) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(command));
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    async function init() {
      let baseUrl = DEFAULT_DAEMON_URL;
      let wsUrl = DEFAULT_WS_URL;

      if (daemonEndpointConfig.mode === "remote" && daemonEndpointConfig.remoteUrl.trim()) {
        baseUrl = normalizeDaemonBaseUrl(daemonEndpointConfig.remoteUrl);
        const token = daemonEndpointConfig.authToken.trim();
        daemonAuthTokenRef.current = token;
        wsUrl = buildDaemonWsUrl(baseUrl, token);
      } else {
        daemonAuthTokenRef.current = "";
        if (window.karliDesktop) {
          const info = await window.karliDesktop.getDaemonInfo();
          if (info) {
            baseUrl = info.url;
            wsUrl = info.wsUrl;
          }
        }
      }
      daemonUrlRef.current = baseUrl;
      if (!cancelled) setDaemonUrl(baseUrl);

      store.setConnectionState("connecting");

      try {
        const [
          healthResp,
          threadsResp,
          schedulesResp,
          channelResp,
          modelsResp,
          allArtifactsResp,
          teamsResp,
          spacesResp,
          skillsResp,
          memoryResp,
          computerResp,
          pluginsResp,
          secretsResp,
        ] = await Promise.all([
          daemonFetch(`${baseUrl}/health`),
          daemonFetch(`${baseUrl}/api/threads`),
          daemonFetch(`${baseUrl}/api/schedules`),
          daemonFetch(`${baseUrl}/api/channel/status`),
          daemonFetch(`${baseUrl}/api/settings/models`),
          daemonFetch(`${baseUrl}/api/artifacts`),
          daemonFetch(`${baseUrl}/api/teams`),
          daemonFetch(`${baseUrl}/api/spaces`),
          daemonFetch(`${baseUrl}/api/skills`),
          daemonFetch(`${baseUrl}/api/memory`),
          daemonFetch(`${baseUrl}/api/computer/status`),
          daemonFetch(`${baseUrl}/api/plugins`),
          daemonFetch(`${baseUrl}/api/secrets`),
        ]);

        if (!cancelled && teamsResp.ok) {
          const data = (await teamsResp.json()) as { teams?: Team[] };
          store.setTeams(data.teams ?? []);
        }

        if (!cancelled && spacesResp.ok) {
          const data = (await spacesResp.json()) as { spaces?: Space[] };
          store.setSpaces(data.spaces ?? []);
        }

        if (!cancelled && computerResp.ok) {
          const data = (await computerResp.json()) as {
            status?: VirtualComputerStatus;
            signInRequest?: ComputerSignInRequest | null;
          };
          if (data.status) setComputerStatus(data.status);
          if (data.signInRequest !== undefined) setPendingSignInRequest(data.signInRequest);
        }

        if (!cancelled && pluginsResp.ok) {
          const data = (await pluginsResp.json()) as {
            plugins?: PluginConfig[];
            catalog?: PluginCatalogItem[];
            composioReady?: boolean;
            composioManagedByEnv?: boolean;
          };
          setPlugins(data.plugins ?? []);
          setPluginCatalog(data.catalog ?? []);
          setComposioReady(Boolean(data.composioReady));
          setComposioManagedByEnv(Boolean(data.composioManagedByEnv));
        }

        daemonFetch(`${baseUrl}/api/approvals`)
          .then(async (resp) => {
            if (!cancelled && resp.ok) {
              const data = (await resp.json()) as { approvals?: ApprovalRequest[] };
              if (Array.isArray(data.approvals)) setApprovals(data.approvals);
            }
          })
          .catch(() => undefined);

        if (!cancelled && secretsResp.ok) {
          const data = (await secretsResp.json()) as {
            secrets?: SecretMetadata[];
            storageBackend?: "macos-keychain" | "encrypted-file";
          };
          setSecrets(data.secrets ?? []);
          if (data.storageBackend) setSecretStorageBackend(data.storageBackend);
        }

        if (!cancelled) {
          // Separate request so an older daemon without avatar routes never blocks startup.
          void daemonFetch(`${baseUrl}/api/avatars`)
            .then(async (resp) => {
              if (!resp.ok || cancelled) return;
              const data = (await resp.json()) as { avatars?: Avatar[] };
              for (const avatar of data.avatars ?? []) {
                store.applyChannelMessage({ type: "avatar_update", avatar });
              }
            })
            .catch(() => undefined);
        }

        if (!cancelled && allArtifactsResp.ok) {
          const data = (await allArtifactsResp.json()) as { artifacts?: Artifact[] };
          if (data.artifacts && data.artifacts.length > 0) {
            store.applyChannelMessage({
              type: "sync_response",
              requestId: crypto.randomUUID(),
              threadId: data.artifacts[0]!.threadId,
              events: [],
              artifacts: data.artifacts,
            });
          }
        }

        if (!cancelled && skillsResp.ok) {
          const data = (await skillsResp.json()) as { skills?: KarliSkillInfo[] };
          setSkills(data.skills ?? []);
        }

        if (!cancelled && memoryResp.ok) {
          const data = (await memoryResp.json()) as { files?: KarliMemoryFileInfo[] };
          setMemoryFiles(data.files ?? []);
        }

        if (!cancelled && modelsResp.ok) {
          const data = (await modelsResp.json()) as { settings?: unknown };
          if (data.settings) {
            const parsed = ModelRoutingSettingsSchema.safeParse(data.settings);
            if (parsed.success) {
              setModelSettings(parsed.data);
              try {
                localStorage.setItem(
                  MODEL_SETTINGS_STORAGE_KEY,
                  JSON.stringify(parsed.data),
                );
              } catch {
                // Ignore storage quota issues
              }
            }
          }
        }

        if (!cancelled && channelResp.ok) {
          setChannelStatus((await channelResp.json()) as ChannelTunnelStatus);
        }

        if (!cancelled && schedulesResp.ok) {
          const data = (await schedulesResp.json()) as { schedules?: Schedule[] };
          setSchedules(data.schedules ?? []);
        }

        if (!cancelled && healthResp.ok) {
          const health = (await healthResp.json()) as {
            hostName: string;
            activeSandboxTier?: SandboxTier;
            detectedAgents: DetectedAgent[];
          };
          setHostName(health.hostName);
          if (health.activeSandboxTier) {
            setActiveSandboxTier(health.activeSandboxTier);
          }
          setDetectedAgents(health.detectedAgents);
        }

        if (!cancelled && threadsResp.ok) {
          const { threads } = (await threadsResp.json()) as { threads: Thread[] };
          for (const thread of threads) {
            store.upsertThread(thread);
          }
          if (threads[0]) {
            setActiveThreadId((prev) => prev ?? threads[0]!.id);
            const evResp = await daemonFetch(`${baseUrl}/api/threads/${threads[0].id}/events?since=0`);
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
      } catch {
        // Daemon may still be booting; reconnect loop will retry
      }

      function openSocket() {
        if (cancelled) return;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.addEventListener("open", () => {
          store.setConnectionState("connected");
        });

        ws.addEventListener("message", (event) => {
          try {
            const parsed = ChannelMessageSchema.parse(JSON.parse(String(event.data)));
            if (parsed.type === "host_status") {
              setDetectedAgents(parsed.detectedAgents);
            }
            if (parsed.type === "app_state_sync") {
              if (parsed.schedules) {
                setSchedules(parsed.schedules);
              }
              if (parsed.plugins) {
                setPlugins(parsed.plugins);
              }
              if (parsed.secrets) {
                setSecrets(parsed.secrets);
              }
              if (parsed.computerStatus) {
                setComputerStatus(parsed.computerStatus);
              }
              if (parsed.secretRequest !== undefined) {
                setPendingSecretRequest(parsed.secretRequest);
              }
              if (parsed.signInRequest !== undefined) {
                setPendingSignInRequest(parsed.signInRequest);
              }
              if (parsed.approvals !== undefined) {
                setApprovals(parsed.approvals);
              }
              if (parsed.modelSettings) {
                setModelSettings(parsed.modelSettings);
                try {
                  localStorage.setItem(
                    MODEL_SETTINGS_STORAGE_KEY,
                    JSON.stringify(parsed.modelSettings),
                  );
                } catch {
                  // Ignore storage quota issues
                }
              }
              if (parsed.selectThreadId) {
                setActiveThreadId(parsed.selectThreadId);
              }
              if (parsed.openPage) {
                onNavigatePageRef.current?.(parsed.openPage);
              }
              if (parsed.openArtifactId !== undefined) {
                onOpenArtifactRef.current?.(parsed.openArtifactId);
              }
            }
            if (
              parsed.type === "approval_requested" ||
              parsed.type === "approval_resolved"
            ) {
              const incoming = parsed.request;
              setApprovals((prev) => {
                const idx = prev.findIndex((item) => item.id === incoming.id);
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = incoming;
                  return next;
                }
                return [incoming, ...prev];
              });
            }
            if (
              parsed.type === "event" &&
              parsed.event.kind === "karli_message" &&
              parsed.event.payload.proactive &&
              typeof document !== "undefined" &&
              document.hidden
            ) {
              window.karliDesktop?.notify?.({
                title: "Karli",
                body: parsed.event.payload.text.slice(0, 140),
              }).catch(() => undefined);
            }
            store.applyChannelMessage(parsed);
          } catch {
            // Ignore malformed messages
          }
        });

        ws.addEventListener("close", () => {
          if (cancelled) return;
          store.setConnectionState("reconnecting");
          reconnectTimer = setTimeout(openSocket, 1500);
        });
      }

      openSocket();
    }

    init().catch(() => undefined);

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [store, daemonEndpointConfig, daemonFetch]);

  // Load events and artifacts when switching threads
  React.useEffect(() => {
    if (!activeThreadId) return;
    const since = store.getLastSeq(activeThreadId);
    daemonFetch(`${daemonUrlRef.current}/api/threads/${activeThreadId}/events?since=${since}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { events?: KarliEvent[]; artifacts?: Artifact[] } | null) => {
        if (!data) return;
        store.applyChannelMessage({
          type: "sync_response",
          requestId: crypto.randomUUID(),
          threadId: activeThreadId,
          events: data.events ?? [],
          artifacts: data.artifacts ?? [],
        });
      })
      .catch(() => undefined);
  }, [activeThreadId, store]);

  const createThread = React.useCallback(
    async (
      driver: AgentDriverId = "direct-api",
      title = "New conversation",
    ): Promise<Thread | null> => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/threads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, activeDriver: driver }),
      });
      if (!resp.ok) return null;
      const { thread } = (await resp.json()) as { thread: Thread };
      store.upsertThread(thread);
      setActiveThreadId(thread.id);
      return thread;
    },
    [store],
  );

  const updateThread = React.useCallback(
    async (
      threadId: string,
      patch: { title?: string; pinned?: boolean; archived?: boolean },
    ) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/threads/${threadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!resp.ok) return;
      const { thread } = (await resp.json()) as { thread: Thread };
      store.upsertThread(thread);
    },
    [store],
  );

  const deleteThread = React.useCallback(
    async (threadId: string) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/threads/${threadId}`, {
        method: "DELETE",
      });
      if (!resp.ok) return;
      store.removeThread(threadId);
      setActiveThreadId((prev) => {
        if (prev !== threadId) return prev;
        const remaining = Object.values(store.getSnapshot().threads).filter(
          (t) => t.id !== threadId && !t.archived,
        );
        return remaining[0]?.id ?? null;
      });
    },
    [store],
  );

  const sendPrompt = React.useCallback(
    (
      threadId: string,
      text: string,
      driver?: AgentDriverId,
      attachments: AttachmentRef[] = [],
    ) => {
      sendCommand({
        type: "send_prompt",
        requestId: crypto.randomUUID(),
        threadId,
        text,
        driver,
        attachments,
      });
    },
    [sendCommand],
  );

  const uploadAttachment = React.useCallback(async (file: File): Promise<AttachmentRef> => {
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const contentBase64 = btoa(binary);

    const resp = await daemonFetch(`${daemonUrlRef.current}/api/attachments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        contentBase64,
      }),
    });
    if (!resp.ok) {
      const err = (await resp.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error ?? `Failed to upload ${file.name}`);
    }
    const data = (await resp.json()) as { attachment: AttachmentRef };
    return data.attachment;
  }, []);

  const switchDriver = React.useCallback(
    (threadId: string, driver: AgentDriverId) => {
      const existing = store.getSnapshot().threads[threadId];
      if (existing) {
        store.upsertThread({ ...existing, activeDriver: driver });
      }
      sendCommand({
        type: "switch_driver",
        requestId: crypto.randomUUID(),
        threadId,
        driver,
      });
    },
    [sendCommand, store],
  );

  const updateArtifactState = React.useCallback(
    (threadId: string, artifactId: string, uiState: Record<string, unknown>) => {
      sendCommand({
        type: "artifact_update_state",
        requestId: crypto.randomUUID(),
        threadId,
        artifactId,
        uiState,
      });
    },
    [sendCommand],
  );

  const fetchArtifactVersions = React.useCallback(async (artifactId: string) => {
    const resp = await daemonFetch(
      `${daemonUrlRef.current}/api/artifacts/${artifactId}/versions`,
    );
    if (!resp.ok) return [];
    const data = (await resp.json()) as { versions?: Artifact[] };
    return data.versions ?? [];
  }, []);

  const createArtifact = React.useCallback(
    async (input: {
      threadId?: string;
      title?: string;
      category?: ArtifactCategory;
      kind?: ArtifactKind;
      sourceCode?: string;
      uiState?: Record<string, unknown>;
      teamId?: string | null;
      sharedWithTeam?: boolean;
      createdByName?: string;
      accessLevel?: ArtifactAccessLevel;
      peopleWithAccess?: ArtifactAccessEntry[];
      designSystemId?: string | null;
    }): Promise<Artifact | null> => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/artifacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { artifact?: Artifact };
      if (data.artifact) {
        store.upsertArtifact(data.artifact);
        return data.artifact;
      }
      return null;
    },
    [store],
  );

  const updateArtifactMeta = React.useCallback(
    async (
      artifactId: string,
      patch: {
        title?: string;
        category?: ArtifactCategory;
        teamId?: string | null;
        sharedWithTeam?: boolean;
        ensureShareCode?: boolean;
        accessLevel?: ArtifactAccessLevel;
        peopleWithAccess?: ArtifactAccessEntry[];
        designSystemId?: string | null;
      },
    ): Promise<Artifact | null> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { artifact?: Artifact };
      if (data.artifact) {
        store.upsertArtifact(data.artifact);
        return data.artifact;
      }
      return null;
    },
    [store],
  );

  const updateArtifactSource = React.useCallback(
    (
      threadId: string,
      artifactId: string,
      input: {
        title?: string;
        sourceCode: string;
        uiState?: Record<string, unknown>;
      },
    ) => {
      sendCommand({
        type: "artifact_update_source",
        requestId: crypto.randomUUID(),
        threadId,
        artifactId,
        title: input.title,
        sourceCode: input.sourceCode,
        uiState: input.uiState,
      });
    },
    [sendCommand],
  );

  const deleteArtifact = React.useCallback(
    async (artifactId: string) => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}`,
        { method: "DELETE" },
      );
      if (!resp.ok) throw new Error("Could not delete artifact");
      store.removeArtifact(artifactId);
    },
    [store],
  );

  const duplicateArtifact = React.useCallback(
    async (
      artifactId: string,
      options?: { title?: string; teamId?: string | null },
    ): Promise<Artifact | null> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}/duplicate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(options ?? {}),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { artifact?: Artifact };
      if (data.artifact) {
        store.upsertArtifact(data.artifact);
        return data.artifact;
      }
      return null;
    },
    [store],
  );

  const restoreArtifactVersion = React.useCallback(
    async (artifactId: string, version: number): Promise<Artifact | null> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}/restore`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version }),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { artifact?: Artifact };
      if (data.artifact) {
        store.upsertArtifact(data.artifact);
        return data.artifact;
      }
      return null;
    },
    [store],
  );

  const fetchArtifactComments = React.useCallback(
    async (artifactId: string): Promise<ArtifactComment[]> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}/comments`,
      );
      if (!resp.ok) return [];
      const data = (await resp.json()) as { comments?: ArtifactComment[] };
      const list = data.comments ?? [];
      store.setArtifactComments(artifactId, list);
      return list;
    },
    [store],
  );

  const addArtifactComment = React.useCallback(
    async (
      artifactId: string,
      input: {
        authorName?: string;
        authorColor?: string;
        quote?: string;
        body: string;
        anchor?: ArtifactCommentAnchor;
        aiStatus?: ArtifactComment["aiStatus"];
      },
    ): Promise<ArtifactComment | null> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        comment?: ArtifactComment;
        comments?: ArtifactComment[];
      };
      if (data.comments) store.setArtifactComments(artifactId, data.comments);
      return data.comment ?? null;
    },
    [store],
  );

  const updateArtifactComment = React.useCallback(
    async (
      artifactId: string,
      commentId: string,
      patch: {
        resolved?: boolean;
        body?: string;
        anchor?: ArtifactCommentAnchor;
        aiStatus?: ArtifactComment["aiStatus"];
        addReply?: { authorName: string; authorColor?: string; body: string };
        toggleReaction?: { emoji: string; authorName: string };
      },
    ) => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      if (!resp.ok) throw new Error("Could not update artifact comments");
      const data = (await resp.json()) as { comments?: ArtifactComment[] };
      if (data.comments) store.setArtifactComments(artifactId, data.comments);
    },
    [store],
  );

  const toggleResolveArtifactComment = React.useCallback(
    async (artifactId: string, commentId: string, resolved: boolean) => {
      await updateArtifactComment(artifactId, commentId, { resolved });
    },
    [updateArtifactComment],
  );

  const deleteArtifactComment = React.useCallback(
    async (artifactId: string, commentId: string) => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/artifacts/${encodeURIComponent(artifactId)}/comments/${encodeURIComponent(commentId)}`,
        { method: "DELETE" },
      );
      if (!resp.ok) throw new Error("Could not update artifact comments");
      const data = (await resp.json()) as { comments?: ArtifactComment[] };
      if (data.comments) store.setArtifactComments(artifactId, data.comments);
    },
    [store],
  );

  const createTeam = React.useCallback(
    async (input: {
      name: string;
      description?: string;
      ownerName?: string;
    }): Promise<Team | null> => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/teams`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { team?: Team; teams?: Team[] };
      if (data.teams) store.setTeams(data.teams);
      return data.team ?? null;
    },
    [store],
  );

  const joinTeam = React.useCallback(
    async (input: {
      inviteCode: string;
      memberName?: string;
      email?: string;
    }): Promise<Team> => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/teams/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Could not join team");
      }
      const data = (await resp.json()) as { team: Team; teams?: Team[] };
      if (data.teams) store.setTeams(data.teams);
      return data.team;
    },
    [store],
  );

  const addTeamMember = React.useCallback(
    async (
      teamId: string,
      input: { name: string; email?: string; role?: TeamRole },
    ): Promise<Team | null> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/teams/${encodeURIComponent(teamId)}/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { team?: Team; teams?: Team[] };
      if (data.teams) store.setTeams(data.teams);
      return data.team ?? null;
    },
    [store],
  );

  const removeTeamMember = React.useCallback(
    async (teamId: string, memberId: string) => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(memberId)}`,
        { method: "DELETE" },
      );
      if (resp.ok) {
        const data = (await resp.json()) as { teams?: Team[] };
        if (data.teams) store.setTeams(data.teams);
      }
    },
    [store],
  );

  const deleteTeam = React.useCallback(
    async (teamId: string) => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/teams/${encodeURIComponent(teamId)}`,
        { method: "DELETE" },
      );
      if (resp.ok) {
        const data = (await resp.json()) as { teams?: Team[] };
        if (data.teams) store.setTeams(data.teams);
      }
    },
    [store],
  );

  const joinArtifactRoom = React.useCallback(
    (
      artifactId: string,
      participant: { id: string; name: string; color?: string; role?: TeamRole },
    ) => {
      sendCommand({
        type: "artifact_collab_join",
        requestId: crypto.randomUUID(),
        artifactId,
        participantId: participant.id,
        displayName: participant.name,
        color: participant.color,
        role: participant.role,
      });
    },
    [sendCommand],
  );

  const leaveArtifactRoom = React.useCallback(
    (artifactId: string, participantId: string) => {
      sendCommand({
        type: "artifact_collab_leave",
        requestId: crypto.randomUUID(),
        artifactId,
        participantId,
      });
    },
    [sendCommand],
  );

  const sendArtifactPresence = React.useCallback(
    (
      artifactId: string,
      participantId: string,
      presence: {
        status?: "viewing" | "editing";
        cursor?: { x: number; y: number; section?: string };
      },
    ) => {
      sendCommand({
        type: "artifact_collab_presence",
        requestId: crypto.randomUUID(),
        artifactId,
        participantId,
        status: presence.status,
        cursor: presence.cursor,
      });
    },
    [sendCommand],
  );

  const refreshSchedules = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/schedules`);
    if (!resp.ok) return;
    const data = (await resp.json()) as { schedules?: Schedule[] };
    setSchedules(data.schedules ?? []);
  }, []);

  const createSchedule = React.useCallback(
    async (input: {
      threadId?: string | null;
      name: string;
      cronExpression: string;
      goal: string;
      misfirePolicy?: MisfirePolicy;
    }) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/schedules`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (resp.ok) {
        await refreshSchedules();
      }
    },
    [refreshSchedules],
  );

  const toggleSchedule = React.useCallback(
    async (scheduleId: string, enabled: boolean) => {
      await daemonFetch(`${daemonUrlRef.current}/api/schedules/${scheduleId}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      await refreshSchedules();
    },
    [refreshSchedules],
  );

  const runScheduleNow = React.useCallback(
    async (scheduleId: string) => {
      await daemonFetch(`${daemonUrlRef.current}/api/schedules/${scheduleId}/run-now`, {
        method: "POST",
      });
      await refreshSchedules();
    },
    [refreshSchedules],
  );

  const deleteSchedule = React.useCallback(
    async (scheduleId: string) => {
      await daemonFetch(`${daemonUrlRef.current}/api/schedules/${scheduleId}`, {
        method: "DELETE",
      });
      await refreshSchedules();
    },
    [refreshSchedules],
  );

  const connectChannel = React.useCallback(
    async (input: {
      supabaseUrl: string;
      supabaseAnonKey: string;
      accessToken: string;
      refreshToken: string;
      userId: string;
    }) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/channel/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to open Karli channel");
      }
      setChannelStatus((await resp.json()) as ChannelTunnelStatus);
    },
    [],
  );

  const disconnectChannel = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/channel/disconnect`, {
      method: "POST",
    });
    if (resp.ok) {
      setChannelStatus((await resp.json()) as ChannelTunnelStatus);
    }
  }, []);

  const saveModelSettings = React.useCallback(
    async (nextSettings: ModelRoutingSettings) => {
      const validated = ModelRoutingSettingsSchema.parse(nextSettings);
      setModelSettings(validated);
      try {
        localStorage.setItem(MODEL_SETTINGS_STORAGE_KEY, JSON.stringify(validated));
      } catch {
        // Ignore storage quota issues
      }
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/settings/models`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to persist model settings");
      }
      const data = (await resp.json()) as { settings?: unknown };
      const parsed = ModelRoutingSettingsSchema.safeParse(data.settings);
      if (parsed.success) {
        setModelSettings(parsed.data);
      }
    },
    [],
  );

  const refreshAgents = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/health`);
    if (!resp.ok) return;
    const health = (await resp.json()) as {
      hostName?: string;
      activeSandboxTier?: SandboxTier;
      detectedAgents?: DetectedAgent[];
    };
    if (health.hostName) setHostName(health.hostName);
    if (health.activeSandboxTier) setActiveSandboxTier(health.activeSandboxTier);
    if (health.detectedAgents) setDetectedAgents(health.detectedAgents);
  }, []);

  const setComputerMode = React.useCallback(async (mode: VirtualComputerMode) => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/computer/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { status?: VirtualComputerStatus };
      if (data.status) setComputerStatus(data.status);
    }
  }, []);

  const setComputerHumanControl = React.useCallback(async (humanControl: boolean) => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/computer/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ humanControl }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { status?: VirtualComputerStatus };
      if (data.status) setComputerStatus(data.status);
    }
  }, []);

  const completeComputerSignIn = React.useCallback(async (requestId: string) => {
    await daemonFetch(
      `${daemonUrlRef.current}/api/computer/sign-in/${encodeURIComponent(requestId)}/complete`,
      { method: "POST" },
    );
    setPendingSignInRequest(null);
  }, []);

  const cancelComputerSignIn = React.useCallback(async (requestId: string) => {
    await daemonFetch(
      `${daemonUrlRef.current}/api/computer/sign-in/${encodeURIComponent(requestId)}/cancel`,
      { method: "POST" },
    );
    setPendingSignInRequest(null);
  }, []);

  const startComputer = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/computer/start`, {
      method: "POST",
    });
    if (resp.ok) {
      const data = (await resp.json()) as { status?: VirtualComputerStatus };
      if (data.status) setComputerStatus(data.status);
    }
  }, []);

  const stopComputer = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/computer/stop`, {
      method: "POST",
    });
    if (resp.ok) {
      const data = (await resp.json()) as { status?: VirtualComputerStatus };
      if (data.status) setComputerStatus(data.status);
    }
  }, []);

  const restartComputer = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/computer/restart`, {
      method: "POST",
    });
    if (resp.ok) {
      const data = (await resp.json()) as { status?: VirtualComputerStatus };
      if (data.status) setComputerStatus(data.status);
    }
  }, []);

  const fetchComputerScreenshot = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/computer/screenshot`);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      screenshot?: { dataUrl: string; capturedAt: string } | null;
    };
    return data.screenshot ?? null;
  }, []);

  const savePlugin = React.useCallback(
    async (input: {
      slug: string;
      name: string;
      description?: string;
      category?: string;
      transport: PluginTransport;
      enabled?: boolean;
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
      headers?: Record<string, string>;
      secretName?: string;
      secretValue?: string;
    }) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/plugins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to save plugin");
      }
      const data = (await resp.json()) as {
        plugins?: PluginConfig[];
        secrets?: SecretMetadata[];
        composioReady?: boolean;
        composioManagedByEnv?: boolean;
      };
      if (data.plugins) setPlugins(data.plugins);
      if (data.secrets) setSecrets(data.secrets);
      if (typeof data.composioReady === "boolean") setComposioReady(data.composioReady);
      if (typeof data.composioManagedByEnv === "boolean") {
        setComposioManagedByEnv(data.composioManagedByEnv);
      }
    },
    [],
  );

  const connectViaComposio = React.useCallback(
    async (input: {
      slug: string;
      name?: string;
      toolkit?: string;
      description?: string;
      category?: string;
      apiKey?: string;
    }): Promise<{ connectUrl?: string }> => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/plugins/composio/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to connect app via Composio");
      }
      const data = (await resp.json()) as {
        plugins?: PluginConfig[];
        secrets?: SecretMetadata[];
        composioReady?: boolean;
        composioManagedByEnv?: boolean;
        connectUrl?: string;
      };
      if (data.plugins) setPlugins(data.plugins);
      if (data.secrets) setSecrets(data.secrets);
      if (typeof data.composioReady === "boolean") setComposioReady(data.composioReady);
      if (typeof data.composioManagedByEnv === "boolean") {
        setComposioManagedByEnv(data.composioManagedByEnv);
      }
      return { connectUrl: data.connectUrl };
    },
    [],
  );

  const togglePlugin = React.useCallback(async (idOrSlug: string, enabled: boolean) => {
    const resp = await daemonFetch(
      `${daemonUrlRef.current}/api/plugins/${encodeURIComponent(idOrSlug)}/toggle`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      },
    );
    if (resp.ok) {
      const data = (await resp.json()) as { plugins?: PluginConfig[] };
      if (data.plugins) setPlugins(data.plugins);
    }
  }, []);

  const deletePlugin = React.useCallback(async (idOrSlug: string) => {
    const resp = await daemonFetch(
      `${daemonUrlRef.current}/api/plugins/${encodeURIComponent(idOrSlug)}`,
      { method: "DELETE" },
    );
    if (resp.ok) {
      const data = (await resp.json()) as { plugins?: PluginConfig[] };
      if (data.plugins) setPlugins(data.plugins);
    }
  }, []);

  const saveSecret = React.useCallback(
    async (input: {
      name: string;
      value: string;
      category?: SecretCategory;
      service?: string;
      username?: string;
      requestId?: string;
    }) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/secrets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? "Failed to save secret");
      }
      const data = (await resp.json()) as { secrets?: SecretMetadata[] };
      if (data.secrets) setSecrets(data.secrets);
      if (input.requestId) setPendingSecretRequest(null);
    },
    [],
  );

  const revealSecret = React.useCallback(async (idOrName: string): Promise<string | null> => {
    const resp = await daemonFetch(
      `${daemonUrlRef.current}/api/secrets/${encodeURIComponent(idOrName)}/reveal`,
      { method: "POST" },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { value?: string };
    return data.value ?? null;
  }, []);

  const deleteSecret = React.useCallback(async (idOrName: string) => {
    const resp = await daemonFetch(
      `${daemonUrlRef.current}/api/secrets/${encodeURIComponent(idOrName)}`,
      { method: "DELETE" },
    );
    if (resp.ok) {
      const data = (await resp.json()) as { secrets?: SecretMetadata[] };
      if (data.secrets) setSecrets(data.secrets);
    }
  }, []);

  const cancelSecretRequest = React.useCallback(async (requestId: string) => {
    await daemonFetch(
      `${daemonUrlRef.current}/api/secrets/requests/${encodeURIComponent(requestId)}/cancel`,
      { method: "POST" },
    );
    setPendingSecretRequest(null);
  }, []);

  const refreshMemory = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/memory`);
    if (resp.ok) {
      const data = (await resp.json()) as { files?: KarliMemoryFileInfo[] };
      setMemoryFiles(data.files ?? []);
    }
  }, []);

  const saveMemoryFile = React.useCallback(
    async (file: KarliMemoryFileInfo["file"], content: string) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/memory`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file, content, mode: "replace" }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { files?: KarliMemoryFileInfo[] };
        if (data.files) setMemoryFiles(data.files);
      }
    },
    [],
  );

  const refreshSkills = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/skills`);
    if (resp.ok) {
      const data = (await resp.json()) as { skills?: KarliSkillInfo[] };
      setSkills(data.skills ?? []);
    }
  }, []);

  const saveSkill = React.useCallback(
    async (input: {
      slug: string;
      name: string;
      description: string;
      instructions: string;
    }) => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/skills`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (resp.ok) {
        await refreshSkills();
      }
    },
    [refreshSkills],
  );

  const deleteSkill = React.useCallback(
    async (slug: string) => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/skills/${encodeURIComponent(slug)}`,
        { method: "DELETE" },
      );
      if (resp.ok) {
        await refreshSkills();
      }
    },
    [refreshSkills],
  );

  const compactThread = React.useCallback(
    async (threadId: string) => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/threads/${encodeURIComponent(threadId)}/compact`,
        { method: "POST" },
      );
      if (resp.ok) {
        const data = (await resp.json()) as { thread?: Thread };
        if (data.thread) store.upsertThread(data.thread);
        await refreshMemory();
      }
    },
    [store, refreshMemory],
  );

  const cancelRun = React.useCallback(
    (threadId: string) => {
      sendCommand({
        type: "cancel_run",
        requestId: crypto.randomUUID(),
        threadId,
      });
    },
    [sendCommand],
  );

  const resolveApproval = React.useCallback(
    (approvalId: string, decision: ApprovalDecision) => {
      sendCommand({
        type: "resolve_approval",
        requestId: crypto.randomUUID(),
        approvalId,
        decision,
      });
    },
    [sendCommand],
  );

  const createSpace = React.useCallback(
    async (input: {
      name: string;
      description?: string;
      color?: string;
      computerLabel?: string;
      seedMemory?: string;
    }): Promise<Space | null> => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/spaces`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { space?: Space; spaces?: Space[] };
      if (data.spaces) store.setSpaces(data.spaces);
      else if (data.space) store.upsertSpace(data.space);
      return data.space ?? null;
    },
    [store],
  );

  const updateSpace = React.useCallback(
    async (
      spaceId: string,
      patch: {
        name?: string;
        description?: string;
        color?: string;
        computerLabel?: string;
      },
    ): Promise<Space | null> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/spaces/${encodeURIComponent(spaceId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { space?: Space; spaces?: Space[] };
      if (data.spaces) store.setSpaces(data.spaces);
      else if (data.space) store.upsertSpace(data.space);
      return data.space ?? null;
    },
    [store],
  );

  const deleteSpace = React.useCallback(
    async (spaceId: string): Promise<void> => {
      const resp = await daemonFetch(
        `${daemonUrlRef.current}/api/spaces/${encodeURIComponent(spaceId)}`,
        { method: "DELETE" },
      );
      if (!resp.ok) return;
      const data = (await resp.json()) as { spaces?: Space[] };
      if (data.spaces) store.setSpaces(data.spaces);
      else store.removeSpace(spaceId);
    },
    [store],
  );

  const refreshSpaces = React.useCallback(async () => {
    const resp = await daemonFetch(`${daemonUrlRef.current}/api/spaces`);
    if (!resp.ok) return;
    const data = (await resp.json()) as { spaces?: Space[] };
    store.setSpaces(data.spaces ?? []);
  }, [store]);

  const updateDaemonEndpointConfig = React.useCallback((next: DaemonEndpointConfig) => {
    const cleaned: DaemonEndpointConfig = {
      mode: next.mode === "remote" ? "remote" : "local",
      remoteUrl: normalizeDaemonBaseUrl(next.remoteUrl),
      authToken: next.authToken.trim(),
    };
    saveDaemonEndpointConfig(cleaned);
    daemonAuthTokenRef.current = cleaned.mode === "remote" ? cleaned.authToken : "";
    setDaemonEndpointConfig(cleaned);
  }, []);

  const testDaemonEndpoint = React.useCallback(
    async (rawUrl: string, rawToken: string): Promise<DaemonEndpointTestResult> => {
      const base = normalizeDaemonBaseUrl(rawUrl);
      if (!base) return { ok: false, error: "Server URL is required." };
      try {
        const token = rawToken.trim();
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;

        const healthResp = await globalThis.fetch(`${base}/health`, { headers });
        if (!healthResp.ok) {
          return { ok: false, error: `Server responded with HTTP ${healthResp.status}` };
        }
        const health = (await healthResp.json()) as {
          hostName?: string;
          os?: string;
          authRequired?: boolean;
        };
        // Also verify auth token against a protected /api endpoint
        const authCheck = await globalThis.fetch(`${base}/api/threads`, { headers });
        if (authCheck.status === 401) {
          return {
            ok: false,
            hostName: health.hostName,
            os: health.os,
            authRequired: true,
            error: "Connected to server, but Bearer token was rejected (401 Unauthorized).",
          };
        }
        if (!authCheck.ok) {
          return { ok: false, error: `API check failed with HTTP ${authCheck.status}` };
        }
        return {
          ok: true,
          hostName: health.hostName,
          os: health.os,
          authRequired: Boolean(health.authRequired),
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Could not reach server.",
        };
      }
    },
    [],
  );

  const testMacConnector = React.useCallback(
    async (app: "notes" | "reminders" | "calendar" | "mail" | "messages") => {
      const resp = await daemonFetch(`${daemonUrlRef.current}/api/macos/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app }),
      });
      return (await resp.json()) as {
        ok: boolean;
        error?: string;
        permissionHint?: string;
      };
    },
    [daemonFetch],
  );

  return {
    snapshot,
    daemonUrl,
    daemonEndpointConfig,
    updateDaemonEndpointConfig,
    testDaemonEndpoint,
    testMacConnector,
    hostName,
    activeSandboxTier,
    detectedAgents,
    schedules,
    skills,
    memoryFiles,
    channelStatus,
    modelSettings,
    computerStatus,
    plugins,
    pluginCatalog,
    composioReady,
    composioManagedByEnv,
    secrets,
    secretStorageBackend,
    pendingSecretRequest,
    pendingSignInRequest,
    approvals,
    resolveApproval,
    activeThreadId,
    setActiveThreadId,
    createThread,
    updateThread,
    deleteThread,
    sendPrompt,
    uploadAttachment,
    switchDriver,
    saveModelSettings,
    refreshAgents,
    setComputerMode,
    setComputerHumanControl,
    completeComputerSignIn,
    cancelComputerSignIn,
    startComputer,
    stopComputer,
    restartComputer,
    fetchComputerScreenshot,
    savePlugin,
    connectViaComposio,
    togglePlugin,
    deletePlugin,
    saveSecret,
    revealSecret,
    deleteSecret,
    cancelSecretRequest,
    updateArtifactState,
    createArtifact,
    updateArtifactMeta,
    updateArtifactSource,
    deleteArtifact,
    duplicateArtifact,
    restoreArtifactVersion,
    fetchArtifactVersions,
    fetchArtifactComments,
    addArtifactComment,
    updateArtifactComment,
    toggleResolveArtifactComment,
    deleteArtifactComment,
    createTeam,
    joinTeam,
    addTeamMember,
    removeTeamMember,
    deleteTeam,
    joinArtifactRoom,
    leaveArtifactRoom,
    sendArtifactPresence,
    createSchedule,
    toggleSchedule,
    runScheduleNow,
    deleteSchedule,
    refreshMemory,
    saveMemoryFile,
    refreshSkills,
    saveSkill,
    deleteSkill,
    compactThread,
    connectChannel,
    disconnectChannel,
    cancelRun,
    createSpace,
    updateSpace,
    deleteSpace,
    refreshSpaces,
  };
}

import { z } from "zod";
import { AvatarSchema } from "./avatar.js";

// ---------------------------------------------------------------------------
// Core Identifiers & Enums
// ---------------------------------------------------------------------------

export const HostOsSchema = z.enum(["macos", "windows", "linux"]);
export type HostOs = z.infer<typeof HostOsSchema>;

export const DevicePlatformSchema = z.enum([
  "ios",
  "android",
  "macos",
  "windows",
  "linux",
  "web",
]);
export type DevicePlatform = z.infer<typeof DevicePlatformSchema>;

export const AgentDriverIdSchema = z.enum([
  "claude-code",
  "gemini-cli",
  "codex-cli",
  "opencode",
  "acp",
  "direct-api",
]);
export type AgentDriverId = z.infer<typeof AgentDriverIdSchema>;

export const SandboxTierSchema = z.enum(["local-workspace", "docker-vm", "cloud"]);
export type SandboxTier = z.infer<typeof SandboxTierSchema>;

export const VirtualComputerModeSchema = z.enum([
  "linux-vm",
  "host-desktop",
  "local-workspace",
]);
export type VirtualComputerMode = z.infer<typeof VirtualComputerModeSchema>;

export const VirtualComputerScopeSchema = z.enum(["shared", "private"]);
export type VirtualComputerScope = z.infer<typeof VirtualComputerScopeSchema>;

export const VirtualComputerStatusSchema = z.object({
  mode: VirtualComputerModeSchema,
  scope: VirtualComputerScopeSchema.default("shared"),
  state: z.enum([
    "running",
    "stopped",
    "starting",
    "building",
    "docker-unavailable",
  ]),
  runtime: z.enum(["apple-container", "docker", "podman"]).nullable().default(null),
  containerName: z.string(),
  image: z.string(),
  imageBuilt: z.boolean().default(false),
  vncUrl: z.string().nullable().default(null),
  noVncPort: z.number().int().positive().nullable().default(null),
  humanControl: z.boolean().default(false),
  idleTimeoutMinutes: z.number().int().nonnegative().default(30),
  agentDesktopAvailable: z.boolean().default(false),
  agentBrowserAvailable: z.boolean().default(false),
  workspaceDir: z.string(),
  browserProfileDir: z.string().optional(),
  lastError: z.string().nullable().default(null),
});
export type VirtualComputerStatus = z.infer<typeof VirtualComputerStatusSchema>;

export const PluginTransportSchema = z.enum(["stdio", "http"]);
export type PluginTransport = z.infer<typeof PluginTransportSchema>;

export const PluginConfigSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(""),
  category: z.string().default("connector"),
  transport: PluginTransportSchema,
  enabled: z.boolean().default(true),
  command: z.string().optional(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  url: z.string().optional(),
  headers: z.record(z.string(), z.string()).default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PluginConfig = z.infer<typeof PluginConfigSchema>;

export const SecretCategorySchema = z.enum([
  "api-key",
  "password",
  "oauth",
  "mcp-token",
  "other",
]);
export type SecretCategory = z.infer<typeof SecretCategorySchema>;

export const SecretMetadataSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: SecretCategorySchema.default("api-key"),
  service: z.string().default(""),
  username: z.string().optional(),
  lastFour: z.string().default("••••"),
  storageBackend: z.enum(["macos-keychain", "encrypted-file"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SecretMetadata = z.infer<typeof SecretMetadataSchema>;

export const PendingSecretRequestSchema = z.object({
  requestId: z.string().min(1),
  name: z.string().min(1),
  service: z.string().default(""),
  reason: z.string().min(1),
  category: SecretCategorySchema.default("password"),
  usernameHint: z.string().optional(),
  createdAt: z.string(),
});
export type PendingSecretRequest = z.infer<typeof PendingSecretRequestSchema>;

export const ComputerSignInRequestSchema = z.object({
  requestId: z.string().min(1),
  threadId: z.string().min(1),
  url: z.string().url(),
  service: z.string().default(""),
  reason: z.string().min(1),
  createdAt: z.string(),
});
export type ComputerSignInRequest = z.infer<typeof ComputerSignInRequestSchema>;

// ---------------------------------------------------------------------------
// Sentinel Approvals Gate
// ---------------------------------------------------------------------------

export const ApprovalRiskLevelSchema = z.enum(["low", "medium", "high"]);
export type ApprovalRiskLevel = z.infer<typeof ApprovalRiskLevelSchema>;

export const ApprovalStatusSchema = z.enum([
  "pending",
  "approved",
  "approved_for_thread",
  "denied",
  "timed_out",
]);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const ApprovalDecisionSchema = z.enum([
  "approve",
  "approve_for_thread",
  "deny",
]);
export type ApprovalDecision = z.infer<typeof ApprovalDecisionSchema>;

export const ApprovalCategorySchema = z.enum([
  "communication",
  "purchase",
  "destructive",
  "external",
  "system",
]);
export type ApprovalCategory = z.infer<typeof ApprovalCategorySchema>;

export const ApprovalRequestSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  action: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  target: z.string().optional(),
  risk: ApprovalRiskLevelSchema,
  category: ApprovalCategorySchema.default("external"),
  details: z.record(z.string(), z.string()).optional(),
  status: ApprovalStatusSchema,
  createdAt: z.string(),
  resolvedAt: z.string().optional(),
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const ArtifactKindSchema = z.enum([
  "react-ui-sdk",
  "html",
  "markdown",
  "svg",
  "mermaid",
  "code",
  "preview-url",
]);
export type ArtifactKind = z.infer<typeof ArtifactKindSchema>;

export const ArtifactCategorySchema = z.enum([
  "docs",
  "slides",
  "sheets",
  "design",
  "design-system",
  "data",
  "whiteboard",
  "video-editing",
  "app",
]);
export type ArtifactCategory = z.infer<typeof ArtifactCategorySchema>;

export const ArtifactAccessLevelSchema = z.enum([
  "only-you",
  "team",
  "anyone-with-link",
]);
export type ArtifactAccessLevel = z.infer<typeof ArtifactAccessLevelSchema>;

export const TeamRoleSchema = z.enum(["owner", "editor", "viewer"]);
export type TeamRole = z.infer<typeof TeamRoleSchema>;

export const ArtifactAccessEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().optional(),
  role: TeamRoleSchema.default("editor"),
  color: z.string().default("#0e9f84"),
});
export type ArtifactAccessEntry = z.infer<typeof ArtifactAccessEntrySchema>;

export const TeamMemberSchema = z.object({
  id: z.string().min(1),
  teamId: z.string().uuid(),
  name: z.string().min(1),
  email: z.string().optional(),
  role: TeamRoleSchema.default("editor"),
  color: z.string().default("#0e9f84"),
  online: z.boolean().default(false),
  joinedAt: z.string(),
});
export type TeamMember = z.infer<typeof TeamMemberSchema>;

export const TeamSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string().default(""),
  inviteCode: z.string().min(1),
  createdBy: z.string().min(1),
  members: z.array(TeamMemberSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Team = z.infer<typeof TeamSchema>;

export const ArtifactCollaboratorSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  color: z.string().default("#0e9f84"),
  role: TeamRoleSchema.default("editor"),
  status: z.enum(["viewing", "editing", "ai"]).default("viewing"),
  cursor: z
    .object({
      x: z.number(),
      y: z.number(),
      section: z.string().optional(),
    })
    .optional(),
  lastSeenAt: z.string(),
});
export type ArtifactCollaborator = z.infer<typeof ArtifactCollaboratorSchema>;

export const ArtifactCommentAnchorSchema = z.object({
  /** Normalized 0..1 position or canvas-space coordinates depending on `space` */
  x: z.number(),
  y: z.number(),
  width: z.number().optional(),
  height: z.number().optional(),
  space: z.enum(["percent", "canvas"]).default("percent"),
  elementId: z.string().optional(),
  elementLabel: z.string().optional(),
  pageId: z.string().optional(),
});
export type ArtifactCommentAnchor = z.infer<typeof ArtifactCommentAnchorSchema>;

export const ArtifactCommentReplySchema = z.object({
  id: z.string(),
  authorName: z.string().min(1),
  authorColor: z.string().default("#0e9f84"),
  body: z.string().min(1),
  createdAt: z.string(),
});
export type ArtifactCommentReply = z.infer<typeof ArtifactCommentReplySchema>;

export const ArtifactCommentReactionSchema = z.object({
  emoji: z.string().min(1),
  authors: z.array(z.string()).default([]),
});
export type ArtifactCommentReaction = z.infer<typeof ArtifactCommentReactionSchema>;

export const ArtifactCommentSchema = z.object({
  id: z.string().uuid(),
  artifactId: z.string().uuid(),
  authorName: z.string().min(1),
  authorColor: z.string().default("#0e9f84"),
  quote: z.string().optional(),
  body: z.string().min(1),
  resolved: z.boolean().default(false),
  anchor: ArtifactCommentAnchorSchema.optional(),
  replies: z.array(ArtifactCommentReplySchema).default([]),
  reactions: z.array(ArtifactCommentReactionSchema).default([]),
  aiStatus: z.enum(["idle", "queued", "working", "done"]).default("idle"),
  editedAt: z.string().optional(),
  createdAt: z.string(),
});
export type ArtifactComment = z.infer<typeof ArtifactCommentSchema>;

export const MisfirePolicySchema = z.enum(["run_once", "skip"]);
export type MisfirePolicy = z.infer<typeof MisfirePolicySchema>;

export const ModelSlotSchema = z.object({
  driver: AgentDriverIdSchema,
  model: z.string().min(1),
});
export type ModelSlot = z.infer<typeof ModelSlotSchema>;

export const ModelRoutingSettingsSchema = z.object({
  primary: ModelSlotSchema,
  secondary: ModelSlotSchema.nullable().default(null),
  tertiary: ModelSlotSchema.nullable().default(null),
  computerUse: ModelSlotSchema.nullable().default(null),
  autoFallback: z.boolean().default(true),
});
export type ModelRoutingSettings = z.infer<typeof ModelRoutingSettingsSchema>;

export const DEFAULT_MODEL_ROUTING_SETTINGS: ModelRoutingSettings = {
  primary: { driver: "claude-code", model: "claude-opus-5-5" },
  secondary: { driver: "gemini-cli", model: "gemini-2.5-pro" },
  tertiary: { driver: "codex-cli", model: "gpt-6-luna" },
  computerUse: null,
  autoFallback: true,
};

// ---------------------------------------------------------------------------
// Domain Entities
// ---------------------------------------------------------------------------

export const DetectedAgentSchema = z.object({
  driver: AgentDriverIdSchema,
  label: z.string().min(1),
  authenticated: z.boolean(),
  version: z.string().optional(),
  models: z.array(z.string()).default([]),
});
export type DetectedAgent = z.infer<typeof DetectedAgentSchema>;

export const HostCapabilitiesSchema = z.object({
  sandboxTiers: z.array(SandboxTierSchema).default(["local-workspace"]),
  supportsLanUpgrade: z.boolean().default(false),
  supportsMcp: z.boolean().default(true),
  supportsScheduler: z.boolean().default(true),
});
export type HostCapabilities = z.infer<typeof HostCapabilitiesSchema>;

export const HostSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  name: z.string().min(1),
  os: HostOsSchema,
  arch: z.string().default("arm64"),
  publicKey: z.string().min(1),
  detectedAgents: z.array(DetectedAgentSchema).default([]),
  capabilities: HostCapabilitiesSchema.default({
    sandboxTiers: ["local-workspace"],
    supportsLanUpgrade: false,
    supportsMcp: true,
    supportsScheduler: true,
  }),
  online: z.boolean().default(false),
  lastSeenAt: z.string(),
});
export type Host = z.infer<typeof HostSchema>;

export const DeviceSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  name: z.string().min(1),
  platform: DevicePlatformSchema,
  publicKey: z.string().min(1),
  pushToken: z.string().nullable().optional(),
  revokedAt: z.string().nullable().optional(),
  lastSeenAt: z.string(),
});
export type Device = z.infer<typeof DeviceSchema>;

export const ThreadSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  hostId: z.string().uuid().nullable(),
  activeDriver: AgentDriverIdSchema,
  title: z.string(),
  summary: z.string().nullable().optional(),
  pinned: z.boolean().default(false),
  archived: z.boolean().default(false),
  lastSeq: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Thread = z.infer<typeof ThreadSchema>;

/** Isolated work space: own memory + computer. Karli Main orchestrates across spaces. */
export const SpaceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string().default(""),
  color: z.string().default("#0e9f84"),
  /** Soft label for the space's computer / focus area. */
  computerLabel: z.string().default("Computer"),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Space = z.infer<typeof SpaceSchema>;
/** @deprecated Use Space */
export const ProjectSchema = SpaceSchema;
export type Project = Space;

export const ArtifactSchema = z.object({
  id: z.string().uuid(),
  threadId: z.string().uuid(),
  title: z.string().min(1),
  kind: ArtifactKindSchema,
  category: ArtifactCategorySchema.optional(),
  version: z.number().int().positive(),
  sourceCode: z.string(),
  uiState: z.record(z.string(), z.unknown()).default({}),
  teamId: z.string().uuid().nullable().optional(),
  createdBy: z.string().optional(),
  createdByName: z.string().optional(),
  sharedWithTeam: z.boolean().optional(),
  shareCode: z.string().nullable().optional(),
  accessLevel: ArtifactAccessLevelSchema.optional(),
  peopleWithAccess: z.array(ArtifactAccessEntrySchema).optional(),
  designSystemId: z.string().uuid().nullable().optional(),
  updatedAt: z.string(),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

export const ScheduleSchema = z.object({
  id: z.string().uuid(),
  hostId: z.string().uuid(),
  threadId: z.string().uuid().nullable(),
  name: z.string().min(1),
  cronExpression: z.string().nullable().optional(),
  runAt: z.string().nullable().optional(),
  timezone: z.string().default("UTC"),
  goal: z.string().min(1),
  misfirePolicy: MisfirePolicySchema.default("run_once"),
  enabled: z.boolean().default(true),
  lastRunAt: z.string().nullable().optional(),
  nextRunAt: z.string().nullable().optional(),
});
export type Schedule = z.infer<typeof ScheduleSchema>;

// ---------------------------------------------------------------------------
// Thread Events (Append-Only Timeline)
// ---------------------------------------------------------------------------

const BaseEventSchema = z.object({
  id: z.string().uuid(),
  threadId: z.string().uuid(),
  seq: z.number().int().nonnegative(),
  createdAt: z.string(),
});

export const AttachmentRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mimeType: z.string().min(1),
  storagePath: z.string().min(1),
  sizeBytes: z.number().int().nonnegative().optional(),
});
export type AttachmentRef = z.infer<typeof AttachmentRefSchema>;

export const KarliEventSchema = z.discriminatedUnion("kind", [
  BaseEventSchema.extend({
    kind: z.literal("user_message"),
    payload: z.object({
      text: z.string(),
      attachments: z.array(AttachmentRefSchema).default([]),
      sourceDeviceId: z.string().uuid().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal("karli_message"),
    payload: z.object({
      text: z.string(),
      driver: AgentDriverIdSchema,
      artifactId: z.string().uuid().optional(),
      proactive: z.boolean().default(false),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal("tool_status"),
    payload: z.object({
      runId: z.string().min(1),
      toolName: z.string().min(1),
      label: z.string().min(1),
      state: z.enum(["running", "completed", "failed"]),
      detail: z.string().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal("artifact_updated"),
    payload: z.object({
      artifact: ArtifactSchema,
      /**
       * Who made the change. "user" marks a person's own edits inside a studio (autosaves),
       * which sync the artifact but never post a card in the chat.
       */
      origin: z.enum(["agent", "user", "system"]).optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal("approval_request"),
    payload: z.object({
      requestId: z.string().uuid(),
      title: z.string().min(1),
      command: z.string(),
      risk: z.enum(["low", "medium", "high"]).default("medium"),
      sandboxTier: SandboxTierSchema,
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal("approval_response"),
    payload: z.object({
      requestId: z.string().uuid(),
      approved: z.boolean(),
      reason: z.string().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal("schedule_fired"),
    payload: z.object({
      scheduleId: z.string().uuid(),
      scheduleName: z.string().min(1),
      silent: z.boolean().default(false),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal("system_notice"),
    payload: z.object({
      level: z.enum(["info", "warning", "error"]),
      message: z.string(),
    }),
  }),
]);
export type KarliEvent = z.infer<typeof KarliEventSchema>;

// ---------------------------------------------------------------------------
// Channel RPC Commands (Client -> Host Daemon)
// ---------------------------------------------------------------------------

export const ChannelCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("send_prompt"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    text: z.string().min(1),
    driver: AgentDriverIdSchema.optional(),
    attachments: z.array(AttachmentRefSchema).default([]),
  }),
  z.object({
    type: z.literal("switch_driver"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    driver: AgentDriverIdSchema,
  }),
  z.object({
    type: z.literal("cancel_run"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
  }),
  z.object({
    type: z.literal("approve_tool"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    approvalRequestId: z.string().uuid(),
    approved: z.boolean(),
    reason: z.string().optional(),
  }),
  z.object({
    type: z.literal("resolve_approval"),
    requestId: z.string().uuid().optional(),
    approvalId: z.string().min(1),
    decision: ApprovalDecisionSchema,
  }),
  z.object({
    type: z.literal("artifact_act"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    artifactId: z.string().uuid(),
    steps: z.array(
      z.object({
        ref: z.string().min(1),
        action: z.string().min(1),
        args: z.array(z.unknown()).default([]),
      }),
    ),
  }),
  z.object({
    type: z.literal("artifact_update_state"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    artifactId: z.string().uuid(),
    uiState: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal("artifact_update_source"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    artifactId: z.string().uuid(),
    title: z.string().min(1).optional(),
    sourceCode: z.string(),
    uiState: z.record(z.string(), z.unknown()).optional(),
    authorName: z.string().optional(),
  }),
  z.object({
    type: z.literal("artifact_collab_join"),
    requestId: z.string().uuid(),
    artifactId: z.string().uuid(),
    participantId: z.string().min(1),
    displayName: z.string().min(1),
    color: z.string().optional(),
    role: TeamRoleSchema.optional(),
  }),
  z.object({
    type: z.literal("artifact_collab_leave"),
    requestId: z.string().uuid(),
    artifactId: z.string().uuid(),
    participantId: z.string().min(1),
  }),
  z.object({
    type: z.literal("artifact_collab_presence"),
    requestId: z.string().uuid(),
    artifactId: z.string().uuid(),
    participantId: z.string().min(1),
    status: z.enum(["viewing", "editing"]).optional(),
    cursor: z
      .object({
        x: z.number(),
        y: z.number(),
        section: z.string().optional(),
      })
      .optional(),
  }),
  z.object({
    type: z.literal("schedule_toggle"),
    requestId: z.string().uuid(),
    scheduleId: z.string().uuid(),
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal("sync_request"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    sinceSeq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("ping"),
    requestId: z.string().uuid(),
    sentAt: z.number(),
  }),
]);
export type ChannelCommand = z.infer<typeof ChannelCommandSchema>;

// ---------------------------------------------------------------------------
// Channel Messages (Host Daemon -> Clients)
// ---------------------------------------------------------------------------

export const ChannelMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("event"),
    event: KarliEventSchema,
  }),
  z.object({
    type: z.literal("stream_delta"),
    threadId: z.string().uuid(),
    runId: z.string().min(1),
    delta: z.string(),
  }),
  z.object({
    type: z.literal("sync_response"),
    requestId: z.string().uuid(),
    threadId: z.string().uuid(),
    events: z.array(KarliEventSchema),
    artifacts: z.array(ArtifactSchema),
  }),
  z.object({
    type: z.literal("host_status"),
    hostId: z.string().uuid(),
    detectedAgents: z.array(DetectedAgentSchema),
    capabilities: HostCapabilitiesSchema,
  }),
  z.object({
    type: z.literal("app_state_sync"),
    threads: z.array(ThreadSchema).optional(),
    artifacts: z.array(ArtifactSchema).optional(),
    teams: z.array(TeamSchema).optional(),
    spaces: z.array(SpaceSchema).optional(),
    schedules: z.array(ScheduleSchema).optional(),
    modelSettings: ModelRoutingSettingsSchema.optional(),
    plugins: z.array(PluginConfigSchema).optional(),
    secrets: z.array(SecretMetadataSchema).optional(),
    computerStatus: VirtualComputerStatusSchema.optional(),
    secretRequest: PendingSecretRequestSchema.nullable().optional(),
    signInRequest: ComputerSignInRequestSchema.nullable().optional(),
    approvals: z.array(ApprovalRequestSchema).optional(),
    selectThreadId: z.string().uuid().optional(),
    openPage: z
      .enum(["chat", "settings", "plugins", "artifacts", "schedules", "spaces"])
      .optional(),
    openArtifactId: z.string().uuid().nullable().optional(),
    openSpaceId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    type: z.literal("artifact_presence"),
    artifactId: z.string().uuid(),
    collaborators: z.array(ArtifactCollaboratorSchema),
  }),
  z.object({
    type: z.literal("artifact_comments"),
    artifactId: z.string().uuid(),
    comments: z.array(ArtifactCommentSchema),
  }),
  z.object({
    type: z.literal("artifact_deleted"),
    artifactId: z.string().uuid(),
  }),
  z.object({
    type: z.literal("pong"),
    requestId: z.string().uuid(),
    sentAt: z.number(),
    receivedAt: z.number(),
  }),
  z.object({
    type: z.literal("avatar_update"),
    avatar: AvatarSchema,
  }),
  z.object({
    type: z.literal("avatar_deleted"),
    avatarId: z.string().uuid(),
  }),
  z.object({
    type: z.literal("approval_requested"),
    request: ApprovalRequestSchema,
  }),
  z.object({
    type: z.literal("approval_resolved"),
    request: ApprovalRequestSchema,
  }),
  z.object({
    type: z.literal("error"),
    requestId: z.string().uuid().optional(),
    code: z.string(),
    message: z.string(),
  }),
]);
export type ChannelMessage = z.infer<typeof ChannelMessageSchema>;

// ---------------------------------------------------------------------------
// End-to-End Encrypted Wire Envelope
// ---------------------------------------------------------------------------

export const EncryptedEnvelopeSchema = z.object({
  v: z.literal(1),
  senderId: z.string().uuid(),
  senderPublicKey: z.string().min(1),
  iv: z.string().min(1),
  ciphertext: z.string().min(1),
});
export type EncryptedEnvelope = z.infer<typeof EncryptedEnvelopeSchema>;

// ---------------------------------------------------------------------------
// Supabase Realtime Channel Naming Helpers
// ---------------------------------------------------------------------------

export function getHostChannelName(userId: string, hostId: string): string {
  return `karli:user:${userId}:host:${hostId}`;
}

export function getUserPresenceChannelName(userId: string): string {
  return `karli:user:${userId}:presence`;
}

export function getTeamChannelName(teamId: string): string {
  return `karli:team:${teamId}:collab`;
}

export function getArtifactCollabChannelName(artifactId: string): string {
  return `karli:artifact:${artifactId}:collab`;
}

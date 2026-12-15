import * as React from "react";
import type {
  Artifact,
  Avatar,
  AvatarState,
  DetectedAgent,
  ModelRoutingSettings,
  SandboxTier,
  Schedule,
  Thread,
  VirtualComputerStatus,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import type {
  KarliMemoryFileInfo,
  KarliSkillInfo,
} from "../hooks/useDaemonConnection.js";
import { KarliAvatar } from "./KarliAvatar.js";
import { DEFAULT_KARLI_AVATAR } from "./defaultAvatar.js";
import {
  ArtifactGlassIcon,
  BackGlassIcon,
  BoltBadgeGlassIcon,
  BrandGlassIcon,
  ChangelogGlassIcon,
  CheckGlassIcon,
  CloseGlassIcon,
  ConsoleGlassIcon,
  FingerprintGlassIcon,
  HeartFilledGlassIcon,
  ListBulletsGlassIcon,
  PlusGlassIcon,
  PrimaryTierGlassIcon,
  ProfileGlassIcon,
  RenameGlassIcon,
  ResetGlassIcon,
  SaveGlassIcon,
  ScheduleGlassIcon,
  SettingsGlassIcon,
  ShieldCheckGlassIcon,
  TrashGlassIcon,
} from "./GlassIcons.js";

export interface KarliInspectorPanelProps {
  hostName: string;
  activeSandboxTier: SandboxTier;
  computerStatus: VirtualComputerStatus | null;
  isConnected: boolean;
  detectedAgents: DetectedAgent[];
  modelSettings: ModelRoutingSettings;
  schedules: Schedule[];
  artifacts: Artifact[];
  skills: KarliSkillInfo[];
  memoryFiles: KarliMemoryFileInfo[];
  activeThread?: Thread;
  avatar?: Avatar | null;
  avatarState?: AvatarState;
  activityLabel?: string;
  daemonUrl?: string;
  characterName?: string;
  onPetAvatar?: () => void;
  onToggleSchedule: (scheduleId: string, enabled: boolean) => Promise<void>;
  onOpenArtifact: (artifact: Artifact) => void;
  onOpenComputerModal: () => void;
  onOpenSchedulesPage: () => void;
  onOpenSettings: () => void;
  onOpenCharacterSettings?: () => void;
  onRefreshMemory: () => Promise<void>;
  onSaveMemoryFile: (
    file: KarliMemoryFileInfo["file"],
    content: string,
  ) => Promise<void>;
  onCompactThread: (threadId: string) => Promise<void>;
  onRefreshSkills: () => Promise<void>;
  onSaveSkill: (input: {
    slug: string;
    name: string;
    description: string;
    instructions: string;
  }) => Promise<void>;
  onDeleteSkill: (slug: string) => Promise<void>;
  onAskCreateSkill: () => void;
  onClose: () => void;
}

type InspectorTab = "activity" | "memory" | "library" | "skills";

const DRIVER_LABELS: Record<string, string> = {
  "claude-code": "Claude Code",
  "gemini-cli": "Gemini CLI",
  "codex-cli": "Codex CLI",
  "antigravity-acp": "Antigravity",
  opencode: "OpenCode",
  ollama: "Ollama",
  "local-preview": "Local Preview",
};

function formatDriverLabel(driver: string, detectedAgents: DetectedAgent[]): string {
  const known = DRIVER_LABELS[driver];
  if (known) return known;
  const matched = detectedAgents.find((a) => a.driver === driver);
  if (matched?.label) return matched.label;
  return driver
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatModelLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Default model";
  const normalized = trimmed.replace(/(?<=\b\d)-(?=\d\b)/g, ".");
  const parts = normalized.split(/[-_/]+/).filter(Boolean);
  const formatted: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const token = parts[i]!;
    const lower = token.toLowerCase();
    if (lower === "gpt" && parts[i + 1] && /^\d/.test(parts[i + 1]!)) {
      formatted.push(`GPT-${parts[i + 1]}`);
      i += 1;
      continue;
    }
    if (lower === "gpt" || lower === "cli" || lower === "acp" || lower === "ai") {
      formatted.push(token.toUpperCase());
    } else if (/^o\d/.test(lower)) {
      formatted.push(lower);
    } else if (/^\d/.test(token)) {
      formatted.push(token);
    } else {
      formatted.push(token.charAt(0).toUpperCase() + token.slice(1));
    }
  }
  return formatted.join(" ");
}

function formatShortCardDate(iso: string | null | undefined): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return "—";
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const yy = String(date.getFullYear()).slice(-2);
  return `${mm}.${dd}.${yy}`;
}

/**
 * Right-hand Karli Inspector Panel opened by clicking the center top Karli bubble.
 * Surfaces Identity (SOUL & MEMORY editorial cards), Routines & Computer,
 * Self-Improving Skills, and Library Assets.
 */
export function KarliInspectorPanel({
  hostName,
  activeSandboxTier,
  computerStatus,
  isConnected,
  detectedAgents,
  modelSettings,
  schedules,
  artifacts,
  skills,
  memoryFiles,
  activeThread,
  avatar = null,
  avatarState = "idle",
  activityLabel,
  daemonUrl = "",
  characterName = "Karli",
  onPetAvatar,
  onToggleSchedule,
  onOpenArtifact,
  onOpenComputerModal,
  onOpenSchedulesPage,
  onOpenSettings,
  onOpenCharacterSettings,
  onRefreshMemory,
  onSaveMemoryFile,
  onCompactThread,
  onRefreshSkills,
  onSaveSkill,
  onDeleteSkill,
  onAskCreateSkill,
  onClose,
}: KarliInspectorPanelProps): React.ReactElement {
  const [tab, setTab] = React.useState<InspectorTab>("memory");

  // Memory tab state (null = Muse SOUL/MEMORY editorial card grid, non-null = inline editor)
  const [editingMemoryFile, setEditingMemoryFile] =
    React.useState<KarliMemoryFileInfo["file"] | null>(null);
  const [selectedMemoryFile, setSelectedMemoryFile] =
    React.useState<KarliMemoryFileInfo["file"]>("SOUL.md");
  const [memoryDraft, setMemoryDraft] = React.useState("");
  const [memorySaving, setMemorySaving] = React.useState(false);
  const [memorySavedBadge, setMemorySavedBadge] = React.useState(false);
  const [compacting, setCompacting] = React.useState(false);

  // Skills tab editor state
  const [editingSkill, setEditingSkill] = React.useState<{
    isNew: boolean;
    slug: string;
    name: string;
    description: string;
    instructions: string;
    editable: boolean;
    version?: number;
  } | null>(null);
  const [skillSaving, setSkillSaving] = React.useState(false);

  // Refresh live data whenever user switches to Memory or Skills
  React.useEffect(() => {
    if (tab === "memory") {
      onRefreshMemory().catch(() => undefined);
    } else if (tab === "skills") {
      onRefreshSkills().catch(() => undefined);
    }
  }, [tab, onRefreshMemory, onRefreshSkills]);

  const activeMemoryEntry = React.useMemo(
    () => memoryFiles.find((f) => f.file === selectedMemoryFile),
    [memoryFiles, selectedMemoryFile],
  );

  React.useEffect(() => {
    setMemoryDraft(activeMemoryEntry?.content ?? "");
    setMemorySavedBadge(false);
  }, [activeMemoryEntry?.file, activeMemoryEntry?.content]);

  const memoryDirty = memoryDraft !== (activeMemoryEntry?.content ?? "");

  const handleSaveMemory = async () => {
    setMemorySaving(true);
    try {
      await onSaveMemoryFile(selectedMemoryFile, memoryDraft);
      setMemorySavedBadge(true);
      setTimeout(() => setMemorySavedBadge(false), 2000);
    } finally {
      setMemorySaving(false);
    }
  };

  const handleCompactNow = async () => {
    if (!activeThread) return;
    setCompacting(true);
    try {
      await onCompactThread(activeThread.id);
    } finally {
      setCompacting(false);
    }
  };

  const handleSaveSkillForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSkill || !editingSkill.name.trim()) return;
    setSkillSaving(true);
    try {
      await onSaveSkill({
        slug: editingSkill.slug || editingSkill.name,
        name: editingSkill.name,
        description: editingSkill.description,
        instructions: editingSkill.instructions,
      });
      setEditingSkill(null);
    } finally {
      setSkillSaving(false);
    }
  };

  const soulEntry = React.useMemo(
    () => memoryFiles.find((f) => f.file === "SOUL.md"),
    [memoryFiles],
  );
  const memoryEntry = React.useMemo(
    () => memoryFiles.find((f) => f.file === "MEMORY.md"),
    [memoryFiles],
  );

  const openMemoryEditor = (file: KarliMemoryFileInfo["file"]) => {
    setSelectedMemoryFile(file);
    setEditingMemoryFile(file);
  };

  const handleEditIdentity = () => {
    if (onOpenCharacterSettings) {
      onOpenCharacterSettings();
    } else {
      onOpenSettings();
    }
  };

  const inspectorTabs = [
    { id: "activity" as const, label: "Activity & Computer", icon: <ListBulletsGlassIcon size={16} /> },
    { id: "skills" as const, label: "Skills & Guardrails", icon: <ShieldCheckGlassIcon size={16} /> },
    { id: "memory" as const, label: "Identity, Soul & Memory", icon: <FingerprintGlassIcon size={17} /> },
    { id: "library" as const, label: "Library Assets", icon: <ArtifactGlassIcon size={16} /> },
  ];
  const activeTabIndex = inspectorTabs.findIndex((item) => item.id === tab);

  return (
    <aside className="karli-inspector-panel" aria-label="Karli Inspector">
      <div className="karli-inspector-top">
        <Button
          aria-label="Open Settings"
          title="Settings"
          className="karli-glass-icon-btn"
          onClick={onOpenSettings}
        >
          <SettingsGlassIcon size={15} />
        </Button>

        <Button
          aria-label="Close Karli panel"
          title="Close"
          className="karli-glass-icon-btn"
          onClick={onClose}
        >
          <CloseGlassIcon size={15} />
        </Button>
      </div>

      <div className="karli-inspector-hero">
        <div className="karli-inspector-avatar-wrap">
          <button
            type="button"
            className="karli-inspector-avatar"
            data-slot="karli-mascot"
            aria-label={`Say hello to ${characterName}`}
            title={`Say hello to ${characterName}`}
            onClick={onPetAvatar}
          >
            <KarliAvatar
              avatar={avatar ?? DEFAULT_KARLI_AVATAR}
              state={avatarState}
              daemonUrl={daemonUrl}
              size={108}
              fallback={<BrandGlassIcon size={42} />}
            />
          </button>
          <button
            type="button"
            className="karli-inspector-avatar-edit"
            aria-label={`Edit ${characterName}`}
            title={`Edit ${characterName}`}
            onClick={handleEditIdentity}
          >
            <RenameGlassIcon size={13} />
          </button>
        </div>

        <h2 className="karli-inspector-name">{characterName}</h2>

        <div
          className="karli-inspector-status"
          data-connected={isConnected ? "true" : "false"}
        >
          <span className="karli-inspector-status-badge" aria-hidden="true">
            <BoltBadgeGlassIcon size={9} />
          </span>
          <span>
            {!isConnected
              ? "Reconnecting…"
              : activityLabel
                ? activityLabel
                : "Connected"}
          </span>
        </div>

        <div className="karli-inspector-tabs" role="tablist" aria-label="Karli sections">
          {inspectorTabs.map((item, idx) => {
            const isActive = tab === item.id;
            const showDivider =
              idx < inspectorTabs.length - 1 &&
              idx !== activeTabIndex &&
              idx + 1 !== activeTabIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                title={item.label}
                aria-label={item.label}
                aria-selected={isActive}
                className="karli-inspector-tab"
                data-active={isActive ? "true" : "false"}
                data-divider={showDivider ? "true" : "false"}
                onClick={() => {
                  setTab(item.id);
                  setEditingSkill(null);
                  setEditingMemoryFile(null);
                }}
              >
                {item.icon}
              </button>
            );
          })}
        </div>
      </div>

      <div className="karli-inspector-scroll">
        {tab === "activity" ? (
          <>
            <div className="karli-inspector-section">
              <div className="karli-inspector-section-head">
                <span>Routines</span>
                <button
                  type="button"
                  className="karli-inspector-link-btn"
                  onClick={onOpenSchedulesPage}
                >
                  View all
                </button>
              </div>

              {schedules.length === 0 ? (
                <div className="karli-inspector-card karli-inspector-empty-card">
                  <span>No scheduled routines yet</span>
                </div>
              ) : (
                <div className="karli-inspector-stack">
                  {schedules.slice(0, 5).map((item) => (
                    <div key={item.id} className="karli-inspector-card">
                      <ScheduleGlassIcon size={16} />
                      <div className="karli-inspector-card-copy">
                        <strong>{item.name}</strong>
                        <span>
                          {item.enabled
                            ? item.cronExpression ?? "Scheduled"
                            : "Paused"}
                        </span>
                      </div>
                      <Switch
                        aria-label={`Toggle ${item.name}`}
                        checked={item.enabled}
                        onCheckedChange={(checked) => {
                          onToggleSchedule(item.id, checked).catch(() => undefined);
                        }}
                        className="karli-switch"
                      >
                        <SwitchThumb className="karli-switch-thumb" />
                      </Switch>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="karli-inspector-section">
              <div className="karli-inspector-section-head">
                <span>Computer</span>
                <button
                  type="button"
                  className="karli-inspector-link-btn"
                  onClick={onOpenComputerModal}
                >
                  Open screen
                </button>
              </div>
              <button
                type="button"
                className="karli-inspector-card karli-inspector-card-btn karli-computer-card"
                onClick={onOpenComputerModal}
              >
                <div className="karli-inspector-card-copy">
                  <strong>Karli&apos;s computer</strong>
                  <span>
                    {computerStatus?.mode === "linux-vm"
                      ? computerStatus.state === "running"
                        ? "Ubuntu 24.04 · Awake"
                        : computerStatus.state === "docker-unavailable"
                          ? "Linux VM · Start Docker"
                          : "Linux VM · Click to boot"
                      : computerStatus?.mode === "host-desktop"
                        ? "Host Mac · agent-desktop"
                        : `${isConnected ? "Awake" : "Reconnecting"} · ${hostName} · ${activeSandboxTier}`}
                  </span>
                </div>
                <div className="karli-computer-thumb" aria-hidden="true">
                  <ConsoleGlassIcon size={18} />
                </div>
              </button>

              <div className="karli-inspector-provider-pills">
                {detectedAgents.map((agent) => (
                  <span
                    key={agent.driver}
                    className="karli-agent-chip"
                    data-ready={agent.authenticated ? "true" : "false"}
                  >
                    {agent.authenticated ? <CheckGlassIcon size={11} /> : null}
                    <span>{agent.label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="karli-inspector-section">
              <div className="karli-inspector-section-head">
                <span>AI Models</span>
                <button
                  type="button"
                  className="karli-inspector-link-btn"
                  onClick={onOpenSettings}
                >
                  Edit
                </button>
              </div>
              <button
                type="button"
                className="karli-inspector-card karli-inspector-card-btn"
                onClick={onOpenSettings}
              >
                <PrimaryTierGlassIcon size={15} />
                <div className="karli-inspector-card-copy">
                  <strong>{formatModelLabel(modelSettings.primary.model)}</strong>
                  <span>
                    {formatDriverLabel(modelSettings.primary.driver, detectedAgents)}
                    {modelSettings.secondary
                      ? ` → ${formatModelLabel(modelSettings.secondary.model)}`
                      : ""}
                  </span>
                </div>
              </button>
            </div>
          </>
        ) : null}

        {tab === "memory" ? (
          editingMemoryFile ? (
            <div className="karli-inspector-section">
              <div className="karli-inspector-section-head">
                <button
                  type="button"
                  className="karli-inspector-link-btn"
                  onClick={() => setEditingMemoryFile(null)}
                >
                  <BackGlassIcon size={12} />
                  <span>Soul &amp; Memory</span>
                </button>
                {memorySavedBadge ? (
                  <span className="karli-inspector-saved-tag">Saved</span>
                ) : null}
              </div>

              <div className="karli-memory-pill-bar" role="tablist" aria-label="Memory files">
                {(
                  [
                    { id: "SOUL.md", label: "Soul" },
                    { id: "USER.md", label: "User" },
                    { id: "MEMORY.md", label: "Memory" },
                    { id: "daily", label: "Daily" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selectedMemoryFile === item.id}
                    className="karli-memory-pill"
                    data-active={selectedMemoryFile === item.id ? "true" : "false"}
                    onClick={() => {
                      setSelectedMemoryFile(item.id);
                      setEditingMemoryFile(item.id);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <p className="karli-memory-helper-desc">
                {activeMemoryEntry?.description ??
                  "Injected automatically into every conversation so Karli remembers you."}
              </p>

              <textarea
                aria-label={`Edit ${selectedMemoryFile}`}
                className="karli-memory-editor"
                value={memoryDraft}
                onChange={(e) => setMemoryDraft(e.target.value)}
                rows={10}
                placeholder={`Write notes for ${selectedMemoryFile}…`}
              />

              <div className="karli-memory-actions">
                <span className="karli-memory-file-key">
                  {activeMemoryEntry?.key ?? selectedMemoryFile}
                </span>
                <Button
                  className="karli-glass-primary-btn karli-glass-pill"
                  disabled={!memoryDirty || memorySaving}
                  onClick={() => handleSaveMemory().catch(() => undefined)}
                >
                  <SaveGlassIcon size={13} />
                  <span>{memorySaving ? "Saving…" : "Save"}</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="karli-inspector-identity-view">
              <div className="karli-inspector-profile-card">
                <div className="karli-inspector-profile-name">{characterName}</div>
                <button
                  type="button"
                  className="karli-muse-pill-btn"
                  onClick={handleEditIdentity}
                >
                  <RenameGlassIcon size={14} />
                  <span>Edit</span>
                </button>
              </div>

              <div className="karli-muse-card-grid">
                <button
                  type="button"
                  className="karli-muse-editorial-card karli-muse-card-soul"
                  onClick={() => openMemoryEditor("SOUL.md")}
                >
                  <div className="karli-muse-card-head">
                    <span className="karli-muse-card-title">SOUL</span>
                    <span className="karli-muse-card-sub">ACCESS WITH CARE</span>
                  </div>
                  <div className="karli-muse-card-foot">
                    <span className="karli-muse-card-date">
                      {formatShortCardDate(soulEntry?.updatedAt)}
                    </span>
                    <span className="karli-muse-card-heart" aria-hidden="true">
                      <HeartFilledGlassIcon size={14} />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  className="karli-muse-editorial-card karli-muse-card-memory"
                  onClick={() => openMemoryEditor("MEMORY.md")}
                >
                  <div className="karli-muse-card-head">
                    <span className="karli-muse-card-title">MEMORY</span>
                    <span className="karli-muse-card-sub">ACCESS WITH CARE</span>
                  </div>
                  <div className="karli-muse-card-foot">
                    <span className="karli-muse-card-date">
                      {formatShortCardDate(memoryEntry?.updatedAt)}
                    </span>
                    <span className="karli-muse-card-heart" aria-hidden="true">
                      <HeartFilledGlassIcon size={14} />
                    </span>
                  </div>
                </button>
              </div>

              <div className="karli-muse-quick-links">
                <button
                  type="button"
                  className="karli-muse-pill-btn karli-muse-pill-btn-sm"
                  onClick={() => openMemoryEditor("USER.md")}
                >
                  <ProfileGlassIcon size={14} />
                  <span>User</span>
                </button>
                <button
                  type="button"
                  className="karli-muse-pill-btn karli-muse-pill-btn-sm"
                  onClick={() => openMemoryEditor("daily")}
                >
                  <ChangelogGlassIcon size={14} />
                  <span>Daily log</span>
                </button>
              </div>

              {activeThread ? (
                <div className="karli-compaction-card">
                  <div className="karli-inspector-section-head">
                    <span>Chat Context Summary</span>
                    <button
                      type="button"
                      className="karli-inspector-link-btn"
                      disabled={compacting}
                      onClick={() => handleCompactNow().catch(() => undefined)}
                    >
                      <ResetGlassIcon size={12} />
                      <span>{compacting ? "Compacting…" : "Compact now"}</span>
                    </button>
                  </div>
                  <p className="karli-compaction-preview">
                    {activeThread.summary && activeThread.summary.trim().length > 0
                      ? activeThread.summary
                      : "Older turns in long chats automatically compact here so you can use Main Chat endlessly without overflowing context."}
                  </p>
                </div>
              ) : null}
            </div>
          )
        ) : null}

        {tab === "library" ? (
          <div className="karli-inspector-section">
            <div className="karli-inspector-section-head">
              <span>Library Assets ({artifacts.length})</span>
            </div>

            {artifacts.length === 0 ? (
              <div className="karli-inspector-card karli-inspector-empty-card">
                <span>Artifacts and documents Karli creates will appear here.</span>
              </div>
            ) : (
              <div className="karli-inspector-stack">
                {artifacts.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    className="karli-inspector-card karli-inspector-card-btn"
                    onClick={() => onOpenArtifact(art)}
                  >
                    <ArtifactGlassIcon size={16} />
                    <div className="karli-inspector-card-copy">
                      <strong>{art.title}</strong>
                      <span>
                        {art.kind} · v{art.version}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {tab === "skills" ? (
          editingSkill ? (
            <form
              className="karli-inspector-section"
              onSubmit={(e) => handleSaveSkillForm(e).catch(() => undefined)}
            >
              <div className="karli-inspector-section-head">
                <button
                  type="button"
                  className="karli-inspector-link-btn"
                  onClick={() => setEditingSkill(null)}
                >
                  <BackGlassIcon size={12} />
                  <span>All skills</span>
                </button>
                {editingSkill.version ? (
                  <span className="karli-schedule-tag">v{editingSkill.version}</span>
                ) : null}
              </div>

              <Input
                aria-label="Skill name"
                placeholder="Skill name (e.g. Weekly Brief)"
                value={editingSkill.name}
                disabled={!editingSkill.editable}
                onChange={(e) =>
                  setEditingSkill((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                }
                className="karli-input"
                required
              />

              <Input
                aria-label="Skill description"
                placeholder="When should Karli use this skill?"
                value={editingSkill.description}
                disabled={!editingSkill.editable}
                onChange={(e) =>
                  setEditingSkill((prev) =>
                    prev ? { ...prev, description: e.target.value } : prev,
                  )
                }
                className="karli-input"
              />

              <textarea
                aria-label="Skill instructions"
                className="karli-memory-editor"
                rows={11}
                disabled={!editingSkill.editable}
                value={editingSkill.instructions}
                onChange={(e) =>
                  setEditingSkill((prev) =>
                    prev ? { ...prev, instructions: e.target.value } : prev,
                  )
                }
                placeholder="Step-by-step playbook, checklists, preferences, and gotchas…"
              />

              {editingSkill.editable ? (
                <div className="karli-memory-actions">
                  {!editingSkill.isNew ? (
                    <Button
                      type="button"
                      className="karli-glass-icon-btn"
                      aria-label="Delete skill"
                      onClick={() => {
                        onDeleteSkill(editingSkill.slug)
                          .then(() => setEditingSkill(null))
                          .catch(() => undefined);
                      }}
                    >
                      <TrashGlassIcon size={14} />
                    </Button>
                  ) : (
                    <span />
                  )}
                  <Button
                    type="submit"
                    disabled={skillSaving || !editingSkill.name.trim()}
                    className="karli-glass-primary-btn karli-glass-pill"
                  >
                    <SaveGlassIcon size={13} />
                    <span>{skillSaving ? "Saving…" : "Save skill"}</span>
                  </Button>
                </div>
              ) : (
                <span className="karli-memory-file-key">
                  Read-only external skill from {editingSkill.slug}
                </span>
              )}
            </form>
          ) : (
            <div className="karli-inspector-section">
              <div className="karli-inspector-section-head">
                <span>Learned Skills ({skills.length})</span>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    className="karli-inspector-link-btn"
                    onClick={() =>
                      setEditingSkill({
                        isNew: true,
                        slug: "",
                        name: "",
                        description: "",
                        instructions: "# Playbook\n\n1. ",
                        editable: true,
                      })
                    }
                  >
                    <PlusGlassIcon size={12} />
                    <span>New</span>
                  </button>
                  <button
                    type="button"
                    className="karli-inspector-link-btn"
                    onClick={onAskCreateSkill}
                  >
                    <span>Ask Karli</span>
                  </button>
                </div>
              </div>

              {skills.length === 0 ? (
                <div className="karli-inspector-card karli-inspector-empty-card">
                  <span>
                    Karli automatically creates &amp; upgrades reusable skills as you teach it
                    workflows. Click New or ask Karli in chat.
                  </span>
                </div>
              ) : (
                <div className="karli-inspector-stack">
                  {skills.map((skill) => (
                    <button
                      key={skill.id}
                      type="button"
                      className="karli-inspector-card karli-inspector-card-btn"
                      onClick={() =>
                        setEditingSkill({
                          isNew: false,
                          slug: skill.slug ?? skill.id,
                          name: skill.name,
                          description: skill.description,
                          instructions: skill.instructions ?? "",
                          editable: Boolean(skill.editable),
                          version: skill.version,
                        })
                      }
                    >
                      <ChangelogGlassIcon size={15} />
                      <div className="karli-inspector-card-copy">
                        <strong>
                          {skill.name}
                          {skill.version ? ` · v${skill.version}` : ""}
                        </strong>
                        <span>{skill.description}</span>
                        <span className="karli-skill-source-badge">{skill.source}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        ) : null}
      </div>
    </aside>
  );
}

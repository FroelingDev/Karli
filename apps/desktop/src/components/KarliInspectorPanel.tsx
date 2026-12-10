import * as React from "react";
import type {
  Artifact,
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
import {
  ArtifactGlassIcon,
  BackGlassIcon,
  BrandGlassIcon,
  ChangelogGlassIcon,
  CheckGlassIcon,
  CloseGlassIcon,
  ConsoleGlassIcon,
  PlusGlassIcon,
  PrimaryTierGlassIcon,
  ResetGlassIcon,
  SaveGlassIcon,
  ScheduleGlassIcon,
  SettingsGlassIcon,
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
  onToggleSchedule: (scheduleId: string, enabled: boolean) => Promise<void>;
  onOpenArtifact: (artifact: Artifact) => void;
  onOpenComputerModal: () => void;
  onOpenSchedulesPage: () => void;
  onOpenSettings: () => void;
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

/**
 * Right-hand Karli Inspector Panel opened by clicking the center top Karli bubble.
 * Surfaces Routines & Computer, Muse-style Soul & Memory (SOUL.md / USER.md / MEMORY.md / Daily + Compaction),
 * Library Assets (Artifacts), and Self-Improving Skills.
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
  onToggleSchedule,
  onOpenArtifact,
  onOpenComputerModal,
  onOpenSchedulesPage,
  onOpenSettings,
  onRefreshMemory,
  onSaveMemoryFile,
  onCompactThread,
  onRefreshSkills,
  onSaveSkill,
  onDeleteSkill,
  onAskCreateSkill,
  onClose,
}: KarliInspectorPanelProps): React.ReactElement {
  const [tab, setTab] = React.useState<InspectorTab>("activity");

  // Memory tab state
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

  return (
    <aside className="karli-inspector-panel" aria-label="Karli Inspector">
      <div className="karli-inspector-top">
        <Button
          aria-label="Open Settings"
          className="karli-glass-icon-btn"
          onClick={onOpenSettings}
        >
          <SettingsGlassIcon size={15} />
        </Button>

        <Button
          aria-label="Close Karli panel"
          className="karli-glass-icon-btn"
          onClick={onClose}
        >
          <CloseGlassIcon size={15} />
        </Button>
      </div>

      <div className="karli-inspector-hero">
        <div className="karli-inspector-avatar" data-slot="karli-mascot">
          <BrandGlassIcon size={34} />
        </div>
        <h2 className="karli-inspector-name">Karli</h2>

        <div className="karli-inspector-tabs" role="tablist" aria-label="Karli sections">
          {(
            [
              { id: "activity", label: "Activity" },
              { id: "memory", label: "Memory" },
              { id: "skills", label: "Skills" },
              { id: "library", label: "Library" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className="karli-inspector-tab"
              data-active={tab === item.id ? "true" : "false"}
              onClick={() => {
                setTab(item.id);
                setEditingSkill(null);
              }}
            >
              {item.label}
            </button>
          ))}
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
                    {agent.authenticated ? <CheckGlassIcon size={12} /> : null}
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
                <PrimaryTierGlassIcon size={16} />
                <div className="karli-inspector-card-copy">
                  <strong>{modelSettings.primary.model}</strong>
                  <span>
                    Default: {modelSettings.primary.driver}
                    {modelSettings.secondary
                      ? ` → ${modelSettings.secondary.model}`
                      : ""}
                  </span>
                </div>
              </button>
            </div>
          </>
        ) : null}

        {tab === "memory" ? (
          <div className="karli-inspector-section">
            <div className="karli-inspector-section-head">
              <span>Soul &amp; Memory</span>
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
                  onClick={() => setSelectedMemoryFile(item.id)}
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

            {/* Active Chat Rolling Compaction Status */}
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

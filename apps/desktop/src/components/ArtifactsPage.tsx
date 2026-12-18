import * as React from "react";
import {
  ARTIFACT_TEMPLATE_CATALOG,
  PRIMARY_TEMPLATE_STRIP,
  inferArtifactCategory,
} from "@karli/artifacts";
import type {
  Artifact,
  ArtifactCategory,
  ArtifactCollaborator,
  Team,
  TeamRole,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import {
  AppGlassIcon,
  ArtifactGlassIcon,
  BrandGlassIcon,
  CheckGlassIcon,
  CloseGlassIcon,
  CopyGlassIcon,
  DataGlassIcon,
  DesignGlassIcon,
  DocsGlassIcon,
  ExpandGlassIcon,
  LinkGlassIcon,
  PlusGlassIcon,
  SearchGlassIcon,
  SheetsGlassIcon,
  SlidesGlassIcon,
  SplitViewGlassIcon,
  SwatchesGlassIcon,
  TrashGlassIcon,
  UserPlusGlassIcon,
  UsersGlassIcon,
  VideoGlassIcon,
  WhiteboardGlassIcon,
} from "./GlassIcons.js";

export interface ArtifactsPageProps {
  artifacts: Artifact[];
  teams: Team[];
  collaboratorsByArtifact: Record<string, ArtifactCollaborator[]>;
  daemonUrl: string;
  currentUserName: string;
  externalCategory?: ArtifactCategory | "all";
  externalTab?: ArtifactFilterTab;
  externalQuery?: string;
  initialCreatorOpen?: boolean;
  onOpenArtifact: (artifact: Artifact, layout?: "split" | "full") => void;
  onOpenMultipleArtifacts: (artifacts: Artifact[], layout?: "split" | "full") => void;
  onLaunchNewArtifactChat: (category: ArtifactCategory, teamId?: string | null) => Promise<void>;
  onCreateInstantArtifacts: (input: {
    categories: ArtifactCategory[];
    title?: string;
    teamId?: string | null;
  }) => Promise<Artifact[]>;
  onCreateWithKarli: (input: {
    categories: ArtifactCategory[];
    title?: string;
    prompt: string;
    teamId?: string | null;
  }) => void;
  onDuplicateArtifact: (artifactId: string) => Promise<void>;
  onDeleteArtifact: (artifactId: string) => Promise<void>;
  onCreateTeam: (input: {
    name: string;
    description?: string;
    ownerName?: string;
  }) => Promise<Team | null>;
  onJoinTeam: (input: {
    inviteCode: string;
    memberName?: string;
    email?: string;
  }) => Promise<Team>;
  onAddTeamMember: (
    teamId: string,
    input: { name: string; email?: string; role?: TeamRole },
  ) => Promise<Team | null>;
  onRemoveTeamMember: (teamId: string, memberId: string) => Promise<void>;
  onDeleteTeam: (teamId: string) => Promise<void>;
}

type ArtifactFilterTab = "all" | "yours" | "shared";

export function renderCategoryIcon(
  category: ArtifactCategory,
  size = 18,
): React.ReactElement {
  switch (category) {
    case "docs":
      return <DocsGlassIcon size={size} />;
    case "slides":
      return <SlidesGlassIcon size={size} />;
    case "sheets":
      return <SheetsGlassIcon size={size} />;
    case "design":
      return <DesignGlassIcon size={size} />;
    case "design-system":
      return <SwatchesGlassIcon size={size} />;
    case "data":
      return <DataGlassIcon size={size} />;
    case "whiteboard":
      return <WhiteboardGlassIcon size={size} />;
    case "video-editing":
      return <VideoGlassIcon size={size} />;
    case "app":
    default:
      return <AppGlassIcon size={size} />;
  }
}

function formatArtifactDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Recently";
  const now = new Date();
  const diffDays = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      86_400_000,
  );
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function ArtifactMiniPreview({
  artifact,
  category,
  accent,
}: {
  artifact: Artifact;
  category: ArtifactCategory;
  accent: string;
}): React.ReactElement {
  const title = artifact.title || "Untitled";

  if (category === "whiteboard") {
    return (
      <div className="karli-mini-canvas karli-mini-whiteboard" aria-hidden="true">
        <div className="karli-mini-wb-heading">{title}</div>
        <div className="karli-mini-wb-notes">
          <span className="karli-mini-sticky karli-mini-sticky-yellow" />
          <span className="karli-mini-sticky karli-mini-sticky-blue" />
          <span className="karli-mini-sticky karli-mini-sticky-rose" />
        </div>
      </div>
    );
  }

  if (category === "docs") {
    return (
      <div className="karli-mini-canvas karli-mini-docs" aria-hidden="true">
        <div className="karli-mini-doc-sheet">
          <div className="karli-mini-doc-title">{title}</div>
          <div className="karli-mini-doc-line" style={{ width: "88%" }} />
          <div className="karli-mini-doc-line" style={{ width: "74%" }} />
          <div className="karli-mini-doc-line" style={{ width: "92%" }} />
          <div className="karli-mini-doc-line" style={{ width: "58%" }} />
        </div>
      </div>
    );
  }

  if (category === "slides") {
    return (
      <div className="karli-mini-canvas karli-mini-slides" aria-hidden="true">
        <div className="karli-mini-slide-stage">
          <div className="karli-mini-slide-pill" style={{ background: accent }} />
          <div className="karli-mini-slide-title">{title}</div>
          <div className="karli-mini-doc-line" style={{ width: "62%" }} />
        </div>
        <div className="karli-mini-slide-strip">
          <span className="karli-mini-slide-thumb" data-active="true" />
          <span className="karli-mini-slide-thumb" />
          <span className="karli-mini-slide-thumb" />
        </div>
      </div>
    );
  }

  if (category === "sheets") {
    return (
      <div className="karli-mini-canvas karli-mini-sheets" aria-hidden="true">
        <div className="karli-mini-sheet-grid">
          <span className="karli-mini-sheet-head" />
          <span className="karli-mini-sheet-head" />
          <span className="karli-mini-sheet-head" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
          <span className="karli-mini-sheet-cell" />
        </div>
      </div>
    );
  }

  if (category === "data") {
    return (
      <div className="karli-mini-canvas karli-mini-data" aria-hidden="true">
        <div className="karli-mini-data-kpis">
          <span className="karli-mini-kpi" />
          <span className="karli-mini-kpi" />
          <span className="karli-mini-kpi" />
        </div>
        <div className="karli-mini-bars">
          <span style={{ height: "44%", background: accent }} />
          <span style={{ height: "72%", background: accent }} />
          <span style={{ height: "58%", background: accent }} />
          <span style={{ height: "90%", background: accent }} />
          <span style={{ height: "66%", background: accent }} />
          <span style={{ height: "82%", background: accent }} />
        </div>
      </div>
    );
  }

  if (category === "video-editing") {
    return (
      <div className="karli-mini-canvas karli-mini-video" aria-hidden="true">
        <div className="karli-mini-video-frame">
          <div className="karli-mini-video-title">{title}</div>
        </div>
        <div className="karli-mini-video-tracks">
          <span style={{ width: "42%", background: accent }} />
          <span style={{ width: "28%", background: "rgba(255,255,255,0.22)" }} />
        </div>
      </div>
    );
  }

  if (category === "design" || category === "design-system") {
    return (
      <div className="karli-mini-canvas karli-mini-design" aria-hidden="true">
        <div className="karli-mini-swatches">
          <span style={{ background: accent }} />
          <span style={{ background: "#1793ff" }} />
          <span style={{ background: "#0e9f84" }} />
          <span style={{ background: "#e2b96f" }} />
        </div>
        <div className="karli-mini-design-card">
          <div className="karli-mini-doc-title">{title}</div>
          <div className="karli-mini-doc-line" style={{ width: "70%" }} />
        </div>
      </div>
    );
  }

  return (
    <div className="karli-mini-canvas karli-mini-app" aria-hidden="true">
      <div className="karli-mini-app-bar">
        <span />
        <span />
        <span />
      </div>
      <div className="karli-mini-app-body">
        <div className="karli-mini-app-title">{title}</div>
        <div className="karli-mini-app-cols">
          <span />
          <span />
        </div>
      </div>
    </div>
  );
}

/**
 * Full-page Claude Desktop-inspired Artifacts Studio & Real-Time Team Gallery:
 * - All 7 artifact categories (Docs, Slides, Sheets, Design, Data, Whiteboard, App)
 * - Instant template creation OR Karli AI generation (single or multi-artifact pack)
 * - Team Spaces switcher, Create/Join Team modal, and live collaborator presence badges
 * - Open any artifact in Split View (beside Chat) or Fullscreen Studio
 */
export function ArtifactsPage({
  artifacts,
  teams,
  collaboratorsByArtifact,
  daemonUrl,
  currentUserName,
  externalCategory,
  externalTab,
  externalQuery,
  initialCreatorOpen = false,
  onOpenArtifact,
  onOpenMultipleArtifacts,
  onLaunchNewArtifactChat,
  onCreateInstantArtifacts,
  onCreateWithKarli,
  onDuplicateArtifact,
  onDeleteArtifact,
  onCreateTeam,
  onJoinTeam,
  onAddTeamMember,
  onRemoveTeamMember,
  onDeleteTeam,
}: ArtifactsPageProps): React.ReactElement {
  const [internalTab, setInternalTab] = React.useState<ArtifactFilterTab>("all");
  const [selectedTeamId, setSelectedTeamId] = React.useState<string>("all");
  const [internalCategoryFilter, setInternalCategoryFilter] = React.useState<
    ArtifactCategory | "all"
  >("all");
  const [internalQuery, setInternalQuery] = React.useState("");

  const tab = externalTab ?? internalTab;
  const setTab = setInternalTab;
  const categoryFilter = externalCategory ?? internalCategoryFilter;
  const setCategoryFilter = setInternalCategoryFilter;
  const query = externalQuery ?? internalQuery;
  const setQuery = setInternalQuery;

  // Creation Studio state
  const [creatorOpen, setCreatorOpen] = React.useState(initialCreatorOpen);
  React.useEffect(() => {
    if (initialCreatorOpen) setCreatorOpen(true);
  }, [initialCreatorOpen]);
  const [multiSelectMode, setMultiSelectMode] = React.useState(false);
  const [selectedCategories, setSelectedCategories] = React.useState<ArtifactCategory[]>([
    "docs",
  ]);
  const [createTitle, setCreateTitle] = React.useState("");
  const [createPrompt, setCreatePrompt] = React.useState("");
  const [createTeamId, setCreateTeamId] = React.useState<string>("");
  const [creating, setCreating] = React.useState(false);

  // Team management dialog state
  const [teamsDialogOpen, setTeamsDialogOpen] = React.useState(false);
  const [newTeamName, setNewTeamName] = React.useState("");
  const [newTeamDesc, setNewTeamDesc] = React.useState("");
  const [joinCode, setJoinCode] = React.useState("");
  const [joinError, setJoinError] = React.useState<string | null>(null);
  const [inviteDrafts, setInviteDrafts] = React.useState<
    Record<string, { name: string; email: string; role: TeamRole }>
  >({});
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const teamById = React.useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams],
  );

  const sharedCount = React.useMemo(
    () => artifacts.filter((a) => Boolean(a.sharedWithTeam || a.teamId)).length,
    [artifacts],
  );
  const yoursCount = React.useMemo(
    () => artifacts.filter((a) => !a.teamId).length,
    [artifacts],
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return artifacts.filter((art) => {
      const cat = inferArtifactCategory(art);
      if (tab === "yours" && art.teamId) return false;
      if (tab === "shared" && !art.sharedWithTeam && !art.teamId) return false;
      if (selectedTeamId === "personal" && art.teamId) return false;
      if (
        selectedTeamId !== "all" &&
        selectedTeamId !== "personal" &&
        art.teamId !== selectedTeamId
      ) {
        return false;
      }
      if (categoryFilter !== "all" && cat !== categoryFilter) return false;
      if (!q) return true;
      const teamName = art.teamId ? (teamById.get(art.teamId)?.name ?? "") : "";
      return (
        art.title.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        art.kind.toLowerCase().includes(q) ||
        teamName.toLowerCase().includes(q)
      );
    });
  }, [artifacts, tab, selectedTeamId, categoryFilter, query, teamById]);

  const primaryCategory = selectedCategories[0] ?? "docs";
  const primaryTemplate =
    ARTIFACT_TEMPLATE_CATALOG.find((t) => t.category === primaryCategory) ??
    ARTIFACT_TEMPLATE_CATALOG[0]!;

  const handleSelectTemplateTile = (category: ArtifactCategory) => {
    const activeTeamFilter =
      selectedTeamId !== "all" && selectedTeamId !== "personal" ? selectedTeamId : null;
    if (multiSelectMode || creatorOpen) {
      setCreatorOpen(true);
      if (multiSelectMode) {
        setSelectedCategories((prev) => {
          if (prev.includes(category)) {
            return prev.length > 1 ? prev.filter((c) => c !== category) : prev;
          }
          return [...prev, category];
        });
      } else {
        setSelectedCategories([category]);
      }
      if (activeTeamFilter) setCreateTeamId(activeTeamFilter);
      return;
    }
    // Create on Main Chat and open as a pane — never spawn a separate artifact chat.
    onLaunchNewArtifactChat(category, activeTeamFilter).catch(() => undefined);
  };

  const handleInstantCreate = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const created = await onCreateInstantArtifacts({
        categories: selectedCategories,
        title: createTitle.trim() || undefined,
        teamId: createTeamId || null,
      });
      setCreateTitle("");
      setCreatePrompt("");
      setCreatorOpen(false);
      if (created.length > 1) {
        onOpenMultipleArtifacts(created, "full");
      } else if (created[0]) {
        onOpenArtifact(created[0], "split");
      }
    } finally {
      setCreating(false);
    }
  };

  const handleBuildWithKarli = () => {
    const prompt = createPrompt.trim() || primaryTemplate.defaultPrompt;
    onCreateWithKarli({
      categories: selectedCategories,
      title: createTitle.trim() || undefined,
      prompt,
      teamId: createTeamId || null,
    });
    setCreateTitle("");
    setCreatePrompt("");
    setCreatorOpen(false);
  };

  const handleCopyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCreateTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    const team = await onCreateTeam({
      name: newTeamName.trim(),
      description: newTeamDesc.trim(),
      ownerName: currentUserName,
    });
    if (team) {
      setNewTeamName("");
      setNewTeamDesc("");
      setCreateTeamId(team.id);
    }
  };

  const handleJoinTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoinError(null);
    try {
      const team = await onJoinTeam({
        inviteCode: joinCode.trim(),
        memberName: currentUserName,
      });
      setJoinCode("");
      setSelectedTeamId(team.id);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Unable to join team");
    }
  };

  return (
    <div className="karli-fullpage-view">
      <div className="karli-fullpage-drag-strip" />
      <div className="karli-fullpage-scroll">
        <div className="karli-fullpage-inner karli-artifacts-page-inner">
          {/* Header with Team Space Controls */}
          <div className="karli-fullpage-header">
            <div>
              <h1 className="karli-fullpage-title">
                {categoryFilter === "all"
                  ? tab === "shared"
                    ? "Team & Shared"
                    : tab === "yours"
                      ? "Your Spaces"
                      : "Spaces & Artifacts"
                  : (ARTIFACT_TEMPLATE_CATALOG.find((t) => t.category === categoryFilter)
                      ?.label ?? "Artifacts")}
              </h1>
            </div>

            <div className="karli-artifacts-header-actions">
              <Dialog open={teamsDialogOpen} onOpenChange={setTeamsDialogOpen}>
                <DialogTrigger className="karli-glass-btn karli-glass-pill">
                  <UsersGlassIcon size={15} />
                  <span>Teams ({teams.length})</span>
                </DialogTrigger>
                <DialogBackdrop className="karli-dialog-backdrop" />
                <DialogContent className="karli-dialog-content karli-teams-dialog">
                  <div className="karli-dialog-header">
                    <div>
                      <DialogTitle className="karli-dialog-title">
                        Team Workspaces &amp; Real-Time Collaboration
                      </DialogTitle>
                      <DialogDescription className="karli-dialog-desc">
                        Create a team space, invite teammates, or join with an invite code to co-edit multiple artifacts together in real time.
                      </DialogDescription>
                    </div>
                    <DialogClose
                      aria-label="Close teams dialog"
                      className="karli-glass-icon-btn"
                    >
                      <CloseGlassIcon size={15} />
                    </DialogClose>
                  </div>

                  <div className="karli-teams-forms-grid">
                    <form
                      className="karli-team-form-card"
                      onSubmit={(e) => {
                        handleCreateTeamSubmit(e).catch(() => undefined);
                      }}
                    >
                      <div className="karli-team-form-title">Create a Team</div>
                      <Input
                        aria-label="Team name"
                        placeholder="e.g. Launch Squad, Product Design…"
                        value={newTeamName}
                        onChange={(e) => setNewTeamName(e.target.value)}
                      />
                      <Input
                        aria-label="Team description"
                        placeholder="Short description (optional)"
                        value={newTeamDesc}
                        onChange={(e) => setNewTeamDesc(e.target.value)}
                      />
                      <Button
                        type="submit"
                        className="karli-glass-primary-btn karli-glass-pill"
                        disabled={!newTeamName.trim()}
                      >
                        <PlusGlassIcon size={14} />
                        <span>Create Team</span>
                      </Button>
                    </form>

                    <form
                      className="karli-team-form-card"
                      onSubmit={(e) => {
                        handleJoinTeamSubmit(e).catch(() => undefined);
                      }}
                    >
                      <div className="karli-team-form-title">Join via Invite Code</div>
                      <Input
                        aria-label="Team invite code"
                        placeholder="KARLI-XXXXXX"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value)}
                      />
                      {joinError ? (
                        <div className="karli-team-error">{joinError}</div>
                      ) : (
                        <div className="karli-team-hint">
                          Enter a teammate&apos;s invite code to sync their shared artifacts.
                        </div>
                      )}
                      <Button
                        type="submit"
                        className="karli-glass-btn karli-glass-pill"
                        disabled={!joinCode.trim()}
                      >
                        <UserPlusGlassIcon size={14} />
                        <span>Join Team</span>
                      </Button>
                    </form>
                  </div>

                  <div className="karli-teams-list">
                    {teams.length === 0 ? (
                      <div className="karli-teams-empty">
                        No team workspaces yet. Create one above to start collaborating on multiple artifacts in real time.
                      </div>
                    ) : (
                      teams.map((team) => {
                        const inviteDraft = inviteDrafts[team.id] ?? {
                          name: "",
                          email: "",
                          role: "editor" as TeamRole,
                        };
                        const teamArtCount = artifacts.filter(
                          (a) => a.teamId === team.id,
                        ).length;

                        return (
                          <div key={team.id} className="karli-team-card">
                            <div className="karli-team-card-head">
                              <div>
                                <div className="karli-team-card-name">
                                  {team.name}
                                  <span className="karli-team-count-pill">
                                    {teamArtCount} artifacts
                                  </span>
                                </div>
                                {team.description ? (
                                  <div className="karli-team-card-desc">
                                    {team.description}
                                  </div>
                                ) : null}
                              </div>
                              <div className="karli-team-card-actions">
                                <button
                                  type="button"
                                  className="karli-code-copy-pill"
                                  onClick={() =>
                                    handleCopyText(
                                      `code:${team.id}`,
                                      team.inviteCode,
                                    ).catch(() => undefined)
                                  }
                                >
                                  {copiedId === `code:${team.id}` ? (
                                    <>
                                      <CheckGlassIcon size={12} />
                                      <span>Copied {team.inviteCode}</span>
                                    </>
                                  ) : (
                                    <>
                                      <CopyGlassIcon size={12} />
                                      <span>{team.inviteCode}</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${team.name}`}
                                  className="karli-attachment-remove"
                                  onClick={() => {
                                    onDeleteTeam(team.id).catch(() => undefined);
                                  }}
                                >
                                  <TrashGlassIcon size={14} />
                                </button>
                              </div>
                            </div>

                            <div className="karli-team-members-row">
                              {team.members.map((m) => (
                                <span key={m.id} className="karli-member-chip">
                                  <span
                                    className="karli-member-dot"
                                    style={{ background: m.color }}
                                  />
                                  <span>{m.name}</span>
                                  <span className="karli-member-role">{m.role}</span>
                                  {m.role !== "owner" ? (
                                    <button
                                      type="button"
                                      aria-label={`Remove ${m.name}`}
                                      className="karli-member-remove"
                                      onClick={() => {
                                        onRemoveTeamMember(team.id, m.id).catch(
                                          () => undefined,
                                        );
                                      }}
                                    >
                                      ×
                                    </button>
                                  ) : null}
                                </span>
                              ))}
                            </div>

                            <form
                              className="karli-team-invite-row"
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (!inviteDraft.name.trim()) return;
                                onAddTeamMember(team.id, {
                                  name: inviteDraft.name.trim(),
                                  email: inviteDraft.email.trim() || undefined,
                                  role: inviteDraft.role,
                                })
                                  .then(() => {
                                    setInviteDrafts((prev) => ({
                                      ...prev,
                                      [team.id]: {
                                        name: "",
                                        email: "",
                                        role: "editor",
                                      },
                                    }));
                                  })
                                  .catch(() => undefined);
                              }}
                            >
                              <input
                                type="text"
                                placeholder="Add teammate name…"
                                value={inviteDraft.name}
                                onChange={(e) =>
                                  setInviteDrafts((prev) => ({
                                    ...prev,
                                    [team.id]: {
                                      ...inviteDraft,
                                      name: e.target.value,
                                    },
                                  }))
                                }
                              />
                              <input
                                type="email"
                                placeholder="Email (optional)"
                                value={inviteDraft.email}
                                onChange={(e) =>
                                  setInviteDrafts((prev) => ({
                                    ...prev,
                                    [team.id]: {
                                      ...inviteDraft,
                                      email: e.target.value,
                                    },
                                  }))
                                }
                              />
                              <select
                                aria-label="Member role"
                                value={inviteDraft.role}
                                onChange={(e) =>
                                  setInviteDrafts((prev) => ({
                                    ...prev,
                                    [team.id]: {
                                      ...inviteDraft,
                                      role: e.target.value as TeamRole,
                                    },
                                  }))
                                }
                              >
                                <option value="editor">Editor</option>
                                <option value="viewer">Viewer</option>
                              </select>
                              <Button
                                type="submit"
                                className="karli-glass-btn karli-glass-pill"
                                disabled={!inviteDraft.name.trim()}
                              >
                                <UserPlusGlassIcon size={13} />
                                <span>Add</span>
                              </Button>
                            </form>
                          </div>
                        );
                      })
                    )}
                  </div>
                </DialogContent>
              </Dialog>

              <Button
                className="karli-glass-primary-btn karli-glass-pill"
                onClick={() => setCreatorOpen((prev) => !prev)}
              >
                <PlusGlassIcon size={14} />
                <span>New Artifact</span>
              </Button>
            </div>
          </div>

          {/* Team Space Switcher Strip */}
          {teams.length > 0 ? (
            <div className="karli-team-spaces-bar" role="group" aria-label="Workspace filter">
              <button
                type="button"
                className="karli-space-chip"
                data-active={selectedTeamId === "all" ? "true" : "false"}
                onClick={() => setSelectedTeamId("all")}
              >
                All Spaces
              </button>
              <button
                type="button"
                className="karli-space-chip"
                data-active={selectedTeamId === "personal" ? "true" : "false"}
                onClick={() => setSelectedTeamId("personal")}
              >
                Personal
              </button>
              {teams.map((team) => (
                <button
                  key={team.id}
                  type="button"
                  className="karli-space-chip"
                  data-active={selectedTeamId === team.id ? "true" : "false"}
                  onClick={() => setSelectedTeamId(team.id)}
                >
                  <UsersGlassIcon size={13} />
                  <span>{team.name}</span>
                  <span className="karli-space-chip-count">{team.members.length}</span>
                </button>
              ))}
            </div>
          ) : null}

          {/* Tabs + Search (hidden when driven by Library sidebar) */}
          {externalTab === undefined && externalQuery === undefined ? (
            <div className="karli-fullpage-subbar">
              <div className="karli-underline-tabs" role="tablist">
                {(
                  [
                    { id: "all", label: `All (${artifacts.length})` },
                    { id: "yours", label: `Yours (${yoursCount})` },
                    { id: "shared", label: `Team & Shared (${sharedCount})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    className="karli-underline-tab"
                    data-active={tab === t.id ? "true" : "false"}
                    onClick={() => setTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="karli-fullpage-tools">
                <div className="karli-inline-search">
                  <SearchGlassIcon size={14} />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search artifacts or teams…"
                    aria-label="Filter artifacts"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* Refined Muse "Make something new" Strip */}
          <section className="karli-templates-section">
            <div className="karli-templates-head-row">
              <div className="karli-templates-heading">Create something new</div>
              <button
                type="button"
                className="karli-multi-mode-toggle"
                data-active={multiSelectMode ? "true" : "false"}
                onClick={() => {
                  setMultiSelectMode((prev) => !prev);
                  setCreatorOpen(true);
                }}
              >
                {multiSelectMode
                  ? `Multi-create active (${selectedCategories.length} selected)`
                  : "Create multiple at once"}
              </button>
            </div>
            <div className="karli-templates-strip karli-templates-strip-8">
              {PRIMARY_TEMPLATE_STRIP.map((tpl) => {
                const isSelected =
                  creatorOpen && selectedCategories.includes(tpl.category);
                return (
                  <button
                    key={tpl.category}
                    type="button"
                    className="karli-template-tile"
                    data-selected={isSelected ? "true" : "false"}
                    onClick={() => handleSelectTemplateTile(tpl.category)}
                  >
                    <div className="karli-template-swatch karli-template-swatch-muse">
                      <span
                        className="karli-template-icon-badge"
                        style={{
                          background: `color-mix(in srgb, ${tpl.accent} 16%, transparent)`,
                          color: tpl.accent,
                        }}
                      >
                        {renderCategoryIcon(tpl.category, 19)}
                      </span>
                      {isSelected ? (
                        <span className="karli-template-check" aria-hidden="true">
                          <CheckGlassIcon size={11} />
                        </span>
                      ) : null}
                    </div>
                    <span className="karli-template-label">{tpl.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Expandable Creation Studio Bar */}
            {creatorOpen ? (
              <div className="karli-artifact-creator-card">
                <div className="karli-artifact-creator-head">
                  <div className="karli-artifact-creator-badges">
                    {selectedCategories.map((cat) => {
                      const def = ARTIFACT_TEMPLATE_CATALOG.find(
                        (t) => t.category === cat,
                      )!;
                      return (
                        <span
                          key={cat}
                          className="karli-cat-pill"
                          style={{ borderColor: def.accent, color: def.accent }}
                        >
                          {renderCategoryIcon(cat, 13)}
                          <span>{def.label}</span>
                        </span>
                      );
                    })}
                    <span className="karli-creator-tagline">
                      {selectedCategories.length > 1
                        ? `Batch-create ${selectedCategories.length} linked collaborative artifacts`
                        : primaryTemplate.tagline}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Close creator"
                    className="karli-attachment-remove"
                    onClick={() => setCreatorOpen(false)}
                  >
                    <CloseGlassIcon size={14} />
                  </button>
                </div>

                <div className="karli-creator-fields">
                  <input
                    type="text"
                    className="karli-creator-input"
                    placeholder={
                      selectedCategories.length > 1
                        ? "Suite prefix (optional, e.g. Q1 Launch)"
                        : `Title (optional, e.g. ${primaryTemplate.defaultTitle})`
                    }
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                  />
                  <select
                    aria-label="Target workspace"
                    className="karli-creator-select"
                    value={createTeamId}
                    onChange={(e) => setCreateTeamId(e.target.value)}
                  >
                    <option value="">Personal Workspace</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        Team: {t.name} ({t.members.length} members)
                      </option>
                    ))}
                  </select>
                </div>

                <textarea
                  className="karli-creator-textarea"
                  rows={2}
                  placeholder={primaryTemplate.promptPlaceholder}
                  value={createPrompt}
                  onChange={(e) => setCreatePrompt(e.target.value)}
                />

                <div className="karli-creator-footer">
                  <button
                    type="button"
                    className="karli-inspector-link-btn"
                    onClick={() => setTeamsDialogOpen(true)}
                  >
                    + New Team Space
                  </button>
                  <div className="karli-creator-actions">
                    <Button
                      className="karli-glass-btn karli-glass-pill"
                      disabled={creating}
                      onClick={() => {
                        handleInstantCreate().catch(() => undefined);
                      }}
                    >
                      <PlusGlassIcon size={14} />
                      <span>
                        {creating
                          ? "Creating…"
                          : selectedCategories.length > 1
                            ? `Create ${selectedCategories.length} Live Studios`
                            : "Create Interactive Template"}
                      </span>
                    </Button>
                    <Button
                      className="karli-glass-primary-btn karli-glass-pill"
                      onClick={handleBuildWithKarli}
                    >
                      <BrandGlassIcon size={14} />
                      <span>
                        {selectedCategories.length > 1
                          ? `Generate ${selectedCategories.length} with Karli`
                          : "Build with Karli"}
                      </span>
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* Category Filter Chips (only when not driven by Library sidebar) */}
          {externalCategory === undefined ? (
            <div className="karli-cat-filter-row" role="group" aria-label="Filter by type">
              <button
                type="button"
                className="karli-cat-filter-chip"
                data-active={categoryFilter === "all" ? "true" : "false"}
                onClick={() => setCategoryFilter("all")}
              >
                All types
              </button>
              {ARTIFACT_TEMPLATE_CATALOG.map((tpl) => (
                <button
                  key={tpl.category}
                  type="button"
                  className="karli-cat-filter-chip"
                  data-active={categoryFilter === tpl.category ? "true" : "false"}
                  onClick={() => setCategoryFilter(tpl.category)}
                >
                  {renderCategoryIcon(tpl.category, 13)}
                  <span>{tpl.label}</span>
                </button>
              ))}
            </div>
          ) : null}

          {/* Muse-Style Spaces & Artifacts Grid (Recent + All) */}
          {filtered.length === 0 ? (
            <div className="karli-gallery-empty">
              <ArtifactGlassIcon size={28} />
              <h3>
                {tab === "shared"
                  ? "No team or shared spaces yet"
                  : "No matching spaces yet"}
              </h3>
              <p>
                {tab === "shared"
                  ? "Create a Team above or share any artifact to start collaborating in real time."
                  : "Pick any format above (Docs, Slides, Sheets, Design, Data, Whiteboard, Video, or App) to launch a live studio or build with Karli."}
              </p>
            </div>
          ) : (
            (() => {
              const showSections =
                filtered.length > 3 && !query.trim() && categoryFilter === "all";
              const sections = showSections
                ? [
                    { label: "Recent", items: filtered.slice(0, 3) },
                    { label: "All spaces", items: filtered.slice(3) },
                  ]
                : [{ label: "Spaces", items: filtered }];

              return (
                <div className="karli-artifacts-sections">
                  {sections.map((section) => (
                    <section key={section.label} className="karli-artifacts-section">
                      {showSections ? (
                        <h2 className="karli-artifacts-section-heading">{section.label}</h2>
                      ) : null}
                      <div className="karli-artifacts-grid">
                        {section.items.map((art) => {
                          const cat = inferArtifactCategory(art);
                          const tpl =
                            ARTIFACT_TEMPLATE_CATALOG.find((t) => t.category === cat) ??
                            ARTIFACT_TEMPLATE_CATALOG[0]!;
                          const team = art.teamId ? teamById.get(art.teamId) : undefined;
                          const activeCollabs = collaboratorsByArtifact[art.id] ?? [];
                          const collabUrl = `${daemonUrl}/collab/${encodeURIComponent(art.shareCode || art.id)}`;

                          return (
                            <div key={art.id} className="karli-muse-space-card">
                              <button
                                type="button"
                                className="karli-muse-space-preview"
                                onClick={() => onOpenArtifact(art, "split")}
                              >
                                <ArtifactMiniPreview
                                  artifact={art}
                                  category={cat}
                                  accent={tpl.accent}
                                />
                                {activeCollabs.length > 0 ? (
                                  <span
                                    className="karli-live-presence-dots karli-muse-space-presence"
                                    title="Live collaborators"
                                  >
                                    {activeCollabs.slice(0, 3).map((c) => (
                                      <span
                                        key={c.id}
                                        className="karli-presence-dot"
                                        style={{ background: c.color }}
                                      />
                                    ))}
                                    <span>{activeCollabs.length} live</span>
                                  </span>
                                ) : null}
                              </button>

                              <div className="karli-muse-space-footer">
                                <button
                                  type="button"
                                  className="karli-muse-space-identity"
                                  onClick={() => onOpenArtifact(art, "split")}
                                >
                                  <span
                                    className="karli-muse-space-icon"
                                    style={{
                                      background: `color-mix(in srgb, ${tpl.accent} 16%, transparent)`,
                                      color: tpl.accent,
                                    }}
                                  >
                                    {renderCategoryIcon(cat, 17)}
                                  </span>
                                  <span className="karli-muse-space-copy">
                                    <span className="karli-muse-space-title">{art.title}</span>
                                    <span className="karli-muse-space-sub">
                                      <span>{tpl.label}</span>
                                      <span>·</span>
                                      <span>{formatArtifactDate(art.updatedAt)}</span>
                                      {team ? (
                                        <>
                                          <span>·</span>
                                          <span className="karli-grid-team-tag">
                                            <UsersGlassIcon size={10} />
                                            <span>{team.name}</span>
                                          </span>
                                        </>
                                      ) : art.accessLevel &&
                                        art.accessLevel !== "only-you" ? (
                                        <>
                                          <span>·</span>
                                          <span>Shared</span>
                                        </>
                                      ) : null}
                                    </span>
                                  </span>
                                </button>

                                <div className="karli-muse-space-actions">
                                  <button
                                    type="button"
                                    title="Open split beside Chat"
                                    aria-label={`Open ${art.title} in split view`}
                                    className="karli-card-icon-btn"
                                    onClick={() => onOpenArtifact(art, "split")}
                                  >
                                    <SplitViewGlassIcon size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Open fullscreen studio"
                                    aria-label={`Open ${art.title} fullscreen`}
                                    className="karli-card-icon-btn"
                                    onClick={() => onOpenArtifact(art, "full")}
                                  >
                                    <ExpandGlassIcon size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Copy live multiplayer link"
                                    aria-label={`Copy collaboration link for ${art.title}`}
                                    className="karli-card-icon-btn"
                                    onClick={() =>
                                      handleCopyText(`link:${art.id}`, collabUrl).catch(
                                        () => undefined,
                                      )
                                    }
                                  >
                                    {copiedId === `link:${art.id}` ? (
                                      <CheckGlassIcon size={14} />
                                    ) : (
                                      <LinkGlassIcon size={14} />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    title="Duplicate artifact"
                                    aria-label={`Duplicate ${art.title}`}
                                    className="karli-card-icon-btn"
                                    onClick={() => {
                                      onDuplicateArtifact(art.id).catch(() => undefined);
                                    }}
                                  >
                                    <CopyGlassIcon size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    title="Delete artifact"
                                    aria-label={`Delete ${art.title}`}
                                    className="karli-card-icon-btn karli-card-icon-btn-danger"
                                    onClick={() => {
                                      onDeleteArtifact(art.id).catch(() => undefined);
                                    }}
                                  >
                                    <TrashGlassIcon size={14} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}

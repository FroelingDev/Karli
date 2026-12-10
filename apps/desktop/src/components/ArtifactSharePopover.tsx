import * as React from "react";
import type {
  Artifact,
  ArtifactAccessEntry,
  ArtifactAccessLevel,
  Team,
  TeamRole,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import {
  CheckGlassIcon,
  CloseGlassIcon,
  CopyGlassIcon,
  DownloadGlassIcon,
  GlobeGlassIcon,
  LinkGlassIcon,
  LockGlassIcon,
  PlusGlassIcon,
  SettingsGlassIcon,
  UsersGlassIcon,
} from "./GlassIcons.js";

const AVATAR_COLORS = ["#f59e0b", "#0e9f84", "#2563eb", "#7c3aed", "#e11d48", "#0891b2"];

function pickInitial(name: string): string {
  const clean = name.trim();
  return clean ? clean.charAt(0).toUpperCase() : "U";
}

export interface ArtifactSharePopoverProps {
  artifact: Artifact;
  teams: Team[];
  daemonUrl: string;
  currentUserName: string;
  currentUserEmail?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onUpdateMeta?: (
    artifactId: string,
    patch: {
      title?: string;
      teamId?: string | null;
      sharedWithTeam?: boolean;
      ensureShareCode?: boolean;
      accessLevel?: ArtifactAccessLevel;
      peopleWithAccess?: ArtifactAccessEntry[];
    },
  ) => Promise<Artifact | null>;
  onCreateTeam?: (input: { name: string; ownerName?: string }) => Promise<Team | null>;
  onDownloadFile: (format?: "default" | "md" | "html" | "doc" | "pdf") => void;
}

/**
 * Claude Desktop-exact Share & Export popover for any artifact:
 * - Locked to "Only you" by default (with Lock icon on the Share trigger button)
 * - Segmented Share | Export tabs
 * - Add names/emails separated by commas -> People with access list (Owner / Editor / Viewer / Remove)
 * - General access selector (Only you / Team workspace / Anyone with the link)
 * - 1-click "Share with team" / "Copy live link" + Live Multiplayer Browser Room launcher
 */
export function ArtifactSharePopover({
  artifact,
  teams,
  daemonUrl,
  currentUserName,
  currentUserEmail = "you@example.com",
  onUpdateMeta,
  onCreateTeam,
  onDownloadFile,
  open,
  onOpenChange,
}: ArtifactSharePopoverProps): React.ReactElement {
  const [tab, setTab] = React.useState<"share" | "export">("share");
  const [inviteInput, setInviteInput] = React.useState("");
  const [copiedMode, setCopiedMode] = React.useState<"link" | "code" | null>(null);
  const [quickTeamName, setQuickTeamName] = React.useState("");
  const [showNewTeam, setShowNewTeam] = React.useState(false);

  const accessLevel: ArtifactAccessLevel = artifact.accessLevel ?? "only-you";
  const activeTeam = teams.find((t) => t.id === artifact.teamId) ?? null;

  const people: ArtifactAccessEntry[] = React.useMemo(() => {
    if (artifact.peopleWithAccess && artifact.peopleWithAccess.length > 0) {
      return artifact.peopleWithAccess;
    }
    return [
      {
        id: "owner-you",
        name: currentUserName,
        email: currentUserEmail,
        role: "owner",
        color: "#f59e0b",
      },
    ];
  }, [artifact.peopleWithAccess, currentUserName, currentUserEmail]);

  const liveCollabUrl = `${daemonUrl}/collab/${encodeURIComponent(
    artifact.shareCode || artifact.id,
  )}`;

  const copyValue = async (mode: "link" | "code", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleAddInvitees = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = inviteInput.trim();
    if (!raw || !onUpdateMeta) return;

    const entries = raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (entries.length === 0) return;

    const nextPeople = [...people];
    for (const entry of entries) {
      const isEmail = entry.includes("@");
      const name = isEmail ? entry.split("@")[0]!.replace(/[._-]+/g, " ") : entry;
      const email = isEmail ? entry : undefined;
      if (
        nextPeople.some(
          (p) =>
            p.name.toLowerCase() === name.toLowerCase() ||
            (email && p.email?.toLowerCase() === email.toLowerCase()),
        )
      ) {
        continue;
      }
      nextPeople.push({
        id: crypto.randomUUID(),
        name: name.charAt(0).toUpperCase() + name.slice(1),
        email,
        role: "editor",
        color: AVATAR_COLORS[nextPeople.length % AVATAR_COLORS.length]!,
      });
    }

    setInviteInput("");
    await onUpdateMeta(artifact.id, {
      peopleWithAccess: nextPeople,
      sharedWithTeam: true,
      ensureShareCode: true,
    });
  };

  const handleChangePersonRole = async (personId: string, nextValue: string) => {
    if (!onUpdateMeta) return;
    if (nextValue === "__remove__") {
      const nextPeople = people.filter((p) => p.id !== personId);
      await onUpdateMeta(artifact.id, { peopleWithAccess: nextPeople });
      return;
    }
    const role = nextValue as TeamRole;
    const nextPeople = people.map((p) => (p.id === personId ? { ...p, role } : p));
    await onUpdateMeta(artifact.id, { peopleWithAccess: nextPeople });
  };

  const handleChangeGeneralAccess = async (nextAccess: ArtifactAccessLevel) => {
    if (!onUpdateMeta) return;
    if (nextAccess === "only-you") {
      await onUpdateMeta(artifact.id, {
        accessLevel: "only-you",
        teamId: null,
        sharedWithTeam: false,
      });
      return;
    }
    if (nextAccess === "team") {
      const targetTeamId = artifact.teamId ?? teams[0]?.id ?? null;
      await onUpdateMeta(artifact.id, {
        accessLevel: "team",
        teamId: targetTeamId,
        sharedWithTeam: true,
        ensureShareCode: true,
      });
      if (!targetTeamId) setShowNewTeam(true);
      return;
    }
    await onUpdateMeta(artifact.id, {
      accessLevel: "anyone-with-link",
      sharedWithTeam: true,
      ensureShareCode: true,
    });
  };

  const handleQuickShareCta = async () => {
    if (accessLevel === "only-you") {
      if (teams[0]) {
        await handleChangeGeneralAccess("team");
      } else {
        await handleChangeGeneralAccess("anyone-with-link");
      }
      await copyValue("link", liveCollabUrl);
      return;
    }
    await copyValue("link", liveCollabUrl);
  };

  const primaryTeamLabel = activeTeam?.name ?? teams[0]?.name ?? "team";

  const footerCaption =
    accessLevel === "only-you"
      ? "Only you can open this link"
      : accessLevel === "team"
        ? `Everyone in ${primaryTeamLabel} can edit live`
        : "Anyone with this link can collaborate live";

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      setTab("share");
      onOpenChange?.(nextOpen);
    }}>
      <DialogTrigger
        className="karli-glass-btn karli-glass-pill karli-share-pill karli-claude-share-trigger"
        title={
          accessLevel === "only-you"
            ? "Share · Only you"
            : accessLevel === "team"
              ? `Shared with ${primaryTeamLabel}`
              : "Shared via live link"
        }
      >
        {accessLevel === "only-you" ? (
          <LockGlassIcon size={13} />
        ) : accessLevel === "team" ? (
          <UsersGlassIcon size={13} />
        ) : (
          <GlobeGlassIcon size={13} />
        )}
        <span>Share</span>
      </DialogTrigger>

      <DialogBackdrop className="karli-dialog-backdrop" />
      <DialogContent className="karli-dialog-content karli-claude-share-card">
        {/* Top Row: Artifact Title + Gear + Close */}
        <div className="karli-claude-share-head">
          <DialogTitle className="karli-claude-share-title">
            {artifact.title}
          </DialogTitle>
          <div className="karli-claude-share-head-btns">
            <button
              type="button"
              aria-label="Team settings"
              className="karli-card-icon-btn"
              onClick={() => setShowNewTeam((prev) => !prev)}
            >
              <SettingsGlassIcon size={15} />
            </button>
            <DialogClose aria-label="Close share" className="karli-card-icon-btn">
              <CloseGlassIcon size={15} />
            </DialogClose>
          </div>
        </div>

        {/* Segmented Control: Share | Export */}
        <div className="karli-claude-share-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "share"}
            className="karli-claude-share-tab"
            data-active={tab === "share" ? "true" : "false"}
            onClick={() => setTab("share")}
          >
            Share
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "export"}
            className="karli-claude-share-tab"
            data-active={tab === "export" ? "true" : "false"}
            onClick={() => setTab("export")}
          >
            Export
          </button>
        </div>

        {tab === "share" ? (
          <div className="karli-claude-share-body">
            {/* Add names or emails input */}
            <form
              className="karli-claude-invite-form"
              onSubmit={(e) => {
                handleAddInvitees(e).catch(() => undefined);
              }}
            >
              <input
                type="text"
                className="karli-claude-invite-input"
                placeholder="Add names, or emails separated by commas"
                aria-label="Add names or emails separated by commas"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
              />
              {inviteInput.trim() ? (
                <Button type="submit" className="karli-glass-primary-btn karli-glass-pill">
                  Invite
                </Button>
              ) : null}
            </form>

            {/* People with access */}
            <div className="karli-claude-share-section">
              <div className="karli-claude-share-section-label">People with access</div>
              <div className="karli-claude-people-list">
                {people.map((person, idx) => {
                  const isOwner = person.role === "owner" || idx === 0;
                  return (
                    <div key={person.id} className="karli-claude-person-row">
                      <span
                        className="karli-claude-person-avatar"
                        style={{ background: person.color || "#f59e0b" }}
                      >
                        {pickInitial(person.name)}
                      </span>
                      <div className="karli-claude-person-info">
                        <div className="karli-claude-person-name">
                          {person.name}{" "}
                          {isOwner ? <span className="karli-muted-inline">(you)</span> : null}
                        </div>
                        {person.email ? (
                          <div className="karli-claude-person-email">{person.email}</div>
                        ) : null}
                      </div>
                      {isOwner ? (
                        <span className="karli-claude-role-static">Owner</span>
                      ) : (
                        <select
                          aria-label={`Access role for ${person.name}`}
                          className="karli-claude-role-select"
                          value={person.role}
                          onChange={(e) => {
                            handleChangePersonRole(person.id, e.target.value).catch(
                              () => undefined,
                            );
                          }}
                        >
                          <option value="editor">Editor</option>
                          <option value="viewer">Viewer</option>
                          <option value="__remove__">Remove</option>
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* General access */}
            <div className="karli-claude-share-section">
              <div className="karli-claude-share-section-label">General access</div>
              <div className="karli-claude-general-row">
                <span className="karli-claude-access-icon">
                  {accessLevel === "only-you" ? (
                    <LockGlassIcon size={15} />
                  ) : accessLevel === "team" ? (
                    <UsersGlassIcon size={15} />
                  ) : (
                    <GlobeGlassIcon size={15} />
                  )}
                </span>
                <select
                  aria-label="General access"
                  className="karli-claude-access-select"
                  value={accessLevel}
                  onChange={(e) => {
                    handleChangeGeneralAccess(
                      e.target.value as ArtifactAccessLevel,
                    ).catch(() => undefined);
                  }}
                >
                  <option value="only-you">Only you</option>
                  <option value="team">
                    {teams.length > 0 ? `Team workspace (${primaryTeamLabel})` : "Team workspace"}
                  </option>
                  <option value="anyone-with-link">Anyone with the link</option>
                </select>
              </div>

              {accessLevel === "team" && teams.length > 0 && onUpdateMeta ? (
                <select
                  aria-label="Choose team"
                  className="karli-creator-select"
                  value={artifact.teamId ?? teams[0]!.id}
                  onChange={(e) => {
                    onUpdateMeta(artifact.id, {
                      teamId: e.target.value,
                      accessLevel: "team",
                      sharedWithTeam: true,
                      ensureShareCode: true,
                    }).catch(() => undefined);
                  }}
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.members.length} members)
                    </option>
                  ))}
                </select>
              ) : null}

              {showNewTeam && onCreateTeam && onUpdateMeta ? (
                <form
                  className="karli-quick-team-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!quickTeamName.trim()) return;
                    onCreateTeam({
                      name: quickTeamName.trim(),
                      ownerName: currentUserName,
                    })
                      .then((created) => {
                        if (created) {
                          setQuickTeamName("");
                          setShowNewTeam(false);
                          return onUpdateMeta(artifact.id, {
                            teamId: created.id,
                            accessLevel: "team",
                            sharedWithTeam: true,
                            ensureShareCode: true,
                          });
                        }
                        return null;
                      })
                      .catch(() => undefined);
                  }}
                >
                  <input
                    type="text"
                    placeholder="Create a team (e.g. fluos.io)…"
                    value={quickTeamName}
                    onChange={(e) => setQuickTeamName(e.target.value)}
                  />
                  <Button
                    type="submit"
                    className="karli-glass-btn karli-glass-pill"
                    disabled={!quickTeamName.trim()}
                  >
                    <PlusGlassIcon size={13} />
                    <span>Create</span>
                  </Button>
                </form>
              ) : null}
            </div>

            {/* Footer */}
            <div className="karli-claude-share-footer">
              <span className="karli-claude-share-foot-copy">{footerCaption}</span>
              <div className="karli-claude-share-foot-actions">
                {accessLevel !== "only-you" ? (
                  <Button
                    className="karli-glass-btn karli-glass-pill"
                    onClick={() => {
                      window.open(liveCollabUrl, "_blank", "noopener,noreferrer");
                    }}
                  >
                    <GlobeGlassIcon size={13} />
                    <span>Live Room</span>
                  </Button>
                ) : null}
                <Button
                  className="karli-claude-share-cta"
                  onClick={() => {
                    handleQuickShareCta().catch(() => undefined);
                  }}
                >
                  {copiedMode === "link" ? (
                    <>
                      <CheckGlassIcon size={13} />
                      <span>Link copied</span>
                    </>
                  ) : accessLevel === "only-you" ? (
                    <span>Share with {primaryTeamLabel}</span>
                  ) : (
                    <>
                      <LinkGlassIcon size={13} />
                      <span>Copy live link</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="karli-claude-export-body">
            <div className="karli-share-link-box">
              <code>{liveCollabUrl}</code>
            </div>
            <div className="karli-claude-export-grid">
              <Button
                className="karli-glass-btn karli-glass-pill"
                onClick={() => copyValue("code", artifact.sourceCode).catch(() => undefined)}
              >
                {copiedMode === "code" ? (
                  <>
                    <CheckGlassIcon size={14} />
                    <span>Copied content</span>
                  </>
                ) : (
                  <>
                    <CopyGlassIcon size={14} />
                    <span>Copy content</span>
                  </>
                )}
              </Button>

              {artifact.category === "docs" || artifact.kind === "markdown" ? (
                <>
                  <Button
                    className="karli-glass-btn karli-glass-pill"
                    onClick={() => onDownloadFile("md")}
                  >
                    <DownloadGlassIcon size={14} />
                    <span>Export Markdown (.md)</span>
                  </Button>
                  <Button
                    className="karli-glass-btn karli-glass-pill"
                    onClick={() => onDownloadFile("doc")}
                  >
                    <DownloadGlassIcon size={14} />
                    <span>Export Word (.doc)</span>
                  </Button>
                  <Button
                    className="karli-glass-btn karli-glass-pill"
                    onClick={() => onDownloadFile("pdf")}
                  >
                    <DownloadGlassIcon size={14} />
                    <span>Export PDF / Print</span>
                  </Button>
                </>
              ) : (
                <Button
                  className="karli-glass-btn karli-glass-pill"
                  onClick={() => onDownloadFile("default")}
                >
                  <DownloadGlassIcon size={14} />
                  <span>Download file</span>
                </Button>
              )}

              <Button
                className="karli-glass-primary-btn karli-glass-pill"
                onClick={() => {
                  window.open(liveCollabUrl, "_blank", "noopener,noreferrer");
                }}
              >
                <GlobeGlassIcon size={14} />
                <span>Open Live Collab Window</span>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

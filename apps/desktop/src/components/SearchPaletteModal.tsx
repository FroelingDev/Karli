import * as React from "react";
import type { Artifact, Schedule, Thread } from "@karli/protocol";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import {
  ArtifactGlassIcon,
  BrandGlassIcon,
  PlusGlassIcon,
  ScheduleGlassIcon,
  SearchGlassIcon,
  SettingsGlassIcon,
  ThreadGlassIcon,
} from "./GlassIcons.js";
import { KarliAvatar } from "./KarliAvatar.js";
import { DEFAULT_KARLI_AVATAR } from "./defaultAvatar.js";

export interface SearchPaletteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mainThread?: Thread;
  sessionThreads: Thread[];
  artifacts: Artifact[];
  schedules: Schedule[];
  getThreadTint: (id: string) => string;
  onSelectThread: (threadId: string) => void;
  onSelectArtifact: (artifact: Artifact) => void;
  onNavigatePage: (page: "chat" | "artifacts" | "schedules" | "settings") => void;
  onCreateNewChat: () => void;
}

interface PaletteEntry {
  id: string;
  section: "Chats" | "Artifacts" | "Scheduled Tasks" | "Navigate";
  title: string;
  subtitle?: string;
  shortcut?: string;
  tint?: string;
  dot?: boolean;
  icon: React.ReactNode;
  onSelect: () => void;
}

/**
 * Centered Grokbot-style Command Palette Search Modal (⌘K or top-left Search icon).
 */
export function SearchPaletteModal({
  open,
  onOpenChange,
  mainThread,
  sessionThreads,
  artifacts,
  schedules,
  getThreadTint,
  onSelectThread,
  onSelectArtifact,
  onNavigatePage,
  onCreateNewChat,
}: SearchPaletteModalProps): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const entries = React.useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [];
    const q = query.trim().toLowerCase();

    const chatRows: Thread[] = [
      ...(mainThread ? [mainThread] : []),
      ...sessionThreads,
    ];

    chatRows.forEach((thread, idx) => {
      const isMain = mainThread && thread.id === mainThread.id;
      const title = isMain ? "Karli (Main Chat)" : thread.title;
      if (!q || title.toLowerCase().includes(q) || thread.activeDriver.toLowerCase().includes(q)) {
        list.push({
          id: `thread:${thread.id}`,
          section: "Chats",
          title,
          subtitle: isMain ? "Main conversation" : thread.activeDriver,
          shortcut: idx < 9 ? `⌘${idx + 1}` : undefined,
          tint: isMain ? "rgba(45, 200, 175, 0.24)" : getThreadTint(thread.id),
          dot: true,
          icon: isMain ? (
            <KarliAvatar
              avatar={DEFAULT_KARLI_AVATAR}
              state="idle"
              daemonUrl=""
              size={22}
              className="karli-avatar-frame-circle"
              fallback={<BrandGlassIcon size={16} />}
            />
          ) : (
            <ThreadGlassIcon size={15} />
          ),
          onSelect: () => {
            onSelectThread(thread.id);
            onOpenChange(false);
          },
        });
      }
    });

    for (const art of artifacts) {
      if (!q || art.title.toLowerCase().includes(q) || art.kind.toLowerCase().includes(q)) {
        list.push({
          id: `artifact:${art.id}`,
          section: "Artifacts",
          title: art.title,
          subtitle: `${art.kind} · v${art.version}`,
          tint: "rgba(168, 120, 255, 0.22)",
          icon: <ArtifactGlassIcon size={15} />,
          onSelect: () => {
            onSelectArtifact(art);
            onOpenChange(false);
          },
        });
      }
    }

    for (const sched of schedules) {
      if (!q || sched.name.toLowerCase().includes(q) || sched.goal.toLowerCase().includes(q)) {
        list.push({
          id: `schedule:${sched.id}`,
          section: "Scheduled Tasks",
          title: sched.name,
          subtitle: sched.cronExpression ?? "One-shot",
          tint: "rgba(255, 165, 67, 0.22)",
          icon: <ScheduleGlassIcon size={15} />,
          onSelect: () => {
            onNavigatePage("schedules");
            onOpenChange(false);
          },
        });
      }
    }

    const navActions: Array<{
      id: string;
      title: string;
      subtitle: string;
      icon: React.ReactNode;
      action: () => void;
    }> = [
      {
        id: "nav:new-chat",
        title: "New Chat",
        subtitle: "Start a fresh conversation with Karli",
        icon: <PlusGlassIcon size={15} />,
        action: () => onCreateNewChat(),
      },
      {
        id: "nav:artifacts",
        title: "All Artifacts",
        subtitle: "Browse and create interactive artifacts",
        icon: <ArtifactGlassIcon size={15} />,
        action: () => onNavigatePage("artifacts"),
      },
      {
        id: "nav:schedules",
        title: "Scheduled Tasks",
        subtitle: "Manage recurring routines and reminders",
        icon: <ScheduleGlassIcon size={15} />,
        action: () => onNavigatePage("schedules"),
      },
      {
        id: "nav:settings",
        title: "Settings & AI Models",
        subtitle: "Configure Default, Secondary, and Tertiary models",
        icon: <SettingsGlassIcon size={15} />,
        action: () => onNavigatePage("settings"),
      },
    ];

    for (const nav of navActions) {
      if (!q || nav.title.toLowerCase().includes(q) || nav.subtitle.toLowerCase().includes(q)) {
        list.push({
          id: nav.id,
          section: "Navigate",
          title: nav.title,
          subtitle: nav.subtitle,
          icon: nav.icon,
          onSelect: () => {
            nav.action();
            onOpenChange(false);
          },
        });
      }
    }

    return list;
  }, [
    query,
    mainThread,
    sessionThreads,
    artifacts,
    schedules,
    getThreadTint,
    onSelectThread,
    onSelectArtifact,
    onNavigatePage,
    onCreateNewChat,
    onOpenChange,
  ]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (entries.length > 0 ? (prev + 1) % entries.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        entries.length > 0 ? (prev - 1 + entries.length) % entries.length : 0,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      entries[activeIndex]?.onSelect();
    }
  };

  const grouped = React.useMemo(() => {
    const map = new Map<PaletteEntry["section"], Array<{ entry: PaletteEntry; flatIdx: number }>>();
    entries.forEach((entry, flatIdx) => {
      const bucket = map.get(entry.section) ?? [];
      bucket.push({ entry, flatIdx });
      map.set(entry.section, bucket);
    });
    return Array.from(map.entries());
  }, [entries]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="karli-palette-backdrop" />
      <DialogContent className="karli-palette-dialog">
        <DialogTitle className="karli-sr-only">Search Karli</DialogTitle>

        <div className="karli-palette-search-bar">
          <SearchGlassIcon size={18} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search chats, artifacts, schedules, settings…"
            className="karli-palette-input"
          />
        </div>

        <div className="karli-palette-results">
          {grouped.length === 0 ? (
            <div className="karli-palette-empty">
              No matches for &ldquo;{query}&rdquo;
            </div>
          ) : (
            grouped.map(([section, rows]) => (
              <div key={section} className="karli-palette-section">
                <div className="karli-palette-section-title">{section}</div>
                {rows.map(({ entry, flatIdx }) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="karli-palette-row"
                    data-highlighted={flatIdx === activeIndex ? "true" : "false"}
                    onMouseEnter={() => setActiveIndex(flatIdx)}
                    onClick={entry.onSelect}
                  >
                    <span
                      className="karli-palette-row-avatar"
                      style={entry.tint ? { background: entry.tint } : undefined}
                    >
                      {entry.icon}
                    </span>
                    <span className="karli-palette-row-copy">
                      <span className="karli-palette-row-title">{entry.title}</span>
                      {entry.subtitle ? (
                        <span className="karli-palette-row-sub">{entry.subtitle}</span>
                      ) : null}
                    </span>
                    <span className="karli-palette-row-right">
                      {entry.dot ? <span className="karli-palette-blue-dot" /> : null}
                      {entry.shortcut ? (
                        <kbd className="karli-palette-kbd">{entry.shortcut}</kbd>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

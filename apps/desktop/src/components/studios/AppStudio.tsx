import * as React from "react";
import {
  AppWindow,
  ArrowClockwise,
  ClockCounterClockwise,
  Desktop,
  DeviceMobile,
  DeviceTablet,
  DownloadSimple,
  Sparkle,
  TerminalWindow,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import {
  KarliArtifactFrame,
  type ArtifactRuntimeError,
  type ArtifactRuntimeLog,
  type KarliArtifactFrameHandle,
} from "@karli/artifacts";
import type { Artifact, ArtifactCollaborator } from "@karli/protocol";
import { PillButton, PillMenuItem, PillMenuLabel, StudioTitlePill } from "./StudioTitlePill.js";

export interface AppStudioProps {
  artifact: Artifact;
  collaborators: ArtifactCollaborator[];
  frameRef: React.RefObject<KarliArtifactFrameHandle | null>;
  readOnly?: boolean;
  fetchVersions?: (artifactId: string) => Promise<Artifact[]>;
  onRestoreVersion?: (artifactId: string, version: number) => Promise<Artifact | null>;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
  onTextSelect: (selectedText: string) => void;
  onCursorMove: (cursor: { x: number; y: number; section?: string }) => void;
}

type ViewportPreset = "full" | "tablet" | "mobile";

interface ConsoleEntry {
  id: string;
  at: string;
  level: "log" | "info" | "warn" | "error";
  text: string;
}

function timeStamp(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function downloadHtml(title: string, html: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "app"}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Native App Studio: hosts interactive HTML/JS apps inside a sealed sandboxed iframe
 * with viewport presets, live runtime error & console capture, one-click "Ask Karli to fix",
 * and quick version history restore.
 */
export function AppStudio({
  artifact,
  collaborators,
  frameRef,
  readOnly = false,
  fetchVersions,
  onRestoreVersion,
  onStateChange,
  onSendToKarli,
  onTextSelect,
  onCursorMove,
}: AppStudioProps): React.ReactElement {
  const [viewport, setViewport] = React.useState<ViewportPreset>("full");
  const [reloadKey, setReloadKey] = React.useState(0);
  const [consoleOpen, setConsoleOpen] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [versions, setVersions] = React.useState<Artifact[]>([]);
  const [errors, setErrors] = React.useState<ArtifactRuntimeError[]>([]);
  const [logs, setLogs] = React.useState<ConsoleEntry[]>([]);

  const errorsRef = React.useRef<ArtifactRuntimeError[]>([]);
  const logsRef = React.useRef<Array<{ level: ArtifactRuntimeLog["level"]; text: string }>>([]);
  const syncTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReportJsonRef = React.useRef("");

  // Clear runtime logs/errors on version change or manual reload
  React.useEffect(() => {
    setErrors([]);
    setLogs([]);
    errorsRef.current = [];
    logsRef.current = [];
  }, [artifact.id, artifact.version, reloadKey]);

  React.useEffect(
    () => () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    },
    [],
  );

  const scheduleRuntimeSync = React.useCallback(() => {
    if (readOnly) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      const report = {
        version: artifact.version,
        at: Date.now(),
        errors: errorsRef.current.slice(-10),
        logs: logsRef.current.slice(-30),
      };
      const sig = JSON.stringify({ ...report, at: 0 });
      if (sig === lastReportJsonRef.current) return;
      lastReportJsonRef.current = sig;
      onStateChange(artifact.id, {
        ...(artifact.uiState ?? {}),
        appRuntime: report,
      });
    }, 450);
  }, [artifact.id, artifact.uiState, artifact.version, onStateChange, readOnly]);

  const handleRuntimeError = React.useCallback(
    (_id: string, err: ArtifactRuntimeError) => {
      errorsRef.current = [...errorsRef.current.slice(-19), err];
      setErrors(errorsRef.current);
      const loc = err.line ? ` (line ${err.line}${err.col ? `:${err.col}` : ""})` : "";
      const entry: ConsoleEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: timeStamp(),
        level: "error",
        text: `${err.message}${loc}`,
      };
      logsRef.current = [...logsRef.current.slice(-49), { level: "error", text: entry.text }];
      setLogs((prev) => [...prev.slice(-79), entry]);
      scheduleRuntimeSync();
    },
    [scheduleRuntimeSync],
  );

  const handleRuntimeLog = React.useCallback(
    (_id: string, entry: ArtifactRuntimeLog) => {
      logsRef.current = [...logsRef.current.slice(-49), entry];
      setLogs((prev) => [
        ...prev.slice(-79),
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          at: timeStamp(),
          level: entry.level,
          text: entry.text,
        },
      ]);
      scheduleRuntimeSync();
    },
    [scheduleRuntimeSync],
  );

  const loadVersions = React.useCallback(async () => {
    if (!fetchVersions) return;
    try {
      const list = await fetchVersions(artifact.id);
      setVersions([...list].sort((a, b) => b.version - a.version));
    } catch {
      /* ignore */
    }
  }, [artifact.id, fetchVersions]);

  const askKarliToFix = () => {
    const summary = errors
      .slice(-4)
      .map((e, i) => {
        const loc = e.line ? ` (line ${e.line}${e.col ? `:${e.col}` : ""})` : "";
        return `${i + 1}. ${e.message}${loc}${e.stack ? `\n   ${e.stack.split("\n").slice(0, 3).join("\n   ")}` : ""}`;
      })
      .join("\n");
    onSendToKarli(
      `The app "${artifact.title}" (v${artifact.version}) hit runtime error${errors.length === 1 ? "" : "s"}. Inspect it with karli_app_read and fix with karli_app_update (str_replace):\n${summary}`,
    );
  };

  const cycleViewport = () => {
    setViewport((v) => (v === "full" ? "tablet" : v === "tablet" ? "mobile" : "full"));
  };

  const ViewportIcon = viewport === "mobile" ? DeviceMobile : viewport === "tablet" ? DeviceTablet : Desktop;

  return (
    <div className="karli-native-studio ka-studio">
      <StudioTitlePill
        icon={<AppWindow size={16} weight="duotone" color="#257de0" />}
        title={artifact.title || "App"}
        meta={`v${artifact.version}`}
        menu={(close) => (
          <>
            <PillMenuLabel>Viewport</PillMenuLabel>
            <PillMenuItem checked={viewport === "full"} icon={<Desktop size={14} />} onSelect={() => { setViewport("full"); close(); }}>
              Full width
            </PillMenuItem>
            <PillMenuItem checked={viewport === "tablet"} icon={<DeviceTablet size={14} />} onSelect={() => { setViewport("tablet"); close(); }}>
              Tablet (834px)
            </PillMenuItem>
            <PillMenuItem checked={viewport === "mobile"} icon={<DeviceMobile size={14} />} onSelect={() => { setViewport("mobile"); close(); }}>
              Mobile (390px)
            </PillMenuItem>
            <PillMenuLabel>Actions</PillMenuLabel>
            <PillMenuItem icon={<ArrowClockwise size={14} />} onSelect={() => { setReloadKey((k) => k + 1); close(); }}>
              Reload app
            </PillMenuItem>
            {fetchVersions ? (
              <PillMenuItem
                icon={<ClockCounterClockwise size={14} />}
                onSelect={() => {
                  setHistoryOpen((o) => !o);
                  void loadVersions();
                  close();
                }}
              >
                Version history
              </PillMenuItem>
            ) : null}
            <PillMenuItem
              icon={<DownloadSimple size={14} />}
              onSelect={() => {
                downloadHtml(artifact.title, artifact.sourceCode);
                close();
              }}
            >
              Download HTML
            </PillMenuItem>
            <PillMenuItem
              icon={<Sparkle size={14} />}
              onSelect={() => {
                onSendToKarli(`Read "${artifact.title}" with karli_app_read and suggest or apply improvements.`);
                close();
              }}
            >
              Ask Karli to polish
            </PillMenuItem>
          </>
        )}
        trailing={
          <div className="ka-pill-actions">
            <PillButton label="Reload app" onClick={() => setReloadKey((k) => k + 1)}>
              <ArrowClockwise size={15} />
            </PillButton>
            <PillButton label={`Viewport: ${viewport}`} onClick={cycleViewport}>
              <ViewportIcon size={15} />
            </PillButton>
            {fetchVersions ? (
              <PillButton
                label="Version history"
                active={historyOpen}
                onClick={() => {
                  const next = !historyOpen;
                  setHistoryOpen(next);
                  if (next) void loadVersions();
                }}
              >
                <ClockCounterClockwise size={15} />
              </PillButton>
            ) : null}
            <PillButton
              label={errors.length ? `Console (${errors.length} errors)` : "Console"}
              active={consoleOpen}
              onClick={() => setConsoleOpen((o) => !o)}
            >
              <span className="ka-console-icon-wrap">
                <TerminalWindow size={15} />
                {errors.length > 0 ? <span className="ka-err-dot">{errors.length}</span> : null}
              </span>
            </PillButton>
          </div>
        }
      />

      {/* App Preview Stage */}
      <div className={`ka-stage ka-stage-${viewport}`}>
        <div className={`ka-frame-shell ka-frame-${viewport}`}>
          <KarliArtifactFrame
            ref={frameRef}
            artifact={artifact}
            collaborators={collaborators}
            reloadKey={reloadKey}
            onStateChange={onStateChange}
            onSendToKarli={(_id, text) => onSendToKarli(text)}
            onTextSelect={(_id, text) => onTextSelect(text)}
            onCursorMove={(_id, cursor) => onCursorMove(cursor)}
            onRuntimeError={handleRuntimeError}
            onRuntimeLog={handleRuntimeLog}
          />
        </div>
      </div>

      {/* Live Runtime Error Pill + One-Click Ask Karli to Fix */}
      {errors.length > 0 && !consoleOpen ? (
        <div className="ka-error-pill" role="alert">
          <WarningCircle size={15} weight="fill" className="ka-err-icon" />
          <span className="ka-error-msg">
            {errors[errors.length - 1]!.message}
            {errors.length > 1 ? ` (+${errors.length - 1} more)` : ""}
          </span>
          <button type="button" className="ka-error-btn" onClick={() => setConsoleOpen(true)}>
            Console
          </button>
          <button type="button" className="ka-error-fix-btn" onClick={askKarliToFix}>
            <Sparkle size={12} weight="fill" />
            <span>Ask Karli to fix</span>
          </button>
        </div>
      ) : null}

      {/* Floating Console Drawer */}
      {consoleOpen ? (
        <section className="ka-console" aria-label="App runtime console">
          <div className="ka-console-head">
            <span className="ka-console-title">
              <TerminalWindow size={14} />
              <span>Console</span>
              {errors.length > 0 ? <span className="ka-console-err-badge">{errors.length} error{errors.length === 1 ? "" : "s"}</span> : null}
            </span>
            <div className="ka-console-actions">
              {errors.length > 0 ? (
                <button type="button" className="ka-error-fix-btn" onClick={askKarliToFix}>
                  <Sparkle size={12} weight="fill" />
                  <span>Ask Karli to fix</span>
                </button>
              ) : null}
              <button
                type="button"
                className="ka-icon-btn"
                title="Clear console"
                onClick={() => {
                  setErrors([]);
                  setLogs([]);
                  errorsRef.current = [];
                  logsRef.current = [];
                }}
              >
                <Trash size={13} />
              </button>
              <button type="button" className="ka-icon-btn" title="Close console" onClick={() => setConsoleOpen(false)}>
                <X size={13} weight="bold" />
              </button>
            </div>
          </div>
          <div className="ka-console-body">
            {logs.length === 0 ? (
              <div className="ka-console-empty">No console output or runtime errors.</div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className={`ka-log-row ka-log-${entry.level}`}>
                  <span className="ka-log-time">{entry.at}</span>
                  <span className="ka-log-lvl">{entry.level}</span>
                  <span className="ka-log-txt">{entry.text}</span>
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}

      {/* Floating Version History Card */}
      {historyOpen ? (
        <aside className="ka-history-card" aria-label="App version history">
          <div className="ka-console-head">
            <span className="ka-console-title">
              <ClockCounterClockwise size={14} />
              <span>Versions</span>
            </span>
            <button type="button" className="ka-icon-btn" onClick={() => setHistoryOpen(false)}>
              <X size={13} weight="bold" />
            </button>
          </div>
          <div className="ka-history-list">
            {versions.length === 0 ? (
              <div className="ka-console-empty">Only v{artifact.version} saved so far.</div>
            ) : (
              versions.map((v) => {
                const isCurrent = v.version === artifact.version;
                return (
                  <div key={v.version} className="ka-history-row" data-current={isCurrent || undefined}>
                    <div className="ka-history-meta">
                      <strong>v{v.version}</strong>
                      <span>{new Date(v.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                    {isCurrent ? (
                      <span className="ka-current-tag">Current</span>
                    ) : !readOnly && onRestoreVersion ? (
                      <button
                        type="button"
                        className="ka-restore-btn"
                        onClick={() => {
                          void onRestoreVersion(artifact.id, v.version).then(() => {
                            setHistoryOpen(false);
                            setReloadKey((k) => k + 1);
                          });
                        }}
                      >
                        Restore
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      ) : null}
    </div>
  );
}

import * as React from "react";
import type { MisfirePolicy, Schedule } from "@karli/protocol";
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
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import {
  CloseGlassIcon,
  PlayGlassIcon,
  PlusGlassIcon,
  ScheduleGlassIcon,
  SearchGlassIcon,
  TrashGlassIcon,
} from "./GlassIcons.js";

export interface SchedulesPageProps {
  schedules: Schedule[];
  activeThreadId: string | null;
  externalFilter?: "all" | "active" | "paused" | "templates";
  onCreate: (input: {
    threadId?: string | null;
    name: string;
    cronExpression: string;
    goal: string;
    misfirePolicy?: MisfirePolicy;
  }) => Promise<void>;
  onToggle: (scheduleId: string, enabled: boolean) => Promise<void>;
  onRunNow: (scheduleId: string) => Promise<void>;
  onDelete: (scheduleId: string) => Promise<void>;
}

const SCHEDULE_TEMPLATES = [
  {
    name: "Daily Morning Brief",
    cron: "30 8 * * 1-5",
    cadence: "Weekdays at 8:30 AM",
    goal: "Review my memory, open tasks, and priorities for today and send a concise morning brief.",
  },
  {
    name: "Weekly Focus Review",
    cron: "0 9 * * 1",
    cadence: "Every Monday at 9:00 AM",
    goal: "Summarize last week's progress and draft an interactive Weekly Focus Planner artifact.",
  },
  {
    name: "Evening Wind-Down Check",
    cron: "0 18 * * 1-5",
    cadence: "Weekdays at 6:00 PM",
    goal: "Check if anything urgent needs follow-up before tomorrow; stay silent if all clear.",
  },
  {
    name: "Workspace Health Check",
    cron: "0 10 * * *",
    cadence: "Daily at 10:00 AM",
    goal: "Inspect my active project status and alert me only if something needs attention.",
  },
];

/**
 * Full-page Scheduled Tasks view (modeled on Screenshot 14.09.38):
 * - Yours | Templates underline tabs + Search + New task button
 * - 2-column grid of sleek task cards with status dot, cadence, toggle switch, Run Now, and Delete
 */
export function SchedulesPage({
  schedules,
  activeThreadId,
  externalFilter,
  onCreate,
  onToggle,
  onRunNow,
  onDelete,
}: SchedulesPageProps): React.ReactElement {
  const [internalTab, setInternalTab] = React.useState<"yours" | "templates">("yours");
  const tab =
    externalFilter === "templates"
      ? "templates"
      : externalFilter
        ? "yours"
        : internalTab;
  const setTab = setInternalTab;
  const [query, setQuery] = React.useState("");
  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [cron, setCron] = React.useState("30 8 * * 1-5");
  const [goal, setGoal] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return schedules.filter((s) => {
      if (externalFilter === "active" && !s.enabled) return false;
      if (externalFilter === "paused" && s.enabled) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.goal.toLowerCase().includes(q) ||
        (s.cronExpression ?? "").toLowerCase().includes(q)
      );
    });
  }, [schedules, query, externalFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !goal.trim() || !cron.trim()) return;
    setSubmitting(true);
    try {
      await onCreate({
        threadId: activeThreadId,
        name: name.trim(),
        cronExpression: cron.trim(),
        goal: goal.trim(),
        misfirePolicy: "run_once",
      });
      setName("");
      setGoal("");
      setCreateOpen(false);
      setTab("yours");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUseTemplate = async (tpl: (typeof SCHEDULE_TEMPLATES)[number]) => {
    await onCreate({
      threadId: activeThreadId,
      name: tpl.name,
      cronExpression: tpl.cron,
      goal: tpl.goal,
      misfirePolicy: "run_once",
    });
    setTab("yours");
  };

  return (
    <div className="karli-fullpage-view">
      <div className="karli-fullpage-drag-strip" />
      <div className="karli-fullpage-scroll">
        <div className="karli-fullpage-inner">
          <div className="karli-fullpage-header">
            <h1 className="karli-fullpage-title">
              {externalFilter === "templates"
                ? "Task templates"
                : externalFilter === "active"
                  ? "Active tasks"
                  : externalFilter === "paused"
                    ? "Paused tasks"
                    : "Scheduled tasks"}
            </h1>

            {externalFilter !== undefined ? (
              <div className="karli-fullpage-tools">
                <div className="karli-inline-search">
                  <SearchGlassIcon size={14} />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search tasks…"
                    aria-label="Search scheduled tasks"
                  />
                </div>

                <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                  <DialogTrigger className="karli-glass-primary-btn karli-glass-pill">
                    <PlusGlassIcon size={14} />
                    <span>New task</span>
                  </DialogTrigger>
                  <DialogBackdrop className="karli-dialog-backdrop" />
                  <DialogContent className="karli-dialog-content">
                    <div className="karli-dialog-header">
                      <div>
                        <DialogTitle className="karli-dialog-title">
                          New Scheduled Task
                        </DialogTitle>
                        <DialogDescription className="karli-dialog-desc">
                          Schedule a recurring cron routine that wakes Karli up automatically.
                        </DialogDescription>
                      </div>
                      <DialogClose aria-label="Close" className="karli-glass-icon-btn">
                        <CloseGlassIcon size={16} />
                      </DialogClose>
                    </div>

                    <form className="karli-schedule-form" onSubmit={handleSubmit}>
                      <div className="karli-schedule-form-row">
                        <Input
                          aria-label="Schedule name"
                          placeholder="Morning brief"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="karli-input"
                          required
                        />
                        <Input
                          aria-label="Cron expression"
                          placeholder="30 8 * * 1-5"
                          value={cron}
                          onChange={(e) => setCron(e.target.value)}
                          className="karli-input karli-input-mono"
                          required
                        />
                      </div>
                      <Input
                        aria-label="Schedule goal"
                        placeholder="What should Karli check or send?"
                        value={goal}
                        onChange={(e) => setGoal(e.target.value)}
                        className="karli-input"
                        required
                      />
                      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                        <Button
                          type="submit"
                          disabled={submitting || !name.trim() || !goal.trim()}
                          className="karli-glass-primary-btn karli-glass-pill"
                        >
                          {submitting ? "Creating…" : "Create Task"}
                        </Button>
                      </div>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>
            ) : null}
          </div>

          {externalFilter === undefined ? (
            <div className="karli-fullpage-subbar">
              <div className="karli-underline-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "yours"}
                  className="karli-underline-tab"
                  data-active={tab === "yours" ? "true" : "false"}
                  onClick={() => setTab("yours")}
                >
                  Yours
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "templates"}
                  className="karli-underline-tab"
                  data-active={tab === "templates" ? "true" : "false"}
                  onClick={() => setTab("templates")}
                >
                  Templates
                </button>
              </div>

              <div className="karli-fullpage-tools">
                <div className="karli-inline-search">
                  <SearchGlassIcon size={14} />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search tasks…"
                    aria-label="Search scheduled tasks"
                  />
                </div>

                <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                  <DialogTrigger className="karli-glass-primary-btn karli-glass-pill">
                    <PlusGlassIcon size={14} />
                    <span>New task</span>
                  </DialogTrigger>
                  <DialogBackdrop className="karli-dialog-backdrop" />
                  <DialogContent className="karli-dialog-content">
                    <div className="karli-dialog-header">
                      <div>
                        <DialogTitle className="karli-dialog-title">
                          New Scheduled Task
                        </DialogTitle>
                        <DialogDescription className="karli-dialog-desc">
                          Schedule a recurring cron routine that wakes Karli up automatically.
                        </DialogDescription>
                      </div>
                      <DialogClose aria-label="Close" className="karli-glass-icon-btn">
                        <CloseGlassIcon size={16} />
                      </DialogClose>
                    </div>

                    <form className="karli-schedule-form" onSubmit={handleSubmit}>
                      <div className="karli-schedule-form-row">
                        <Input
                          aria-label="Schedule name"
                          placeholder="Morning brief"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="karli-input"
                          required
                        />
                        <Input
                          aria-label="Cron expression"
                          placeholder="30 8 * * 1-5"
                          value={cron}
                          onChange={(e) => setCron(e.target.value)}
                          className="karli-input karli-input-mono"
                          required
                        />
                      </div>
                      <Input
                        aria-label="Schedule goal"
                        placeholder="What should Karli check or send?"
                        value={goal}
                        onChange={(e) => setGoal(e.target.value)}
                        className="karli-input"
                        required
                      />
                      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                        <Button
                          type="submit"
                          disabled={submitting || !name.trim() || !goal.trim()}
                          className="karli-glass-primary-btn karli-glass-pill"
                        >
                          {submitting ? "Creating…" : "Create Task"}
                        </Button>
                      </div>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          ) : null}

          {tab === "yours" ? (
            filtered.length === 0 ? (
              <div className="karli-gallery-empty">
                <ScheduleGlassIcon size={28} />
                <h3>No scheduled tasks yet</h3>
                <p>
                  Create a new task above, pick one from Templates, or just tell Karli in
                  chat when to check in.
                </p>
              </div>
            ) : (
              <div className="karli-schedules-grid">
                {filtered.map((item) => (
                  <div key={item.id} className="karli-schedule-grid-card">
                    <div className="karli-schedule-grid-head">
                      <div className="karli-schedule-grid-title-row">
                        <strong className="karli-schedule-grid-title">{item.name}</strong>
                        <span className="karli-schedule-tag">Routine</span>
                      </div>
                      <span
                        className="karli-schedule-active-dot"
                        data-active={item.enabled ? "true" : "false"}
                        title={item.enabled ? "Active" : "Paused"}
                      />
                    </div>

                    <p className="karli-schedule-grid-goal">{item.goal}</p>

                    <div className="karli-schedule-grid-footer">
                      <div className="karli-schedule-grid-meta">
                        <span>{item.enabled ? "Active" : "Paused"}</span>
                        <span>· {item.cronExpression ?? "One-shot"}</span>
                      </div>
                      <div className="karli-schedule-grid-actions">
                        <Switch
                          aria-label={`Toggle ${item.name}`}
                          checked={item.enabled}
                          onCheckedChange={(checked) => {
                            onToggle(item.id, checked).catch(() => undefined);
                          }}
                          className="karli-switch"
                        >
                          <SwitchThumb className="karli-switch-thumb" />
                        </Switch>
                        <Button
                          aria-label={`Run ${item.name} now`}
                          title="Run now"
                          className="karli-glass-icon-btn"
                          onClick={() => onRunNow(item.id)}
                        >
                          <PlayGlassIcon size={14} />
                        </Button>
                        <Button
                          aria-label={`Delete ${item.name}`}
                          title="Delete task"
                          className="karli-glass-icon-btn"
                          onClick={() => onDelete(item.id)}
                        >
                          <TrashGlassIcon size={14} />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="karli-schedules-grid">
              {SCHEDULE_TEMPLATES.map((tpl) => (
                <div key={tpl.name} className="karli-schedule-grid-card">
                  <div className="karli-schedule-grid-head">
                    <div className="karli-schedule-grid-title-row">
                      <strong className="karli-schedule-grid-title">{tpl.name}</strong>
                      <span className="karli-schedule-tag">Template</span>
                    </div>
                  </div>
                  <p className="karli-schedule-grid-goal">{tpl.goal}</p>
                  <div className="karli-schedule-grid-footer">
                    <div className="karli-schedule-grid-meta">
                      <span>{tpl.cadence}</span>
                    </div>
                    <Button
                      className="karli-glass-btn karli-glass-pill"
                      onClick={() => handleUseTemplate(tpl).catch(() => undefined)}
                    >
                      <PlusGlassIcon size={14} />
                      <span>Add</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

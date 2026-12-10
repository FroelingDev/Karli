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
  ScheduleGlassIcon,
  TrashGlassIcon,
} from "./GlassIcons.js";

export interface SchedulesDialogProps {
  schedules: Schedule[];
  activeThreadId: string | null;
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

/**
 * Native Liquid Glass Schedules modal built on @ui-sdk/react Dialog, Switch, Input, and Button.
 */
export function SchedulesDialog({
  schedules,
  activeThreadId,
  onCreate,
  onToggle,
  onRunNow,
  onDelete,
}: SchedulesDialogProps): React.ReactElement {
  const [name, setName] = React.useState("");
  const [cron, setCron] = React.useState("30 8 * * 1-5");
  const [goal, setGoal] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const activeCount = schedules.filter((s) => s.enabled).length;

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
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog>
      <DialogTrigger className="karli-sidebar-option-row">
        <span className="karli-sidebar-option-icon">
          <ScheduleGlassIcon size={16} />
        </span>
        <span className="karli-sidebar-option-label">Scheduled Tasks</span>
        {activeCount > 0 ? (
          <span className="karli-schedule-count">{activeCount}</span>
        ) : null}
      </DialogTrigger>

      <DialogBackdrop className="karli-dialog-backdrop" />
      <DialogContent className="karli-dialog-content">
        <div className="karli-dialog-header">
          <div>
            <DialogTitle className="karli-dialog-title">
              Karli Schedules
            </DialogTitle>
            <DialogDescription className="karli-dialog-desc">
              Recurring checks and proactive reminders that wake Karli up automatically.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close schedules" className="karli-glass-icon-btn">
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
          <div className="karli-schedule-form-row">
            <Input
              aria-label="Schedule goal"
              placeholder="What should Karli check or send?"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="karli-input"
              required
            />
            <Button
              type="submit"
              disabled={submitting || !name.trim() || !goal.trim()}
              className="karli-glass-primary-btn karli-glass-pill"
            >
              Add
            </Button>
          </div>
        </form>

        <div className="karli-schedule-list">
          {schedules.length === 0 ? (
            <p className="karli-schedule-empty">
              No schedules yet. Add one above or ask Karli directly in chat.
            </p>
          ) : (
            schedules.map((item) => (
              <div key={item.id} className="karli-schedule-card">
                <div className="karli-schedule-info">
                  <div className="karli-schedule-name">{item.name}</div>
                  <div className="karli-schedule-goal">{item.goal}</div>
                  <div className="karli-schedule-meta">
                    <code>{item.cronExpression ?? "one-shot"}</code>
                    <span>· {item.misfirePolicy}</span>
                    {item.nextRunAt ? (
                      <span>· next {new Date(item.nextRunAt).toLocaleString()}</span>
                    ) : null}
                  </div>
                </div>
                <div className="karli-schedule-actions">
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
                    className="karli-glass-icon-btn"
                    onClick={() => onRunNow(item.id)}
                  >
                    <PlayGlassIcon size={15} />
                  </Button>
                  <Button
                    aria-label={`Delete ${item.name}`}
                    className="karli-glass-icon-btn"
                    onClick={() => onDelete(item.id)}
                  >
                    <TrashGlassIcon size={15} />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

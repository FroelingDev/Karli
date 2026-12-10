import type { MisfirePolicy, Schedule } from "@karli/protocol";
import { Cron } from "croner";
import type { KarliDatabase } from "./storage/db.js";

const DEFAULT_TICK_INTERVAL_MS = 15_000;
const DEFAULT_MISFIRE_GRACE_MS = 120_000;

export interface KarliSchedulerOptions {
  db: KarliDatabase;
  hostId: string;
  onTrigger: (schedule: Schedule) => Promise<void>;
  tickIntervalMs?: number;
  misfireGraceMs?: number;
}

/**
 * Computes the next ISO timestamp for a cron expression or one-shot `runAt`.
 */
export function computeNextRunAt(
  input: {
    cronExpression?: string | null;
    runAt?: string | null;
    timezone?: string;
  },
  after: Date = new Date(),
): string | null {
  if (input.cronExpression && input.cronExpression.trim().length > 0) {
    const job = new Cron(input.cronExpression.trim(), {
      timezone: input.timezone || "UTC",
      paused: true,
    });
    const next = job.nextRun(after);
    job.stop();
    return next ? next.toISOString() : null;
  }

  if (input.runAt) {
    const target = new Date(input.runAt);
    if (Number.isNaN(target.getTime())) {
      throw new Error(`Invalid runAt timestamp: ${input.runAt}`);
    }
    return target.toISOString();
  }

  return null;
}

/**
 * Persistent sleep-safe cron & one-shot scheduler.
 * Handles laptop sleep/wake gracefully:
 * - `run_once`: fires at most once on wake, then advances to the next future slot.
 * - `skip`: skips stale occurrences older than `misfireGraceMs` and advances without firing.
 */
export class KarliScheduler {
  private readonly db: KarliDatabase;
  private readonly hostId: string;
  private readonly onTrigger: (schedule: Schedule) => Promise<void>;
  private readonly tickIntervalMs: number;
  private readonly misfireGraceMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(options: KarliSchedulerOptions) {
    this.db = options.db;
    this.hostId = options.hostId;
    this.onTrigger = options.onTrigger;
    this.tickIntervalMs = options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS;
    this.misfireGraceMs = options.misfireGraceMs ?? DEFAULT_MISFIRE_GRACE_MS;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch(() => undefined);
    }, this.tickIntervalMs);
    // Run an initial check shortly after boot to handle any missed runs during sleep
    this.tick().catch(() => undefined);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  create(input: {
    threadId?: string | null;
    name: string;
    goal: string;
    cronExpression?: string | null;
    runAt?: string | null;
    timezone?: string;
    misfirePolicy?: MisfirePolicy;
  }): Schedule {
    const timezone =
      input.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const nextRunAt = computeNextRunAt({
      cronExpression: input.cronExpression,
      runAt: input.runAt,
      timezone,
    });
    if (!nextRunAt) {
      throw new Error("A schedule requires a valid cronExpression or runAt timestamp");
    }

    return this.db.createSchedule({
      hostId: this.hostId,
      threadId: input.threadId ?? null,
      name: input.name,
      goal: input.goal,
      cronExpression: input.cronExpression ?? null,
      runAt: input.runAt ?? null,
      timezone,
      misfirePolicy: input.misfirePolicy ?? "run_once",
      enabled: true,
      nextRunAt,
    });
  }

  toggle(scheduleId: string, enabled: boolean): Schedule | null {
    const existing = this.db.getSchedule(scheduleId);
    if (!existing) return null;
    const nextRunAt = enabled
      ? computeNextRunAt(
          {
            cronExpression: existing.cronExpression,
            runAt: existing.runAt,
            timezone: existing.timezone,
          },
          new Date(),
        )
      : existing.nextRunAt;
    return this.db.toggleSchedule(scheduleId, enabled, nextRunAt);
  }

  async runNow(scheduleId: string): Promise<Schedule> {
    const schedule = this.db.getSchedule(scheduleId);
    if (!schedule) {
      throw new Error(`Schedule not found: ${scheduleId}`);
    }
    const now = new Date();
    const nextRunAt = schedule.cronExpression
      ? computeNextRunAt(
          { cronExpression: schedule.cronExpression, timezone: schedule.timezone },
          now,
        )
      : null;

    this.db.updateScheduleRunState(schedule.id, {
      lastRunAt: now.toISOString(),
      nextRunAt,
      enabled: schedule.cronExpression ? schedule.enabled : false,
    });

    await this.onTrigger(schedule);
    return this.db.getSchedule(schedule.id) ?? schedule;
  }

  /**
   * Evaluates due schedules against `now` (injectable for deterministic tests).
   * Returns lists of fired and skipped schedule IDs.
   */
  async tick(now: Date = new Date()): Promise<{ fired: string[]; skipped: string[] }> {
    if (this.ticking) return { fired: [], skipped: [] };
    this.ticking = true;

    const fired: string[] = [];
    const skipped: string[] = [];

    try {
      const due = this.db.getDueSchedules(now.toISOString());

      for (const schedule of due) {
        const scheduledMs = schedule.nextRunAt ? Date.parse(schedule.nextRunAt) : now.getTime();
        const missedMs = now.getTime() - scheduledMs;
        const isOneShot = !schedule.cronExpression;

        const nextFuture = schedule.cronExpression
          ? computeNextRunAt(
              { cronExpression: schedule.cronExpression, timezone: schedule.timezone },
              now,
            )
          : null;

        if (schedule.misfirePolicy === "skip" && missedMs > this.misfireGraceMs) {
          this.db.updateScheduleRunState(schedule.id, {
            nextRunAt: nextFuture,
            enabled: isOneShot ? false : schedule.enabled,
          });
          skipped.push(schedule.id);
          continue;
        }

        // Advance next_run_at BEFORE executing so crashes or slow turns never double-fire
        this.db.updateScheduleRunState(schedule.id, {
          lastRunAt: now.toISOString(),
          nextRunAt: nextFuture,
          enabled: isOneShot ? false : schedule.enabled,
        });

        await this.onTrigger(schedule);
        fired.push(schedule.id);
      }

      return { fired, skipped };
    } finally {
      this.ticking = false;
    }
  }
}

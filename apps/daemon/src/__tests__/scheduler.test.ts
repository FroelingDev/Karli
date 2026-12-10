import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KarliScheduler } from "../scheduler.js";
import { startKarliDaemon, type KarliDaemonInstance } from "../server.js";
import { KarliDatabase } from "../storage/db.js";

const dirs: string[] = [];
const daemons: KarliDaemonInstance[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-scheduler-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.close();
  }
  while (dirs.length > 0) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("@karli/daemon KarliScheduler", () => {
  it("handles sleep/wake misfire policies (run_once fires once, skip advances silently)", async () => {
    const dir = makeTempDir();
    const db = new KarliDatabase(join(dir, "karli.sqlite"));
    const hostId = crypto.randomUUID();
    const triggered: string[] = [];

    const scheduler = new KarliScheduler({
      db,
      hostId,
      misfireGraceMs: 60_000,
      onTrigger: async (schedule) => {
        triggered.push(schedule.name);
      },
    });

    // Simulate two jobs whose nextRunAt was 3 hours ago while laptop was asleep
    const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();

    const runOnceJob = db.createSchedule({
      hostId,
      name: "Morning Brief",
      cronExpression: "0 9 * * *",
      goal: "Send morning brief",
      misfirePolicy: "run_once",
      nextRunAt: threeHoursAgo,
    });

    const skipJob = db.createSchedule({
      hostId,
      name: "Hourly Stock Ping",
      cronExpression: "0 * * * *",
      goal: "Check ticker",
      misfirePolicy: "skip",
      nextRunAt: threeHoursAgo,
    });

    const result = await scheduler.tick(new Date());

    expect(result.fired).toEqual([runOnceJob.id]);
    expect(result.skipped).toEqual([skipJob.id]);
    expect(triggered).toEqual(["Morning Brief"]);

    // Both jobs must now point to future runs so a second tick does not double-fire
    const secondTick = await scheduler.tick(new Date());
    expect(secondTick.fired).toEqual([]);
    expect(secondTick.skipped).toEqual([]);

    db.close();
  });

  it("supports proactive multi-message runs, silent karli_no_reply checks, and HTTP API", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({
      port: 0,
      dataDir: dir,
      schedulerTickMs: 60_000,
    });
    daemons.push(daemon);

    const threadsResp = await fetch(`${daemon.url}/api/threads`);
    const { threads } = (await threadsResp.json()) as { threads: Array<{ id: string }> };
    const threadId = threads[0]!.id;

    // 1. Create proactive schedule via HTTP API and run it now
    const createResp = await fetch(`${daemon.url}/api/schedules`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId,
        name: "Daily Standup Prep",
        cronExpression: "30 8 * * 1-5",
        goal: "Summarize my git commits from yesterday",
        misfirePolicy: "run_once",
      }),
    });
    expect(createResp.status).toBe(201);
    const { schedule } = (await createResp.json()) as { schedule: { id: string } };

    const runResp = await fetch(`${daemon.url}/api/schedules/${schedule.id}/run-now`, {
      method: "POST",
    });
    expect(runResp.status).toBe(200);

    // 2. Create silent check schedule (triggers karli_no_reply in preview driver)
    const silentSchedule = daemon.scheduler.create({
      threadId,
      name: "Quiet Flight Monitor",
      cronExpression: "0 * * * *",
      goal: "SILENT_CHECK monitor flight prices",
    });
    await daemon.scheduler.runNow(silentSchedule.id);

    const events = daemon.orchestrator.db.getEventsSince(threadId, 0);
    const proactiveMessages = events.filter(
      (e) => e.kind === "karli_message" && e.payload.proactive === true,
    );
    const firedEvents = events.filter((e) => e.kind === "schedule_fired");

    expect(proactiveMessages).toHaveLength(1);
    expect(firedEvents).toHaveLength(2);
    expect(firedEvents.some((e) => e.kind === "schedule_fired" && e.payload.silent === false)).toBe(true);
    expect(firedEvents.some((e) => e.kind === "schedule_fired" && e.payload.silent === true)).toBe(true);
  });
});

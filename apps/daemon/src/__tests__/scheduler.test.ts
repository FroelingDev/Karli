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

  it("uses model routing failover, live status, proactive MCP flag inheritance, and POST /api/schedules/tick", async () => {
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

    // Register a failing primary driver and a succeeding secondary driver that sends an MCP message without explicit proactive flag
    const capturedModels: Array<{ driver: string; model?: string }> = [];
    daemon.orchestrator.registry.register({
      id: "claude-code",
      label: "Mock Failing Primary",
      detect: async () => ({
        driver: "claude-code",
        label: "Mock Failing Primary",
        authenticated: true,
        models: ["claude-opus-5-5"],
      }),
      runTurn: async (ctx) => {
        capturedModels.push({ driver: "claude-code", model: ctx.model });
        throw new Error("Simulated primary rate limit");
      },
    });
    daemon.orchestrator.registry.register({
      id: "gemini-cli",
      label: "Mock Secondary",
      detect: async () => ({
        driver: "gemini-cli",
        label: "Mock Secondary",
        authenticated: true,
        models: ["gemini-4-neon"],
      }),
      runTurn: async (ctx) => {
        capturedModels.push({ driver: "gemini-cli", model: ctx.model });
        // Simulate karli_send_message MCP callback WITHOUT params.proactive — must inherit proactive=true from active scheduled run!
        await daemon.orchestrator.handleMcpCallback({
          action: "send_message",
          threadId: ctx.threadId,
          runId: ctx.runId,
          params: { text: "Heads up — your daily inbox check found 2 urgent emails." },
        });
        await daemon.orchestrator.handleMcpCallback({
          action: "no_reply",
          threadId: ctx.threadId,
          runId: ctx.runId,
          params: {},
        });
        return { silent: true };
      },
    });

    daemon.orchestrator.db.saveModelRoutingSettings({
      primary: { driver: "claude-code", model: "claude-opus-5-5" },
      secondary: { driver: "gemini-cli", model: "gemini-4-neon" },
      tertiary: null,
      computerUse: null,
      autoFallback: true,
    });

    // Create a due schedule (1 minute in the past) and trigger via POST /api/schedules/tick (simulating wake-from-sleep)
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const dueJob = daemon.orchestrator.db.createSchedule({
      hostId: daemon.hostId,
      threadId,
      name: "Morning Email Check",
      goal: "Check urgent emails",
      cronExpression: "0 8 * * *",
      misfirePolicy: "run_once",
      nextRunAt: pastIso,
    });

    const tickResp = await fetch(`${daemon.url}/api/schedules/tick`, { method: "POST" });
    expect(tickResp.status).toBe(200);
    const tickResult = (await tickResp.json()) as { fired: string[]; skipped: string[] };
    expect(tickResult.fired).toContain(dueJob.id);

    // Verify primary -> secondary failover happened with exact configured model names
    expect(capturedModels).toEqual([
      { driver: "claude-code", model: "claude-opus-5-5" },
      { driver: "gemini-cli", model: "gemini-4-neon" },
    ]);

    const events = daemon.orchestrator.db.getEventsSince(threadId, 0);
    // Live running status event was emitted
    expect(
      events.some(
        (e) =>
          e.kind === "tool_status" &&
          e.payload.toolName === "schedule" &&
          e.payload.state === "running",
      ),
    ).toBe(true);
    // MCP send_message inherited proactive: true so desktop & mobile notifications fire
    const mcpMsg = events.find(
      (e) =>
        e.kind === "karli_message" &&
        e.payload.text.includes("2 urgent emails"),
    );
    expect(mcpMsg).toBeDefined();
    expect(mcpMsg?.kind === "karli_message" && mcpMsg.payload.proactive).toBe(true);
    expect(mcpMsg?.kind === "karli_message" && mcpMsg.payload.driver).toBe("gemini-cli");
  });
});

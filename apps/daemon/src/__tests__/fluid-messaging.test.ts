import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentTurnContext, AgentTurnResult } from "@karli/agents";
import type { ChannelMessage } from "@karli/protocol";
import { createSandboxProvider } from "@karli/sandbox";
import { afterEach, describe, expect, it } from "vitest";
import { KarliMemoryStore } from "../memory/memory-store.js";
import { KarliOrchestrator } from "../orchestrator.js";
import { KarliDatabase } from "../storage/db.js";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

const tempDirs: string[] = [];
const openDbs: KarliDatabase[] = [];

async function createTestHarness() {
  const dir = mkdtempSync(join(tmpdir(), "karli-fluid-msg-"));
  tempDirs.push(dir);
  const db = new KarliDatabase(join(dir, "karli.sqlite"));
  openDbs.push(db);
  const memory = new KarliMemoryStore(dir, db);
  const sandbox = await createSandboxProvider({
    preferredTier: "local-workspace",
    workspaceDir: dir,
    containerName: "karli-test-fluid",
  });
  const broadcasted: ChannelMessage[] = [];
  const orchestrator = new KarliOrchestrator({
    db,
    memory,
    sandbox,
    dataDir: dir,
    workspaceDir: dir,
    broadcast: (msg) => {
      broadcasted.push(msg);
    },
  });
  const thread = db.createThread({
    activeDriver: "direct-api",
    title: "New conversation",
  });
  return { db, orchestrator, broadcasted, thread };
}

afterEach(() => {
  while (openDbs.length > 0) {
    openDbs.pop()!.close();
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("@karli/daemon fluid mid-run messaging & instant cancel", () => {
  it("immediately persists and broadcasts a mid-run user_message before turn 1 resolves, then runs turn 2 without duplicating user_message", async () => {
    const { db, orchestrator, broadcasted, thread } = await createTestHarness();

    const turn1Started = createDeferred<void>();
    const turn1Gate = createDeferred<AgentTurnResult>();
    const startedPrompts: string[] = [];

    orchestrator.registry.register({
      id: "direct-api",
      label: "Mock Fluid Driver",
      detect: async () => ({
        driver: "direct-api",
        label: "Mock Fluid Driver",
        authenticated: true,
        models: ["mock-1"],
      }),
      runTurn: async (ctx: AgentTurnContext): Promise<AgentTurnResult> => {
        startedPrompts.push(ctx.prompt);
        if (startedPrompts.length === 1) {
          turn1Started.resolve();
          return turn1Gate.promise;
        }
        return { finalText: `Reply to: ${ctx.prompt}` };
      },
    });

    // 1. Send first prompt and wait until turn 1 is actively running
    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "First prompt",
      driver: "direct-api",
      attachments: [],
    });
    await turn1Started.promise;

    // Thread title should have updated immediately from "New conversation"
    expect(db.getThread(thread.id)?.title).toBe("First prompt");

    // 2. While turn 1 is STILL running, send a follow-up message
    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Mid-run follow-up",
      driver: "direct-api",
      attachments: [],
    });

    // IMMEDIATELY (before turn 1 resolves!), the second user_message must be persisted & broadcast
    const persistedBeforeTurn1Ends = db
      .getEventsSince(thread.id, 0)
      .filter((e) => e.kind === "user_message")
      .map((e) => e.payload.text);
    expect(persistedBeforeTurn1Ends).toEqual(["First prompt", "Mid-run follow-up"]);

    const broadcastUserMsgsBeforeTurn1Ends = broadcasted
      .filter(
        (m): m is Extract<ChannelMessage, { type: "event" }> =>
          m.type === "event" && m.event.kind === "user_message",
      )
      .map((m) => (m.event.kind === "user_message" ? m.event.payload.text : ""));
    expect(broadcastUserMsgsBeforeTurn1Ends).toEqual(["First prompt", "Mid-run follow-up"]);

    // Turn 2 has NOT started executing yet because turn 1 is still active
    expect(startedPrompts).toEqual(["First prompt"]);

    // 3. Complete turn 1 and wait for turn 2 to complete
    turn1Gate.resolve({ finalText: "Answer 1" });

    await waitFor(() => {
      const karliMsgs = db
        .getEventsSince(thread.id, 0)
        .filter((e) => e.kind === "karli_message");
      return karliMsgs.length === 2;
    });

    // Verify turn 2 executed with the follow-up prompt and zero duplicate user_message events
    expect(startedPrompts).toEqual(["First prompt", "Mid-run follow-up"]);

    const allEvents = db.getEventsSince(thread.id, 0);
    const allUserMessages = allEvents
      .filter((e) => e.kind === "user_message")
      .map((e) => e.payload.text);
    expect(allUserMessages).toEqual(["First prompt", "Mid-run follow-up"]);

    const allKarliMessages = allEvents
      .filter((e) => e.kind === "karli_message")
      .map((e) => e.payload.text);
    expect(allKarliMessages).toEqual(["Answer 1", "Reply to: Mid-run follow-up"]);
  });

  it("coalesces multiple rapid mid-run follow-ups into one queued turn without duplicating user_message events", async () => {
    const { db, orchestrator, thread } = await createTestHarness();

    const turn1Started = createDeferred<void>();
    const turn1Gate = createDeferred<AgentTurnResult>();
    const startedPrompts: string[] = [];

    orchestrator.registry.register({
      id: "direct-api",
      label: "Mock Coalesce Driver",
      detect: async () => ({
        driver: "direct-api",
        label: "Mock Coalesce Driver",
        authenticated: true,
        models: ["mock-1"],
      }),
      runTurn: async (ctx: AgentTurnContext): Promise<AgentTurnResult> => {
        startedPrompts.push(ctx.prompt);
        if (startedPrompts.length === 1) {
          turn1Started.resolve();
          return turn1Gate.promise;
        }
        return { finalText: `Handled: ${ctx.prompt}` };
      },
    });

    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Initial request",
      driver: "direct-api",
      attachments: [],
    });
    await turn1Started.promise;

    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Also include Q3",
      driver: "direct-api",
      attachments: [],
    });
    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "And keep it brief",
      driver: "direct-api",
      attachments: [],
    });

    // All three user messages are immediately persisted before turn 1 ends
    expect(
      db
        .getEventsSince(thread.id, 0)
        .filter((e) => e.kind === "user_message")
        .map((e) => e.payload.text),
    ).toEqual(["Initial request", "Also include Q3", "And keep it brief"]);

    turn1Gate.resolve({ finalText: "Done 1" });

    await waitFor(() => {
      const karliMsgs = db
        .getEventsSince(thread.id, 0)
        .filter((e) => e.kind === "karli_message");
      return karliMsgs.length === 2;
    });

    // Rapid follow-ups were coalesced into a single second driver turn
    expect(startedPrompts).toEqual([
      "Initial request",
      "Also include Q3\n\nAnd keep it brief",
    ]);

    // Still exactly 3 user_message events (no duplicates)
    expect(
      db
        .getEventsSince(thread.id, 0)
        .filter((e) => e.kind === "user_message")
        .map((e) => e.payload.text),
    ).toEqual(["Initial request", "Also include Q3", "And keep it brief"]);
  });

  it("cancel_run aborts active turn, skips queued follow-ups, immediately broadcasts Ready, and emits no error notice", async () => {
    const { db, orchestrator, broadcasted, thread } = await createTestHarness();

    const turn1Started = createDeferred<void>();
    const turn1Aborted = createDeferred<void>();
    const startedPrompts: string[] = [];
    const observedSignals: AbortSignal[] = [];

    orchestrator.registry.register({
      id: "direct-api",
      label: "Mock Abortable Driver",
      detect: async () => ({
        driver: "direct-api",
        label: "Mock Abortable Driver",
        authenticated: true,
        models: ["mock-1"],
      }),
      runTurn: async (ctx: AgentTurnContext): Promise<AgentTurnResult> => {
        startedPrompts.push(ctx.prompt);
        observedSignals.push(ctx.signal);
        if (startedPrompts.length === 1) {
          turn1Started.resolve();
          return await new Promise<AgentTurnResult>((_, reject) => {
            ctx.signal.addEventListener(
              "abort",
              () => {
                // Simulate stray late callbacks from a dying CLI process
                ctx.callbacks.onDelta("stray delta after cancel");
                ctx.callbacks.onMessage("stray message after cancel");
                turn1Aborted.resolve();
                reject(new Error("Turn aborted by user"));
              },
              { once: true },
            );
          });
        }
        return { finalText: "Should never run after cancel" };
      },
    });

    // Start turn 1
    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Long running task",
      driver: "direct-api",
      attachments: [],
    });
    await turn1Started.promise;

    // Queue a follow-up while turn 1 is still active
    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Queued follow-up to cancel",
      driver: "direct-api",
      attachments: [],
    });

    // Click Stop / cancel_run
    await orchestrator.handleCommand({
      type: "cancel_run",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
    });

    // Active run's AbortSignal must be aborted immediately
    expect(observedSignals[0]?.aborted).toBe(true);

    // Ready status must be broadcast immediately upon cancel_run
    const readyBroadcastsImmediate = broadcasted.filter(
      (m) =>
        m.type === "event" &&
        m.event.kind === "tool_status" &&
        m.event.payload.toolName === "turn" &&
        m.event.payload.label === "Ready" &&
        m.event.payload.state === "completed",
    );
    expect(readyBroadcastsImmediate).toHaveLength(1);

    await turn1Aborted.promise;
    // Allow microtasks / queue chain to settle
    await new Promise((r) => setTimeout(r, 50));

    // Queued follow-up MUST NOT have executed
    expect(startedPrompts).toEqual(["Long running task"]);

    const events = db.getEventsSince(thread.id, 0);

    // No error system_notice emitted for aborted turn
    const errorNotices = events.filter(
      (e) => e.kind === "system_notice" && e.payload.level === "error",
    );
    expect(errorNotices).toHaveLength(0);

    // No stray karli_message or stream_delta leaked after cancel
    expect(events.filter((e) => e.kind === "karli_message")).toHaveLength(0);
    expect(broadcasted.filter((m) => m.type === "stream_delta")).toHaveLength(0);

    // No duplicate Ready event emitted by finally after cancel_run already emitted it
    const readyEvents = events.filter(
      (e) =>
        e.kind === "tool_status" &&
        e.payload.toolName === "turn" &&
        e.payload.label === "Ready",
    );
    expect(readyEvents).toHaveLength(1);
  });

  it("allows a new prompt sent immediately after cancel_run to run while skipping pre-cancel queued turns", async () => {
    const { db, orchestrator, thread } = await createTestHarness();

    const turn1Started = createDeferred<void>();
    const turn1CleanupGate = createDeferred<void>();
    const startedPrompts: string[] = [];

    orchestrator.registry.register({
      id: "direct-api",
      label: "Mock Slow-Abort Driver",
      detect: async () => ({
        driver: "direct-api",
        label: "Mock Slow-Abort Driver",
        authenticated: true,
        models: ["mock-1"],
      }),
      runTurn: async (ctx: AgentTurnContext): Promise<AgentTurnResult> => {
        startedPrompts.push(ctx.prompt);
        if (startedPrompts.length === 1) {
          turn1Started.resolve();
          await turn1CleanupGate.promise;
          throw new Error("Aborted");
        }
        return { finalText: `Fresh reply: ${ctx.prompt}` };
      },
    });

    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Turn 1",
      driver: "direct-api",
      attachments: [],
    });
    await turn1Started.promise;

    // Queue a pre-cancel follow-up
    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Cancelled follow-up",
      driver: "direct-api",
      attachments: [],
    });

    // Cancel active turn + queued follow-up
    await orchestrator.handleCommand({
      type: "cancel_run",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
    });

    // Immediately send a brand-new post-cancel prompt BEFORE turn 1 finishes unwinding
    await orchestrator.handleCommand({
      type: "send_prompt",
      requestId: crypto.randomUUID(),
      threadId: thread.id,
      text: "Post-cancel prompt",
      driver: "direct-api",
      attachments: [],
    });

    // Now allow turn 1's slow abort teardown to finish
    turn1CleanupGate.resolve();

    await waitFor(() => {
      const karliMsgs = db
        .getEventsSince(thread.id, 0)
        .filter((e) => e.kind === "karli_message");
      return karliMsgs.length === 1;
    });

    expect(startedPrompts).toEqual(["Turn 1", "Post-cancel prompt"]);
    const karliTexts = db
      .getEventsSince(thread.id, 0)
      .filter((e) => e.kind === "karli_message")
      .map((e) => e.payload.text);
    expect(karliTexts).toEqual(["Fresh reply: Post-cancel prompt"]);
  });
});

import { describe, expect, it } from "vitest";
import { KarliStore } from "../store.js";

const THREAD_ID = "11111111-1111-4111-8111-111111111111";
const ARTIFACT_ID = "22222222-2222-4222-8222-222222222222";
const APPROVAL_ID = "33333333-3333-4333-8333-333333333333";

describe("@karli/client-runtime KarliStore", () => {
  it("orders events by seq, deduplicates retries, and clears streaming buffer on karli_message", () => {
    const store = new KarliStore();

    store.applyChannelMessage({
      type: "stream_delta",
      threadId: THREAD_ID,
      runId: "run-1",
      delta: "Working on ",
    });
    store.applyChannelMessage({
      type: "stream_delta",
      threadId: THREAD_ID,
      runId: "run-1",
      delta: "it...",
    });

    expect(store.getSnapshot().streamingByThread[THREAD_ID]).toBe("Working on it...");

    // Out-of-order seq delivery
    store.applyEvent({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      threadId: THREAD_ID,
      seq: 2,
      createdAt: "2026-12-09T10:00:02.000Z",
      kind: "karli_message",
      payload: {
        text: "Done! Check the artifact.",
        driver: "claude-code",
        proactive: false,
      },
    });
    store.applyEvent({
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      threadId: THREAD_ID,
      seq: 1,
      createdAt: "2026-12-09T10:00:01.000Z",
      kind: "user_message",
      payload: {
        text: "Build a budget planner",
        attachments: [],
      },
    });
    // Duplicate seq should be ignored
    store.applyEvent({
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      threadId: THREAD_ID,
      seq: 2,
      createdAt: "2026-12-09T10:00:02.000Z",
      kind: "karli_message",
      payload: {
        text: "Duplicate",
        driver: "claude-code",
        proactive: false,
      },
    });

    const snapshot = store.getSnapshot();
    const events = snapshot.eventsByThread[THREAD_ID] ?? [];
    expect(events.map((e) => e.seq)).toEqual([1, 2]);
    expect(snapshot.streamingByThread[THREAD_ID]).toBeUndefined();
    expect(store.getLastSeq(THREAD_ID)).toBe(2);
  });

  it("tracks artifact versions and resolves tool approval requests", () => {
    const store = new KarliStore();

    store.applyEvent({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      threadId: THREAD_ID,
      seq: 1,
      createdAt: "2026-12-09T10:01:00.000Z",
      kind: "artifact_updated",
      payload: {
        artifact: {
          id: ARTIFACT_ID,
          threadId: THREAD_ID,
          title: "Sprint Board",
          kind: "react-ui-sdk",
          version: 1,
          sourceCode: "export default () => <div />",
          uiState: {},
          updatedAt: "2026-12-09T10:01:00.000Z",
        },
      },
    });

    expect(store.getSnapshot().artifactsById[ARTIFACT_ID]?.version).toBe(1);

    store.applyEvent({
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      threadId: THREAD_ID,
      seq: 2,
      createdAt: "2026-12-09T10:02:00.000Z",
      kind: "approval_request",
      payload: {
        requestId: APPROVAL_ID,
        title: "Install Python packages",
        command: "pip install pandas",
        risk: "low",
        sandboxTier: "local-workspace",
      },
    });

    expect(store.getSnapshot().pendingApprovals[APPROVAL_ID]?.command).toBe(
      "pip install pandas",
    );

    store.applyEvent({
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      threadId: THREAD_ID,
      seq: 3,
      createdAt: "2026-12-09T10:02:05.000Z",
      kind: "approval_response",
      payload: {
        requestId: APPROVAL_ID,
        approved: true,
      },
    });

    expect(store.getSnapshot().pendingApprovals[APPROVAL_ID]).toBeUndefined();
  });

  it("syncs teams, realtime artifact collaborators, comments, and deletions", () => {
    const store = new KarliStore();
    const teamId = "44444444-4444-4444-8444-444444444444";

    store.applyChannelMessage({
      type: "app_state_sync",
      teams: [
        {
          id: teamId,
          name: "Launch Squad",
          description: "Q1 shipping team",
          inviteCode: "KARLI-ABC123",
          createdBy: "Nicolas",
          members: [
            {
              id: "m1",
              teamId,
              name: "Nicolas",
              role: "owner",
              color: "#0e9f84",
              online: true,
              joinedAt: "2026-12-09T10:00:00.000Z",
            },
          ],
          createdAt: "2026-12-09T10:00:00.000Z",
          updatedAt: "2026-12-09T10:00:00.000Z",
        },
      ],
    });
    expect(store.getSnapshot().teams[teamId]?.name).toBe("Launch Squad");

    store.applyChannelMessage({
      type: "artifact_presence",
      artifactId: ARTIFACT_ID,
      collaborators: [
        {
          id: "u1",
          name: "Maya",
          color: "#2563eb",
          role: "editor",
          status: "editing",
          cursor: { x: 0.4, y: 0.5 },
          lastSeenAt: "2026-12-09T10:05:00.000Z",
        },
      ],
    });
    expect(store.getSnapshot().collaboratorsByArtifact[ARTIFACT_ID]?.[0]?.name).toBe("Maya");

    store.applyChannelMessage({
      type: "artifact_comments",
      artifactId: ARTIFACT_ID,
      comments: [
        {
          id: "55555555-5555-4555-8555-555555555555",
          artifactId: ARTIFACT_ID,
          authorName: "Maya",
          authorColor: "#2563eb",
          body: "Let's add Q2 projections here!",
          resolved: false,
          createdAt: "2026-12-09T10:05:05.000Z",
          replies: [],
          reactions: [],
          aiStatus: "idle",
        },
      ],
    });
    expect(store.getSnapshot().commentsByArtifact[ARTIFACT_ID]).toHaveLength(1);

    store.applyChannelMessage({
      type: "artifact_deleted",
      artifactId: ARTIFACT_ID,
    });
    expect(store.getSnapshot().artifactsById[ARTIFACT_ID]).toBeUndefined();
  });

  it("keeps activity running after an interim karli_message until the turn completes", () => {
    const store = new KarliStore();

    store.applyEvent({
      id: "11111111-1111-4111-8111-aaaaaaaaaaaa",
      threadId: THREAD_ID,
      seq: 1,
      createdAt: "2026-12-09T10:00:01.000Z",
      kind: "user_message",
      payload: { text: "Check my inbox", attachments: [] },
    });
    expect(store.getSnapshot().activityByThread[THREAD_ID]?.state).toBe("running");

    // Quick heads-up message arrives mid-turn via karli_send_message
    store.applyEvent({
      id: "22222222-2222-4222-8222-bbbbbbbbbbbb",
      threadId: THREAD_ID,
      seq: 2,
      createdAt: "2026-12-09T10:00:02.000Z",
      kind: "karli_message",
      payload: { text: "On it — checking that for you now.", driver: "claude-code", proactive: false },
    });
    expect(store.getSnapshot().activityByThread[THREAD_ID]?.state).toBe("running");

    // Final message + turn completion
    store.applyEvent({
      id: "33333333-3333-4333-8333-cccccccccccc",
      threadId: THREAD_ID,
      seq: 3,
      createdAt: "2026-12-09T10:00:05.000Z",
      kind: "karli_message",
      payload: { text: "You have 3 new messages.", driver: "claude-code", proactive: false },
    });
    store.applyEvent({
      id: "44444444-4444-4444-8444-dddddddddddd",
      threadId: THREAD_ID,
      seq: 4,
      createdAt: "2026-12-09T10:00:05.500Z",
      kind: "tool_status",
      payload: { runId: "run-1", toolName: "turn", label: "Ready", state: "completed" },
    });
    expect(store.getSnapshot().activityByThread[THREAD_ID]?.state).toBe("idle");
  });

  it("does not mark Karli as working when a person saves their own artifact edits", () => {
    const store = new KarliStore();
    const artifact = {
      id: ARTIFACT_ID,
      threadId: THREAD_ID,
      title: "Untitled document",
      kind: "react-ui-sdk" as const,
      version: 2,
      sourceCode: "",
      uiState: { docTabs: [] },
      updatedAt: "2026-12-09T10:03:00.000Z",
    };

    store.applyEvent({
      id: "55555555-5555-4555-8555-eeeeeeeeeeee",
      threadId: THREAD_ID,
      seq: 1,
      createdAt: "2026-12-09T10:03:00.000Z",
      kind: "artifact_updated",
      payload: { artifact, origin: "user" },
    });
    expect(store.getSnapshot().artifactsById[ARTIFACT_ID]?.version).toBe(2);
    expect(store.getSnapshot().activityByThread[THREAD_ID]?.state ?? "idle").toBe("idle");

    store.applyEvent({
      id: "66666666-6666-4666-8666-ffffffffffff",
      threadId: THREAD_ID,
      seq: 2,
      createdAt: "2026-12-09T10:03:05.000Z",
      kind: "artifact_updated",
      payload: { artifact: { ...artifact, version: 3 }, origin: "agent" },
    });
    expect(store.getSnapshot().activityByThread[THREAD_ID]?.state).toBe("running");
  });
});

import type { Avatar } from "@karli/protocol";
import { describe, expect, it } from "vitest";
import { deriveAvatarState, getActiveAvatar, pickAvatarClip } from "../avatar.js";
import { KarliStore } from "../store.js";

const THREAD_ID = "11111111-1111-4111-8111-111111111111";

function makeAvatar(id: string, isActive: boolean): Avatar {
  return {
    id,
    spec: { name: "Pip", description: "a tiny otter", style: "photoreal" },
    status: "animating",
    version: 2,
    candidates: [],
    anchorUrl: `/api/avatars/${id}/files/v2/anchor.png`,
    clips: [
      { state: "idle", status: "ready", videoUrl: "/idle.mp4", posterUrl: "/anchor.png", attempts: 1, error: null },
      { state: "working", status: "generating", videoUrl: null, posterUrl: "/anchor.png", attempts: 0, error: null },
    ],
    isActive,
    provider: "mock",
    spentUsd: 0,
    error: null,
    createdAt: "2026-12-09T10:00:00.000Z",
    updatedAt: "2026-12-09T10:00:00.000Z",
  };
}

describe("avatar state", () => {
  it("keeps one active avatar from avatar_update messages", () => {
    const store = new KarliStore();
    const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    store.applyChannelMessage({ type: "avatar_update", avatar: makeAvatar(a, true) });
    store.applyChannelMessage({ type: "avatar_update", avatar: makeAvatar(b, true) });
    const snapshot = store.getSnapshot();
    expect(getActiveAvatar(snapshot)?.id).toBe(b);
    expect(snapshot.avatarsById[a]?.isActive).toBe(false);
  });

  it("derives the state by priority", () => {
    const store = new KarliStore();
    const base = store.getSnapshot();
    const connected = { ...base, connectionState: "connected" as const };
    expect(deriveAvatarState({ snapshot: connected, threadId: THREAD_ID })).toBe("idle");

    const working = {
      ...connected,
      activityByThread: { [THREAD_ID]: { label: "Running command…", state: "running" as const } },
    };
    expect(deriveAvatarState({ snapshot: working, threadId: THREAD_ID })).toBe("working");

    const thinking = {
      ...connected,
      activityByThread: { [THREAD_ID]: { label: "Active thinking…", state: "running" as const } },
    };
    expect(deriveAvatarState({ snapshot: thinking, threadId: THREAD_ID })).toBe("thinking");

    const speaking = { ...working, streamingByThread: { [THREAD_ID]: "Hello" } };
    expect(deriveAvatarState({ snapshot: speaking, threadId: THREAD_ID })).toBe("speaking");

    const failed = {
      ...speaking,
      activityByThread: { [THREAD_ID]: { label: "Failed", state: "failed" as const } },
    };
    expect(deriveAvatarState({ snapshot: failed, threadId: THREAD_ID })).toBe("error");
    expect(deriveAvatarState({ snapshot: connected, threadId: null, celebrate: true })).toBe("happy");
  });

  it("falls back to the idle clip, then the still", () => {
    const avatar = makeAvatar("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", true);
    expect(pickAvatarClip(avatar, "idle")).toEqual({
      videoUrl: "/idle.mp4",
      posterUrl: "/anchor.png",
      isFallback: false,
    });
    // working is still generating: show idle meanwhile
    expect(pickAvatarClip(avatar, "working").videoUrl).toBe("/idle.mp4");
    const noClips = { ...avatar, clips: [] };
    expect(pickAvatarClip(noClips, "working")).toEqual({
      videoUrl: null,
      posterUrl: avatar.anchorUrl,
      isFallback: true,
    });
  });
});

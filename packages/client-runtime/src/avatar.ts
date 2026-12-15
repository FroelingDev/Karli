import type { Avatar, AvatarClip, AvatarState } from "@karli/protocol";
import type { KarliStateSnapshot } from "./store.js";

/** Lower index wins when several signals are true at once. */
const PRIORITY: AvatarState[] = [
  "error",
  "listening", // waiting on the user (approval)
  "speaking",
  "working",
  "thinking",
  "connecting",
  "happy",
  "idle",
  "sleeping",
];

export interface AvatarStateInputs {
  snapshot: KarliStateSnapshot;
  threadId: string | null;
  /** Set briefly by the client after a turn completes or the user pets the avatar. */
  celebrate?: boolean;
  /** No activity for a long time. */
  dormant?: boolean;
}

/** Maps what Karli is doing right now onto one avatar state. Shared by desktop and mobile. */
export function deriveAvatarState({ snapshot, threadId, celebrate, dormant }: AvatarStateInputs): AvatarState {
  const candidates = new Set<AvatarState>();
  if (snapshot.connectionState === "connecting" || snapshot.connectionState === "reconnecting") {
    candidates.add("connecting");
  }
  if (snapshot.connectionState === "disconnected") candidates.add("sleeping");

  if (threadId) {
    const activity = snapshot.activityByThread[threadId];
    if (activity?.state === "failed") candidates.add("error");
    if (Object.values(snapshot.pendingApprovals).some((a) => a.threadId === threadId)) {
      candidates.add("listening");
    }
    if (snapshot.streamingByThread[threadId]) candidates.add("speaking");
    if (activity?.state === "running") {
      const label = activity.label.toLowerCase();
      const isMakingOrThinking =
        label.includes("think") ||
        label.includes("plan") ||
        label.includes("analyz") ||
        label.includes("reason") ||
        label.includes("creat") ||
        label.includes("mak") ||
        label.includes("design") ||
        label.includes("generat") ||
        label.includes("artifact") ||
        label.includes("build");
      candidates.add(isMakingOrThinking ? "thinking" : "working");
    }
  }
  if (celebrate) candidates.add("happy");
  if (dormant) candidates.add("sleeping");
  candidates.add("idle");
  return PRIORITY.find((state) => candidates.has(state)) ?? "idle";
}

export function getActiveAvatar(snapshot: KarliStateSnapshot): Avatar | null {
  return Object.values(snapshot.avatarsById).find((a) => a.isActive) ?? null;
}

/**
 * The clip to show for a state. Falls back to idle, then to the still, so a pack
 * that is still generating is usable right away.
 */
export function pickAvatarClip(avatar: Avatar, state: AvatarState): {
  videoUrl: string | null;
  posterUrl: string | null;
  isFallback: boolean;
} {
  const ready = (clip?: AvatarClip) => (clip?.status === "ready" && clip.videoUrl ? clip : undefined);
  const exact = avatar.clips.find((c) => c.state === state);
  const clip = ready(exact) ?? ready(avatar.clips.find((c) => c.state === "idle"));
  return {
    videoUrl: clip?.videoUrl ?? null,
    posterUrl: clip?.posterUrl ?? exact?.posterUrl ?? avatar.anchorUrl,
    isFallback: !clip,
  };
}

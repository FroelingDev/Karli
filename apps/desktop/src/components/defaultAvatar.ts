import { AvatarStateSchema, DEFAULT_AVATAR_SPEC, type Avatar, type AvatarState } from "@karli/protocol";

export const DEFAULT_KARLI_AVATAR_ID = "00000000-0000-4000-8000-000000000000";

const DEFAULT_ANCHOR_URL = "./avatars/default/anchor.webp";

const DEFAULT_POSTERS: Partial<Record<AvatarState, string>> = {
  working: "./avatars/default/keyframes/working.webp",
  thinking: "./avatars/default/keyframes/thinking.webp",
  happy: "./avatars/default/keyframes/happy.webp",
  sleeping: "./avatars/default/keyframes/sleeping.webp",
};

/**
 * Built-in default Karli character (stylized 3D hedgehog with round black glasses
 * and tilted deep red beret) with 9 seamless looping state clips generated via fal.ai.
 *
 * Ships bundled under apps/desktop/public/avatars/default/ so it renders and animates
 * immediately even before the host daemon connects.
 */
export const DEFAULT_KARLI_AVATAR: Avatar = {
  id: DEFAULT_KARLI_AVATAR_ID,
  spec: DEFAULT_AVATAR_SPEC,
  status: "ready",
  version: 1,
  candidates: [],
  anchorUrl: DEFAULT_ANCHOR_URL,
  clips: AvatarStateSchema.options.map((state) => ({
    state,
    status: "ready",
    videoUrl: `./avatars/default/clips/${state}.mp4`,
    posterUrl: DEFAULT_POSTERS[state] ?? DEFAULT_ANCHOR_URL,
    attempts: 1,
    error: null,
  })),
  isActive: true,
  provider: "fal:budget",
  spentUsd: 0.47,
  error: null,
  createdAt: "2026-12-15T00:00:00.000Z",
  updatedAt: "2026-12-15T00:00:00.000Z",
};

/**
 * Resolves either a daemon-hosted avatar media path (/api/avatars/...) or a
 * bundled static/external URL (./avatars/..., https://..., data:...).
 */
export function resolveAvatarAssetUrl(url: string | null | undefined, daemonUrl: string): string | null {
  if (!url) return null;
  if (url.startsWith("/api/")) {
    return `${daemonUrl}${url}`;
  }
  return url;
}

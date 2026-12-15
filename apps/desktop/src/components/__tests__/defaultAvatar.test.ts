import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { AvatarStateSchema } from "@karli/protocol";
import { describe, expect, it } from "vitest";
import { DEFAULT_KARLI_AVATAR, resolveAvatarAssetUrl } from "../defaultAvatar.js";
import { computeSyncedClipTime, getClipEpochMs, resetAvatarSyncClock } from "../KarliAvatar.js";

const PUBLIC_DIR = resolve(import.meta.dirname, "../../../public");

describe("DEFAULT_KARLI_AVATAR", () => {
  it("provides a ready default hedgehog pack with bundled videos for every state", () => {
    expect(DEFAULT_KARLI_AVATAR.spec.name).toBe("Karli");
    expect(DEFAULT_KARLI_AVATAR.spec.description.toLowerCase()).toContain("hedgehog");
    expect(DEFAULT_KARLI_AVATAR.spec.description.toLowerCase()).toContain("glasses");
    expect(DEFAULT_KARLI_AVATAR.anchorUrl).toBe("./avatars/default/anchor.webp");
    expect(DEFAULT_KARLI_AVATAR.clips.map((c) => c.state)).toEqual(AvatarStateSchema.options);

    expect(existsSync(resolve(PUBLIC_DIR, "avatars/default/anchor.webp"))).toBe(true);
    for (const clip of DEFAULT_KARLI_AVATAR.clips) {
      expect(clip.status).toBe("ready");
      expect(clip.videoUrl).toBe(`./avatars/default/clips/${clip.state}.mp4`);
      expect(existsSync(resolve(PUBLIC_DIR, clip.videoUrl!.replace(/^\.\//, "")))).toBe(true);
      expect(clip.posterUrl).toBeTruthy();
      expect(existsSync(resolve(PUBLIC_DIR, clip.posterUrl!.replace(/^\.\//, "")))).toBe(true);
    }
  });

  it("prefixes daemon API paths and keeps bundled static paths relative", () => {
    expect(resolveAvatarAssetUrl("/api/avatars/123/files/v1/anchor.png", "http://127.0.0.1:4821")).toBe(
      "http://127.0.0.1:4821/api/avatars/123/files/v1/anchor.png",
    );
    expect(resolveAvatarAssetUrl("./avatars/default/clips/working.mp4", "http://127.0.0.1:4821")).toBe(
      "./avatars/default/clips/working.mp4",
    );
    expect(resolveAvatarAssetUrl(null, "http://127.0.0.1:4821")).toBeNull();
  });

  it("keeps multiple avatar instances synchronized on a shared clip clock", () => {
    resetAvatarSyncClock();
    const src = "./avatars/default/clips/idle.mp4";
    // First instance starts at t = 10_000 ms
    expect(getClipEpochMs(src, 10_000)).toBe(10_000);
    // Second instance mounts 1.75 s later on a 4 s loop -> jumps directly to 1.75 s
    expect(computeSyncedClipTime(src, 4, 11_750)).toBeCloseTo(1.75);
    // After 6.25 s total on a 4 s loop -> wraps cleanly to 2.25 s
    expect(computeSyncedClipTime(src, 4, 16_250)).toBeCloseTo(2.25);
  });
});

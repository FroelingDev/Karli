import * as React from "react";
import { pickAvatarClip } from "@karli/client-runtime";
import type { Avatar, AvatarState } from "@karli/protocol";
import { resolveAvatarAssetUrl } from "./defaultAvatar.js";

export interface KarliAvatarProps {
  avatar: Avatar | null;
  state: AvatarState;
  daemonUrl: string;
  size: number;
  /** Rendered when there is no avatar or poster available. */
  fallback: React.ReactNode;
  className?: string;
}

const IMMEDIATE_SWITCH_STATES = new Set<AvatarState>([
  "thinking",
  "working",
  "speaking",
  "listening",
  "happy",
  "error",
  "connecting",
]);

/**
 * Shared monotonic playback clock across all mounted KarliAvatar instances.
 *
 * Ensures that whenever multiple Karli avatars appear at the same time (for
 * example in sidebars, headers, chat hero, or Settings), every instance playing
 * the same clip stays locked to the exact same playback timestamp.
 */
const clipEpochMs = new Map<string, number>();
const activeVideosBySrc = new Map<string, Set<HTMLVideoElement>>();
const DRIFT_TOLERANCE_S = 0.06;
const SYNC_INTERVAL_MS = 750;
const GLOBAL_STILL_EPOCH_MS = typeof performance !== "undefined" ? performance.now() : 0;

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function getClipEpochMs(src: string, now = nowMs()): number {
  let epoch = clipEpochMs.get(src);
  if (epoch === undefined) {
    epoch = now;
    clipEpochMs.set(src, epoch);
  }
  return epoch;
}

export function computeSyncedClipTime(src: string, durationS: number, now = nowMs()): number {
  if (!Number.isFinite(durationS) || durationS <= 0) return 0;
  const elapsedS = Math.max(0, (now - getClipEpochMs(src, now)) / 1000);
  return elapsedS % durationS;
}

export function resetAvatarSyncClock(): void {
  clipEpochMs.clear();
  activeVideosBySrc.clear();
}

function syncVideoToSharedClock(video: HTMLVideoElement, src: string, force = false): void {
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  const target = computeSyncedClipTime(src, duration);
  const diff = Math.abs(video.currentTime - target);
  // Account for wrap-around near the loop seam so we don't thrash at duration -> 0.
  const wrappedDiff = Math.min(diff, Math.abs(duration - diff));
  if (force || wrappedDiff > DRIFT_TOLERANCE_S) {
    try {
      video.currentTime = target;
    } catch {
      // Ignore seek before media is seekable; loadeddata/play will resync.
    }
  }
}

let syncIntervalId: number | null = null;
let visibilityBound = false;

function syncAllActiveVideos(force = false): void {
  for (const [src, videos] of activeVideosBySrc.entries()) {
    for (const video of videos) {
      if (!video.paused && !video.ended && video.readyState >= 2) {
        syncVideoToSharedClock(video, src, force);
      }
    }
  }
}

function ensureSyncTicker(): void {
  if (typeof window === "undefined") return;
  if (syncIntervalId === null && activeVideosBySrc.size > 0) {
    syncIntervalId = window.setInterval(() => {
      syncAllActiveVideos(false);
    }, SYNC_INTERVAL_MS);
  }
  if (!visibilityBound && typeof document !== "undefined") {
    visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        syncAllActiveVideos(true);
      }
    });
  }
}

function registerSyncedVideo(src: string, video: HTMLVideoElement): () => void {
  getClipEpochMs(src);
  let set = activeVideosBySrc.get(src);
  if (!set) {
    set = new Set();
    activeVideosBySrc.set(src, set);
  }
  set.add(video);
  ensureSyncTicker();

  return () => {
    const current = activeVideosBySrc.get(src);
    if (!current) return;
    current.delete(video);
    if (current.size === 0) {
      activeVideosBySrc.delete(src);
      clipEpochMs.delete(src);
    }
    if (activeVideosBySrc.size === 0 && syncIntervalId !== null && typeof window !== "undefined") {
      window.clearInterval(syncIntervalId);
      syncIntervalId = null;
    }
  };
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  React.useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/**
 * Plays the active character's looping clip for the current agent state.
 *
 * - Every mounted instance playing the same clip shares a monotonic playback
 *   clock so multiple avatars on screen always move in frame-locked sync.
 * - Active agent states (thinking, working, speaking, listening, happy, error,
 *   connecting) swap immediately with the poster layered underneath for zero
 *   blank flash; returning to idle/sleeping waits cleanly for loop end.
 */
export function KarliAvatar({
  avatar,
  state,
  daemonUrl,
  size,
  fallback,
  className,
}: KarliAvatarProps): React.ReactElement {
  const reducedMotion = usePrefersReducedMotion();
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const wanted = avatar ? pickAvatarClip(avatar, state) : null;
  const wantedVideo = resolveAvatarAssetUrl(wanted?.videoUrl, daemonUrl);
  const poster = resolveAvatarAssetUrl(wanted?.posterUrl, daemonUrl);
  const [playing, setPlaying] = React.useState<string | null>(wantedVideo);
  const [videoReady, setVideoReady] = React.useState(false);
  const [videoFailed, setVideoFailed] = React.useState(false);
  const wantedRef = React.useRef(wantedVideo);
  wantedRef.current = wantedVideo;

  const stillPhaseDelay = React.useMemo(() => {
    const elapsedS = Math.max(0, (nowMs() - GLOBAL_STILL_EPOCH_MS) / 1000);
    return `-${elapsedS.toFixed(3)}s`;
  }, [state]);

  React.useEffect(() => {
    if (!wantedVideo) {
      setPlaying(null);
      setVideoReady(false);
      setVideoFailed(false);
      return;
    }
    if (!playing) {
      setPlaying(wantedVideo);
      setVideoReady(false);
      setVideoFailed(false);
      return;
    }
    if (playing !== wantedVideo && IMMEDIATE_SWITCH_STATES.has(state)) {
      setPlaying(wantedVideo);
      setVideoReady(false);
      setVideoFailed(false);
    }
  }, [playing, wantedVideo, state]);

  React.useEffect(() => {
    const video = videoRef.current;
    if (!video || !playing || reducedMotion || videoFailed) return;
    const unregister = registerSyncedVideo(playing, video);
    if (video.readyState >= 1) {
      syncVideoToSharedClock(video, playing, true);
    }
    return unregister;
  }, [playing, reducedMotion, videoFailed]);

  const handleVideoReady = React.useCallback(() => {
    const video = videoRef.current;
    if (video && playing) {
      syncVideoToSharedClock(video, playing, true);
      if (video.paused) {
        void video.play().catch(() => undefined);
      }
    }
    setVideoReady(true);
  }, [playing]);

  const onEnded = React.useCallback(() => {
    const next = wantedRef.current;
    if (next && next !== playing) {
      setPlaying(next);
      setVideoReady(false);
      setVideoFailed(false);
      return;
    }
    const video = videoRef.current;
    if (video && playing) {
      syncVideoToSharedClock(video, playing, true);
      void video.play().catch(() => undefined);
    }
  }, [playing]);

  const style: React.CSSProperties = { width: size, height: size };
  const label = avatar ? `${avatar.spec.name}, ${state}` : "Karli";

  if (!avatar || !poster) {
    return (
      <span className={className} style={style} aria-label={label} role="img">
        {fallback}
      </span>
    );
  }

  const showVideo = Boolean(playing && !reducedMotion && !videoFailed);
  const isStill = !showVideo || !videoReady;

  return (
    <span
      className={["karli-avatar", className].filter(Boolean).join(" ")}
      style={style}
      data-state={state}
      data-still={isStill ? "true" : "false"}
      aria-label={label}
      role="img"
    >
      <img
        className="karli-avatar-media karli-avatar-poster"
        src={poster}
        alt=""
        draggable={false}
        style={isStill && !reducedMotion ? { animationDelay: stillPhaseDelay } : undefined}
      />
      {showVideo && playing ? (
        <video
          ref={videoRef}
          className="karli-avatar-media karli-avatar-video"
          data-ready={videoReady ? "true" : "false"}
          src={playing}
          poster={poster}
          autoPlay
          muted
          playsInline
          preload="auto"
          onLoadedMetadata={() => {
            if (videoRef.current && playing) {
              syncVideoToSharedClock(videoRef.current, playing, true);
            }
          }}
          onLoadedData={handleVideoReady}
          onPlay={() => {
            if (videoRef.current && playing) {
              syncVideoToSharedClock(videoRef.current, playing, false);
            }
          }}
          onError={() => {
            setVideoFailed(true);
            setVideoReady(false);
          }}
          onEnded={onEnded}
          aria-hidden="true"
        />
      ) : null}
    </span>
  );
}

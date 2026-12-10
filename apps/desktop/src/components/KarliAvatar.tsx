import * as React from "react";
import { pickAvatarClip } from "@karli/client-runtime";
import type { Avatar, AvatarState } from "@karli/protocol";

export interface KarliAvatarProps {
  avatar: Avatar | null;
  state: AvatarState;
  daemonUrl: string;
  size: number;
  /** Rendered when there is no custom avatar (the built-in mark). */
  fallback: React.ReactNode;
  className?: string;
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
 * Plays the active character's clip for the current state.
 *
 * Every clip starts and ends on the same anchor pose, so we only switch clips
 * when the current one finishes a loop. The cut then lands on identical frames
 * and is invisible. Until a state's clip exists we show the idle clip, then the still.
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
  const wantedVideo = wanted?.videoUrl ? `${daemonUrl}${wanted.videoUrl}` : null;
  const poster = wanted?.posterUrl ? `${daemonUrl}${wanted.posterUrl}` : null;
  const [playing, setPlaying] = React.useState<string | null>(wantedVideo);
  const wantedRef = React.useRef(wantedVideo);
  wantedRef.current = wantedVideo;

  // Nothing playing yet (first clip just became ready): start right away.
  React.useEffect(() => {
    if (!playing && wantedVideo) setPlaying(wantedVideo);
    if (playing && !wantedVideo) setPlaying(null);
  }, [playing, wantedVideo]);

  const onEnded = React.useCallback(() => {
    const next = wantedRef.current;
    if (next && next !== playing) {
      setPlaying(next);
      return;
    }
    const video = videoRef.current;
    if (video) {
      video.currentTime = 0;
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

  return (
    <span
      className={["karli-avatar", className].filter(Boolean).join(" ")}
      style={style}
      data-state={state}
      data-still={!playing || reducedMotion ? "true" : "false"}
      aria-label={label}
      role="img"
    >
      {playing && !reducedMotion ? (
        <video
          ref={videoRef}
          className="karli-avatar-media"
          src={playing}
          poster={poster}
          autoPlay
          muted
          playsInline
          preload="auto"
          onEnded={onEnded}
          aria-hidden="true"
        />
      ) : (
        <img className="karli-avatar-media" src={poster} alt="" draggable={false} />
      )}
    </span>
  );
}

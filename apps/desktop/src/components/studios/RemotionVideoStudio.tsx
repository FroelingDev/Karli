import * as React from "react";
import type { Artifact } from "@karli/protocol";
import { Player, type PlayerRef } from "@remotion/player";
import { Check, DownloadSimple, FilmStrip, SlidersHorizontal } from "@phosphor-icons/react";
import { KarliMark } from "../KarliMark";
import { PillButton, PillMenuItem, PillMenuLabel, StudioTitlePill } from "./StudioTitlePill";
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export interface MotionScene {
  id: string;
  kicker: string;
  headline: string;
  sub: string;
  durationSec: number;
  accent: string;
  anim: "rise" | "zoom" | "slide";
}

const DEFAULT_SCENES: MotionScene[] = [
  {
    id: "sc-1",
    kicker: "INTRODUCING",
    headline: "Built Live in Karli",
    sub: "Programmatic motion graphics & video editing powered by Remotion.",
    durationSec: 4,
    accent: "#18b89b",
    anim: "rise",
  },
  {
    id: "sc-2",
    kicker: "COLLABORATE",
    headline: "Real-Time Team Studio",
    sub: "Whiteboards, Docs, Sheets, Design, Data & Video — synced live.",
    durationSec: 4,
    accent: "#2563eb",
    anim: "zoom",
  },
  {
    id: "sc-3",
    kicker: "LAUNCH NOW",
    headline: "Ship Faster Together",
    sub: "Edit scenes on the right or ask Karli to direct new clips.",
    durationSec: 4,
    accent: "#7c3aed",
    anim: "slide",
  },
];

const FPS = 30;

const SceneSlide: React.FC<{ scene: MotionScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 120 },
  });
  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });

  let transform = `translateY(${(1 - enter) * 32}px)`;
  if (scene.anim === "zoom") {
    transform = `scale(${0.86 + enter * 0.14})`;
  } else if (scene.anim === "slide") {
    transform = `translateX(${(1 - enter) * 48}px)`;
  }

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#0e1014",
        justifyContent: "center",
        alignItems: "center",
        padding: "8%",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif',
        color: "#f8fafc",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(circle at 50% 35%, ${scene.accent}55 0%, transparent 65%)`,
        }}
      />
      <div
        style={{
          position: "relative",
          zIndex: 2,
          textAlign: "center",
          maxWidth: "84%",
          opacity,
          transform,
          display: "flex",
          flexDirection: "column",
          gap: 18,
          alignItems: "center",
        }}
      >
        <span
          style={{
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: scene.accent,
          }}
        >
          {scene.kicker}
        </span>
        <h1
          style={{
            margin: 0,
            fontSize: 72,
            fontWeight: 750,
            letterSpacing: "-0.035em",
            lineHeight: 1.06,
          }}
        >
          {scene.headline}
        </h1>
        <p
          style={{
            margin: 0,
            fontSize: 30,
            lineHeight: 1.45,
            color: "rgba(248, 250, 252, 0.78)",
          }}
        >
          {scene.sub}
        </p>
      </div>
    </AbsoluteFill>
  );
};

const KarliMotionComposition: React.FC<{ scenes: MotionScene[] }> = ({ scenes }) => {
  let cursorFrame = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: "#0e1014" }}>
      {scenes.map((scene) => {
        const from = cursorFrame;
        const durationInFrames = Math.max(FPS, Math.round(scene.durationSec * FPS));
        cursorFrame += durationInFrames;
        return (
          <Sequence key={scene.id} from={from} durationInFrames={durationInFrames}>
            <SceneSlide scene={scene} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

export interface RemotionVideoStudioProps {
  artifact: Artifact;
  onStateChange: (artifactId: string, uiState: Record<string, unknown>) => void;
  onSendToKarli: (text: string) => void;
}

/**
 * Production Video Editing & Motion Graphics Studio powered by open-source Remotion Player.
 * Renders real 30fps spring/interpolated React motion scenes with timeline scrubbing,
 * loop, aspect ratio switching (16:9, 9:16, 1:1), live scene inspector, and Karli AI direction.
 */
export function RemotionVideoStudio({
  artifact,
  onStateChange,
  onSendToKarli,
}: RemotionVideoStudioProps): React.ReactElement {
  const playerRef = React.useRef<PlayerRef>(null);
  const [propsOpen, setPropsOpen] = React.useState(true);

  const scenes: MotionScene[] = React.useMemo(() => {
    const raw = artifact.uiState?.motionScenes;
    if (Array.isArray(raw) && raw.length > 0) return raw as MotionScene[];
    return DEFAULT_SCENES;
  }, [artifact.uiState?.motionScenes]);

  const aspect =
    (artifact.uiState?.motionAspect as "16:9" | "9:16" | "1:1" | undefined) ?? "16:9";
  const activeSceneId =
    typeof artifact.uiState?.activeSceneId === "string" &&
    scenes.some((s) => s.id === artifact.uiState?.activeSceneId)
      ? (artifact.uiState.activeSceneId as string)
      : scenes[0]!.id;

  const activeScene = scenes.find((s) => s.id === activeSceneId) ?? scenes[0]!;

  const dimensions =
    aspect === "9:16"
      ? { width: 720, height: 1280 }
      : aspect === "1:1"
        ? { width: 1080, height: 1080 }
        : { width: 1280, height: 720 };

  const totalFrames = Math.max(
    FPS,
    scenes.reduce((sum, s) => sum + Math.max(FPS, Math.round(s.durationSec * FPS)), 0),
  );

  const patchState = (patch: Record<string, unknown>) => {
    onStateChange(artifact.id, {
      ...artifact.uiState,
      ...patch,
    });
  };

  const patchActiveScene = (patch: Partial<MotionScene>) => {
    const next = scenes.map((s) => (s.id === activeScene.id ? { ...s, ...patch } : s));
    patchState({ motionScenes: next });
  };

  const seekToScene = (sceneIndex: number) => {
    let frameOffset = 0;
    for (let i = 0; i < sceneIndex; i += 1) {
      frameOffset += Math.max(FPS, Math.round(scenes[i]!.durationSec * FPS));
    }
    playerRef.current?.seekTo(frameOffset + 12);
    patchState({ activeSceneId: scenes[sceneIndex]!.id });
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ aspect, fps: FPS, scenes }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(artifact.title || "video").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.remotion.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="karli-native-studio karli-remotion-shell">
      <StudioTitlePill
        icon={<FilmStrip size={16} weight="duotone" color="#2b98b8" />}
        title={artifact.title || "Video"}
        meta={`${Math.round(totalFrames / FPS)}s · ${aspect}`}
        menu={(close) => (
          <>
            <PillMenuLabel>Shape</PillMenuLabel>
            {(
              [
                ["16:9", "16:9 Landscape"],
                ["9:16", "9:16 Vertical"],
                ["1:1", "1:1 Square"],
              ] as const
            ).map(([value, label]) => (
              <PillMenuItem
                key={value}
                checked={aspect === value}
                icon={aspect === value ? <Check size={15} /> : <span style={{ width: 15 }} />}
                onSelect={() => {
                  close();
                  patchState({ motionAspect: value });
                }}
              >
                {label}
              </PillMenuItem>
            ))}
            <div className="karli-pill-menu-sep" />
            <PillMenuItem
              icon={<DownloadSimple size={15} />}
              onSelect={() => {
                close();
                handleExportJson();
              }}
            >
              Export JSON
            </PillMenuItem>
            <PillMenuItem
              icon={<KarliMark size={15} />}
              onSelect={() => {
                close();
                onSendToKarli(
                  `Direct a crisp multi-scene video for "${artifact.title}" (${scenes.length} scenes currently, ${aspect} aspect ratio).`,
                );
              }}
            >
              Ask Karli to direct it
            </PillMenuItem>
          </>
        )}
        trailing={
          <PillButton label={propsOpen ? "Hide scene inspector" : "Show scene inspector"} active={propsOpen} onClick={() => setPropsOpen((p) => !p)}>
            <SlidersHorizontal size={16} />
          </PillButton>
        }
      />

      <div className="karli-remotion-main">
        <div className="karli-remotion-stage-col">
          <div className="karli-remotion-player-box" data-aspect={aspect}>
            <Player
              ref={playerRef}
              component={KarliMotionComposition}
              inputProps={{ scenes }}
              durationInFrames={totalFrames}
              fps={FPS}
              compositionWidth={dimensions.width}
              compositionHeight={dimensions.height}
              controls
              loop
              style={{
                width: "100%",
                height: "100%",
                borderRadius: 12,
                overflow: "hidden",
              }}
            />
          </div>

          <div className="karli-remotion-timeline">
            {scenes.map((sc, idx) => (
              <button
                key={sc.id}
                type="button"
                className="karli-remotion-clip"
                data-active={sc.id === activeScene.id ? "true" : "false"}
                onClick={() => seekToScene(idx)}
              >
                <span className="karli-remotion-clip-dot" style={{ background: sc.accent }} />
                <div className="karli-remotion-clip-copy">
                  <strong>
                    {idx + 1}. {sc.headline}
                  </strong>
                  <span>
                    {sc.durationSec}s · {sc.anim}
                  </span>
                </div>
              </button>
            ))}
            <button
              type="button"
              className="karli-remotion-add-clip"
              onClick={() => {
                const newSc: MotionScene = {
                  id: `sc-${Date.now()}`,
                  kicker: "NEW SCENE",
                  headline: `Scene ${scenes.length + 1}`,
                  sub: "Edit copy & timing on the right.",
                  durationSec: 4,
                  accent: "#18b89b",
                  anim: "rise",
                };
                patchState({
                  motionScenes: [...scenes, newSc],
                  activeSceneId: newSc.id,
                });
              }}
            >
              + Scene
            </button>
          </div>
        </div>

        {propsOpen ? (
          <aside className="karli-remotion-inspector">
            <div className="karli-remotion-inspector-head">
              <strong>Scene Inspector</strong>
              {scenes.length > 1 ? (
                <button
                  type="button"
                  className="karli-inspector-link-btn"
                  onClick={() => {
                    const next = scenes.filter((s) => s.id !== activeScene.id);
                    patchState({
                      motionScenes: next,
                      activeSceneId: next[0]!.id,
                    });
                  }}
                >
                  Delete
                </button>
              ) : null}
            </div>
            <label className="karli-remotion-field">
              <span>Kicker</span>
              <input
                value={activeScene.kicker}
                onChange={(e) => patchActiveScene({ kicker: e.target.value })}
              />
            </label>
            <label className="karli-remotion-field">
              <span>Headline</span>
              <input
                value={activeScene.headline}
                onChange={(e) => patchActiveScene({ headline: e.target.value })}
              />
            </label>
            <label className="karli-remotion-field">
              <span>Subtitle</span>
              <textarea
                rows={3}
                value={activeScene.sub}
                onChange={(e) => patchActiveScene({ sub: e.target.value })}
              />
            </label>
            <label className="karli-remotion-field">
              <span>Duration (seconds)</span>
              <input
                type="number"
                min={1}
                max={30}
                value={activeScene.durationSec}
                onChange={(e) =>
                  patchActiveScene({ durationSec: Math.max(1, Number(e.target.value)) })
                }
              />
            </label>
            <label className="karli-remotion-field">
              <span>Accent Color</span>
              <input
                type="color"
                value={activeScene.accent}
                onChange={(e) => patchActiveScene({ accent: e.target.value })}
              />
            </label>
            <label className="karli-remotion-field">
              <span>Animation</span>
              <select
                value={activeScene.anim}
                onChange={(e) =>
                  patchActiveScene({
                    anim: e.target.value as MotionScene["anim"],
                  })
                }
              >
                <option value="rise">Smooth Rise</option>
                <option value="zoom">Kinetic Zoom</option>
                <option value="slide">Editorial Slide</option>
              </select>
            </label>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

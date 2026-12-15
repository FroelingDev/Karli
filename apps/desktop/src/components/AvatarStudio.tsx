import * as React from "react";
import type {
  Avatar,
  AvatarCostEstimate,
  AvatarState,
  AvatarStyle,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { KarliAvatar } from "./KarliAvatar.js";
import { DEFAULT_KARLI_AVATAR } from "./defaultAvatar.js";
import { BrandGlassIcon, CheckGlassIcon, ResetGlassIcon, TrashGlassIcon } from "./GlassIcons.js";

const STYLES: Array<{ id: AvatarStyle; label: string }> = [
  { id: "photoreal", label: "Realistic" },
  { id: "stylized-3d", label: "3D animated" },
  { id: "plush", label: "Plush toy" },
  { id: "clay", label: "Clay" },
];

const STATE_LABELS: Record<AvatarState, string> = {
  idle: "Idle",
  thinking: "Thinking",
  working: "Working",
  speaking: "Speaking",
  listening: "Listening",
  happy: "Happy",
  sleeping: "Sleeping",
  error: "Error",
  connecting: "Connecting",
};

const IN_PROGRESS = new Set<Avatar["status"]>(["drafting", "choosing", "animating"]);

function formatUsd(value: number): string {
  if (value === 0) return "free";
  if (value < 0.01) return "under 1¢";
  return `$${value.toFixed(2)}`;
}

export interface AvatarStudioProps {
  daemonUrl: string;
  avatars: Avatar[];
  onOpenSecrets: () => void;
}

/** Settings → Character: describe a character, pick a still, watch the states animate. */
export function AvatarStudio({ daemonUrl, avatars, onOpenSecrets }: AvatarStudioProps): React.ReactElement {
  const sorted = React.useMemo(
    () => [...avatars].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [avatars],
  );
  const active = sorted.find((a) => a.isActive) ?? null;
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  const focused =
    sorted.find((a) => a.id === focusedId) ?? sorted.find((a) => IN_PROGRESS.has(a.status)) ?? null;

  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [style, setStyle] = React.useState<AvatarStyle>("photoreal");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<{ message: string; needsKey: boolean } | null>(null);
  const [estimate, setEstimate] = React.useState<AvatarCostEstimate | null>(null);

  const call = React.useCallback(
    async (path: string, init?: RequestInit): Promise<{ avatar?: Avatar } | null> => {
      setError(null);
      const resp = await fetch(`${daemonUrl}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json" },
      });
      const body = (await resp.json().catch(() => ({}))) as {
        avatar?: Avatar;
        estimate?: AvatarCostEstimate;
        error?: string;
        code?: string;
      };
      if (!resp.ok) {
        setError({
          message: body.error ?? `Request failed (${resp.status})`,
          needsKey: body.code === "AVATAR_PROVIDER_UNAVAILABLE",
        });
        return null;
      }
      return body;
    },
    [daemonUrl],
  );

  React.useEffect(() => {
    let cancelled = false;
    fetch(`${daemonUrl}/api/avatars/estimate`)
      .then(async (resp) => {
        const body = (await resp.json()) as { estimate?: AvatarCostEstimate };
        if (!cancelled && body.estimate) setEstimate(body.estimate);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [daemonUrl]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || description.trim().length < 3) return;
    setBusy(true);
    try {
      const result = await call("/api/avatars", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), description: description.trim(), style }),
      });
      if (result?.avatar) {
        setFocusedId(result.avatar.id);
        setName("");
        setDescription("");
      }
    } finally {
      setBusy(false);
    }
  };

  const readyCount = focused?.clips.filter((c) => c.status === "ready").length ?? 0;

  return (
    <div className="karli-t3-section">
      <div className="karli-t3-section-row">
        <h3 className="karli-t3-section-heading">Character</h3>
        {estimate ? (
          <span className="karli-provider-status-pill" data-ready="true">
            <span>
              Full pack {formatUsd(estimate.fullPackUsd)} · {estimate.provider}
            </span>
          </span>
        ) : null}
      </div>

      <div className="karli-t3-card">
        <div className="karli-t3-row">
          <div className="karli-avatar-current">
            <KarliAvatar
              avatar={active ?? DEFAULT_KARLI_AVATAR}
              state="idle"
              daemonUrl={daemonUrl}
              size={72}
              className="karli-avatar-frame karli-avatar-frame-circle"
              fallback={<BrandGlassIcon size={30} />}
            />
            <div className="karli-t3-row-copy">
              <strong>{active ? active.spec.name : "Karli (default)"}</strong>
              <span>
                {active
                  ? active.spec.description
                  : "The built-in hedgehog. Create your own character below."}
              </span>
            </div>
          </div>
          {active ? (
            <Button
              className="karli-glass-btn karli-glass-pill"
              onClick={() => void call("/api/avatars/default", { method: "POST" })}
            >
              <ResetGlassIcon size={13} />
              Use default
            </Button>
          ) : null}
        </div>
      </div>

      <div className="karli-t3-card">
        <form className="karli-t3-row karli-t3-row-stacked" onSubmit={create}>
          <div className="karli-t3-row-copy">
            <strong>Create a character</strong>
            <span>
              Describe it and Karli draws four options. Pick one and it animates every state:
              thinking, working, speaking, sleeping and more.
            </span>
          </div>
          <Input
            aria-label="Character name"
            placeholder="Name (e.g. Pip)"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            className="karli-input"
            required
          />
          <textarea
            aria-label="Character description"
            className="karli-input karli-avatar-description"
            placeholder="What is it? e.g. a tiny otter in a yellow raincoat with round glasses"
            value={description}
            maxLength={400}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
          <div className="karli-avatar-style-row" role="radiogroup" aria-label="Style">
            {STYLES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={style === item.id}
                className="karli-avatar-style-chip"
                data-active={style === item.id ? "true" : "false"}
                onClick={() => setStyle(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="karli-avatar-form-footer">
            <span className="karli-avatar-hint">
              {estimate
                ? `Four options cost ${formatUsd(estimate.candidatesUsd)}; animating all states about ${formatUsd(
                    estimate.fullPackUsd - estimate.candidatesUsd,
                  )}.`
                : null}
            </span>
            <Button
              type="submit"
              className="karli-glass-primary-btn karli-glass-pill"
              disabled={busy || !name.trim() || description.trim().length < 3}
            >
              {busy ? "Starting…" : "Generate options"}
            </Button>
          </div>
          {error ? (
            <div className="karli-avatar-error" role="alert">
              <span>{error.message}</span>
              {error.needsKey ? (
                <Button className="karli-glass-btn karli-glass-pill" onClick={onOpenSecrets}>
                  Open Secrets
                </Button>
              ) : null}
            </div>
          ) : null}
        </form>
      </div>

      {focused ? (
        <div className="karli-t3-card">
          <div className="karli-t3-row karli-t3-row-stacked">
            <div className="karli-t3-section-row">
              <div className="karli-t3-row-copy">
                <strong>{focused.spec.name}</strong>
                <span>
                  {focused.status === "drafting" && "Drawing four options…"}
                  {focused.status === "choosing" && "Pick the one you like. You can try again for new options."}
                  {focused.status === "animating" && `Animating states · ${readyCount} of ${focused.clips.length} ready`}
                  {focused.status === "ready" && `All states done · spent ${formatUsd(focused.spentUsd)}`}
                  {focused.status === "failed" && (focused.error ?? "Generation failed.")}
                </span>
              </div>
              {focused.status === "choosing" || focused.status === "failed" ? (
                <Button
                  className="karli-glass-btn karli-glass-pill"
                  onClick={() => void call(`/api/avatars/${focused.id}/redraft`, { method: "POST", body: "{}" })}
                >
                  <ResetGlassIcon size={13} />
                  Try again
                </Button>
              ) : null}
            </div>

            {focused.status === "drafting" || focused.status === "choosing" ? (
              <div className="karli-avatar-candidates">
                {(focused.status === "drafting" ? [0, 1, 2, 3] : focused.candidates).map((candidate) =>
                  typeof candidate === "number" ? (
                    <div key={candidate} className="karli-avatar-candidate" data-loading="true" />
                  ) : (
                    <button
                      key={candidate.id}
                      type="button"
                      className="karli-avatar-candidate"
                      aria-label={`Use option ${Number(candidate.id) + 1}`}
                      onClick={() =>
                        void call(`/api/avatars/${focused.id}/select`, {
                          method: "POST",
                          body: JSON.stringify({ candidateId: candidate.id }),
                        })
                      }
                    >
                      <img src={`${daemonUrl}${candidate.imageUrl}`} alt="" draggable={false} />
                    </button>
                  ),
                )}
              </div>
            ) : null}

            {focused.clips.length > 0 ? (
              <div className="karli-avatar-states">
                {focused.clips.map((clip) => (
                  <div key={clip.state} className="karli-avatar-state" data-status={clip.status}>
                    <KarliAvatar
                      avatar={clip.status === "ready" ? focused : null}
                      state={clip.state}
                      daemonUrl={daemonUrl}
                      size={56}
                      className="karli-avatar-frame"
                      fallback={
                        clip.posterUrl ? (
                          <img
                            className="karli-avatar-media"
                            src={`${daemonUrl}${clip.posterUrl}`}
                            alt=""
                            draggable={false}
                          />
                        ) : null
                      }
                    />
                    <span className="karli-avatar-state-label">{STATE_LABELS[clip.state]}</span>
                    {clip.status === "fallback" ? (
                      <button
                        type="button"
                        className="karli-avatar-state-retry"
                        title={clip.error ?? "Failed"}
                        onClick={() =>
                          void call(`/api/avatars/${focused.id}/clips/${clip.state}/regenerate`, {
                            method: "POST",
                          })
                        }
                      >
                        Retry
                      </button>
                    ) : (
                      <span className="karli-avatar-state-status">
                        {clip.status === "ready" ? <CheckGlassIcon size={11} /> : clip.status === "generating" ? "…" : ""}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {sorted.length > 0 ? (
        <div className="karli-t3-card">
          {sorted.map((avatar) => (
            <div key={avatar.id} className="karli-t3-row">
              <button
                type="button"
                className="karli-avatar-list-item"
                onClick={() => setFocusedId(avatar.id)}
              >
                <KarliAvatar
                  avatar={avatar.anchorUrl ? avatar : null}
                  state="idle"
                  daemonUrl={daemonUrl}
                  size={34}
                  className="karli-avatar-frame"
                  fallback={<BrandGlassIcon size={16} />}
                />
                <div className="karli-t3-row-copy">
                  <strong>{avatar.spec.name}</strong>
                  <span>
                    {avatar.isActive ? "In use · " : ""}
                    {avatar.status} · {formatUsd(avatar.spentUsd)}
                  </span>
                </div>
              </button>
              <div className="karli-t3-model-actions">
                {!avatar.isActive && avatar.anchorUrl ? (
                  <Button
                    className="karli-glass-btn karli-glass-pill"
                    onClick={() => void call(`/api/avatars/${avatar.id}/activate`, { method: "POST" })}
                  >
                    Use
                  </Button>
                ) : null}
                <Button
                  className="karli-glass-icon-btn"
                  aria-label={`Delete ${avatar.spec.name}`}
                  onClick={() => void call(`/api/avatars/${avatar.id}`, { method: "DELETE" })}
                >
                  <TrashGlassIcon size={14} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

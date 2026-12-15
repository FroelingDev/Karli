import { readFileSync } from "node:fs";
import {
  AvatarStateSchema,
  type Avatar,
  type AvatarClip,
  type AvatarCostEstimate,
  type AvatarSpec,
  type AvatarState,
} from "@karli/protocol";
import {
  AVATAR_NEGATIVE_PROMPT,
  AVATAR_STATE_PLANS,
  buildMotionPrompt,
  buildStillPrompt,
} from "./prompts.js";
import {
  clipCostUsd,
  extensionFor,
  mimeForPath,
  type AvatarGenerationProvider,
  type AvatarMedia,
} from "./provider.js";
import type { AvatarStore } from "./store.js";

export const CANDIDATE_COUNT = 4;
export const MAX_CLIP_ATTEMPTS = 3;
const CLIP_CONCURRENCY = 2;

export interface AvatarPipelineOptions {
  store: AvatarStore;
  /** Returns the provider to use, or throws AvatarProviderUnavailableError. */
  resolveProvider: (preferredId?: string) => AvatarGenerationProvider;
  onUpdate: (avatar: Avatar) => void;
  onDelete?: (avatarId: string) => void;
  log?: (message: string) => void;
}

export function estimateAvatarCost(provider: AvatarGenerationProvider): AvatarCostEstimate {
  const { pricing } = provider;
  const stateCost = (state: AvatarState) => {
    const plan = AVATAR_STATE_PLANS[state];
    return clipCostUsd(pricing, plan.durationS) + (plan.keyframeEdit ? pricing.editUsd : 0);
  };
  const states = AvatarStateSchema.options;
  const required: AvatarState[] = ["idle", "thinking", "working", "speaking"];
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const fullStates = states.reduce((sum, s) => sum + stateCost(s), 0);
  return {
    provider: provider.id,
    candidatesUsd: round(pricing.stillUsd * CANDIDATE_COUNT),
    perStateUsd: round(clipCostUsd(pricing, AVATAR_STATE_PLANS.idle.durationS)),
    requiredPackUsd: round(
      pricing.stillUsd * CANDIDATE_COUNT + required.reduce((sum, s) => sum + stateCost(s), 0),
    ),
    fullPackUsd: round(pricing.stillUsd * CANDIDATE_COUNT + fullStates),
    notes: [
      ...(pricing.notes ?? []),
      `Retries can add up to ${MAX_CLIP_ATTEMPTS - 1} extra clips per state when a clip fails.`,
    ],
  };
}

function pendingClip(state: AvatarState, posterUrl: string | null): AvatarClip {
  return { state, status: "pending", videoUrl: null, posterUrl, attempts: 0, error: null };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Runs the avatar flow:
 *   describe -> 4 candidate stills -> user picks the anchor -> one looping clip per state.
 * Each clip uses the anchor (or an edited keyframe of it) as both first and last
 * frame, so every clip starts and ends on the same pose and state switches are seamless.
 */
export class AvatarPipeline {
  private readonly controllers = new Map<string, AbortController>();
  private readonly running = new Map<string, Promise<void>>();

  constructor(private readonly options: AvatarPipelineOptions) {}

  private get store(): AvatarStore {
    return this.options.store;
  }

  private emit(id: string): Avatar | null {
    const avatar = this.store.get(id);
    if (avatar) this.options.onUpdate(avatar);
    return avatar;
  }

  private controllerFor(id: string): AbortController {
    let controller = this.controllers.get(id);
    if (!controller || controller.signal.aborted) {
      controller = new AbortController();
      this.controllers.set(id, controller);
    }
    return controller;
  }

  private cancel(id: string): void {
    this.controllers.get(id)?.abort();
    this.controllers.delete(id);
  }

  /** Resolves when all background work for this avatar has settled (used by tests). */
  async idle(id: string): Promise<void> {
    while (this.running.has(id)) {
      await this.running.get(id);
    }
  }

  private track(id: string, work: Promise<void>): void {
    const tracked = work.finally(() => {
      if (this.running.get(id) === tracked) this.running.delete(id);
    });
    this.running.set(id, tracked);
  }

  /** Creates an avatar and starts generating candidate stills in the background. */
  create(spec: AvatarSpec): Avatar {
    const provider = this.options.resolveProvider();
    const avatar = this.store.create(spec, provider.id);
    this.track(avatar.id, this.draft(avatar.id, provider, avatar.version));
    this.options.onUpdate(avatar);
    return avatar;
  }

  /** Throws away the current candidates and anchor and drafts a new set. */
  redraft(id: string, spec?: AvatarSpec): Avatar | null {
    const current = this.store.get(id);
    if (!current) return null;
    this.cancel(id);
    const provider = this.options.resolveProvider();
    const version = current.version + 1;
    const avatar = this.store.update(id, {
      spec: spec ?? current.spec,
      status: "drafting",
      version,
      candidates: [],
      anchorPath: null,
      clips: [],
      provider: provider.id,
      error: null,
    })!;
    this.track(id, this.draft(id, provider, version));
    this.options.onUpdate(avatar);
    return avatar;
  }

  private isCurrent(id: string, version: number): boolean {
    return this.store.get(id)?.version === version;
  }

  private async draft(
    id: string,
    provider: AvatarGenerationProvider,
    version: number,
  ): Promise<void> {
    const signal = this.controllerFor(id).signal;
    const avatar = this.store.get(id);
    if (!avatar) return;
    try {
      const stills = await provider.generateStills({
        prompt: buildStillPrompt(avatar.spec),
        count: CANDIDATE_COUNT,
        signal,
      });
      if (!this.isCurrent(id, version)) return;
      this.store.addSpend(id, provider.pricing.stillUsd * stills.length);
      const candidates = stills.map((still, i) => {
        const rel = `v${version}/candidates/${i}.${extensionFor(still.mimeType)}`;
        this.store.writeFile(id, rel, still.data);
        return { id: String(i), imageUrl: this.store.fileUrl(id, rel), seed: still.seed };
      });
      this.store.update(id, { status: "choosing", candidates, error: null });
    } catch (err) {
      if (!this.isCurrent(id, version)) return;
      this.options.log?.(`[avatars] drafting ${id} failed: ${errorMessage(err)}`);
      this.store.update(id, { status: "failed", error: errorMessage(err) });
    }
    this.emit(id);
  }

  /**
   * Locks in a candidate as the anchor, makes the avatar active right away
   * (the still shows instantly) and starts animating every state.
   */
  select(id: string, candidateId: string): Avatar | null {
    const avatar = this.store.get(id);
    if (!avatar) return null;
    const candidate = avatar.candidates.find((c) => c.id === candidateId);
    if (!candidate) throw new Error(`Unknown candidate "${candidateId}"`);
    this.cancel(id);

    const candidateRel = candidate.imageUrl.split(`/api/avatars/${id}/files/`)[1]!;
    const candidatePath = this.store.resolveFile(id, candidateRel);
    if (!candidatePath) throw new Error("Candidate image is missing");
    // A new anchor gets a new version so stale clips and keyframes are never reused.
    const version = avatar.version + 1;
    const anchorRel = `v${version}/anchor.${candidateRel.split(".").pop()}`;
    this.store.writeFile(id, anchorRel, readFileSync(candidatePath));
    const anchorUrl = this.store.fileUrl(id, anchorRel);

    this.store.update(id, {
      status: "animating",
      version,
      anchorPath: anchorRel,
      clips: AvatarStateSchema.options.map((state) => pendingClip(state, anchorUrl)),
      error: null,
    });
    this.store.setActive(id);
    this.startAnimating(id);
    return this.emit(id);
  }

  /** Re-generates one state's clip (e.g. after it drifted or fell back). */
  regenerateClip(id: string, state: AvatarState): Avatar | null {
    const avatar = this.store.get(id);
    if (!avatar?.anchorUrl) return null;
    this.patchClip(id, state, { status: "pending", attempts: 0, error: null });
    this.store.update(id, { status: "animating" });
    if (!this.running.has(id)) this.startAnimating(id);
    return this.emit(id);
  }

  activate(id: string): Avatar | null {
    const avatar = this.store.get(id);
    if (!avatar?.anchorUrl) return null;
    this.store.setActive(id);
    return this.emit(id);
  }

  delete(id: string): boolean {
    this.cancel(id);
    const ok = this.store.delete(id);
    if (ok) this.options.onDelete?.(id);
    return ok;
  }

  /** Goes back to the built-in character. */
  useDefault(): void {
    const active = this.store.getActive();
    this.store.clearActive();
    if (active) this.emit(active.id);
  }

  /** Picks up work interrupted by a daemon restart. */
  resume(): void {
    for (const avatar of this.store.list()) {
      if (avatar.status === "drafting") {
        this.store.update(avatar.id, {
          status: "failed",
          error: "Interrupted before the candidates finished. Generate again.",
        });
      } else if (avatar.status === "animating") {
        for (const clip of avatar.clips) {
          if (clip.status === "generating") this.patchClip(avatar.id, clip.state, { status: "pending" });
        }
        try {
          this.startAnimating(avatar.id);
        } catch (err) {
          this.store.update(avatar.id, { error: errorMessage(err) });
        }
      }
    }
  }

  private patchClip(id: string, state: AvatarState, patch: Partial<AvatarClip>): void {
    // Synchronous read-modify-write: safe because node:sqlite is synchronous.
    const avatar = this.store.get(id);
    if (!avatar) return;
    const clips = avatar.clips.map((clip) => (clip.state === state ? { ...clip, ...patch } : clip));
    this.store.update(id, { clips });
  }

  private startAnimating(id: string): void {
    const avatar = this.store.get(id)!;
    const provider = this.options.resolveProvider(avatar.provider);
    if (provider.id !== avatar.provider) this.store.update(id, { provider: provider.id });
    this.track(id, this.animateAll(id, provider, avatar.version));
  }

  private async animateAll(
    id: string,
    provider: AvatarGenerationProvider,
    version: number,
  ): Promise<void> {
    const signal = this.controllerFor(id).signal;
    const nextState = (): AvatarState | null => {
      const avatar = this.store.get(id);
      if (!avatar || avatar.version !== version || signal.aborted) return null;
      const clip = avatar.clips.find((c) => c.status === "pending");
      if (!clip) return null;
      this.patchClip(id, clip.state, { status: "generating" });
      this.emit(id);
      return clip.state;
    };
    const worker = async () => {
      for (let state = nextState(); state; state = nextState()) {
        await this.animateState(id, provider, version, state, signal);
      }
    };
    const hasPending = () =>
      this.isCurrent(id, version) &&
      !signal.aborted &&
      this.store.get(id)!.clips.some((c) => c.status === "pending");
    do {
      await Promise.all(Array.from({ length: CLIP_CONCURRENCY }, worker));
    } while (hasPending());

    if (!this.isCurrent(id, version) || signal.aborted) return;
    const avatar = this.store.get(id)!;
    if (avatar.clips.every((c) => c.status === "ready" || c.status === "fallback")) {
      this.store.update(id, { status: "ready" });
      this.emit(id);
    }
  }

  private async keyframeFor(
    id: string,
    provider: AvatarGenerationProvider,
    version: number,
    state: AvatarState,
    anchor: AvatarMedia,
    signal: AbortSignal,
  ): Promise<{ media: AvatarMedia; rel: string | null }> {
    const plan = AVATAR_STATE_PLANS[state];
    if (!plan.keyframeEdit) return { media: anchor, rel: null };
    for (const ext of ["png", "jpg", "webp"]) {
      const rel = `v${version}/keyframes/${state}.${ext}`;
      const full = this.store.resolveFile(id, rel);
      if (full && this.store.fileExists(id, rel)) {
        return { media: { data: readFileSync(full), mimeType: mimeForPath(rel) }, rel };
      }
    }
    const edited = await provider.editImage({ image: anchor, prompt: plan.keyframeEdit, signal });
    this.store.addSpend(id, provider.pricing.editUsd);
    const rel = `v${version}/keyframes/${state}.${extensionFor(edited.mimeType)}`;
    this.store.writeFile(id, rel, edited.data);
    return { media: edited, rel };
  }

  private async animateState(
    id: string,
    provider: AvatarGenerationProvider,
    version: number,
    state: AvatarState,
    signal: AbortSignal,
  ): Promise<void> {
    const avatar = this.store.get(id);
    if (!avatar) return;
    const anchorRel = avatar.anchorUrl?.split(`/api/avatars/${id}/files/`)[1];
    const anchorPath = anchorRel ? this.store.resolveFile(id, anchorRel) : null;
    if (!anchorPath) {
      this.patchClip(id, state, { status: "fallback", error: "Anchor image is missing" });
      return;
    }
    const anchor: AvatarMedia = {
      data: readFileSync(anchorPath),
      mimeType: mimeForPath(anchorPath),
    };
    const plan = AVATAR_STATE_PLANS[state];
    let attempts = avatar.clips.find((c) => c.state === state)?.attempts ?? 0;
    let lastError: string | null = null;

    while (attempts < MAX_CLIP_ATTEMPTS) {
      attempts += 1;
      try {
        const keyframe = await this.keyframeFor(id, provider, version, state, anchor, signal);
        const video = await provider.animate({
          firstFrame: keyframe.media,
          lastFrame: keyframe.media,
          prompt: buildMotionPrompt(avatar.spec, plan),
          negativePrompt: AVATAR_NEGATIVE_PROMPT,
          durationS: plan.durationS,
          signal,
        });
        if (!this.isCurrent(id, version) || signal.aborted) return;
        this.store.addSpend(id, clipCostUsd(provider.pricing, plan.durationS));
        const clipRel = `v${version}/clips/${state}.${extensionFor(video.mimeType)}`;
        this.store.writeFile(id, clipRel, video.data);
        this.patchClip(id, state, {
          status: "ready",
          attempts,
          error: null,
          videoUrl: this.store.fileUrl(id, clipRel),
          posterUrl: keyframe.rel ? this.store.fileUrl(id, keyframe.rel) : avatar.anchorUrl,
        });
        this.emit(id);
        return;
      } catch (err) {
        if (!this.isCurrent(id, version) || signal.aborted) return;
        lastError = errorMessage(err);
        this.options.log?.(`[avatars] ${id} ${state} attempt ${attempts} failed: ${lastError}`);
        this.patchClip(id, state, { attempts, error: lastError });
        if ((err as { retryable?: boolean })?.retryable === false) {
          break;
        }
      }
    }
    this.patchClip(id, state, { status: "fallback", attempts, error: lastError });
    this.emit(id);
  }
}

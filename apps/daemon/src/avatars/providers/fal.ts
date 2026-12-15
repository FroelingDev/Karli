import {
  toDataUri,
  type AnimateRequest,
  type AvatarGenerationProvider,
  type AvatarMedia,
  type AvatarProviderPricing,
  type EditImageRequest,
  type GenerateStillsRequest,
  type GeneratedStill,
} from "../provider.js";

/**
 * fal.ai backend over its plain queue REST API (no SDK dependency).
 * Each preset names one endpoint per step and maps our request onto that
 * endpoint's input schema, so changing models is a one-line edit.
 */

interface FalStep<Req> {
  endpoint: string;
  input: (request: Req) => Record<string, unknown>;
}

export interface FalPreset {
  id: string;
  label: string;
  stills: FalStep<GenerateStillsRequest> & {
    /** Some endpoints cap num_images; we fan out when count exceeds it. */
    maxPerCall: number;
  };
  edit: FalStep<{ imageUri: string; prompt: string }>;
  video: FalStep<{
    firstUri: string;
    lastUri: string;
    prompt: string;
    negativePrompt: string;
    durationS: number;
  }>;
  pricing: AvatarProviderPricing;
}

export const FAL_PRESETS = {
  /**
   * Cheapest good stack (prices checked on fal.ai 2026-12-09):
   *   4 stills   meta/muse-image/text-to-image          ~$0.01 each
   *   2 edits    meta/muse-image/edit                    $0.01 each
   *   9 clips    wan/v2.2-a14b/image-to-video/turbo      $0.05 each at 480p, first+last frame
   *   => about $0.51 per full avatar
   */
  budget: {
    id: "fal:budget",
    label: "fal.ai budget (Muse Image + Wan 2.2 Turbo)",
    stills: {
      endpoint: "meta/muse-image/text-to-image",
      maxPerCall: 10,
      input: (r) => ({
        prompt: r.prompt,
        num_images: r.count,
        aspect_ratio: "1:1",
        output_format: "webp",
      }),
    },
    edit: {
      endpoint: "meta/muse-image/edit",
      input: (r) => ({
        prompt: r.prompt,
        image_urls: [r.imageUri],
        num_images: 1,
        aspect_ratio: "1:1",
        output_format: "webp",
      }),
    },
    video: {
      endpoint: "fal-ai/wan/v2.2-a14b/image-to-video/turbo",
      // Fixed ~5 s clip; no negative prompt or duration input on this endpoint.
      input: (r) => ({
        prompt: r.prompt,
        image_url: r.firstUri,
        end_image_url: r.lastUri,
        resolution: "480p",
        aspect_ratio: "1:1",
        video_quality: "high",
        enable_prompt_expansion: false,
      }),
    },
    pricing: {
      stillUsd: 0.01,
      editUsd: 0.01,
      videoUsdPerSecond: 0.01,
      videoUsdPerClip: 0.05,
      notes: [
        "fal.ai prices checked 2026-12-09 (Muse $0.01/image confirmed via the fal pricing API).",
      ],
    },
  },
  /**
   * Better motion and identity for ~3x the price:
   *   Muse stills, Nano Banana edits ($0.0398), MiniMax H3 Max Turbo at 480P ($0.025/s)
   *   => about $1.25 per full avatar
   */
  quality: {
    id: "fal:quality",
    label: "fal.ai quality (Muse Image + Nano Banana + MiniMax H3 Turbo)",
    stills: {
      endpoint: "meta/muse-image/text-to-image",
      maxPerCall: 10,
      input: (r) => ({
        prompt: r.prompt,
        num_images: r.count,
        aspect_ratio: "1:1",
        output_format: "webp",
      }),
    },
    edit: {
      endpoint: "fal-ai/nano-banana/edit",
      input: (r) => ({
        prompt: r.prompt,
        image_urls: [r.imageUri],
        num_images: 1,
        aspect_ratio: "1:1",
        output_format: "png",
      }),
    },
    video: {
      endpoint: "minimax/h3-max-turbo/image-to-video",
      input: (r) => ({
        prompt: r.prompt,
        image_url: r.firstUri,
        end_image_url: r.lastUri,
        duration: r.durationS,
        resolution: "480P",
        prompt_expansion_mode: "disabled",
      }),
    },
    pricing: {
      stillUsd: 0.01,
      editUsd: 0.0398,
      videoUsdPerSecond: 0.025,
      notes: ["fal.ai list prices checked 2026-12-09."],
    },
  },
} satisfies Record<string, FalPreset>;

export type FalPresetId = keyof typeof FAL_PRESETS;

const QUEUE_BASE = "https://queue.fal.run";
const POLL_MS = 1500;
const TIMEOUT_MS = 10 * 60 * 1000;

interface FalFile {
  url: string;
  content_type?: string;
}

export class FalRequestError extends Error {
  readonly retryable: boolean;
  readonly status: number;
  readonly requestId?: string;

  constructor(
    message: string,
    options: { status: number; retryable: boolean; requestId?: string },
  ) {
    super(message);
    this.name = "FalRequestError";
    this.status = options.status;
    this.retryable = options.retryable;
    this.requestId = options.requestId;
  }
}

/**
 * Validates that queue status/result URLs returned by fal stay on an HTTPS fal origin
 * before sending the Authorization header to them.
 */
export function assertFalQueueUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid fal queue URL: ${rawUrl}`);
  }
  if (
    parsed.protocol !== "https:" ||
    (parsed.hostname !== "queue.fal.run" &&
      !parsed.hostname.endsWith(".fal.run") &&
      !parsed.hostname.endsWith(".fal.ai"))
  ) {
    throw new Error(`Refusing non-fal queue URL origin: ${parsed.origin}`);
  }
  return parsed.toString();
}

function buildFalHttpError(
  endpoint: string,
  status: number,
  rawBody: string,
  requestId?: string,
): FalRequestError {
  let detail = rawBody.trim();
  try {
    const parsed = JSON.parse(rawBody) as { detail?: unknown; message?: unknown; error?: unknown };
    const extracted = parsed.detail ?? parsed.message ?? parsed.error;
    if (typeof extracted === "string" && extracted.trim()) {
      detail = extracted.trim();
    } else if (extracted !== undefined) {
      detail = JSON.stringify(extracted);
    }
  } catch {
    // Keep raw text detail.
  }

  if (status === 403) {
    if (/exhausted balance/i.test(detail)) {
      return new FalRequestError(
        `fal ${endpoint} failed (403): Exhausted balance. Top up credits at https://fal.ai/dashboard/usage-billing/credits.`,
        { status, retryable: false, requestId },
      );
    }
    return new FalRequestError(
      `fal ${endpoint} failed (403): ${detail || "Account access denied (do not retry until resolved in fal dashboard)."}`,
      { status, retryable: false, requestId },
    );
  }

  if (status === 401) {
    return new FalRequestError(
      `fal ${endpoint} failed (401): Invalid FAL_KEY. Check your key at https://fal.ai/dashboard/keys.`,
      { status, retryable: false, requestId },
    );
  }

  const suffix = requestId ? ` [request_id=${requestId}]` : "";
  return new FalRequestError(`fal ${endpoint} failed (${status})${suffix}: ${detail}`, {
    status,
    retryable: status === 429 || status >= 500,
    requestId,
  });
}

export class FalAvatarProvider implements AvatarGenerationProvider {
  readonly id: string;
  readonly label: string;
  readonly pricing: AvatarProviderPricing;

  constructor(
    private readonly apiKey: string,
    private readonly preset: FalPreset,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.id = preset.id;
    this.label = preset.label;
    this.pricing = preset.pricing;
  }

  private headers(): Record<string, string> {
    return { Authorization: `Key ${this.apiKey}`, "Content-Type": "application/json" };
  }

  /** Submits to the queue, validates fal queue URLs, polls until done and returns the result JSON. */
  async run(
    endpoint: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown> & { _requestId?: string }> {
    const submit = await this.fetchImpl(`${QUEUE_BASE}/${endpoint}`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(input),
      signal,
    });
    if (!submit.ok) {
      throw buildFalHttpError(endpoint, submit.status, await submit.text());
    }
    const queued = (await submit.json()) as {
      request_id?: string;
      status_url: string;
      response_url: string;
    };
    const requestId = typeof queued.request_id === "string" ? queued.request_id : undefined;
    const statusUrl = assertFalQueueUrl(queued.status_url);
    const responseUrl = assertFalQueueUrl(queued.response_url);
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      if (signal?.aborted) throw new Error("Cancelled");
      if (Date.now() > deadline) {
        throw new Error(
          `fal ${endpoint} timed out${requestId ? ` [request_id=${requestId}]` : ""}`,
        );
      }
      const statusResp = await this.fetchImpl(statusUrl, { headers: this.headers(), signal });
      if (!statusResp.ok) {
        const raw = await statusResp.text();
        if (statusResp.status === 401 || statusResp.status === 403) {
          throw buildFalHttpError(endpoint, statusResp.status, raw, requestId);
        }
        if (statusResp.status === 429 || statusResp.status >= 500) {
          await new Promise((r) => setTimeout(r, POLL_MS));
          continue;
        }
        throw buildFalHttpError(endpoint, statusResp.status, raw, requestId);
      }
      const status = (await statusResp.json()) as { status?: string; error?: string };
      if (status.status === "COMPLETED") break;
      if (status.status === "FAILED" || status.status === "ERROR") {
        throw new Error(
          `fal ${endpoint} failed${requestId ? ` [request_id=${requestId}]` : ""}: ${status.error ?? "unknown error"}`,
        );
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    const result = await this.fetchImpl(responseUrl, { headers: this.headers(), signal });
    if (!result.ok) {
      throw buildFalHttpError(endpoint, result.status, await result.text(), requestId);
    }
    const body = (await result.json()) as Record<string, unknown>;
    return requestId ? { ...body, _requestId: requestId } : body;
  }

  private async download(file: FalFile, fallbackType: string, signal?: AbortSignal): Promise<AvatarMedia> {
    const resp = await this.fetchImpl(file.url, { signal });
    if (!resp.ok) throw new Error(`Download failed (${resp.status}) for ${file.url}`);
    const mimeType = file.content_type ?? resp.headers.get("content-type") ?? fallbackType;
    return { data: new Uint8Array(await resp.arrayBuffer()), mimeType };
  }

  async generateStills(request: GenerateStillsRequest): Promise<GeneratedStill[]> {
    const { stills } = this.preset;
    const stillsOut: GeneratedStill[] = [];
    while (stillsOut.length < request.count) {
      const count = Math.min(stills.maxPerCall, request.count - stillsOut.length);
      const seed = request.seed !== undefined ? request.seed + stillsOut.length : undefined;
      const result = await this.run(stills.endpoint, stills.input({ ...request, count, seed }), request.signal);
      const images = (result.images as FalFile[] | undefined) ?? [];
      if (images.length === 0) throw new Error(`fal ${stills.endpoint} returned no images`);
      for (const image of images) {
        const media = await this.download(image, "image/jpeg", request.signal);
        stillsOut.push({ ...media, seed: typeof result.seed === "number" ? result.seed : undefined });
      }
    }
    return stillsOut.slice(0, request.count);
  }

  async editImage(request: EditImageRequest): Promise<AvatarMedia> {
    const { edit } = this.preset;
    const result = await this.run(
      edit.endpoint,
      edit.input({ imageUri: toDataUri(request.image), prompt: request.prompt }),
      request.signal,
    );
    const image = (result.images as FalFile[] | undefined)?.[0] ?? (result.image as FalFile | undefined);
    if (!image) throw new Error(`fal ${edit.endpoint} returned no image`);
    return this.download(image, "image/jpeg", request.signal);
  }

  async animate(request: AnimateRequest): Promise<AvatarMedia> {
    const { video } = this.preset;
    const result = await this.run(
      video.endpoint,
      video.input({
        firstUri: toDataUri(request.firstFrame),
        lastUri: toDataUri(request.lastFrame),
        prompt: request.prompt,
        negativePrompt: request.negativePrompt,
        durationS: request.durationS,
      }),
      request.signal,
    );
    const file = result.video as FalFile | undefined;
    if (!file?.url) throw new Error(`fal ${video.endpoint} returned no video`);
    return this.download(file, "video/mp4", request.signal);
  }
}

/**
 * One interface for every image/video backend the avatar pipeline can use.
 * The pipeline only ever calls these three methods, so swapping models is a
 * config change, not a code change.
 */

export interface AvatarMedia {
  data: Uint8Array;
  mimeType: string;
}

export interface GeneratedStill extends AvatarMedia {
  seed?: number;
}

export interface AvatarProviderPricing {
  /** US dollars per generated still. */
  stillUsd: number;
  /** US dollars per image edit (keyframe). */
  editUsd: number;
  /** US dollars per second of generated video. */
  videoUsdPerSecond: number;
  /** Flat US dollars per clip, for models billed per clip; overrides the per-second price. */
  videoUsdPerClip?: number;
  /** Minimum billed seconds per clip, if the model bills per clip. */
  minBilledSeconds?: number;
  notes?: string[];
}

export interface GenerateStillsRequest {
  prompt: string;
  count: number;
  seed?: number;
  signal?: AbortSignal;
}

export interface EditImageRequest {
  image: AvatarMedia;
  prompt: string;
  signal?: AbortSignal;
}

export interface AnimateRequest {
  firstFrame: AvatarMedia;
  /** Same as firstFrame for a seamless loop. */
  lastFrame: AvatarMedia;
  prompt: string;
  negativePrompt: string;
  durationS: number;
  signal?: AbortSignal;
}

export interface AvatarGenerationProvider {
  readonly id: string;
  readonly label: string;
  readonly pricing: AvatarProviderPricing;
  generateStills(request: GenerateStillsRequest): Promise<GeneratedStill[]>;
  editImage(request: EditImageRequest): Promise<AvatarMedia>;
  animate(request: AnimateRequest): Promise<AvatarMedia>;
}

export class AvatarProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AvatarProviderUnavailableError";
  }
}

export function clipCostUsd(pricing: AvatarProviderPricing, durationS: number): number {
  if (pricing.videoUsdPerClip !== undefined) return pricing.videoUsdPerClip;
  const billed = Math.max(durationS, pricing.minBilledSeconds ?? 0);
  return billed * pricing.videoUsdPerSecond;
}

export function toDataUri(media: AvatarMedia): string {
  return `data:${media.mimeType};base64,${Buffer.from(media.data).toString("base64")}`;
}

export function mimeForPath(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "mp4") return "video/mp4";
  if (ext === "webm") return "video/webm";
  return "image/jpeg";
}

export function extensionFor(mimeType: string): string {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("webm")) return "webm";
  if (mimeType.includes("mp4")) return "mp4";
  return "bin";
}

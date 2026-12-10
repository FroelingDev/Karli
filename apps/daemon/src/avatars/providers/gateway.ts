import { createGateway } from "@ai-sdk/gateway";
import { experimental_generateVideo, generateImage } from "ai";
import type {
  AnimateRequest,
  AvatarGenerationProvider,
  AvatarMedia,
  AvatarProviderPricing,
  EditImageRequest,
  GenerateStillsRequest,
  GeneratedStill,
} from "../provider.js";

/**
 * Vercel AI Gateway backend, through the AI SDK. One AI Gateway key covers
 * every step, mirroring Muse's flow:
 *
 *   stills   meta/muse-image-1.0     $0.01 per image (the model Meta's Muse uses)
 *   edits    meta/muse-image-1.0     $0.01 per image, the anchor passed as a reference image
 *   clips    alibaba/wan-v3.0-video  $0.05/s at 480p, first + last frame, inline image bytes
 *
 * Prices from https://ai-gateway.vercel.sh/v1/models, checked 2026-12-09.
 * Wan 2.2 Turbo (the cheaper fal.ai option) is not on the gateway; Wan 3.0 is the
 * cheapest gateway model that honours `last_frame` and accepts image bytes, so the
 * local daemon never has to host frames at public URLs.
 */
export const GATEWAY_MODELS = {
  image: "meta/muse-image-1.0",
  video: "alibaba/wan-v3.0-video",
} as const;

export const GATEWAY_PRICING: AvatarProviderPricing = {
  stillUsd: 0.01,
  editUsd: 0.01,
  videoUsdPerSecond: 0.05,
  notes: [
    "Vercel AI Gateway list prices checked 2026-12-09.",
    "Free Vercel accounts get $5 of gateway credit every 30 days.",
  ],
};

export interface GatewayDeps {
  generateImage: typeof generateImage;
  generateVideo: typeof experimental_generateVideo;
}

export class GatewayAvatarProvider implements AvatarGenerationProvider {
  readonly id = "vercel:budget";
  readonly label = "Vercel AI Gateway (Muse Image 1.0 + Wan 3.0)";
  readonly pricing = GATEWAY_PRICING;
  private readonly gateway: ReturnType<typeof createGateway>;

  constructor(
    apiKey: string,
    private readonly deps: GatewayDeps = { generateImage, generateVideo: experimental_generateVideo },
  ) {
    this.gateway = createGateway({ apiKey });
  }

  async generateStills(request: GenerateStillsRequest): Promise<GeneratedStill[]> {
    const { images } = await this.deps.generateImage({
      model: this.gateway.imageModel(GATEWAY_MODELS.image),
      prompt: request.prompt,
      n: request.count,
      aspectRatio: "1:1",
      ...(request.seed !== undefined ? { seed: request.seed } : {}),
      abortSignal: request.signal,
    });
    if (images.length === 0) throw new Error(`${GATEWAY_MODELS.image} returned no images`);
    return images.map((image) => ({ data: image.uint8Array, mimeType: image.mediaType }));
  }

  async editImage(request: EditImageRequest): Promise<AvatarMedia> {
    const { image } = await this.deps.generateImage({
      model: this.gateway.imageModel(GATEWAY_MODELS.image),
      prompt: { text: request.prompt, images: [request.image.data] },
      aspectRatio: "1:1",
      abortSignal: request.signal,
    });
    return { data: image.uint8Array, mimeType: image.mediaType };
  }

  async animate(request: AnimateRequest): Promise<AvatarMedia> {
    const { video } = await this.deps.generateVideo({
      model: this.gateway.videoModel(GATEWAY_MODELS.video),
      prompt: request.prompt,
      frameImages: [
        { image: request.firstFrame.data, frameType: "first_frame" },
        { image: request.lastFrame.data, frameType: "last_frame" },
      ],
      aspectRatio: "1:1",
      resolution: "832x480",
      duration: request.durationS,
      generateAudio: false,
      providerOptions: {
        alibaba: { negativePrompt: request.negativePrompt.slice(0, 500), watermark: false },
      },
      abortSignal: request.signal,
    });
    return { data: video.uint8Array, mimeType: video.mediaType || "video/mp4" };
  }
}

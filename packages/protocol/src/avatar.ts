import { z } from "zod";

// ---------------------------------------------------------------------------
// Karli character / avatar packs
//
// A user describes a character, picks one of several generated stills (the
// "anchor"), and the host daemon then animates that same anchor into one short
// looping clip per state using fixed motion prompts. See
// docs/avatar-generation.md for the full pipeline.
// ---------------------------------------------------------------------------

/** Every state Karli's character can show. The order is the generation order. */
export const AvatarStateSchema = z.enum([
  "idle",
  "thinking",
  "working",
  "speaking",
  "listening",
  "happy",
  "sleeping",
  "error",
  "connecting",
]);
export type AvatarState = z.infer<typeof AvatarStateSchema>;

/** Required states make a pack usable; the rest fill in afterwards. */
export const REQUIRED_AVATAR_STATES: readonly AvatarState[] = [
  "idle",
  "thinking",
  "working",
  "speaking",
];

export const AvatarStyleSchema = z.enum(["photoreal", "plush", "stylized-3d", "clay"]);
export type AvatarStyle = z.infer<typeof AvatarStyleSchema>;

export const AvatarSpecSchema = z.object({
  /** Display name, e.g. "Karli". */
  name: z.string().trim().min(1).max(40),
  /** What the character is, e.g. "a small hedgehog wearing round teal glasses". */
  description: z.string().trim().min(3).max(400),
  style: AvatarStyleSchema.default("photoreal"),
});
export type AvatarSpec = z.infer<typeof AvatarSpecSchema>;
export type AvatarSpecInput = z.input<typeof AvatarSpecSchema>;

export const AvatarCandidateSchema = z.object({
  id: z.string(),
  /** Daemon-relative URL, e.g. /api/avatars/{id}/files/candidates/0.png */
  imageUrl: z.string(),
  seed: z.number().int().optional(),
});
export type AvatarCandidate = z.infer<typeof AvatarCandidateSchema>;

export const AvatarClipStatusSchema = z.enum([
  "pending",
  "generating",
  "ready",
  /** Generation failed after retries; clients show the poster with CSS breathing. */
  "fallback",
]);
export type AvatarClipStatus = z.infer<typeof AvatarClipStatusSchema>;

export const AvatarClipSchema = z.object({
  state: AvatarStateSchema,
  status: AvatarClipStatusSchema,
  videoUrl: z.string().nullable(),
  posterUrl: z.string().nullable(),
  attempts: z.number().int().nonnegative(),
  error: z.string().nullable(),
});
export type AvatarClip = z.infer<typeof AvatarClipSchema>;

export const AvatarStatusSchema = z.enum([
  /** Generating the candidate stills. */
  "drafting",
  /** Candidates are ready; waiting for the user to pick one. */
  "choosing",
  /** Anchor chosen; state clips are generating. Usable once idle is ready. */
  "animating",
  /** Every clip is ready or has fallen back. */
  "ready",
  "failed",
]);
export type AvatarStatus = z.infer<typeof AvatarStatusSchema>;

export const AvatarSchema = z.object({
  id: z.string().uuid(),
  spec: AvatarSpecSchema,
  status: AvatarStatusSchema,
  /** Bumped every time the anchor changes; files live under v{version}/. */
  version: z.number().int().nonnegative(),
  candidates: z.array(AvatarCandidateSchema),
  anchorUrl: z.string().nullable(),
  clips: z.array(AvatarClipSchema),
  isActive: z.boolean(),
  provider: z.string(),
  /** Best-effort spend so far, in US dollars, from the provider's price table. */
  spentUsd: z.number().nonnegative(),
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Avatar = z.infer<typeof AvatarSchema>;

export const AvatarCostEstimateSchema = z.object({
  provider: z.string(),
  candidatesUsd: z.number(),
  perStateUsd: z.number(),
  requiredPackUsd: z.number(),
  fullPackUsd: z.number(),
  notes: z.array(z.string()),
});
export type AvatarCostEstimate = z.infer<typeof AvatarCostEstimateSchema>;

/** The built-in default character. Its pack ships with the app. */
export const DEFAULT_AVATAR_SPEC: AvatarSpec = {
  name: "Karli",
  description:
    "an adorable stylized 3D young hedgehog with soft fluffy cream face and chest fur, " +
    "brown-and-cream spiky quills, a cute round button nose, big friendly dark eyes, " +
    "round thin-rimmed black glasses, and a tilted deep red wool beret on its head",
  style: "stylized-3d",
};

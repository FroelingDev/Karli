import type { AvatarSpec, AvatarState, AvatarStyle } from "@karli/protocol";

/**
 * Fixed prompt templates. Every character gets the same framing and the same
 * motion prompts; only the character description changes. That is what keeps
 * every pack consistent and lets the clips swap without a visible jump.
 */

/** Plain backdrop the stills are generated on. Clients show the clip in a rounded frame on this colour. */
export const AVATAR_BACKDROP_HEX = "#E8F3F0";

const STYLE_PREFIX: Record<AvatarStyle, string> = {
  photoreal:
    "Photorealistic, highly detailed studio photograph of",
  plush:
    "Studio photograph of a soft handmade plush toy of",
  "stylized-3d":
    "Cute stylized 3D animated-film character render of",
  clay:
    "Handmade claymation figure, studio photograph, of",
};

/** Prompt for each candidate still. The framing is the contract the animation step relies on. */
export function buildStillPrompt(spec: AvatarSpec): string {
  return [
    `${STYLE_PREFIX[spec.style]} ${spec.description}.`,
    "The character sits upright, faces the camera and looks straight into the lens with a friendly expression.",
    "Upper-body framing: the frame ends just below the chest, the face fills about 40% of the frame",
    "and sits centred in the upper third, both front paws or hands are visible near the bottom edge.",
    "Soft, even studio light with a gentle rim light.",
    `Seamless plain solid ${AVATAR_BACKDROP_HEX} background with nothing else in it.`,
    "Square 1:1 composition. No text, no logo, no props, no other characters.",
  ].join(" ");
}

export interface AvatarStatePlan {
  state: AvatarState;
  /**
   * Optional edit applied to the anchor first (adds a prop or changes the pose).
   * The edited image is then used as both the first and the last frame.
   */
  keyframeEdit?: string;
  motion: string;
  durationS: number;
}

const KEEP_IDENTICAL =
  "Keep the character, its face, fur, colours, accessories, lighting, framing and background exactly identical.";

export const AVATAR_STATE_PLANS: Record<AvatarState, AvatarStatePlan> = {
  idle: {
    state: "idle",
    motion:
      "The character faces the camera and does a warm, gentle happy side-to-side head sway: tilting right with happy squinting smiling eyes, swaying left with happy smiling eyes, then settling upright with bright friendly eyes.",
    durationS: 4,
  },
  thinking: {
    state: "thinking",
    keyframeEdit: `Show the character facing forward levitating a glowing iridescent faceted purple-and-teal magical crystal orb hovering in front of its chest, with both front paws or hands raised gently on either side of the crystal casting a soft pastel glow. ${KEEP_IDENTICAL}`,
    motion:
      "The character waves both paws or hands gracefully around the levitating glowing iridescent crystal orb in front of its chest as a luminous swirling light ring orbits the crystal, lighting up its delighted curious face, then settles smoothly back.",
    durationS: 4,
  },
  working: {
    state: "working",
    keyframeEdit: `Turn the character into a charming 3/4 side-angle view facing right, wearing sleek matte silver over-ear headphones, with a small open silver laptop in front of it on the right and its paws or hands resting on the keyboard looking happily at the screen. ${KEEP_IDENTICAL}`,
    motion:
      "Seen from a 3/4 side angle wearing silver over-ear headphones, the character types busily and happily on the silver laptop keyboard, bobbing its head gently, glancing at the screen and blinking contentedly.",
    durationS: 4,
  },
  speaking: {
    state: "speaking",
    motion:
      "The character talks warmly to the camera: its mouth moves naturally as if speaking, expressive eyebrows, small paw gestures and gentle head movement.",
    durationS: 4,
  },
  listening: {
    state: "listening",
    motion:
      "The character leans slightly forward and tilts its head attentively, eyes alert, giving small understanding nods.",
    durationS: 4,
  },
  happy: {
    state: "happy",
    keyframeEdit: `Show the character facing forward with a delighted joyful smile holding two small festive silver-and-red party confetti poppers upright, one in each paw or hand at chest height. ${KEEP_IDENTICAL}`,
    motion:
      "The character breaks into a big delighted laughing smile with happy squinting eyes, lifts both paws holding the confetti poppers and pops them joyfully as colorful confetti bursts upward and flutters through the air, then lowers its paws back.",
    durationS: 4,
  },
  sleeping: {
    state: "sleeping",
    keyframeEdit: `Show the character peacefully asleep: eyes gently closed, head drooping slightly forward, relaxed sleepy expression. ${KEEP_IDENTICAL}`,
    motion:
      "The character sleeps peacefully with slow, deep breathing, its chest rising and falling, a tiny contented twitch of the nose. The eyes stay closed the whole time.",
    durationS: 4,
  },
  error: {
    state: "error",
    motion:
      "The character looks puzzled, tilts its head, blinks in confusion and gives a small apologetic shrug with both paws, then settles back.",
    durationS: 4,
  },
  connecting: {
    state: "connecting",
    motion:
      "The character faces the camera with a warm happy squint-blink smile, raises one paw or hand up beside its face and waves hello cheerfully side-to-side twice, then smoothly lowers it back to neutral.",
    durationS: 4,
  },
};

// Identical first and last frames tend to give near-static clips, so the
// prompt asks for a clear motion that goes out and comes back.
const LOOP_SUFFIX =
  "The movement is clearly visible, then returns smoothly to the starting pose. " +
  "Locked-off static camera, no zoom, no pan, no cuts. The plain background never changes. " +
  "The character looks exactly the same throughout. The last frame matches the first frame so the clip loops seamlessly.";

export const AVATAR_NEGATIVE_PROMPT =
  "camera movement, zoom, pan, cut, text, watermark, extra limbs, deformed, morphing, different character, " +
  "background change, objects appearing, flicker, blur";

export function buildMotionPrompt(spec: AvatarSpec, plan: AvatarStatePlan): string {
  return `${plan.motion} The character is ${spec.description}. ${LOOP_SUFFIX}`;
}

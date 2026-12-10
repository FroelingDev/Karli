# Avatar Generation — how Muse does it, and how Karli will

> Status: draft (2026-12-09). Companion to [karli-character.md](./karli-character.md). This doc replaces the "procedural renderer" idea there for the **realistic** look. The procedural SVG stays as the tiny-size fallback.
> Prototype output: [prototypes/karli-realistic/](./prototypes/karli-realistic) (default Karli made with Fluos: realistic hedgehog, teal glasses, 5 states).

## 1. What Muse actually does (from user reports and Meta's own material)

1. **Describe or upload, then Muse draws the avatar.** You ask your Muse (in chat or in Settings) to change how it looks. You can give it text, a photo of your pet, or a drawing. Muse generates **several still options** and you pick one. Users say 3D/realistic options animate and flat 2D art does not, so the pipeline expects a rendered 3D-style still.
2. **The still applies instantly.** The chosen image replaces the avatar right away.
3. **The animations generate in the background.** About **10 short videos** per avatar arrive over minutes, sometimes hours: idle, working (typing on a laptop), connecting, call-idle, talking gestures, "making something" (holding a spinning clear ball), and **separate light-mode and dark-mode versions** (users report "9 of 10 generated, light-mode idle missing"). A dance animation existed and was removed.
4. **Same motion prompts for every character.** Every avatar does the same actions (same laptop, same ball, same head-bob). Only the character changes. Users report a pet photo "moves just like her" in the same typing loop.
5. **Framing is the hidden contract.** Animations silently fail on wide or full-body shots. Cropping so the face is large and the frame ends at the chest makes all variants generate "in under a minute". Muse "mainly looks at the pose and arms", rates whether an image suits animation, and **re-poses** it if not. In other words, a still is normalized into a canonical template pose before any video runs.
6. **Outfit changes regenerate everything.** "Change your outfit" makes a new still, which kicks off all the videos again. Users rotate outfits daily.
7. **Known weaknesses:** animations stall with no error, the avatar stays frozen on the still, and generated video drifts from the template (one user's character "came back with a hawk-like beak"). There is no retry button; users "roll the dice" 6–7 times.
8. **Coming next:** a Share sheet with an animated preview of 4 states and a public link (TestingCatalog, Oct 2026).

The Muse gadget SDK (pixel-art boards) uses a different, code-drawn path: the agent rewrites a renderer per avatar. That path is in `karli-character.md`.

## 2. Karli's pipeline

```
 create  ─►  character spec  ─►  4 candidate stills  ─►  user picks  ─►  ANCHOR (identity lock)
                                  (template prompt)       (applied        │
                                                           instantly)     ▼
                                              per-state keyframes (image edit of the anchor)
                                                          │
                                              per-state loops (image→video, first = last frame)
                                                          │
                                   matte to alpha · encode · drift check · retry ≤ 2
                                                          │
                                       publish pack vN (atomic swap) → clients cache
```

### Step 1 — Character spec
The user's own agent (their Claude Code, Codex, …) turns free text and/or a reference photo into a structured spec. This step costs nothing beyond the subscription they already have.
```json
{ "name": "Karli", "species": "baby hedgehog", "look": "photoreal, soft fur, brown-cream quills",
  "signature": ["small round teal glasses (#0e9f84)"], "palette": ["#B5743F", "#FFF1DE", "#0E9F84"],
  "personality": "curious, gentle, a little nerdy" }
```
Safety framing (lesson from Muse): treat franchise or celebrity requests as **a costume on the user's own character**, never a replacement of identity. Refuse real-person likeness unless the photo is of the user themself.

### Step 2 — Candidate stills (the template prompt)
One fixed **TEMPLATE** with a `{character}` slot. Every avatar is drawn into the same frame, which is what makes the later steps reliable:

> `{character}`, sitting and facing the camera, upper body framing: the frame ends just below the chest, the face fills about 40% of the frame and is centred in the upper third, both front paws/hands visible and resting in front of the body, neutral relaxed expression, eyes open looking at the viewer, soft three-point studio light, seamless plain background #00B140 (chroma), photoreal 3D render, 1:1, no text, no props.

- Generate **4 candidates**, with a different seed and slight variation each.
- **Suitability check:** a vision model scores each candidate on framing, paws visible, single subject, clean background, no text and face size. A candidate that fails is **re-posed automatically** with an image edit ("same character, re-framed to the template") before the user sees it.
- The user picks one. It shows **immediately** as a still, and the background job starts.

### Step 3 — Anchor
The picked still becomes the **anchor**: the identity lock that every later generation is conditioned on, and the reference for the drift check. Store its embedding (DINOv2/CLIP) at the same time.

### Step 4 — State keyframes
For states that need a different pose or a prop, make a keyframe with **an image edit of the anchor**. Never generate it from scratch, because an edit keeps the identity:

| State | Keyframe edit prompt (same for every character) |
| --- | --- |
| idle, listening, speaking, happy, error | none, uses the anchor |
| thinking | same character, one paw raised to the chin, eyes looking up and to the side |
| working | same character, typing on a small silver laptop placed in front of it, looking down at the screen |
| sleeping | same character, curled up asleep, eyes closed, `{signature accessory}` slid down |
| connecting | same character curled into a ball (an animal) / a loading pose (a humanoid) |

### Step 5 — Loops (image to video)
- Each state is a **first-frame = last-frame** video from its keyframe (Kling 3 and Wan support first + last frame). This makes every clip **loop seamlessly**.
- Every loop that uses the anchor starts and ends on the same pose. **Switching states at a loop boundary is therefore an invisible cut,** with no transition clips needed.
- Clips are 4–5 s. The motion prompt is fixed per state, for example:
  - idle: "gentle breathing, slow blink, small nose sniff, tiny head tilt, returns to the starting pose"
  - working: "paws typing on the keyboard, eyes on the screen, small nod, returns to the starting pose"
  - happy: "big smile, eyes squint, small hop, returns to the starting pose"

  Each state also has a negative list: no camera move, no background change, no extra limbs, no text.

### Step 6 — Post-process and verify
1. **Matte to alpha.** The chroma-key background, or a matting model for fur, gives one set that works in light and dark themes. Muse renders separate light and dark sets instead, which doubles the cost. If fur edges fail the matte, fall back to rendering two backgrounds.
2. **Encode:** WebM VP9 with alpha (desktop/web), HEVC with alpha (iOS), a still PNG poster, a 128 px animated WebP for small slots, and a face-crop PNG for 20–30 px slots (the template guarantees where the face is).
3. **Drift check:** compare sampled frames to the anchor by embedding similarity, plus a vision-judge prompt ("same character? extra limbs? accessory still present?"). On failure, regenerate the clip, 2 times at most.
4. **Graceful fallback:** a state that still fails uses its keyframe still plus CSS breathing (scale ±2%). It is never a dead, frozen avatar, which is Muse's main complaint.

### Step 7 — Publish
- Write the pack as **version N** and swap the manifest pointer only when every required state passed. The old pack keeps working until then.
- **Progressive order:** idle → working → thinking → speaking → the rest. The UI shows per-state progress chips ("Working ready, Sleeping rendering…").
- **Edit flow** ("give it a red scarf"): image-edit the anchor to make a new anchor, then rerun steps 4–7. **Rename** only edits the manifest and needs no generation.

## 3. The state pack (v1)

| Tier | States | Why |
| --- | --- | --- |
| Required (blocks publish) | idle, working, thinking, speaking | What the user sees 95% of the time |
| Standard | happy, sleeping, error, connecting, listening | Completes the state machine in `karli-character.md` |
| Later | awaiting-approval (holds a sign), browsing (magnifier), celebrate, per-tool props | Props are just more keyframe edits |

## 4. Where it runs in Karli's architecture

- **Generation needs image and video model APIs.** It runs behind a `AvatarGenerationProvider` interface with two implementations:
  1. **Karli Cloud** (a Supabase Edge Function calling an image model and a video model through the AI Gateway, paid with Karli credits). This is the easy default for consumers.
  2. **BYO key on the daemon** (the user's fal / Replicate / Google key, stored with the other host credentials). This fits the BYO ethos.
- **Spec writing, suitability judging and drift judging** can use the user's own agent CLI, at no extra cost.
- **Storage:** Supabase Storage at `avatar-packs/{user_id}/{avatar_id}/v{n}/…` with RLS `auth.uid() = user_id`. A Postgres `avatars` table holds the manifest: name, personality, anchor URL, embedding, per-state asset URLs and status, and version.
- **Clients** (`@karli/client-runtime`) download and cache the pack. `<CharacterView state>` plays the loop for the current state and switches at the loop boundary, or crossfades 120 ms for keyframe states. Mobile uses the same assets (expo-video or animated WebP).
- **Job orchestration:** a durable job (Supabase queue or daemon SQLite job) per pack, with per-state retries and resumable progress.

## 5. Models and cost (implemented, prices checked 2026-12-09)

**Default: fal.ai** with `FAL_KEY` (Settings → Secrets or `.env`). Code: `apps/daemon/src/avatars/providers/fal.ts`.

| Step | Model | Price |
| --- | --- | --- |
| 4 candidate stills | `meta/muse-image/text-to-image` (the model Meta's Muse uses) | $0.01 each |
| Keyframe edits (working, sleeping) | `meta/muse-image/edit`, with the chosen still as reference | $0.01 each |
| 9 looping clips, 480p | `fal-ai/wan/v2.2-a14b/image-to-video/turbo`, `end_image_url` = the start image | $0.05 per clip |
| **Full avatar** | | **≈ $0.51** (4 required states ≈ $0.25) |

Why fal.ai:
- It is the cheapest option that still loops correctly.
- Frames go in the request as data URIs, so nothing has to be hosted and no sign-in is needed.

Fallback: when only `AI_GATEWAY_API_KEY` is set, or `KARLI_AVATAR_PROVIDER=vercel`, generation uses the
**Vercel AI Gateway** (`providers/gateway.ts`). That path uses `meta/muse-image-1.0` ($0.01) and
`alibaba/wan-v3.0-video` (4 s clips at $0.05/s), for ≈ $1.86 per avatar. Its trade-offs:
- Wan 2.2 Turbo isn't on the gateway.
- The cheapest gateway model that loops correctly is Seedance v1.0 Pro (≈ $0.93), but it only accepts hosted image URLs.
- Free Vercel accounts get $5 of gateway credit every 30 days.

An avatar keeps the backend it started with. Failed clips retry up to 2 more times.

Notes:
- With identical first and last frames, models tend to make near-static clips. The motion prompts therefore ask for a visible movement that goes out and comes back.
- Clips are rendered on a plain `#E8F3F0` backdrop and shown inside a rounded frame, so no alpha matting is needed yet.
- Meta's own video models (Muse Video, Muse Realtime Avatar) have no public API yet.

## 5b. Where the code is

- `packages/protocol/src/avatar.ts`: `Avatar`, `AvatarState`, `AvatarSpec`, plus the `avatar_update` and `avatar_deleted` channel messages.
- `apps/daemon/src/avatars/`:
  - `prompts.ts`: the fixed still prompt and per-state motion and edit prompts.
  - `pipeline.ts`: draft → select → animate, with retries, fallback and resume.
  - `store.ts`: the SQLite `avatars` table and the files under `~/.karli/avatars/{id}/v{n}/`.
  - `routes.ts`: `/api/avatars…`, with Range-capable media serving.
  - `resolve.ts`: provider choice (fal.ai by default, Vercel AI Gateway as fallback); tests always use the mock provider.
- `packages/client-runtime/src/avatar.ts`: `deriveAvatarState()` maps live activity to a state; `pickAvatarClip()` falls back to the idle clip, then the still.
- `apps/desktop/src/components/KarliAvatar.tsx`: plays the clip and switches only at loop end, so cuts land on the shared anchor pose.
- `apps/desktop/src/components/AvatarStudio.tsx`: Settings → Character.

Not done yet:
- Sync packs to Supabase Storage so mobile can play them. Clips are currently served only by the host daemon.
- Drift and suitability judging.
- Shipping a pre-generated default hedgehog pack.

## 6. Open decisions
1. Provider: Karli Cloud credits, BYO key, or both? This affects pricing.
2. Should Fluos be the generation backend? It already does the template still, character consistency and image-to-video.
3. Should one alpha pack serve both themes, or should we render light and dark separately like Muse? Test fur edges first.
4. Should users be allowed real-person likeness (their own photo)? Muse allows it. It needs a consent step.

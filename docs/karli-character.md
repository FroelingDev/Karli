# Karli Character System — Plan

> **Update 2026-12-09:** the realistic look and user-made avatars now follow [avatar-generation.md](./avatar-generation.md): a picked anchor still, then per-state image-to-video loops. The code-drawn renderer below is kept only as the fallback for tiny sizes.
>
> Status: draft plan (2026-12-09). Default character: **Karli the hedgehog**. Users can rename Karli and regenerate the look with a generative model.
> Reference: Meta **Muse** (default mascot "Jolly"), launched Sept 2026. This plan copies the *mechanics* (states, generation loop, rename/edit), not Muse's character or art.

## 1. What Muse does (research)

- **One mascot, many states.** Muse's open-source gadget SDK defines the avatar as a renderer with one animation per state: `boot`, `idle`, `listening`, `thinking`, `thinking + working`, `speaking`, `happy` (when petted), `error`, `off`. Speaking has sub-cases: long, short, paused, interrupted and silent replies. Source: `facebookincubator/muse-gadget-sdk` → `esp32/tools/muse/AVATAR_RECIPE.md` and `avatar_prompt.md`.
- **Inputs the animation reacts to:** `mode`, `t` (time), `mode_t` (time in this mode), `level` (0–1 live audio level), `happy` (0–1, eases out over ~1.6 s), `working` (0/1, only while thinking).
- **Beats every state shares:** breathing (±3% body scale), random blinks every 2.2–5.2 s (sometimes double), gaze that wanders every 1.2–3.6 s, orbiting sparkles, a soft aura in the state's colour.
- **Each state has its own colour scheme** (a 4-step glow ramp and an accent), blended smoothly when the state changes.
- **Changing the avatar = the agent rewrites the renderer.** Muse gets a fixed prompt, the current renderer and the user's avatar picture or description. It returns a new renderer file. The tool then compiles it, runs every animation, renders one GIF per state, and sends errors back to Muse (2 retries at most). Any failure keeps the old avatar. The previous and default avatars can be restored, and `--edit "make the ears bigger"` edits the current file instead of starting over.
- **Name and look are separate.** Users rename their Muse and change its look independently.
- **Realtime video avatar** (Muse Realtime Avatar: a diffusion video model running in real time from a reference image) is a separate, heavy product. Out of scope for Karli.

## 2. Key decisions

1. **Identity ≠ look.** A character is a `CharacterManifest` (name, pronoun-free personality, voice) plus a `CharacterLook` (renderer and reference images). A rename edits the manifest instantly, with no generation step.
2. **The default hedgehog uses the same format as user characters.** The default renderer is also the template the model starts from, as Muse does. If Karli looks good in this format, generated characters will too.
3. **Recommended look format: a procedural renderer (SVG or Canvas in TypeScript) behind a fixed contract.** The user's own agent CLI writes it (Claude Code, Codex, …), so changing the look costs nothing extra under BYO subscriptions. It reacts live to `level` and `working`, scales to every size, and stays small.
   - **Alternative, if the reference art is detailed or 3D-rendered:** image-model sprite sheets per state, made from a reference sheet. This looks richer, but it costs image credits, can't react to `level` and drifts between states. Decide after seeing the reference image.
4. **Generated code is untrusted.** It runs in the same sandbox as artifacts (an iframe on desktop, `react-native-webview` via `@karli/artifacts` on mobile), with no network access, a strict CSP and an import allowlist.

## 3. State set for Karli

The priority order resolves conflicts: **error > approval > speaking > working > thinking > listening > idle > sleep**. Each state stays on screen for at least ~600 ms so quick tool calls don't make Karli flicker.

### Core states (Muse parity)

| State | Trigger in Karli | Animation beats (hedgehog) |
| --- | --- | --- |
| `boot` / greet | App open, onboarding, reveal of a new character | Pops up from a squashed curled ball, uncurls, opens eyes (~0.9 s), quills fluff out, small wave |
| `idle` | `activity.label === "Ready"` | Slow bob, paws sway, **nose sniff twitch** every few seconds, occasional ear flick |
| `listening` | Composer focused and user typing, or voice input (`level` = mic) | Wide eyes, small "o" mouth, ears perked, paw cupped by its ear, rings that grow with `level`, gaze fixed forward |
| `thinking` | "Active thinking…" | Eyes glance up and side to side, "hmm" mouth, paw to chin, slight lean, three thought dots stepping up, faster sparkles |
| `working` | Any tool running (see props below) | Busy rather than puzzled: eyes down on the prop, small spinner, warmer scheme |
| `speaking` | "Replying…" while streaming (`level` = token rate, or TTS volume later) | Mouth follows `level`, single paw gestures with rests between them, small nods, extra blush. Sub-variants: long, short, paused, interrupted, silent |
| `happy` | User clicks/pets Karli (any state except error) | Hop, paws up and wiggling, `^^` eyes, big grin, two hearts float up |
| `error` | `activity.state === "failed"` | **Quills bristle**, X eyes, flat mouth, quick shake for 0.6 s, "!" by the head, red scheme |
| `off` | App quitting / host shutting down | Waves goodbye, eyes close, glow fades (~1.3 s) |

### States Karli needs beyond Muse

| State | Trigger | Beats |
| --- | --- | --- |
| `connecting` | `!isConnected` ("Connecting…") | **Curled into a spiky ball, rolling in place**: the hedgehog is the loading spinner |
| `sleeping` | Host offline, or idle for a long time with scheduled runs pending | Curled up, slow breathing, "z" bubbles. Wakes up through `boot` |
| `awaiting-approval` | `pendingApprovals` not empty | Holds up a small sign, looks at the user, gentle bounce until answered. This state matters most for trust |
| `asking` | Karli asked the user a question | Head tilt, "?" above its head, ears up |
| `celebrate` | Artifact finished, or a long task done | Bigger than `happy`: spin, confetti quills, arms up. One-shot, then back to `idle` |

### Working props (`toolKind`), mapped to today's labels in `client-runtime/src/store.ts`

| Current label | `toolKind` | Prop and action |
| --- | --- | --- |
| Writing plan… | `plan` | Clipboard and pencil, ticking things off |
| Creating artifact… | `artifact` | Shaping a small clay block (fits the clay `KarliMark`) |
| Browsing… | `browse` | Magnifying glass, eyes darting |
| Reading workspace… | `read` | Reading a small book, page flips |
| Editing files… | `edit` | Typing on a tiny laptop |
| Running command… | `command` | Fast keyboard taps, a terminal glow on its face |
| Checking memory… | `memory` | Rummaging in a leaf pile or backpack (hedgehogs forage) |
| Updating schedule… | `schedule` | Alarm clock, taps it |
| Coordinating subagent… | `subagent` | Walkie-talkie |
| (other) | `generic` | Muse's default "working": both paws tapping a keyboard |

### Ambient beats in every state

Breathing (±3%), blinks with occasional doubles, gaze wander, nose twitch, a quill ripple on each breath, orbiting sparkles, and an aura in the state's colour. With `prefers-reduced-motion`: keep blinks and colour changes; drop bobbing, shaking and sparkles.

## 4. What to create for the default hedgehog

### A. Character bible (1 page)
- Name **Karli**, 3 personality adjectives, how Karli talks, do/don't list (for example: never menacing, quills always soft and rounded).
- Silhouette rules: readable as a hedgehog in solid black at 20 px (quill crown + snout).
- Palette tokens: body, belly/face, quills (dark/mid/light/highlight), eye, blush, nose, outline, shadow. Map them to `DESIGN.md` tokens, in light and dark themes.

### B. Visual reference set (made from your reference image)
1. **Turnaround:** front, 3/4, side, back.
2. **Expression sheet (10):** neutral, happy `^^`, wide-eyed "o", hmm, focused-down, X-error, sleepy, surprised, head tilt "?", big grin.
3. **Paw poses (8):** rest, wave, chin, cupped ear, gesture-open, gesture-raise, typing, holding a prop.
4. **Prop set (10):** clipboard, clay block, magnifying glass, book, laptop, leaf pile/backpack, alarm clock, walkie-talkie, sign, keyboard. Also overlay icons: thought dots, spinner, "!", "?", hearts, "z".
5. **Curled ball pose** (used by `boot`, `connecting` and `sleeping`).
6. **Size LOD sheet:** 20 px (face and quill crown only, no props: the mascot slot in `KarliStatusBubble`), 30 px, 86 px hero tile, 200 px+ inspector/onboarding.

### C. Animation spec
One row per state in section 3 with timings, loop or one-shot, entry and exit transitions, accent colour, and what `level`, `happy` and `toolKind` change.

### D. Code (new `packages/character`)
- `contract.ts`: the shared types.
  ```ts
  type CharacterMode = "boot" | "idle" | "listening" | "thinking" | "working" | "speaking"
    | "happy" | "error" | "off" | "connecting" | "sleeping" | "awaiting-approval"
    | "asking" | "celebrate";
  type ToolKind = "plan" | "artifact" | "browse" | "read" | "edit" | "command"
    | "memory" | "schedule" | "subagent" | "generic";
  interface CharacterPose {
    mode: CharacterMode; t: number; modeT: number;
    level: number;        // 0..1 mic / speech / stream rate
    happy: number;        // 0..1 pet reaction, eases out
    toolKind?: ToolKind;  // only in "working"
    sizePx: number;       // drives LOD
    reducedMotion: boolean; theme: "light" | "dark";
  }
  interface CharacterRenderer {
    accent(mode: CharacterMode): string;
    render(ctx: CanvasRenderingContext2D | SVGElement, pose: CharacterPose): void;
  }
  interface CharacterManifest {
    id: string; name: string; personality: string; description: string;
    lookVersion: number; renderer: string /* module source */; referenceImages: string[];
  }
  ```
- `state-machine.ts`: priority rules, minimum dwell time, one-shot returns (`happy`, `celebrate` → previous state).
- `karli-hedgehog.ts`: the default renderer, which is also the generation template.
- `harness/`: renders every mode × toolKind × LOD size to a PNG filmstrip/GIF, checks bounds and a per-frame time budget.
- `character-prompt.md`: the generation prompt (like Muse's `avatar_prompt.md`): the contract, the beats each state must have, the size and performance limits, "start from the current renderer; change only how it looks".

### E. Wiring into existing code
- `client-runtime/src/store.ts`: add `toolKind` to `ThreadActivityStatus` instead of string-matching labels, and add a `selectCharacterMode(snapshot)` that also reads `pendingApprovals` and `connectionState`.
- `KarliStatusBubble` (`mascot` slot), `KarliMark`, the hero tile and the inspector render `<CharacterView size=… />`.
- `packages/agents/src/prompt.ts`: insert the character's name and personality into the system prompt.
- Persistence: the manifest in daemon SQLite, synced through Supabase (RLS `auth.uid() = user_id`).

## 5. Rename / change flows

**Rename** (instant): Settings → Character → name field. Updates the manifest, UI labels, the system prompt and the `KarliMark` initial. No generation.

**Change look** (generation job on the daemon, run by the user's agent CLI):
1. Input: a text description, an uploaded image, or both. Optionally an image model draws a reference sheet first (front, 3/4 and side stills), the same cast-sheet approach used for character consistency in video tools.
2. The agent gets `character-prompt.md`, the current renderer and the references, and returns a new renderer.
3. Validation in the sandbox: typecheck, import/network allowlist, render every state and size, frame-time budget, bounding box.
4. On failure, the errors go back to the agent, 2 retries at most. Any failure leaves the current character unchanged.
5. A preview gallery shows one GIF per state. The user accepts, and the change is saved as a new `lookVersion`.
6. **Edit** ("make the quills blue") edits the current renderer instead of regenerating it.
7. **History:** restore the previous look or the default Karli at any time.

## 6. Phases

1. **P1 — Default Karli:** bible, reference set, `contract.ts`, hedgehog renderer, state machine, wiring into the status bubble and the hero tile.
2. **P2 — Identity:** rename, personality in the prompt, sync.
3. **P3 — Generate/edit look:** prompt, harness, sandbox, preview, history.
4. **P4 — Later:** voice (`level` from TTS), mobile widgets, more working props.

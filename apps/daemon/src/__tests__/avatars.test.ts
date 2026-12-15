import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Avatar } from "@karli/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { AvatarPipeline, MAX_CLIP_ATTEMPTS, estimateAvatarCost } from "../avatars/pipeline.js";
import { AVATAR_STATE_PLANS, buildMotionPrompt, buildStillPrompt } from "../avatars/prompts.js";
import { MockAvatarProvider } from "../avatars/providers/mock.js";
import { createAvatarProviderResolver } from "../avatars/resolve.js";
import { AvatarStore } from "../avatars/store.js";
import { startKarliDaemon, type KarliDaemonInstance } from "../server.js";
import { KarliDatabase } from "../storage/db.js";

const tempDirs: string[] = [];
const daemons: KarliDaemonInstance[] = [];
const dbs: KarliDatabase[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-avatar-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (daemons.length > 0) await daemons.pop()!.close();
  while (dbs.length > 0) dbs.pop()!.close();
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function setup(provider: MockAvatarProvider) {
  const dir = makeTempDir();
  const db = new KarliDatabase(join(dir, "karli.sqlite"));
  dbs.push(db);
  const store = new AvatarStore(db.db, dir);
  const updates: Avatar[] = [];
  const pipeline = new AvatarPipeline({
    store,
    resolveProvider: () => provider,
    onUpdate: (avatar) => updates.push(avatar),
  });
  return { store, pipeline, updates };
}

const SPEC = {
  name: "Pip",
  description: "a tiny otter wearing a yellow raincoat",
  style: "photoreal" as const,
};

describe("avatar prompts", () => {
  it("keeps the framing contract and only swaps the character", () => {
    const prompt = buildStillPrompt(SPEC);
    expect(prompt).toContain("a tiny otter wearing a yellow raincoat");
    expect(prompt).toContain("Upper-body framing");
    expect(prompt).toContain("No text");

    const other = buildStillPrompt({ ...SPEC, description: "a red panda" });
    expect(other.replace("a red panda", "X")).toBe(prompt.replace(SPEC.description, "X"));

    const motion = buildMotionPrompt(SPEC, AVATAR_STATE_PLANS.working);
    expect(motion).toContain("laptop");
    expect(motion).toContain("loops seamlessly");
  });
});

describe("AvatarPipeline", () => {
  it("drafts candidates, animates every state from the chosen anchor and activates it", async () => {
    const provider = new MockAvatarProvider();
    const { store, pipeline, updates } = setup(provider);

    const created = pipeline.create(SPEC);
    expect(created.status).toBe("drafting");
    await pipeline.idle(created.id);

    const drafted = store.get(created.id)!;
    expect(drafted.status).toBe("choosing");
    expect(drafted.candidates).toHaveLength(4);
    expect(provider.calls.stills).toBe(4);

    const selected = pipeline.select(created.id, "2")!;
    expect(selected.status).toBe("animating");
    expect(selected.isActive).toBe(true);
    expect(selected.anchorUrl).toMatch(/\/files\/v2\/anchor\.png$/);
    await pipeline.idle(created.id);

    const done = store.get(created.id)!;
    expect(done.status).toBe("ready");
    expect(done.clips).toHaveLength(9);
    expect(done.clips.every((c) => c.status === "ready" && c.videoUrl)).toBe(true);
    // Only states that need a prop or pose change get an image edit.
    const editStates = Object.values(AVATAR_STATE_PLANS).filter((p) => p.keyframeEdit).length;
    expect(provider.calls.edits).toBe(editStates);
    expect(provider.calls.animations).toBe(9);
    // The working clip's poster is its edited keyframe, idle's is the anchor.
    const working = done.clips.find((c) => c.state === "working")!;
    const idle = done.clips.find((c) => c.state === "idle")!;
    expect(working.posterUrl).toContain("/keyframes/working.");
    expect(idle.posterUrl).toBe(done.anchorUrl);
    expect(updates.length).toBeGreaterThan(5);
  });

  it("retries failed clips and falls back to the still after the limit", async () => {
    const provider = new MockAvatarProvider({ failAnimateTimes: 100 });
    const { store, pipeline } = setup(provider);
    const created = pipeline.create(SPEC);
    await pipeline.idle(created.id);
    pipeline.select(created.id, "0");
    await pipeline.idle(created.id);

    const done = store.get(created.id)!;
    expect(done.status).toBe("ready");
    expect(done.clips.every((c) => c.status === "fallback")).toBe(true);
    expect(done.clips.every((c) => c.attempts === MAX_CLIP_ATTEMPTS)).toBe(true);
    expect(provider.calls.animations).toBe(9 * MAX_CLIP_ATTEMPTS);
  });

  it("regenerates one state after a fallback", async () => {
    const provider = new MockAvatarProvider({ failAnimateTimes: 100 });
    const { store, pipeline } = setup(provider);
    const created = pipeline.create(SPEC);
    await pipeline.idle(created.id);
    pipeline.select(created.id, "0");
    await pipeline.idle(created.id);
    provider.failNextAnimations(0);

    const failed = store.get(created.id)!.clips.filter((c) => c.status === "fallback");
    expect(failed.length).toBeGreaterThan(0);
    pipeline.regenerateClip(created.id, failed[0]!.state);
    await pipeline.idle(created.id);
    const clip = store.get(created.id)!.clips.find((c) => c.state === failed[0]!.state)!;
    expect(clip.status).toBe("ready");
  });

  it("estimates cost from the provider's price table", () => {
    const provider = new MockAvatarProvider();
    Object.assign(provider, {
      pricing: { stillUsd: 0.003, editUsd: 0.02, videoUsdPerSecond: 0.01 },
    });
    const estimate = estimateAvatarCost(provider);
    expect(estimate.candidatesUsd).toBeCloseTo(0.012);
    // 9 clips x 4s x $0.01 + 4 edits x $0.02 + 4 stills
    expect(estimate.fullPackUsd).toBeCloseTo(0.36 + 0.08 + 0.012);
  });
});

describe("avatar provider resolution", () => {
  it("never uses a paid provider in tests unless asked to", () => {
    const resolve = createAvatarProviderResolver({
      getSecret: () => "fal-test-key",
      env: { VITEST: "true" },
    });
    expect(resolve().id).toBe("mock");
  });

  it("defaults to fal.ai, falls back to the gateway, and explains how to add a key", () => {
    const keys = (names: string[]) => (name: string) => (names.includes(name) ? "k" : null);
    const both = createAvatarProviderResolver({
      getSecret: keys(["FAL_KEY", "AI_GATEWAY_API_KEY"]),
      env: {},
    });
    expect(both().id).toBe("fal:budget");
    // Avatars created in tests (mock) fall through to the default backend.
    expect(both("mock").id).toBe("fal:budget");
    // An avatar started on the gateway keeps using it.
    expect(both("vercel:budget").id).toBe("vercel:budget");

    const gatewayOnly = createAvatarProviderResolver({
      getSecret: keys(["AI_GATEWAY_API_KEY"]),
      env: {},
    });
    expect(gatewayOnly().id).toBe("vercel:budget");

    expect(() => createAvatarProviderResolver({ getSecret: () => null, env: {} })()).toThrow(/FAL_KEY/);

    const forcedGateway = createAvatarProviderResolver({
      getSecret: keys(["FAL_KEY", "AI_GATEWAY_API_KEY"]),
      env: { KARLI_AVATAR_PROVIDER: "vercel" },
    });
    expect(forcedGateway().id).toBe("vercel:budget");
  });
});

describe("avatar HTTP routes", () => {
  it("creates, picks, serves media and activates through the daemon", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({ port: 0, dataDir: dir });
    daemons.push(daemon);

    const estimate = await fetch(`${daemon.url}/api/avatars/estimate`).then((r) => r.json());
    expect(estimate.estimate.provider).toBe("mock");

    const bad = await fetch(`${daemon.url}/api/avatars`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "" }),
    });
    expect(bad.status).toBe(400);

    const createResp = await fetch(`${daemon.url}/api/avatars`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(SPEC),
    });
    expect(createResp.status).toBe(202);
    const { avatar } = (await createResp.json()) as { avatar: Avatar };

    const waitFor = async (predicate: (a: Avatar) => boolean): Promise<Avatar> => {
      for (let i = 0; i < 100; i++) {
        const { avatar: current } = (await fetch(`${daemon.url}/api/avatars/${avatar.id}`).then((r) =>
          r.json(),
        )) as { avatar: Avatar };
        if (predicate(current)) return current;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error("timed out waiting for avatar");
    };

    const choosing = await waitFor((a) => a.status === "choosing");
    const image = await fetch(`${daemon.url}${choosing.candidates[0]!.imageUrl}`);
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");

    const traversal = await fetch(`${daemon.url}/api/avatars/${avatar.id}/files/..%2F..%2Fkarli.sqlite`);
    expect(traversal.status).toBe(404);

    await fetch(`${daemon.url}/api/avatars/${avatar.id}/select`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ candidateId: "1" }),
    });
    const ready = await waitFor((a) => a.status === "ready");
    const clip = await fetch(`${daemon.url}${ready.clips[0]!.videoUrl}`, {
      headers: { Range: "bytes=0-3" },
    });
    expect(clip.status).toBe(206);
    expect(await clip.text()).toBe("mock");

    const list = await fetch(`${daemon.url}/api/avatars`).then((r) => r.json());
    expect(list.activeId).toBe(avatar.id);
  });
});

describe("fal provider", () => {
  it("submits to the queue, polls, and maps first+last frame inputs", async () => {
    const { FalAvatarProvider, FAL_PRESETS } = await import("../avatars/providers/fal.js");
    const requests: Array<{ url: string; body?: Record<string, unknown> }> = [];
    let polls = 0;
    const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      if (url.startsWith("https://queue.fal.run/") && init?.method === "POST") {
        return json({
          request_id: "req-123",
          status_url: "https://queue.fal.run/fal-ai/wan/requests/req-123/status",
          response_url: "https://queue.fal.run/fal-ai/wan/requests/req-123",
        });
      }
      if (url === "https://queue.fal.run/fal-ai/wan/requests/req-123/status") {
        polls += 1;
        return json({ status: polls < 2 ? "IN_PROGRESS" : "COMPLETED" });
      }
      if (url === "https://queue.fal.run/fal-ai/wan/requests/req-123") {
        return json({ video: { url: "https://cdn/clip.mp4", content_type: "video/mp4" } });
      }
      if (url === "https://cdn/clip.mp4") return new Response(new Uint8Array([1, 2, 3]));
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;

    const provider = new FalAvatarProvider("test-key", FAL_PRESETS.budget, fakeFetch);
    const frame = { data: new Uint8Array([9]), mimeType: "image/webp" };
    const clip = await provider.animate({
      firstFrame: frame,
      lastFrame: frame,
      prompt: "breathes",
      negativePrompt: "zoom",
      durationS: 5,
    });
    expect(clip.mimeType).toBe("video/mp4");
    expect(Array.from(clip.data)).toEqual([1, 2, 3]);
    const submit = requests[0]!;
    expect(submit.url).toBe("https://queue.fal.run/fal-ai/wan/v2.2-a14b/image-to-video/turbo");
    expect(submit.body?.image_url).toBe("data:image/webp;base64,CQ==");
    expect(submit.body?.end_image_url).toBe(submit.body?.image_url);
    expect(submit.body?.resolution).toBe("480p");
  });

  it("rejects non-fal queue URLs and marks HTTP 403 billing errors non-retryable", async () => {
    const { FalAvatarProvider, FAL_PRESETS, FalRequestError } = await import(
      "../avatars/providers/fal.js"
    );
    const badOriginFetch = (async () =>
      new Response(
        JSON.stringify({
          request_id: "req-bad",
          status_url: "https://evil.example.com/status",
          response_url: "https://evil.example.com/result",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;

    const badOriginProvider = new FalAvatarProvider("test-key", FAL_PRESETS.budget, badOriginFetch);
    await expect(badOriginProvider.run("meta/muse-image/edit", {})).rejects.toThrow(
      /Refusing non-fal queue URL origin/,
    );

    const billingFetch = (async () =>
      new Response(JSON.stringify({ detail: "User is locked. Reason: Exhausted balance." }), {
        status: 403,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;

    const billingProvider = new FalAvatarProvider("test-key", FAL_PRESETS.budget, billingFetch);
    await expect(billingProvider.run("meta/muse-image/edit", {})).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FalRequestError &&
        err.status === 403 &&
        err.retryable === false &&
        err.message.includes("https://fal.ai/dashboard/usage-billing/credits"),
    );
  });

  it("prices a full budget avatar well under a dollar", async () => {
    const { FalAvatarProvider, FAL_PRESETS } = await import("../avatars/providers/fal.js");
    const estimate = estimateAvatarCost(new FalAvatarProvider("k", FAL_PRESETS.budget));
    expect(estimate.fullPackUsd).toBeLessThan(0.6);
    expect(estimate.requiredPackUsd).toBeLessThan(0.3);
  });
});

describe("Vercel AI Gateway provider", () => {
  it("uses Muse Image for stills and edits and Wan 3.0 with first+last frame for clips", async () => {
    const { GatewayAvatarProvider, GATEWAY_MODELS } = await import("../avatars/providers/gateway.js");
    const calls: Array<Record<string, any>> = [];
    const file = (bytes: number[], mediaType: string) => ({
      uint8Array: new Uint8Array(bytes),
      mediaType,
      base64: "",
    });
    const deps = {
      generateImage: (async (opts: Record<string, any>) => {
        calls.push({ kind: "image", ...opts });
        const images = Array.from({ length: opts.n ?? 1 }, (_, i) => file([i], "image/png"));
        return { image: images[0], images };
      }) as any,
      generateVideo: (async (opts: Record<string, any>) => {
        calls.push({ kind: "video", ...opts });
        return { video: file([7, 7], "video/mp4"), videos: [] };
      }) as any,
    };
    const provider = new GatewayAvatarProvider("test-key", deps);

    const stills = await provider.generateStills({ prompt: "a hedgehog", count: 4 });
    expect(stills).toHaveLength(4);
    expect(calls[0]!.model.modelId).toBe(GATEWAY_MODELS.image);
    expect(calls[0]!.n).toBe(4);
    expect(calls[0]!.aspectRatio).toBe("1:1");

    const anchor = { data: new Uint8Array([1, 2]), mimeType: "image/png" };
    await provider.editImage({ image: anchor, prompt: "add a laptop" });
    expect(calls[1]!.model.modelId).toBe(GATEWAY_MODELS.image);
    expect(calls[1]!.prompt).toEqual({ text: "add a laptop", images: [anchor.data] });

    const clip = await provider.animate({
      firstFrame: anchor,
      lastFrame: anchor,
      prompt: "breathes",
      negativePrompt: "zoom",
      durationS: 4,
    });
    expect(clip).toEqual({ data: new Uint8Array([7, 7]), mimeType: "video/mp4" });
    const video = calls[2]!;
    expect(video.model.modelId).toBe(GATEWAY_MODELS.video);
    expect(video.frameImages).toEqual([
      { image: anchor.data, frameType: "first_frame" },
      { image: anchor.data, frameType: "last_frame" },
    ]);
    expect(video.duration).toBe(4);
    expect(video.generateAudio).toBe(false);
    expect(video.providerOptions.alibaba.negativePrompt).toBe("zoom");
  });

  it("prices a full avatar from the gateway list prices", async () => {
    const { GatewayAvatarProvider } = await import("../avatars/providers/gateway.js");
    const estimate = estimateAvatarCost(new GatewayAvatarProvider("k"));
    // 4 stills + 4 edits at $0.01, 9 clips x 4 s x $0.05
    expect(estimate.fullPackUsd).toBeCloseTo(0.04 + 0.04 + 1.8);
    expect(estimate.requiredPackUsd).toBeCloseTo(0.04 + 0.02 + 0.8);
  });
});

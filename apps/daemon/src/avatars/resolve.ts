import { AvatarProviderUnavailableError, type AvatarGenerationProvider } from "./provider.js";
import { FalAvatarProvider, FAL_PRESETS, type FalPresetId } from "./providers/fal.js";
import { GatewayAvatarProvider } from "./providers/gateway.js";
import { MockAvatarProvider } from "./providers/mock.js";

export interface AvatarProviderResolverOptions {
  /** Reads a secret from the daemon vault (e.g. vault.reveal). */
  getSecret: (name: string) => string | null;
  env?: Record<string, string | undefined>;
}

/**
 * Picks the avatar backend. Keys stay on the host daemon (AGENTS.md: the daemon owns credentials).
 *
 * Default: fal.ai with FAL_KEY (vault secret or env) — Muse Image + Wan 2.2 Turbo, ≈ $0.51 per avatar.
 * Fallback: Vercel AI Gateway with AI_GATEWAY_API_KEY when no fal key is set — ≈ $1.86 per avatar.
 *
 * KARLI_AVATAR_PROVIDER = "fal" | "fal:<preset>" | "vercel" | "mock"   (optional override)
 *
 * Under vitest the mock provider is always used unless KARLI_AVATAR_PROVIDER is set,
 * so a key in the developer's environment can never be billed by the test suite.
 */
export function createAvatarProviderResolver(
  options: AvatarProviderResolverOptions,
): (preferredId?: string) => AvatarGenerationProvider {
  const env = options.env ?? process.env;
  let mock: MockAvatarProvider | null = null;
  const getMock = () => (mock ??= new MockAvatarProvider());
  const secret = (name: string) => options.getSecret(name) ?? env[name]?.trim() ?? null;

  const fal = (choice: string | undefined, falKey: string) => {
    const presetId = (choice?.startsWith("fal:") ? choice.slice(4) : "budget") as FalPresetId;
    return new FalAvatarProvider(falKey, FAL_PRESETS[presetId] ?? FAL_PRESETS.budget);
  };

  return (preferredId?: string) => {
    const override = env.KARLI_AVATAR_PROVIDER?.trim();
    if (override === "mock" || (!override && env.VITEST)) return getMock();

    // An avatar keeps the backend it started with, unless the user overrides it.
    const choice = override || (preferredId === "mock" ? undefined : preferredId);
    const falKey = secret("FAL_KEY");
    const gatewayKey = secret("AI_GATEWAY_API_KEY");

    if (choice?.startsWith("vercel")) {
      if (gatewayKey) return new GatewayAvatarProvider(gatewayKey);
      if (!override && falKey) return fal(undefined, falKey);
      throw new AvatarProviderUnavailableError(
        "This avatar uses the Vercel AI Gateway. Add AI_GATEWAY_API_KEY in Settings → Secrets or .env.",
      );
    }

    if (falKey) return fal(choice, falKey);
    if (!choice?.startsWith("fal") && gatewayKey) return new GatewayAvatarProvider(gatewayKey);

    throw new AvatarProviderUnavailableError(
      "Avatar generation needs a fal.ai API key. Create one at https://fal.ai/dashboard/keys and add it " +
        "in Settings → Secrets (or .env) as FAL_KEY, then try again.",
    );
  };
}

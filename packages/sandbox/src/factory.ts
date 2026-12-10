import type { SandboxTier } from "@karli/protocol";
import {
  DockerSandbox,
  detectContainerRuntime,
} from "./docker-sandbox.js";
import { LocalWorkspaceSandbox } from "./local-workspace.js";
import type { SandboxProvider } from "./types.js";

export async function detectAvailableSandboxTiers(): Promise<SandboxTier[]> {
  const tiers: SandboxTier[] = ["local-workspace"];
  const container = await detectContainerRuntime();
  if (container.available) {
    tiers.push("docker-vm");
  }
  return tiers;
}

export interface CreateSandboxOptions {
  preferredTier?: SandboxTier;
  workspaceDir: string;
  containerName?: string;
  image?: string;
}

/**
 * Creates a SandboxProvider, automatically falling back to Tier 1 LocalWorkspaceSandbox
 * if Docker/Podman is requested but unavailable on the host machine.
 */
export async function createSandboxProvider(
  options: CreateSandboxOptions,
): Promise<SandboxProvider> {
  if (options.preferredTier === "docker-vm") {
    const runtime = await detectContainerRuntime();
    if (runtime.available && runtime.runtime) {
      return new DockerSandbox({
        workspaceDir: options.workspaceDir,
        containerName: options.containerName ?? "karli-sandbox-default",
        runtime: runtime.runtime,
        image: options.image,
      });
    }
  }

  return new LocalWorkspaceSandbox(options.workspaceDir);
}

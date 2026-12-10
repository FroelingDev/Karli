import type { SandboxTier } from "@karli/protocol";

export interface SandboxExecOptions {
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  env?: Record<string, string>;
}

export interface SandboxExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  durationMs: number;
}

export interface SandboxFileEntry {
  name: string;
  path: string;
  type: "file" | "directory";
  sizeBytes?: number;
}

export interface SandboxExposedPort {
  containerPort: number;
  hostPort: number;
  url: string;
}

/**
 * Unified Virtual Computer interface shared across Tier 1 (Local Scoped Workspace),
 * Tier 2 (Local Docker/Podman/VM Container), and Tier 3 (BYO Cloud Sandbox).
 */
export interface SandboxProvider {
  readonly tier: SandboxTier;
  readonly workspaceDir: string;

  exec(command: string, options?: SandboxExecOptions): Promise<SandboxExecResult>;
  readFile(relPath: string): Promise<string>;
  writeFile(relPath: string, content: string): Promise<{ path: string; bytes: number }>;
  listFiles(relPath?: string): Promise<SandboxFileEntry[]>;
  exposePort(port: number): Promise<SandboxExposedPort>;
  dispose(): Promise<void>;
}

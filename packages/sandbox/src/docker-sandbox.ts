import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { resolveScopedPath } from "./path-guard.js";
import type {
  SandboxExecOptions,
  SandboxExecResult,
  SandboxExposedPort,
  SandboxFileEntry,
  SandboxProvider,
} from "./types.js";

const execFileAsync = promisify(execFile);

export type ContainerRuntime = "apple-container" | "docker" | "podman";
export type InstalledContainerApp = "apple-container" | "orbstack" | "docker-desktop";

export interface DetectedContainerRuntime {
  available: boolean;
  runtime?: ContainerRuntime;
  installedApp?: InstalledContainerApp | null;
}

async function hasBinary(bin: string): Promise<boolean> {
  try {
    await execFileAsync(process.platform === "win32" ? "where" : "which", [bin], {
      timeout: 2000,
    });
    return true;
  } catch {
    return false;
  }
}

export async function detectInstalledContainerApp(): Promise<InstalledContainerApp | null> {
  if (process.platform !== "darwin") return null;
  if (await hasBinary("container")) return "apple-container";
  if (existsSync("/Applications/OrbStack.app")) return "orbstack";
  if (existsSync("/Applications/Docker.app")) return "docker-desktop";
  return null;
}

/**
 * Checks whether Apple's native `container` CLI (macOS 26+ Virtualization.framework — zero Docker!),
 * Docker, or Podman is installed and its runtime is responsive.
 */
export async function detectContainerRuntime(): Promise<DetectedContainerRuntime> {
  if (process.platform === "darwin") {
    try {
      await execFileAsync("container", ["system", "status"], { timeout: 2500 });
      return { available: true, runtime: "apple-container", installedApp: "apple-container" };
    } catch {
      // Apple container CLI not installed or not started — check Docker/Podman
    }
  }

  for (const runtime of ["docker", "podman"] as const) {
    try {
      await execFileAsync(runtime, ["info", "--format", "{{.ID}}"], { timeout: 2500 });
      return { available: true, runtime };
    } catch {
      // Try next runtime
    }
  }

  const installedApp = await detectInstalledContainerApp();
  return { available: false, installedApp };
}

/**
 * Attempts to start an installed-but-stopped container runtime on macOS
 * (Apple `container system start`, OrbStack, or Docker Desktop) and waits
 * until the runtime responds or the timeout expires.
 */
export async function launchContainerRuntime(
  timeoutMs = 45_000,
): Promise<DetectedContainerRuntime> {
  const initial = await detectContainerRuntime();
  if (initial.available) return initial;

  const installed = initial.installedApp ?? (await detectInstalledContainerApp());
  if (!installed) return initial;

  try {
    if (installed === "apple-container") {
      await execFileAsync("container", ["system", "start"], { timeout: 25_000 });
    } else if (installed === "orbstack") {
      await execFileAsync("open", ["-a", "OrbStack"], { timeout: 10_000 });
    } else if (installed === "docker-desktop") {
      await execFileAsync("open", ["-a", "Docker"], { timeout: 10_000 });
    }
  } catch {
    // Even if launch returns non-zero (e.g. already starting), poll until ready
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const next = await detectContainerRuntime();
    if (next.available) return next;
    await delay(1_250);
  }

  return detectContainerRuntime();
}

export interface DockerSandboxOptions {
  workspaceDir: string;
  containerName: string;
  runtime?: ContainerRuntime;
  image?: string;
  memoryLimit?: string;
  cpuLimit?: string;
}

/**
 * Tier 2 Virtual Computer: Persistent isolated Linux container (Docker / OrbStack / Podman)
 * with the Karli workspace mounted at /workspace and resource limits enforced.
 */
export class DockerSandbox implements SandboxProvider {
  readonly tier = "docker-vm" as const;
  readonly workspaceDir: string;
  private readonly runtime: ContainerRuntime;
  private readonly containerName: string;
  private readonly image: string;
  private readonly memoryLimit: string;
  private readonly cpuLimit: string;
  private started = false;

  constructor(options: DockerSandboxOptions) {
    this.workspaceDir = options.workspaceDir;
    this.containerName = options.containerName.replace(/[^a-zA-Z0-9_.-]/g, "-");
    this.runtime = options.runtime ?? "docker";
    this.image = options.image ?? "node:22-bookworm";
    this.memoryLimit = options.memoryLimit ?? "2g";
    this.cpuLimit = options.cpuLimit ?? "2";
  }

  private async ensureContainerRunning(): Promise<void> {
    if (this.started) return;
    await mkdir(this.workspaceDir, { recursive: true });

    try {
      const { stdout } = await execFileAsync(
        this.runtime,
        ["inspect", "-f", "{{.State.Running}}", this.containerName],
        { timeout: 4000 },
      );
      if (stdout.trim() === "true") {
        this.started = true;
        return;
      }
      await execFileAsync(this.runtime, ["start", this.containerName], { timeout: 10_000 });
      this.started = true;
      return;
    } catch {
      // Container does not exist yet — create and start it
    }

    await execFileAsync(
      this.runtime,
      [
        "run",
        "-d",
        "--name",
        this.containerName,
        "--memory",
        this.memoryLimit,
        "--cpus",
        this.cpuLimit,
        "-v",
        `${this.workspaceDir}:/workspace`,
        "-w",
        "/workspace",
        this.image,
        "sleep",
        "infinity",
      ],
      { timeout: 60_000 },
    );
    this.started = true;
  }

  async exec(
    command: string,
    options: SandboxExecOptions = {},
  ): Promise<SandboxExecResult> {
    await this.ensureContainerRunning();

    const timeoutMs = options.timeoutMs ?? 45_000;
    const maxBytes = options.maxOutputBytes ?? 256 * 1024;
    const startedAt = Date.now();

    const containerCwd = options.cwd
      ? `/workspace/${relative(this.workspaceDir, resolveScopedPath(this.workspaceDir, options.cwd))}`
      : "/workspace";

    const args = ["exec", "-w", containerCwd];
    if (options.env) {
      for (const [k, v] of Object.entries(options.env)) {
        args.push("-e", `${k}=${v}`);
      }
    }
    args.push(this.containerName, "/bin/sh", "-c", command);

    return new Promise<SandboxExecResult>((resolvePromise, rejectPromise) => {
      const child = spawn(this.runtime, args, { stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        if (stdout.length < maxBytes) {
          stdout += chunk.slice(0, maxBytes - stdout.length);
        }
      });

      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        if (stderr.length < maxBytes) {
          stderr += chunk.slice(0, maxBytes - stderr.length);
        }
      });

      child.on("error", (err) => {
        clearTimeout(timer);
        rejectPromise(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        resolvePromise({
          stdout,
          stderr,
          exitCode: code ?? (timedOut ? 124 : 1),
          timedOut,
          durationMs: Date.now() - startedAt,
        });
      });
    });
  }

  async readFile(relPath: string): Promise<string> {
    const fullPath = resolveScopedPath(this.workspaceDir, relPath);
    return readFile(fullPath, "utf8");
  }

  async writeFile(
    relPath: string,
    content: string,
  ): Promise<{ path: string; bytes: number }> {
    const fullPath = resolveScopedPath(this.workspaceDir, relPath);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, content, "utf8");
    return {
      path: relative(this.workspaceDir, fullPath) || relPath,
      bytes: Buffer.byteLength(content, "utf8"),
    };
  }

  async listFiles(relPath = "."): Promise<SandboxFileEntry[]> {
    await mkdir(this.workspaceDir, { recursive: true });
    const fullPath = resolveScopedPath(this.workspaceDir, relPath);
    const entries = await readdir(fullPath, { withFileTypes: true });
    const results: SandboxFileEntry[] = [];
    for (const entry of entries) {
      const entryFull = resolveScopedPath(fullPath, entry.name);
      const rel = relative(this.workspaceDir, entryFull);
      if (entry.isDirectory()) {
        results.push({ name: entry.name, path: rel, type: "directory" });
      } else {
        const st = await stat(entryFull).catch(() => null);
        results.push({ name: entry.name, path: rel, type: "file", sizeBytes: st?.size });
      }
    }
    return results;
  }

  async exposePort(port: number): Promise<SandboxExposedPort> {
    return {
      containerPort: port,
      hostPort: port,
      url: `http://127.0.0.1:${port}`,
    };
  }

  async dispose(): Promise<void> {
    if (!this.started) return;
    await execFileAsync(this.runtime, ["rm", "-f", this.containerName], {
      timeout: 10_000,
    }).catch(() => undefined);
    this.started = false;
  }
}

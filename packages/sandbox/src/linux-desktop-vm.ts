import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve, relative } from "node:path";
import { resolveScopedPath } from "./path-guard.js";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { VirtualComputerMode, VirtualComputerStatus } from "@karli/protocol";
import {
  detectContainerRuntime,
  launchContainerRuntime,
  type ContainerRuntime,
} from "./docker-sandbox.js";
import type { SandboxExecOptions, SandboxExecResult } from "./types.js";

const execFileAsync = promisify(execFile);

export const DEFAULT_LINUX_VM_IMAGE = "karli-linux-desktop:shared-v1";
const VM_PROFILES_DIR = "/karli-browser-profiles";
const VM_READY_COMMAND = 'test -s /tmp/karli-dbus-env.sh && xdpyinfo -display :99 >/dev/null && curl -fsS http://127.0.0.1:6080/vnc.html >/dev/null';

function browserSessionKey(threadId: string): string {
  return `chat-${createHash("sha256").update(threadId).digest("hex").slice(0, 32)}`;
}

function computerError(stderr: string): SandboxExecResult {
  return { stdout: "", stderr, exitCode: 1, timedOut: false, durationMs: 0 };
}
export const DEFAULT_NOVNC_PORT = 6080;

export interface LinuxVirtualComputerOptions {
  workspaceDir: string;
  browserProfilesDir?: string;
  containerName?: string;
  image?: string;
  noVncPort?: number;
  initialMode?: VirtualComputerMode;
  idleTimeoutMinutes?: number;
  dockerfileDir?: string;
  onLifecycleChange?: () => void;
}

function locateDockerfileDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../../../docker/karli-linux-desktop"),
    resolve(here, "../../../../docker/karli-linux-desktop"),
    resolve(process.cwd(), "docker/karli-linux-desktop"),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, "Dockerfile"))) return dir;
  }
  return null;
}

async function hasHostCli(bin: string): Promise<boolean> {
  const locator = process.platform === "win32" ? "where" : "which";
  try {
    await execFileAsync(locator, [bin], { timeout: 2_000 });
    return true;
  } catch {
    return false;
  }
}

function runtimeBinary(runtime: ContainerRuntime): string {
  return runtime === "apple-container" ? "container" : runtime;
}

/**
 * Rakazo-inspired Virtual Computer manager for Karli:
 * - Supports Apple's native `container` runtime (Docker-free Virtualization.framework on macOS 26+),
 *   Docker Desktop / OrbStack, and Podman.
 * - One computer for all chats, with distinct persistent browser profiles.
 * - Read-only live viewing and automatic idle suspension.
 */
export class LinuxVirtualComputer {
  readonly workspaceDir: string;
  readonly browserProfilesDir: string;
  readonly baseContainerName: string;
  readonly image: string;
  readonly noVncPort: number;
  private mode: VirtualComputerMode;
  private startPromise: Promise<VirtualComputerStatus> | null = null;
  private stopPromise: Promise<VirtualComputerStatus> | null = null;
  private ready = false;
  private activeCommands = 0;
  private readonly browserCommands = new Map<string, Promise<SandboxExecResult>>();
  private readonly onLifecycleChange?: () => void;
  private idleTimeoutMinutes: number;
  private lastActivityAt = Date.now();
  private idleTimer: ReturnType<typeof setInterval> | null = null;
  private building = false;
  private starting = false;
  private lastError: string | null = null;
  private readonly dockerfileDir: string | null;

  constructor(options: LinuxVirtualComputerOptions) {
    this.workspaceDir = options.workspaceDir;
    this.browserProfilesDir = options.browserProfilesDir ?? join(dirname(options.workspaceDir), "browser-profiles");
    this.onLifecycleChange = options.onLifecycleChange;
    this.baseContainerName = (options.containerName ?? "karli-linux-vm").replace(
      /[^a-zA-Z0-9_.-]/g,
      "-",
    );
    this.image = options.image ?? DEFAULT_LINUX_VM_IMAGE;
    this.noVncPort = options.noVncPort ?? DEFAULT_NOVNC_PORT;
    this.mode = options.initialMode ?? "linux-vm";
    this.idleTimeoutMinutes = options.idleTimeoutMinutes ?? 30;
    this.dockerfileDir = options.dockerfileDir ?? locateDockerfileDir();
  }

  get containerName(): string {
    return this.baseContainerName;
  }

  getBrowserProfileDir(threadId?: string): string {
    return threadId ? join(this.browserProfilesDir, browserSessionKey(threadId)) : this.browserProfilesDir;
  }

  getMode(): VirtualComputerMode {
    return this.mode;
  }

  setMode(next: VirtualComputerMode): VirtualComputerMode {
    this.mode = next;
    return this.mode;
  }

  // While a human is signing in (agent-requested or manual takeover), every agent
  // path that could observe or operate the shared screen / browser is blocked.
  private humanControl = false;

  setHumanControl(next: boolean): boolean {
    this.humanControl = next;
    this.touchActivity();
    this.onLifecycleChange?.();
    return this.humanControl;
  }

  getHumanControl(): boolean {
    return this.humanControl;
  }

  /** Heads-up: new parallel sessions must not steal the sign-in window's focus. */
  get hasInteractiveSignIn(): boolean {
    return this.humanControl;
  }

  getScreenVncUrl(): string | null {
    if (!this.ready || this.mode !== "linux-vm") return null;
    const viewOnly = this.humanControl ? "false" : "true";
    return `http://127.0.0.1:${this.noVncPort}/vnc.html?autoconnect=true&resize=scale&view_only=${viewOnly}`;
  }

  touchActivity(): void {
    this.lastActivityAt = Date.now();
  }

  startIdleWatcher(): void {
    if (this.idleTimer || this.idleTimeoutMinutes <= 0) return;
    this.idleTimer = setInterval(() => {
      if (this.activeCommands || this.startPromise || this.humanControl || this.mode !== "linux-vm") return;
      const idleMs = Date.now() - this.lastActivityAt;
      if (idleMs > this.idleTimeoutMinutes * 60_000) {
        this.stop().catch(() => undefined);
      }
    }, 60_000);
    this.idleTimer.unref();
  }

  stopIdleWatcher(): void {
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private async isImagePresent(runtime: ContainerRuntime): Promise<boolean> {
    const cli = runtimeBinary(runtime);
    try {
      await execFileAsync(cli, ["image", "inspect", this.image], { timeout: 3_000 });
      return true;
    } catch {
      return false;
    }
  }

  private async isContainerRunning(runtime: ContainerRuntime): Promise<boolean> {
    const cli = runtimeBinary(runtime);
    try {
      if (runtime === "apple-container") {
        const { stdout } = await execFileAsync(cli, ["ls", "--format", "json"], {
          timeout: 3_000,
        });
        const items = JSON.parse(stdout) as Array<{
          configuration?: { id?: string };
          status?: string;
        }>;
        return items.some(
          (c) =>
            c.configuration?.id === this.containerName &&
            String(c.status).toLowerCase() === "running",
        );
      }
      const { stdout } = await execFileAsync(
        cli,
        ["inspect", "-f", "{{.State.Running}}", this.containerName],
        { timeout: 3_000 },
      );
      return stdout.trim() === "true";
    } catch {
      return false;
    }
  }

  async getStatus(): Promise<VirtualComputerStatus> {
    const [detectedRuntime, hostDesktopCli, hostBrowserCli] = await Promise.all([
      detectContainerRuntime(),
      hasHostCli("agent-desktop"),
      hasHostCli("agent-browser"),
    ]);

    const homeDir = this.workspaceDir;
    const browserProfileDir = this.getBrowserProfileDir();

    if (!detectedRuntime.available || !detectedRuntime.runtime) {
      const installedHint =
        detectedRuntime.installedApp === "docker-desktop"
          ? "Docker Desktop is installed on this Mac but not running. Click Boot Linux Virtual Computer to launch Docker Desktop automatically."
          : detectedRuntime.installedApp === "orbstack"
            ? "OrbStack is installed on this Mac but not running. Click Boot Linux Virtual Computer to start OrbStack automatically."
            : detectedRuntime.installedApp === "apple-container"
              ? "Apple container CLI is installed but not running. Click Boot Linux Virtual Computer to run `container system start` automatically."
              : "No Linux container runtime detected. Start Docker Desktop (or install Apple `container` CLI for Docker-free macOS VMs) to boot Karli's Linux computer.";
      return {
        mode: this.mode,
        scope: "shared",
        state: this.mode === "linux-vm" ? "docker-unavailable" : "running",
        runtime: null,
        containerName: this.containerName,
        image: this.image,
        imageBuilt: false,
        vncUrl: null,
        noVncPort: null,
        humanControl: this.humanControl,
        idleTimeoutMinutes: this.idleTimeoutMinutes,
        agentDesktopAvailable: hostDesktopCli,
        agentBrowserAvailable: hostBrowserCli,
        workspaceDir: homeDir,
        browserProfileDir,
        lastError:
          this.lastError ??
          (this.mode === "linux-vm" ? installedHint : null),
      };
    }

    const runtime = detectedRuntime.runtime;
    const [imageBuilt, running] = await Promise.all([
      this.isImagePresent(runtime),
      this.isContainerRunning(runtime),
    ]);

    const state: VirtualComputerStatus["state"] = this.building
      ? "building"
      : this.starting
        ? "starting"
        : running && this.ready
          ? "running"
          : "stopped";

    return {
      mode: this.mode,
      scope: "shared",
      state,
      runtime,
      containerName: this.containerName,
      image: this.image,
      imageBuilt,
      vncUrl: running && this.ready ? this.getScreenVncUrl() : null,
      noVncPort: running && this.ready ? this.noVncPort : null,
      humanControl: this.humanControl,
      idleTimeoutMinutes: this.idleTimeoutMinutes,
      agentDesktopAvailable: this.mode === "linux-vm" ? running && this.ready : hostDesktopCli,
      agentBrowserAvailable: this.mode === "linux-vm" ? running && this.ready : hostBrowserCli,
      workspaceDir: homeDir,
      browserProfileDir,
      lastError: this.lastError,
    };
  }

  private async waitForReady(runtime: ContainerRuntime, timeoutMs = 20_000): Promise<void> {
    const cli = runtimeBinary(runtime);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        await execFileAsync(
          cli,
          ["exec", this.containerName, "/bin/bash", "-lc", VM_READY_COMMAND],
          { timeout: 3_000 },
        );
        this.ready = true;
        return;
      } catch {
        if (!(await this.isContainerRunning(runtime))) {
          throw new Error("Linux Virtual Computer exited during startup.");
        }
        await delay(250);
      }
    }
    throw new Error("Linux Virtual Computer timed out waiting for desktop and noVNC readiness.");
  }

  private async ensureContainerReady(runtime: ContainerRuntime): Promise<boolean> {
    if (this.ready && (await this.isContainerRunning(runtime))) return true;
    this.ready = false;
    return false;
  }

  async start(): Promise<VirtualComputerStatus> {
    if (this.stopPromise) await this.stopPromise;
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.doStart().finally(() => {
      this.startPromise = null;
      this.onLifecycleChange?.();
    });
    this.onLifecycleChange?.();
    return this.startPromise;
  }

  private async doStart(): Promise<VirtualComputerStatus> {
    this.lastError = null;
    this.touchActivity();
    let detected = await detectContainerRuntime();
    if ((!detected.available || !detected.runtime) && detected.installedApp) {
      this.starting = true;
      this.onLifecycleChange?.();
      detected = await launchContainerRuntime(45_000);
      this.starting = false;
    }
    if (!detected.available || !detected.runtime) {
      this.ready = false;
      this.lastError = detected.installedApp
        ? `Started ${detected.installedApp === "docker-desktop" ? "Docker Desktop" : detected.installedApp}, waiting for engine readiness. Click Boot again once it finishes starting.`
        : "No Linux container runtime is running. Open Docker Desktop (or install Apple `container` CLI) and click Boot again.";
      return this.getStatus();
    }

    const runtime = detected.runtime;
    const cli = runtimeBinary(runtime);
    const homeDir = this.workspaceDir;
    await mkdir(homeDir, { recursive: true });
    await mkdir(this.browserProfilesDir, { recursive: true });
    await mkdir(this.getBrowserProfileDir(), { recursive: true });

    try {
      const hasImage = await this.isImagePresent(runtime);
      if (!hasImage) {
        if (!this.dockerfileDir) {
          throw new Error(
            "Could not locate docker/karli-linux-desktop/Dockerfile to build the Linux VM image.",
          );
        }
        this.building = true;
        this.onLifecycleChange?.();
        await execFileAsync(cli, ["build", "-t", this.image, this.dockerfileDir], {
          timeout: 10 * 60 * 1000,
          maxBuffer: 16 * 1024 * 1024,
        });
        this.building = false;
      }

      this.starting = true;
      this.onLifecycleChange?.();
      if (await this.isContainerRunning(runtime)) {
        await this.waitForReady(runtime);
        this.starting = false;
        this.mode = "linux-vm";
        this.startIdleWatcher();
        return this.getStatus();
      }

      this.ready = false;
      await execFileAsync(cli, ["rm", "-f", this.containerName], {
        timeout: 8_000,
      }).catch(() => undefined);

      const runArgs =
        runtime === "apple-container"
          ? [
              "run",
              "-d",
              "--name",
              this.containerName,
              "--memory",
              "4g",
              "--cpus",
              "2",
              "-p",
              `127.0.0.1:${this.noVncPort}:6080`,
              "-v",
              `${homeDir}:/workspace`,
              "-v",
              `${this.browserProfilesDir}:${VM_PROFILES_DIR}`,
              "-w",
              "/workspace",
              this.image,
            ]
          : [
              "run",
              "-d",
              "--name",
              this.containerName,
              "--shm-size=1g",
              "--memory=4g",
              "--cpus=2",
              "-p",
              `127.0.0.1:${this.noVncPort}:6080`,
              "-v",
              `${homeDir}:/workspace`,
              "-v",
              `${this.browserProfilesDir}:${VM_PROFILES_DIR}`,
              "-w",
              "/workspace",
              this.image,
            ];

      await execFileAsync(cli, runArgs, { timeout: 45_000 });
      await this.waitForReady(runtime);
      this.mode = "linux-vm";
      this.startIdleWatcher();
    } catch (err) {
      this.ready = false;
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.building = false;
      this.starting = false;
    }

    return this.getStatus();
  }

  async stop(): Promise<VirtualComputerStatus> {
    if (this.startPromise) await this.startPromise.catch(() => undefined);
    if (this.stopPromise) return this.stopPromise;
    this.stopPromise = this.doStop().finally(() => {
      this.stopPromise = null;
      this.onLifecycleChange?.();
    });
    return this.stopPromise;
  }

  private async doStop(): Promise<VirtualComputerStatus> {
    this.lastError = null;
    this.ready = false;
    this.humanControl = false;
    this.stopIdleWatcher();
    const detected = await detectContainerRuntime();
    if (detected.available && detected.runtime) {
      const cli = runtimeBinary(detected.runtime);
      await execFileAsync(cli, ["stop", this.containerName], {
        timeout: 15_000,
      }).catch(() => undefined);
    }
    return this.getStatus();
  }

  async restart(): Promise<VirtualComputerStatus> {
    this.setHumanControl(false);
    await this.stop();
    return this.start();
  }

  /** Agent shell commands must never reach the shared VM while a human signs in. */
  private agentControlError(): SandboxExecResult {
    return computerError(
      "A person is signing in or has taken control of Karli's shared computer. Agent desktop, browser, screenshot, and shell access is paused. Wait for them to finish; do not attempt to inspect credentials.",
    );
  }

  async execInLinuxVm(
    command: string,
    options: SandboxExecOptions & { allowDuringSignIn?: boolean } = {},
  ): Promise<SandboxExecResult> {
    if (this.humanControl && !options.allowDuringSignIn) {
      return this.agentControlError();
    }
    this.touchActivity();
    const detected = await detectContainerRuntime();
    if (!detected.available || !detected.runtime) {
      throw new Error(
        "Linux Virtual Computer requires Docker Desktop or Apple `container` CLI to be running.",
      );
    }
    const runtime = detected.runtime;
    const cli = runtimeBinary(runtime);
    if (!(await this.ensureContainerReady(runtime))) {
      const status = await this.start();
      if (status.state !== "running") {
        throw new Error(status.lastError ?? "Failed to start Linux Virtual Computer.");
      }
    }

    const timeoutMs = options.timeoutMs ?? 60_000;
    const maxBytes = options.maxOutputBytes ?? 256 * 1024;
    const startedAt = Date.now();
    this.activeCommands += 1;

    const wrappedCmd =
      `[ -f /tmp/karli-dbus-env.sh ] && . /tmp/karli-dbus-env.sh; export DISPLAY=:99; ${command}`;

    const containerCwd = options.cwd
      ? `/workspace/${relative(this.workspaceDir, resolveScopedPath(this.workspaceDir, options.cwd))}`
      : "/workspace";
    const args = ["exec", "-w", containerCwd];
    if (options.env) {
      for (const [k, v] of Object.entries(options.env)) {
        args.push("-e", `${k}=${v}`);
      }
    }
    args.push(this.containerName, "/bin/bash", "-lc", wrappedCmd);

    try {
      return await new Promise<SandboxExecResult>((resolvePromise, rejectPromise) => {
        const child = spawn(cli, args, { stdio: ["ignore", "pipe", "pipe"] });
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
    } finally {
      this.activeCommands = Math.max(0, this.activeCommands - 1);
      this.touchActivity();
    }
  }

  async captureScreenshot(): Promise<{ dataUrl: string; capturedAt: string } | null> {
    if (this.humanControl) return null;
    const detected = await detectContainerRuntime();
    if (!detected.available || !detected.runtime) return null;
    const running = await this.isContainerRunning(detected.runtime);
    if (!running) return null;

    const res = await this.execInLinuxVm(
      "scrot -o /tmp/karli-screen.png && base64 -w 0 /tmp/karli-screen.png",
      { timeoutMs: 10_000, maxOutputBytes: 8 * 1024 * 1024 },
    );
    if (res.exitCode !== 0 || !res.stdout.trim()) return null;

    return {
      dataUrl: `data:image/png;base64,${res.stdout.trim()}`,
      capturedAt: new Date().toISOString(),
    };
  }

  async runAgentDesktop(args: string[]): Promise<SandboxExecResult> {
    if (this.humanControl) return this.agentControlError();
    this.touchActivity();
    const quoted = args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ");
    if (this.mode === "linux-vm") {
      return this.execInLinuxVm(`agent-desktop ${quoted}`, { timeoutMs: 30_000 });
    }
    if (this.mode === "host-desktop") {
      return this.runHostCommand("agent-desktop", args);
    }
    return computerError(
      "Desktop automation is disabled in Local Workspace mode. Switch Karli's Computer to Linux Virtual Computer or Host Mac mode.",
    );
  }

  async openSignInPage(url: string, threadId: string): Promise<SandboxExecResult> {
    if (this.mode === "local-workspace") {
      return computerError(
        "Private sign-in requires Linux Virtual Computer or Host Mac mode.",
      );
    }
    if (this.humanControl) {
      return computerError("Another sign-in is already waiting for the user.");
    }
    this.setHumanControl(true);
    const result = await this.runAgentBrowser(["open", url], threadId, {
      allowDuringSignIn: true,
      headed: true,
    });
    if (result.exitCode !== 0 || result.timedOut) this.setHumanControl(false);
    return result;
  }

  async runAgentBrowser(
    args: string[],
    threadId?: string,
    options: { allowDuringSignIn?: boolean; headed?: boolean } = {},
  ): Promise<SandboxExecResult> {
    if (this.humanControl && !options.allowDuringSignIn) return this.agentControlError();
    this.touchActivity();
    if (this.mode === "local-workspace") {
      return computerError(
        "Browser automation is disabled in Local Workspace mode. Switch Karli's Computer to Linux Virtual Computer or Host Mac mode.",
      );
    }
    const key = threadId ? browserSessionKey(threadId) : "shared";
    const strippedArgs: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const arg = args[i] ?? "";
      if (arg === "--session" || arg === "--profile" || arg === "--session-name" || arg === "--cdp" || arg === "--auto-connect") {
        i += 1;
        continue;
      }
      if (
        arg.startsWith("--session=") ||
        arg.startsWith("--profile=") ||
        arg.startsWith("--session-name=") ||
        arg.startsWith("--cdp=") ||
        arg === "--headed"
      ) {
        continue;
      }
      strippedArgs.push(arg);
    }

    if (this.mode === "linux-vm") {
      const profileDir = `${VM_PROFILES_DIR}/${key}`;
      const fullArgs = ["--session", key, "--profile", profileDir, ...(this.mode === "linux-vm" ? ["--headed"] : []), ...strippedArgs];
      const quoted = fullArgs.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ");
      const run = (this.browserCommands.get(key) ?? Promise.resolve(computerError("")))
        .catch(() => undefined)
        .then(() =>
          this.execInLinuxVm(`mkdir -p '${profileDir}' && agent-browser ${quoted}`, {
            timeoutMs: 45_000,
            allowDuringSignIn: options.allowDuringSignIn,
          }),
        );
      this.browserCommands.set(key, run);
      return run.finally(() => {
        if (this.browserCommands.get(key) === run) {
          this.browserCommands.delete(key);
        }
      });
    }

    const hostProfileDir = this.getBrowserProfileDir(threadId);
    await mkdir(hostProfileDir, { recursive: true });
    const fullArgs = [
      "--session",
      key,
      "--profile",
      hostProfileDir,
      ...(options.headed ? ["--headed"] : []),
      ...strippedArgs,
    ];
    const run = (this.browserCommands.get(key) ?? Promise.resolve(computerError("")))
      .catch(() => undefined)
      .then(() => this.runHostCommand("agent-browser", fullArgs));
    this.browserCommands.set(key, run);
    return run.finally(() => {
      if (this.browserCommands.get(key) === run) {
        this.browserCommands.delete(key);
      }
    });
  }

  private runHostCommand(command: string, args: string[]): Promise<SandboxExecResult> {
    const startedAt = Date.now();
    return new Promise<SandboxExecResult>((resolvePromise) => {
      const child = spawn(command, args, {
        cwd: this.workspaceDir,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (d: string) => {
        stdout += d;
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (d: string) => {
        stderr += d;
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        resolvePromise({
          stdout,
          stderr: `${stderr}\n${err.message}`.trim(),
          exitCode: 127,
          timedOut: false,
          durationMs: Date.now() - startedAt,
        });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolvePromise({
          stdout,
          stderr,
          exitCode: code ?? 1,
          timedOut: false,
          durationMs: Date.now() - startedAt,
        });
      });
    });
  }
}

import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, relative } from "node:path";
import { resolveScopedPath } from "./path-guard.js";
import type {
  SandboxExecOptions,
  SandboxExecResult,
  SandboxExposedPort,
  SandboxFileEntry,
  SandboxProvider,
} from "./types.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_OUTPUT_BYTES = 256 * 1024;

const SENSITIVE_ENV_KEYS = new Set([
  "KARLI_MCP_TOKEN",
  "SUPABASE_SERVICE_ROLE_KEY",
  "KARLI_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
]);

function buildSafeEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!SENSITIVE_ENV_KEYS.has(key)) {
      env[key] = value;
    }
  }
  return { ...env, ...extra };
}

/**
 * Tier 1 Virtual Computer: Zero-setup scoped local workspace.
 * Enforces strict path containment, timeouts, output caps, and secret env scrubbing.
 */
export class LocalWorkspaceSandbox implements SandboxProvider {
  readonly tier = "local-workspace" as const;
  readonly workspaceDir: string;

  constructor(workspaceDir: string) {
    this.workspaceDir = workspaceDir;
  }

  async exec(
    command: string,
    options: SandboxExecOptions = {},
  ): Promise<SandboxExecResult> {
    await mkdir(this.workspaceDir, { recursive: true });

    const cwd = options.cwd
      ? resolveScopedPath(this.workspaceDir, options.cwd)
      : this.workspaceDir;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    const startedAt = Date.now();

    return new Promise<SandboxExecResult>((resolvePromise, rejectPromise) => {
      const shell = process.platform === "win32" ? "cmd.exe" : "/bin/sh";
      const shellArgs = process.platform === "win32" ? ["/c", command] : ["-c", command];

      const child = spawn(shell, shellArgs, {
        cwd,
        env: buildSafeEnv(options.env),
        stdio: ["ignore", "pipe", "pipe"],
      });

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
      if (entry.name === ".DS_Store") continue;
      const entryFull = resolveScopedPath(fullPath, entry.name);
      const rel = relative(this.workspaceDir, entryFull);
      if (entry.isDirectory()) {
        results.push({ name: entry.name, path: rel, type: "directory" });
      } else {
        const st = await stat(entryFull).catch(() => null);
        results.push({
          name: entry.name,
          path: rel,
          type: "file",
          sizeBytes: st?.size,
        });
      }
    }

    return results.sort((a, b) => {
      if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async exposePort(port: number): Promise<SandboxExposedPort> {
    return {
      containerPort: port,
      hostPort: port,
      url: `http://127.0.0.1:${port}`,
    };
  }

  async dispose(): Promise<void> {
    // Scoped local workspace persists on disk across sessions
  }
}

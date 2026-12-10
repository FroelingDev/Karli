import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface DetectedBinary {
  found: boolean;
  path?: string;
  version?: string;
}

/**
 * Builds an augmented PATH that includes common user/Homebrew CLI locations
 * (`~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`) even when Electron is
 * launched from Finder/Dock with a minimal macOS PATH.
 */
export function getAugmentedPath(basePath = process.env.PATH ?? ""): string {
  const home = homedir();
  const extras =
    process.platform === "win32"
      ? [
          join(process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "agy", "bin"),
          join(home, ".local", "bin"),
        ]
      : [
          join(home, ".local", "bin"),
          join(home, ".bun", "bin"),
          "/opt/homebrew/bin",
          "/usr/local/bin",
        ];

  const parts = [...basePath.split(delimiter), ...extras].filter(Boolean);
  return Array.from(new Set(parts)).join(delimiter);
}

/**
 * Builds a clean environment for spawning BYO-subscription CLIs (Claude Code, Codex, etc.),
 * removing Electron runtime variables that break child tools and optionally stripping API keys
 * so the CLI uses the user's subscription login instead of API billing.
 */
export function buildCleanCliEnv(options: {
  stripKeys?: string[];
  extra?: Record<string, string>;
} = {}): NodeJS.ProcessEnv {
  const strip = new Set(
    [
      "ELECTRON_RUN_AS_NODE",
      "CHROME_CRASHPAD_PIPE_NAME",
      ...(options.stripKeys ?? []),
    ].map((k) => k.toUpperCase()),
  );

  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (strip.has(key.toUpperCase())) continue;
    env[key] = value;
  }

  env.PATH = getAugmentedPath(env.PATH);

  if (options.extra) {
    for (const [key, value] of Object.entries(options.extra)) {
      env[key] = value;
    }
  }

  return env;
}

/**
 * Checks if a CLI binary exists in the augmented PATH and reads its --version output.
 */
export async function detectCliBinary(command: string): Promise<DetectedBinary> {
  const augmentedPath = getAugmentedPath();
  const ext = process.platform === "win32" ? ".exe" : "";
  let binaryPath: string | undefined;

  for (const dir of augmentedPath.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, `${command}${ext}`);
    if (existsSync(candidate)) {
      binaryPath = candidate;
      break;
    }
  }

  if (!binaryPath) {
    const locator = process.platform === "win32" ? "where" : "which";
    try {
      const { stdout: resolved } = await execFileAsync(locator, [command], {
        timeout: 2500,
        env: buildCleanCliEnv(),
      });
      binaryPath = resolved.trim().split(/\r?\n/)[0]?.trim();
    } catch {
      return { found: false };
    }
  }

  if (!binaryPath) return { found: false };

  let version: string | undefined;
  try {
    const { stdout: verOut } = await execFileAsync(binaryPath, ["--version"], {
      timeout: 3000,
      env: buildCleanCliEnv(),
    });
    version = verOut.trim().split(/\r?\n/)[0]?.trim();
  } catch {
    // Binary exists even if --version returns non-zero
  }

  return { found: true, path: binaryPath, version };
}

/**
 * Splits a streaming buffer into complete NDJSON lines, preserving incomplete trailing chunks.
 */
export function createLineSplitter(onLine: (line: string) => void): {
  push: (chunk: string) => void;
  flush: () => void;
} {
  let buffer = "";
  return {
    push(chunk: string) {
      buffer += chunk;
      let idx = buffer.indexOf("\n");
      while (idx !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line.length > 0) onLine(line);
        idx = buffer.indexOf("\n");
      }
    },
    flush() {
      const remaining = buffer.trim();
      buffer = "";
      if (remaining.length > 0) onLine(remaining);
    },
  };
}

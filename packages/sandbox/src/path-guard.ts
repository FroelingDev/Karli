import { relative, resolve, sep } from "node:path";

/**
 * Resolves `targetPath` strictly inside `rootDir`.
 * Rejects path traversal (`../`) or absolute paths outside the sandbox workspace.
 */
export function resolveScopedPath(rootDir: string, targetPath = "."): string {
  const normalizedRoot = resolve(rootDir);
  const cleaned = targetPath.trim() === "" ? "." : targetPath;
  const candidate = resolve(normalizedRoot, cleaned);
  const rel = relative(normalizedRoot, candidate);

  if (rel.startsWith("..") || rel === ".." || (rel.startsWith(sep) && candidate !== normalizedRoot)) {
    throw new Error(`Path "${targetPath}" escapes the sandbox workspace`);
  }

  return candidate;
}

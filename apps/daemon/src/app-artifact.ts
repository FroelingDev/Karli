import type { Artifact } from "@karli/protocol";

export interface AppRuntimeReport {
  version: number;
  at: number;
  errors: Array<{ message: string; line?: number; col?: number; stack?: string }>;
  logs: Array<{ level: "log" | "info" | "warn" | "error"; text: string }>;
}

export type AppOp =
  | { op: "str_replace"; old: string; new: string }
  | { op: "set_source"; sourceCode: string }
  | { op: "set_title"; title: string }
  | { op: "set_state"; patch: Record<string, unknown> };

export function appReadArtifact(
  artifact: Artifact,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const kind = typeof payload.kind === "string" ? payload.kind : "overview";
  const runtime = (artifact.uiState?.appRuntime ?? null) as AppRuntimeReport | null;
  const lines = artifact.sourceCode.split("\n");

  switch (kind) {
    case "overview":
      return {
        version: artifact.version,
        title: artifact.title,
        kind: artifact.kind,
        sourceBytes: artifact.sourceCode.length,
        lineCount: artifact.sourceCode ? lines.length : 0,
        uiStateKeys: Object.keys(artifact.uiState ?? {}).filter((k) => k !== "appRuntime" && k !== "karliApp"),
        runtime: runtime
          ? {
              version: runtime.version,
              upToDate: runtime.version === artifact.version,
              errorCount: runtime.errors.length,
              errors: runtime.errors.slice(-5),
              recentLogs: runtime.logs.slice(-10),
            }
          : null,
      };

    case "source": {
      const start = Math.max(1, typeof payload.startLine === "number" ? Math.floor(payload.startLine) : 1);
      const end = Math.min(
        lines.length,
        typeof payload.endLine === "number" ? Math.floor(payload.endLine) : lines.length,
      );
      const slice = lines.slice(start - 1, end);
      return {
        version: artifact.version,
        title: artifact.title,
        totalLines: lines.length,
        startLine: start,
        endLine: end,
        sourceCode: slice.join("\n"),
      };
    }

    case "check":
      return {
        version: artifact.version,
        upToDate: runtime ? runtime.version === artifact.version : false,
        runtime,
        ...(runtime ? {} : { note: "No runtime report yet (the App preview may not be open)." }),
      };

    default:
      return {
        version: artifact.version,
        refusal: "unknownKind",
        detail: `Unknown read kind "${kind}". Use: overview, source, check.`,
      };
  }
}

export type AppUpdateResult =
  | {
      ok: true;
      title: string;
      sourceCode: string;
      uiState: Record<string, unknown>;
      response: Record<string, unknown>;
    }
  | { ok: false; response: Record<string, unknown> };

export function appUpdateArtifact(
  artifact: Artifact,
  payload: Record<string, unknown>,
): AppUpdateResult {
  const baseVersion = typeof payload.baseVersion === "number" ? Math.floor(payload.baseVersion) : null;
  if (baseVersion === null) {
    return {
      ok: false,
      response: {
        refusal: "noBaseVersion",
        detail: `Send \`baseVersion\`: the artifact version you read (now ${artifact.version}).`,
        version: artifact.version,
      },
    };
  }
  if (baseVersion !== artifact.version) {
    return {
      ok: false,
      response: {
        refusal: "versionMismatch",
        detail: `Your baseVersion (${baseVersion}) does not match current version (${artifact.version}). Read the app again first.`,
        version: artifact.version,
      },
    };
  }

  const ops = Array.isArray(payload.ops) ? (payload.ops as AppOp[]) : [];
  if (ops.length === 0) {
    return {
      ok: false,
      response: { refusal: "noOps", detail: "Provide a non-empty `ops` array.", version: artifact.version },
    };
  }
  if (ops.length > 50) {
    return {
      ok: false,
      response: { refusal: "tooManyOps", detail: "At most 50 ops per update.", version: artifact.version },
    };
  }

  let title = artifact.title;
  let sourceCode = artifact.sourceCode;
  const { appRuntime: _stale, ...baseUi } = artifact.uiState ?? {};
  const nextUi: Record<string, unknown> = { ...baseUi };
  const changed: string[] = [];

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (!op || typeof op !== "object" || typeof op.op !== "string") {
      return {
        ok: false,
        response: { refusal: "invalidOp", detail: `Op at index ${i} is invalid.`, at: i, version: artifact.version },
      };
    }

    switch (op.op) {
      case "str_replace": {
        if (typeof op.old !== "string" || !op.old) {
          return {
            ok: false,
            response: { refusal: "emptySearch", detail: "str_replace requires a non-empty `old` string.", at: i, version: artifact.version },
          };
        }
        if (typeof op.new !== "string") {
          return {
            ok: false,
            response: { refusal: "invalidReplacement", detail: "str_replace requires a `new` string.", at: i, version: artifact.version },
          };
        }
        const first = sourceCode.indexOf(op.old);
        if (first === -1) {
          return {
            ok: false,
            response: { refusal: "notFound", detail: "Could not find `old` text in app sourceCode.", at: i, version: artifact.version },
          };
        }
        if (sourceCode.indexOf(op.old, first + op.old.length) !== -1) {
          return {
            ok: false,
            response: {
              refusal: "notUnique",
              detail: "`old` text matches more than once in app sourceCode; include more context.",
              at: i,
              version: artifact.version,
            },
          };
        }
        sourceCode = sourceCode.slice(0, first) + op.new + sourceCode.slice(first + op.old.length);
        changed.push("source:patch");
        break;
      }

      case "set_source": {
        if (typeof op.sourceCode !== "string") {
          return {
            ok: false,
            response: { refusal: "invalidSource", detail: "set_source requires a string `sourceCode`.", at: i, version: artifact.version },
          };
        }
        sourceCode = op.sourceCode;
        changed.push("source:replace");
        break;
      }

      case "set_title": {
        if (typeof op.title !== "string" || !op.title.trim()) {
          return {
            ok: false,
            response: { refusal: "invalidTitle", detail: "set_title requires a non-empty `title`.", at: i, version: artifact.version },
          };
        }
        title = op.title.trim().slice(0, 120);
        changed.push("title");
        break;
      }

      case "set_state": {
        if (typeof op.patch !== "object" || op.patch === null || Array.isArray(op.patch)) {
          return {
            ok: false,
            response: { refusal: "invalidPatch", detail: "set_state requires an object `patch`.", at: i, version: artifact.version },
          };
        }
        Object.assign(nextUi, op.patch);
        changed.push("uiState");
        break;
      }

      default:
        return {
          ok: false,
          response: {
            refusal: "unknownOp",
            detail: `Unknown op "${String((op as { op?: unknown }).op)}".`,
            at: i,
            version: artifact.version,
          },
        };
    }
  }

  nextUi.karliApp = {
    version: artifact.version + 1,
    at: Date.now(),
    changed,
  };

  return {
    ok: true,
    title,
    sourceCode,
    uiState: nextUi,
    response: {
      version: artifact.version + 1,
      changed,
      next: "Read {kind:'check'} with karli_app_read to verify the open app ran with zero runtime errors.",
    },
  };
}

import {
  applyDesignOps,
  blankDesignCanvas,
  designRead,
  parseDesignCanvas,
  type DesignCanvas,
  type DesignCheck,
  type DesignOp,
} from "@karli/design";
import type { Artifact } from "@karli/protocol";

/** What Karli's last update changed, for the studio to highlight and offer Undo. */
export interface KarliDesignChanges {
  revision: number;
  at: number;
  changed: string[];
}

export function designOf(artifact: Pick<Artifact, "title" | "uiState">): DesignCanvas {
  return parseDesignCanvas(artifact.uiState) ?? blankDesignCanvas(artifact.title);
}

export function designReadArtifact(
  artifact: Artifact,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const check = (artifact.uiState?.designCheck ?? null) as DesignCheck | null;
  return designRead(designOf(artifact), payload, { check });
}

export type DesignUpdateResult =
  | { ok: true; uiState: Record<string, unknown>; response: Record<string, unknown> }
  | { ok: false; response: Record<string, unknown> };

/** `{base, ops}`: every op lands atomically as one revision, or none do. */
export function designUpdateArtifact(
  artifact: Artifact,
  payload: Record<string, unknown>,
): DesignUpdateResult {
  const canvas = designOf(artifact);
  const base = typeof payload.base === "number" ? payload.base : null;
  if (base === null) {
    return {
      ok: false,
      response: {
        refusal: "noBase",
        detail: `Send \`base\`: the revision you read (now ${canvas.revision}).`,
        revision: canvas.revision,
      },
    };
  }
  const res = applyDesignOps(canvas, base, (payload.ops ?? []) as DesignOp[]);
  if (!res.ok) {
    const { ok: _ok, ...rest } = res;
    return { ok: false, response: rest };
  }
  const karliDesign: KarliDesignChanges = {
    revision: res.revision,
    at: Date.now(),
    changed: res.changed,
  };
  const { designCheck: _stale, ...rest } = artifact.uiState ?? {};
  return {
    ok: true,
    uiState: { ...rest, design: res.canvas, karliDesign },
    response: {
      revision: res.revision,
      changed: res.changed,
      ...(res.warnings.length ? { warnings: res.warnings } : {}),
      next: "Read {kind:'check'} to verify the open canvas rendered cleanly with no errors or overflow.",
    },
  };
}

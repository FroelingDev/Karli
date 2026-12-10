import {
  applyOps,
  blankDashboard,
  dashRead,
  parseDashboard,
  type DashCheck,
  type Dashboard,
  type DashOp,
  type SheetResolver,
} from "@karli/dashboard";
import { parseWorkbook } from "@karli/sheets";
import type { Artifact } from "@karli/protocol";

/** What Karli's last update changed, for the studio to mark and offer to undo. */
export interface KarliDashChanges {
  revision: number;
  at: number;
  changed: string[];
}

export function dashboardOf(artifact: Pick<Artifact, "title" | "uiState">): Dashboard {
  return parseDashboard(artifact.uiState) ?? blankDashboard(artifact.title);
}

/** Reads another artifact's workbook for a dataset that follows a Karli Sheet. */
export function sheetResolver(getArtifact: (id: string) => Artifact | null | undefined): SheetResolver {
  return (artifactId) => {
    const a = getArtifact(artifactId);
    if (!a) return null;
    const workbook = parseWorkbook(a.uiState);
    return workbook ? { title: a.title, workbook } : null;
  };
}

export function dataRead(
  artifact: Artifact,
  payload: Record<string, unknown>,
  getArtifact: (id: string) => Artifact | null | undefined,
): Record<string, unknown> {
  const check = (artifact.uiState?.dashCheck ?? null) as DashCheck | null;
  return dashRead(dashboardOf(artifact), payload, { resolveSheet: sheetResolver(getArtifact), check });
}

export type DataUpdateResult =
  | { ok: true; uiState: Record<string, unknown>; response: Record<string, unknown> }
  | { ok: false; response: Record<string, unknown> };

/** `{base, ops}`: every op or none, as one revision. */
export function dataUpdate(artifact: Artifact, payload: Record<string, unknown>): DataUpdateResult {
  const dash = dashboardOf(artifact);
  const base = typeof payload.base === "number" ? payload.base : null;
  if (base === null) {
    return {
      ok: false,
      response: { refusal: "noBase", detail: `Send \`base\`: the revision you read (now ${dash.revision}).`, revision: dash.revision },
    };
  }
  const res = applyOps(dash, base, (payload.ops ?? []) as DashOp[]);
  if (!res.ok) {
    const { ok: _ok, ...rest } = res;
    return { ok: false, response: rest };
  }
  const karliDash: KarliDashChanges = { revision: res.revision, at: Date.now(), changed: res.changed };
  // The page's last report describes an older revision now; it reports again once it reruns.
  const { dashCheck: _stale, ...rest } = artifact.uiState ?? {};
  return {
    ok: true,
    uiState: { ...rest, dashboard: res.dashboard, karliDash },
    response: {
      revision: res.revision,
      changed: res.changed,
      ...(res.warnings.length ? { warnings: res.warnings } : {}),
      next: "Read {kind:'check'} to see how the open page ran this revision.",
    },
  };
}

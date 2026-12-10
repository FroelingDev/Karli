import {
  addrToA1,
  applyEdits,
  blankWorkbook,
  Calc,
  isError,
  parseKey,
  parseRange,
  parseWorkbook,
  readCellFormats,
  readCells,
  readSheets,
  ReadError,
  type Edit,
  type EditChange,
  type Workbook,
} from "@karli/sheets";

/** What Karli's last update changed, for the studio to mark. */
export interface KarliSheetChanges {
  revision: number;
  at: number;
  changes: EditChange[];
}

export function workbookOf(uiState: Record<string, unknown> | undefined): Workbook {
  return parseWorkbook(uiState ?? {}) ?? blankWorkbook();
}

/** Handles a `read` payload against an artifact's workbook. */
export function sheetRead(uiState: Record<string, unknown> | undefined, payload: Record<string, unknown>): Record<string, unknown> {
  const wb = workbookOf(uiState);
  try {
    switch (payload.kind) {
      case "readSheets":
        return readSheets(wb);
      case "readCells":
        return readCells(wb, { sheet: String(payload.sheet ?? ""), ranges: payload.ranges }) as unknown as Record<string, unknown>;
      case "readCellFormats":
        return readCellFormats(wb, { sheet: String(payload.sheet ?? ""), ranges: payload.ranges });
      default:
        return {
          refusal: "unknownRead",
          detail: `There is no read "${String(payload.kind)}". Reads: readSheets, readCells, readCellFormats.`,
        };
    }
  } catch (e) {
    if (e instanceof ReadError) return { refusal: e.refusal, detail: e.message };
    throw e;
  }
}

export type SheetUpdateResult =
  | { ok: true; uiState: Record<string, unknown>; response: Record<string, unknown> }
  | { ok: false; response: Record<string, unknown> };

/** Handles an `applyEdits` payload: one revision for all the edits, or none. */
export function sheetUpdate(uiState: Record<string, unknown> | undefined, payload: Record<string, unknown>): SheetUpdateResult {
  if (payload.kind !== "applyEdits")
    return { ok: false, response: { refusal: "unknownUpdate", detail: 'An update payload is {"kind":"applyEdits","base":<revision>,"edits":[…]}.' } };
  const wb = workbookOf(uiState);
  const base = typeof payload.base === "number" ? payload.base : null;
  const res = applyEdits(wb, base, (payload.edits ?? []) as Edit[]);
  if (!res.ok) {
    const { ok: _ok, ...rest } = res;
    return { ok: false, response: { data: rest } };
  }
  const { fortuneSheets: _legacy, ...restState } = uiState ?? {};
  const karliChanges: KarliSheetChanges = { revision: res.revision, at: Date.now(), changes: res.changes };
  return {
    ok: true,
    uiState: { ...restState, workbook: res.workbook, karliChanges },
    response: { revision: res.revision, ...errorsIn(res.workbook, res.changes) },
  };
}

/** Formula errors in the changed ranges, so the agent sees them without another read. */
function errorsIn(wb: Workbook, changes: EditChange[]): Record<string, unknown> {
  const calc = new Calc(wb);
  const errors: Array<{ sheet: string; cell: string; error: string; why?: string }> = [];
  for (const ch of changes) {
    const si = wb.sheets.findIndex((s) => s.id === ch.sheetId);
    const sheet = wb.sheets[si];
    if (!sheet) continue;
    const rects = ch.ranges.map((r) => parseRange(r)).filter((r) => r !== null);
    for (const [key, rec] of Object.entries(sheet.cells)) {
      if (!rec.f) continue;
      const { row, col } = parseKey(key);
      if (!rects.some((r) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2)) continue;
      const v = calc.value(si, row, col);
      if (isError(v)) errors.push({ sheet: sheet.name, cell: addrToA1(row, col), error: v.error, ...(v.why ? { why: v.why } : {}) });
      if (errors.length >= 20) break;
    }
  }
  return errors.length ? { formulaErrors: errors } : {};
}

import {
  cleanLook,
  DATASET_ID,
  datasetProblem,
  FILE_NAME,
  LIMITS,
  PARAM_NAME,
  STORE_PATH,
  dashboardSize,
} from "./model.js";
import type { Dashboard, Dataset, Look, Row } from "./types.js";

/**
 * One change to a dashboard document. Paths: `dash/meta`, `dash/params`, `dash/look`,
 * `datasets/<id>`, `files/<name>`, `saved/<path>`.
 */
export type DashOp =
  | { op: "set"; path: string; data: unknown }
  | { op: "update"; path: string; data: unknown }
  | { op: "delete"; path: string }
  | { op: "str_replace"; path: string; old: string; new: string };

export interface DashOpsOk {
  ok: true;
  dashboard: Dashboard;
  revision: number;
  /** Paths that changed. */
  changed: string[];
  /** Values a look or param dropped, said plainly. */
  warnings: string[];
}

export interface DashOpsRefused {
  ok: false;
  refusal: "baseIsNotTheRevision" | "badPath" | "badOp" | "invalid" | "notFound" | "tooBig" | "noChange";
  detail: string;
  /** Index of the op that was refused. */
  at?: number;
  revision: number;
}

export type DashOpsResult = DashOpsOk | DashOpsRefused;

function isObj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Merges at every depth; `{"__delete__": true}` removes a key; lists are replaced whole. */
export function deepMerge(target: unknown, patch: unknown): unknown {
  if (!isObj(patch)) return patch;
  const base: Record<string, unknown> = isObj(target) ? { ...target } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (isObj(v) && v.__delete__ === true) delete base[k];
    else if (isObj(v)) base[k] = deepMerge(base[k], v);
    else base[k] = v;
  }
  return base;
}

function isParamValue(v: unknown): boolean {
  const scalar = (x: unknown) =>
    x === null || typeof x === "number" || typeof x === "boolean" || (typeof x === "string" && !/[\r\n]/.test(x));
  return scalar(v) || (Array.isArray(v) && v.every(scalar));
}

type Parsed =
  | { doc: "meta" | "params" | "look" }
  | { doc: "dataset"; id: string }
  | { doc: "file"; name: string }
  | { doc: "saved"; path: string };

function parsePath(path: string): Parsed | string {
  if (path === "dash/meta") return { doc: "meta" };
  if (path === "dash/params") return { doc: "params" };
  if (path === "dash/look") return { doc: "look" };
  if (path.startsWith("datasets/")) {
    const id = path.slice(9);
    return DATASET_ID.test(id) ? { doc: "dataset", id } : `A dataset id is up to 64 letters, digits, _ and -, not “${id}”.`;
  }
  if (path.startsWith("files/")) {
    const name = path.slice(6);
    return FILE_NAME.test(name) ? { doc: "file", name } : `A file name is flat, like index.html or chart.js, not “${name}”.`;
  }
  if (path.startsWith("saved/")) {
    const p = path.slice(6);
    return STORE_PATH.test(p) ? { doc: "saved", path: p } : `“${p}” isn't a saved-rows path.`;
  }
  return `There is no document at “${path}”. Paths: dash/meta, dash/params, dash/look, datasets/<id>, files/<name>, saved/<path>.`;
}

/**
 * Applies every op or none, as one revision. `base` is the revision the writer read; a write
 * based on an older one is refused so it can't undo what changed since.
 */
export function applyOps(dash: Dashboard, base: number | null, ops: DashOp[]): DashOpsResult {
  const refuse = (refusal: DashOpsRefused["refusal"], detail: string, at?: number): DashOpsRefused => ({
    ok: false,
    refusal,
    detail,
    revision: dash.revision,
    ...(at !== undefined ? { at } : {}),
  });
  if (base !== null && base !== dash.revision) {
    return refuse(
      "baseIsNotTheRevision",
      `The dashboard is at revision ${dash.revision}, not ${base}: it changed since you read it. Read it again, then send your change with base ${dash.revision}.`,
    );
  }
  if (!Array.isArray(ops) || ops.length === 0) return refuse("badOp", "Send at least one op.");

  const next: Dashboard = structuredClone(dash);
  const changed = new Set<string>();
  const warnings: string[] = [];

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i] as DashOp | undefined;
    if (!isObj(op) || typeof op.path !== "string") return refuse("badOp", "Each op is {op, path, …}.", i);
    const parsed = parsePath(op.path);
    if (typeof parsed === "string") return refuse("badPath", parsed, i);
    const kind = op.op;
    if (!["set", "update", "delete", "str_replace"].includes(kind))
      return refuse("badOp", `An op is "set", "update", "delete" or "str_replace", not ${JSON.stringify(kind)}.`, i);
    if (kind === "str_replace" && parsed.doc !== "file")
      return refuse("badOp", "str_replace works on files/<name> only; use update for other documents.", i);

    switch (parsed.doc) {
      case "meta": {
        if (kind === "delete") return refuse("badOp", "dash/meta can't be deleted.", i);
        const data = (op as { data?: unknown }).data;
        const merged = (kind === "set" ? data : deepMerge(next.meta, data)) as Record<string, unknown>;
        if (!isObj(merged) || typeof merged.title !== "string" || !merged.title.trim())
          return refuse("invalid", "dash/meta needs a `title`.", i);
        if (merged.lang !== undefined && typeof merged.lang !== "string") return refuse("invalid", "`lang` is a tag like en or pt-BR.", i);
        next.meta = { title: merged.title, ...(typeof merged.lang === "string" ? { lang: merged.lang } : {}) };
        break;
      }
      case "params": {
        if (kind === "delete") {
          next.params = {};
          break;
        }
        const data = (op as { data?: unknown }).data;
        const merged = kind === "set" ? data : deepMerge(next.params, data);
        if (!isObj(merged)) return refuse("invalid", "dash/params is {name: default}.", i);
        for (const [k, v] of Object.entries(merged)) {
          if (!PARAM_NAME.test(k)) return refuse("invalid", `A filter name is letters, digits and _, not starting with a digit: “${k}”.`, i);
          if (!isParamValue(v))
            return refuse("invalid", `Filter “${k}”: a value is one line of text, a number, a boolean, null or a list of those.`, i);
        }
        next.params = merged;
        break;
      }
      case "look": {
        if (kind === "delete") {
          delete next.look;
          break;
        }
        const data = (op as { data?: unknown }).data;
        const merged = kind === "set" ? data : deepMerge(next.look ?? {}, data);
        const { look, dropped } = cleanLook(merged);
        if (dropped.length) warnings.push(`Left out of the look: ${dropped.join("; ")}.`);
        next.look = look as Look;
        break;
      }
      case "dataset": {
        if (kind === "delete") {
          if (!next.datasets[parsed.id]) return refuse("notFound", `There is no dataset “${parsed.id}”.`, i);
          delete next.datasets[parsed.id];
          break;
        }
        const data = (op as { data?: unknown }).data;
        if (kind === "update" && !next.datasets[parsed.id])
          return refuse("notFound", `There is no dataset “${parsed.id}” to update; use set to make it.`, i);
        const merged = kind === "set" ? data : deepMerge(next.datasets[parsed.id], data);
        const problem = datasetProblem(merged);
        if (problem) return refuse("invalid", `datasets/${parsed.id}: ${problem}`, i);
        next.datasets[parsed.id] = merged as Dataset;
        break;
      }
      case "file": {
        const cur = next.files[parsed.name];
        if (kind === "delete") {
          if (!cur) return refuse("notFound", `There is no file “${parsed.name}”.`, i);
          delete next.files[parsed.name];
          break;
        }
        let text: string;
        if (kind === "str_replace") {
          if (!cur) return refuse("notFound", `There is no file “${parsed.name}”.`, i);
          const { old, new: repl } = op as { old?: unknown; new?: unknown };
          if (typeof old !== "string" || old === "" || typeof repl !== "string")
            return refuse("invalid", "str_replace takes `old` (non-empty text in the file) and `new`.", i);
          const first = cur.text.indexOf(old);
          if (first === -1) return refuse("notFound", `files/${parsed.name}: \`old\` isn't in the file as it now stands. Read it again.`, i);
          if (cur.text.indexOf(old, first + 1) !== -1)
            return refuse("invalid", `files/${parsed.name}: \`old\` occurs more than once; include more of the text around it.`, i);
          text = cur.text.slice(0, first) + repl + cur.text.slice(first + old.length);
        } else {
          const data = (op as { data?: unknown }).data;
          const merged = kind === "set" ? data : deepMerge(cur, data);
          if (!isObj(merged) || typeof merged.text !== "string") return refuse("invalid", `files/${parsed.name} is {text}.`, i);
          text = merged.text;
        }
        if (text.length > LIMITS.fileText)
          return refuse("tooBig", `files/${parsed.name} holds at most ${LIMITS.fileText.toLocaleString("en-US")} characters.`, i);
        next.files[parsed.name] = { text };
        break;
      }
      case "saved": {
        if (kind === "delete") {
          delete next.saved[parsed.path];
          break;
        }
        const data = (op as { data?: unknown }).data;
        const merged = kind === "set" ? data : deepMerge(next.saved[parsed.path] ?? {}, data);
        if (!isObj(merged) || !Object.values(merged).every(isObj))
          return refuse("invalid", `saved/${parsed.path} is {<row id>: {column: value}}.`, i);
        if (Object.keys(merged).length > LIMITS.savedRows)
          return refuse("tooBig", `saved/${parsed.path} holds at most ${LIMITS.savedRows} rows.`, i);
        next.saved[parsed.path] = merged as Record<string, Row>;
        break;
      }
    }
    changed.add(op.path);
  }

  if (JSON.stringify(next) === JSON.stringify(dash)) return refuse("noChange", "Those ops change nothing.");
  if (dashboardSize(next) > LIMITS.total)
    return refuse("tooBig", `A dashboard holds at most about ${(LIMITS.total / 1e6).toFixed(0)} MB; attach less, or a smaller file.`);
  next.revision = dash.revision + 1;
  return { ok: true, dashboard: next, revision: next.revision, changed: [...changed], warnings };
}

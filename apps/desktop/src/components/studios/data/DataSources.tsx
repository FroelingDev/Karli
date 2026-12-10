import * as React from "react";
import {
  ArrowLeft,
  ArrowSquareOut,
  BracketsCurly,
  CaretRight,
  ChatCircleText,
  DownloadSimple,
  FileText,
  LinkSimple,
  Paperclip,
  Rows,
  Table,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import { describeSource, toCsv, type Dashboard, type Loaded, type Row } from "@karli/dashboard";
import type { Artifact } from "@karli/protocol";
import { ago, type FrameReport } from "./dashModel";

export interface Picked {
  id: string;
  field?: string | null;
  rowIndex?: number | null;
  shown?: string;
}

export interface SourcesPanelProps {
  dash: Dashboard;
  loaded: Record<string, Loaded>;
  report: FrameReport | null;
  readOnly: boolean;
  open: Picked | null;
  /** Sources a chart with several of them narrowed the list to. */
  only: string[] | null;
  changedIds: Set<string>;
  sheets: Artifact[];
  onOpen: (picked: Picked | null) => void;
  onClearOnly: () => void;
  onClose: () => void;
  onHover: (target: { source: string; field?: string | null; rowIndex?: number | null } | null) => void;
  onAttach: () => void;
  onLinkSheet: (sheet: Artifact) => void;
  onReplace: (id: string) => void;
  onDelete: (id: string) => void;
  onAsk: (text: string) => void;
}

const KIND_ICON = {
  file: FileText,
  sheet: Table,
  store: Rows,
  calc: BracketsCurly,
} as const;

function kindOf(dash: Dashboard, id: string): keyof typeof KIND_ICON {
  return dash.datasets[id]?.source.kind ?? "calc";
}

function statusOf(id: string, loaded: Record<string, Loaded>, report: FrameReport | null): { state: "ok" | "loading" | "error" | "empty"; message?: string } {
  const r = report?.sources[id];
  const l = loaded[id];
  const status = r?.status ?? l?.status ?? "loading";
  const message = r?.message ?? l?.message;
  if (status === "error" || status === "missing") return { state: "error", message };
  if (status === "loading") return { state: "loading" };
  const rows = r?.rows ?? (l && Array.isArray(l.data) ? l.data.length : undefined);
  if (rows === 0) return { state: "empty" };
  return { state: "ok" };
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 6 });
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

const isNumeric = (v: unknown) => typeof v === "number" || (typeof v === "string" && /^\s*-?[0-9][0-9,]*(\.[0-9]+)?\s*$/.test(v));

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(title: string, columns: string[], rows: Row[]): void {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 80) || "data";
  download(`${safe}.csv`, toCsv(columns, rows), "text/csv;charset=utf-8");
}

/** Read-only code with light highlighting: keywords, strings, numbers, comments. */
function Code({ text }: { text: string }): React.ReactElement {
  const parts = React.useMemo(() => {
    const re =
      /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|return|function|if|else|for|of|in|new|null|true|false|undefined|await|async|import|from|def|lambda|SELECT|FROM|WHERE|GROUP|BY|ORDER|AS|AND|OR)\b|(\b\d+(?:\.\d+)?\b)/g;
    const out: Array<{ t: string; k?: string }> = [];
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index! > last) out.push({ t: text.slice(last, m.index) });
      out.push({ t: m[0], k: m[1] ? "c" : m[2] ? "s" : m[3] ? "k" : "n" });
      last = m.index! + m[0].length;
    }
    if (last < text.length) out.push({ t: text.slice(last) });
    return out;
  }, [text]);
  return (
    <pre className="dd-code">
      <code>
        {parts.map((p, i) => (p.k ? <span key={i} className={`dd-code-${p.k}`}>{p.t}</span> : <React.Fragment key={i}>{p.t}</React.Fragment>))}
      </code>
    </pre>
  );
}

function Part({ title, children, defaultOpen }: { title: string; children: React.ReactNode; defaultOpen?: boolean }): React.ReactElement {
  const [open, setOpen] = React.useState(!!defaultOpen);
  return (
    <section className="dd-part" data-open={open || undefined}>
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <CaretRight size={12} weight="bold" className="dd-part-caret" />
          {title}
        </button>
      </h3>
      {open ? <div className="dd-part-body">{children}</div> : null}
    </section>
  );
}

function ResultTable({
  columns,
  rows,
  picked,
  onHoverRow,
}: {
  columns: string[];
  rows: Row[];
  picked: Picked | null;
  onHoverRow: (index: number | null) => void;
}): React.ReactElement {
  const LIMIT = 200;
  const pickedRow = picked?.rowIndex ?? null;
  const start = pickedRow !== null && pickedRow >= LIMIT ? Math.max(0, pickedRow - 20) : 0;
  const shown = rows.slice(start, start + LIMIT);
  const scroller = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (pickedRow === null) return;
    const tr = scroller.current?.querySelector<HTMLElement>(`tr[data-index="${pickedRow}"]`);
    tr?.scrollIntoView({ block: "center" });
  }, [pickedRow]);
  const numericCol = React.useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const c of columns) out[c] = rows.slice(0, 50).every((r) => r[c] === null || r[c] === undefined || r[c] === "" || isNumeric(r[c]));
    return out;
  }, [columns, rows]);
  return (
    <>
      <div className="dd-result" ref={scroller}>
        <table className="dd-rows">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c} data-num={numericCol[c] || undefined} data-picked={picked?.field === c || undefined}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody onMouseLeave={() => onHoverRow(null)}>
            {shown.map((r, i) => {
              const index = start + i;
              return (
                <tr key={index} data-index={index} data-picked={index === pickedRow || undefined} onMouseEnter={() => onHoverRow(index)}>
                  {columns.map((c) => (
                    <td key={c} data-num={numericCol[c] || undefined} data-picked={(index === pickedRow && picked?.field === c) || undefined}>
                      {cellText(r[c])}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="dd-caption">
        {rows.length > shown.length ? `Showing ${start + 1}–${start + shown.length} of ${rows.length.toLocaleString("en-US")} rows` : `${rows.length.toLocaleString("en-US")} row${rows.length === 1 ? "" : "s"}`}
      </p>
    </>
  );
}

function usedBy(report: FrameReport | null, id: string): number {
  if (!report) return -1;
  let n = 0;
  for (const key of Object.keys(report.values)) if (key.split("|")[0]!.split(/\s+/).includes(id)) n++;
  return n;
}

function SourcePage(props: SourcesPanelProps & { picked: Picked }): React.ReactElement {
  const { dash, loaded, report, picked, readOnly } = props;
  const id = picked.id;
  const ds = dash.datasets[id];
  const calc = report?.calcs[id];
  const loader = report?.loaders[id];
  const l = ds ? loaded[id] : undefined;
  const st = statusOf(id, loaded, report);
  const title = ds?.title ?? calc?.title ?? id;
  const rows: Row[] | null = ds
    ? l && Array.isArray(l.data) && l.columns.length
      ? (l.data as Row[])
      : null
    : calc && Array.isArray(calc.value) && calc.columns.length
      ? (calc.value as Row[])
      : null;
  const columns = ds ? (l?.columns ?? []) : (calc?.columns ?? []);
  const pickedValue = rows && picked.rowIndex != null && picked.field ? rows[picked.rowIndex]?.[picked.field] : calc && !Array.isArray(calc.value) ? calc.value : undefined;
  const marks = usedBy(report, id);
  const sample = /^sample\b/i.test(title);
  const meta = l?.meta;
  const codeMeta = Array.isArray(meta) ? (meta as Array<Record<string, unknown>>).filter((m) => m && typeof m === "object") : [];
  const sheet = ds?.source.kind === "sheet" ? props.sheets.find((s) => s.id === (ds.source as { artifactId: string }).artifactId) : undefined;

  return (
    <div className="dd-page">
      <button type="button" className="dd-trail" onClick={() => props.onOpen(null)}>
        <ArrowLeft size={14} /> Back to sources
      </button>
      <header className="dd-page-head">
        <h2 className="dd-page-name">{title}</h2>
        {marks === 0 ? <span className="dd-pill">Unused</span> : null}
        {ds?.link ? (
          <a className="dd-icon-btn" href={ds.link} target="_blank" rel="noreferrer" title="Open the source">
            <ArrowSquareOut size={15} />
          </a>
        ) : null}
      </header>
      {ds?.description || calc?.description ? <p className="dd-page-desc">{ds?.description ?? calc?.description}</p> : null}
      <p className="dd-page-from">
        {ds
          ? ds.source.kind === "sheet"
            ? `Live from ${sheet ? `“${sheet.title}”` : "a Karli Sheet"}${ds.source.sheet ? ` · ${ds.source.sheet}` : ""}${ds.source.range ? ` · ${ds.source.range}` : ""}`
            : describeSource(ds.source)
          : `Worked out from ${calc?.inputs.map((i) => dash.datasets[i]?.title ?? i).join(", ") || "nothing"}`}
        {ds?.updated ? ` · updated ${ago(ds.updated.at)}${ds.updated.by ? ` by ${ds.updated.by}` : ""}` : ""}
      </p>
      {sample ? <p className="dd-callout" data-tone="warn">These rows are sample data: Karli made or estimated them. Don’t pass them on as real numbers.</p> : null}
      {ds?.fixed ? <p className="dd-callout">A fixed copy: it changes only when someone attaches a new file.</p> : null}

      {picked.field && pickedValue !== undefined ? (
        <div className="dd-number">
          <span className="dd-number-label">{picked.field}</span>
          <span className="dd-number-value" data-num={isNumeric(pickedValue) || undefined}>
            {cellText(pickedValue)}
          </span>
          {picked.shown && picked.shown !== cellText(pickedValue) ? <span className="dd-number-shown">shown as {picked.shown}</span> : null}
        </div>
      ) : null}

      {st.state === "error" ? (
        <div className="dd-callout" data-tone="bad">
          <p>{st.message ?? "This source didn’t load."}</p>
          <button type="button" className="dd-btn" onClick={() => props.onAsk(`The source “${title}” (${id}) on this dashboard didn’t load: ${st.message ?? "unknown error"}. Please fix it.`)}>
            <ChatCircleText size={14} /> Ask Karli
          </button>
        </div>
      ) : null}

      <div className="dd-parts">
        {calc ? (
          <Part title="Formula" defaultOpen>
            <p className="dd-inputs">
              Inputs:{" "}
              {calc.inputs.map((i, n) => (
                <React.Fragment key={i}>
                  {n ? ", " : ""}
                  <button type="button" className="dd-link" onClick={() => props.onOpen({ id: i })}>
                    {dash.datasets[i]?.title ?? report?.calcs[i]?.title ?? i}
                  </button>
                </React.Fragment>
              ))}
            </p>
            <Code text={calc.fn} />
          </Part>
        ) : null}
        {loader ? (
          <Part title="Transform">
            {loader.description ? <p className="dd-page-desc">{loader.description}</p> : null}
            <Code text={loader.fn} />
          </Part>
        ) : null}
        {codeMeta.length ? (
          <Part title="How it was made">
            {codeMeta.map((m, i) =>
              m.type === "code" ? (
                <div key={i}>
                  <p className="dd-meta-label">{String(m.label ?? "Code")}</p>
                  <Code text={String(m.value ?? "")} />
                </div>
              ) : (
                <p key={i} className="dd-meta-line">
                  <span>{String(m.label ?? "")}</span> {String(m.value ?? "")}
                </p>
              ),
            )}
          </Part>
        ) : null}
        {rows ? (
          <Part title={ds?.source.kind === "file" ? "File" : "Result"} defaultOpen>
            <div className="dd-result-strip">
              <span className="dd-result-fresh">{columns.length} columns</span>
              <button type="button" className="dd-btn dd-btn-ghost" onClick={() => downloadCsv(title, columns, rows)}>
                <DownloadSimple size={14} /> CSV
              </button>
              {ds?.source.kind === "file" && !readOnly ? (
                <button type="button" className="dd-btn dd-btn-ghost" onClick={() => props.onReplace(id)}>
                  <UploadSimple size={14} /> Replace…
                </button>
              ) : null}
            </div>
            <ResultTable
              columns={columns}
              rows={rows}
              picked={picked}
              onHoverRow={(index) => props.onHover(index === null ? null : { source: id, rowIndex: index })}
            />
          </Part>
        ) : calc && calc.status === "ok" ? (
          <Part title="Result" defaultOpen>
            <p className="dd-answer">{cellText(calc.value)}</p>
          </Part>
        ) : null}
      </div>
      {marks === 0 ? <p className="dd-foot-note">Nothing on the page links here.</p> : null}
      {ds && !readOnly ? (
        <button type="button" className="dd-btn dd-btn-ghost dd-danger" onClick={() => props.onDelete(id)}>
          Remove this source
        </button>
      ) : null}
    </div>
  );
}

/** The Sources side panel: where every number on the page comes from. */
export function SourcesPanel(props: SourcesPanelProps): React.ReactElement {
  const { dash, loaded, report, open, only } = props;
  const [sheetMenu, setSheetMenu] = React.useState(false);
  if (open) return <SourcePage {...props} picked={open} />;

  const ids = Object.keys(dash.datasets);
  const calcIds = Object.keys(report?.calcs ?? {});
  const filter = (list: string[]) => (only ? list.filter((i) => only.includes(i)) : list);
  const groups: Array<{ name: string; ids: string[] }> = [
    { name: "Sheets", ids: filter(ids.filter((i) => kindOf(dash, i) === "sheet")) },
    { name: "Saved on this page", ids: filter(ids.filter((i) => kindOf(dash, i) === "store")) },
    { name: "Files", ids: filter(ids.filter((i) => kindOf(dash, i) === "file")) },
    { name: "Calculations", ids: filter(calcIds) },
  ].filter((g) => g.ids.length);

  return (
    <div className="dd-list-wrap">
      {only ? (
        <div className="dd-only">
          Showing the sources of what you picked.
          <button type="button" className="dd-link" onClick={props.onClearOnly}>
            Show all
          </button>
        </div>
      ) : null}
      {groups.length === 0 ? (
        <p className="dd-empty-note">No sources yet. Attach a file or link one of your Sheets, then ask Karli to chart it.</p>
      ) : null}
      {groups.map((g) => (
        <div key={g.name} className="dd-group">
          <p className="dd-group-head">{g.name}</p>
          {g.ids.map((id) => {
            const Icon = KIND_ICON[kindOf(dash, id)];
            const ds = dash.datasets[id];
            const calc = report?.calcs[id];
            const st = statusOf(id, loaded, report);
            const l = loaded[id];
            const rowCount = l && Array.isArray(l.data) && l.columns.length ? l.data.length : undefined;
            const meta = ds
              ? [rowCount !== undefined ? `${rowCount.toLocaleString("en-US")} row${rowCount === 1 ? "" : "s"}` : null, ds.updated ? ago(ds.updated.at) : ds.source.kind === "sheet" ? "live" : null]
                  .filter(Boolean)
                  .join(" · ")
              : calc && !Array.isArray(calc.value) && calc.status === "ok"
                ? cellText(calc.value)
                : "calculation";
            return (
              <button
                key={id}
                type="button"
                className="dd-row"
                data-changed={props.changedIds.has(id) || undefined}
                title={ds?.description ?? calc?.description ?? undefined}
                onClick={() => props.onOpen({ id })}
                onMouseEnter={() => props.onHover({ source: id })}
                onMouseLeave={() => props.onHover(null)}
              >
                <Icon size={16} className="dd-row-icon" />
                <span className="dd-row-text">
                  <span className="dd-row-title">{ds?.title ?? calc?.title ?? id}</span>
                  <span className="dd-row-meta">{meta}</span>
                </span>
                {st.state === "loading" ? <span className="dd-spinner" aria-label="Loading" /> : st.state === "error" ? <span className="dd-dot" data-tone="bad" aria-label="Didn’t load" /> : null}
              </button>
            );
          })}
        </div>
      ))}
      {!props.readOnly ? (
        <div className="dd-add">
          <button type="button" className="dd-btn dd-btn-ghost" onClick={props.onAttach}>
            <Paperclip size={14} /> Attach a file
          </button>
          <div className="dd-add-sheet">
            <button type="button" className="dd-btn dd-btn-ghost" onClick={() => setSheetMenu((o) => !o)} disabled={props.sheets.length === 0} title={props.sheets.length === 0 ? "You have no Sheets yet" : undefined}>
              <LinkSimple size={14} /> Link a Sheet
            </button>
            {sheetMenu ? (
              <div className="dd-sheet-menu" role="menu">
                {props.sheets.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSheetMenu(false);
                      props.onLinkSheet(s);
                    }}
                  >
                    <Table size={14} /> {s.title}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PanelHeader({ title, onClose }: { title: string; onClose: () => void }): React.ReactElement {
  return (
    <header className="dd-panel-head">
      <h2>{title}</h2>
      <button type="button" className="dd-icon-btn" aria-label={`Close ${title}`} onClick={onClose}>
        <X size={15} />
      </button>
    </header>
  );
}

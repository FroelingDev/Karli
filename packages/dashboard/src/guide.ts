/**
 * How Karli builds a Data artifact. Returned by `karli_data_read {kind:"guide"}`; the tools'
 * descriptions point here so the long version is read once, when it's needed.
 */
export const DASHBOARD_GUIDE = `# Data artifacts (dashboards, reports, trackers)

A Data artifact is a page plus the data it draws. Every number on the page names the dataset it came from, so a reader can open Sources and check it. You write it with karli_data_update as documents; you never write its HTML through karli_artifact_update.

## Documents
- dash/meta {title, lang?}
- dash/params {name: default} — filter defaults. A value is one line of text, a number, a boolean, null or a list of those.
- dash/look — leave it out for Karli's own look. The person's style changes live in dash/look.tweaks {palette:'Clay'|'Ocean'|'Meadow'|'own', page:'white', font:'serif'|'mono', corners:0–32, size:'smaller'|'larger'}; change only the key they asked about with update, never set the whole look over their tweaks. A look can also hold {light:{ground,card,text,muted,border,good,warning,bad,charts:[…]}, dark:{…}, corners:'8px', fonts:{text,display}} for a brand.
- datasets/<id> {title, description?, link?, source, updated?, fixed?, staleAfterHours?}. id: letters, digits, _ and -. title: a few words that stand alone in the Sources list. description: one short sentence on what it is.
  source kinds:
  - {kind:"file", name, format:"csv"|"tsv"|"json"|"text", text} — an attached file kept whole with the dashboard. Put updated:{at:<ISO time with hour and Z>, by:"Karli"} on every file you write. Rows you made up, estimated or recalled go in a file whose title starts with "Sample" and whose description says how you made them. A JSON file your own code computed is {rows, meta:[{label, value, type?:"code", lang?}]} so readers see how. CSV cells arrive as text and an empty one as null: convert before comparing or adding.
  - {kind:"sheet", artifactId, sheet?, range?} — read live from one of the person's Karli Sheets; the range's first row names the columns. Prefer this when the numbers live in a Sheet: the dashboard then follows the Sheet. Dates come as YYYY-MM-DD text, numbers as numbers. In a csv/tsv file, a column whose every filled cell is a plain number (no separators, units or leading zeros) comes as numbers; everything else is text and empty cells are null.
  - {kind:"store", path} — rows people save on the page (ticks, notes, targets), kept in saved/<path> as {<row id>: {column: value}}; each row loads with its id as \`id\`.
- files/<name> {text} — index.html is the page; other flat names are scripts or stylesheets it loads with <script src="x.js"> or <link rel="stylesheet" href="x.css">.

## Writing
karli_data_update {base, ops:[…]} applies all ops as one revision or none. base is the revision your last read returned; a stale base is refused. Ops: {op:"set", path, data}, {op:"update", path, data} (merges at every depth; {"__delete__":true} removes a key; lists replace whole), {op:"delete", path}, {op:"str_replace", path:"files/<name>", old, new} (old must occur exactly once). Build a new dashboard in one update: dash/meta, dash/params if any, every dataset, files/index.html.

## The page
It is mounted in <div id="dash-root"> inside a sandboxed frame with no network: no fetch, no external <script>/<link>/fonts/images (images are data: URLs). Scripts run in order once the HTML is in place, each in its own scope; share things on window. No type="module", no on…= attributes (they are dropped), no iframes. Style only your own classes, never body/html/bare tags.
Start index.html with <meta name="dash-one-writer">. One writer per part: text you know when writing (headings, labels, column and series names) is plain HTML that no script writes. What the data decides — a number, a word, a chart, a <tbody>, a <select>'s options — is an element with data-draw="name", stored empty or holding only "—" (tables, lists and selects stored empty). Outside a drawing a script only listens and sets class, style, hidden, open, disabled, checked, selected, value, tabindex or aria-*. The person can then fix words with the pencil and nothing overwrites them.
Data values are untrusted: show them with textContent or d3 .text(), never innerHTML/.html(). Only link to URLs that start with https:// or http://.

### dash and d3
Scripts get d3 v7 and dash:
- dash.data(id) → {status:"ok"|"loading"|"error"|"missing", data, columns, message, refreshing, truncated, meta}. data is rows (objects by column) once ok.
- dash.draw(name, fn) runs fn(el) for every [data-draw=name] after the scripts and again whenever data, a filter, the page width or el's own width changes. fn replaces or d3-joins el's contents so two calls leave one chart, and puts "—" back when a status isn't ok. dash.draw(name, {mount, update, unmount}) for setup that happens once (listeners, timers). dash.draw(name) reruns it.
- dash.onData(fn) runs now and on every change, before the drawings; it may show/hide sections (hidden attribute) — drawings under [hidden] don't run until shown.
- dash.calc(id, {inputs:[ids], fn:(rowsA, rowsB) => value, title, description}) declares a number worked out from datasets (a total, a share, a change); read it like a dataset and mark it by its id. Name fn's parameters: readers see its text in Sources.
- dash.loader(id, {description, fn: (answer) => rows}) reshapes a source that isn't rows (nested JSON) into rows; only reshape, never change numbers.
- dash.colors — series colours in order (CSS var strings; set them as styles, d3.color can't parse them).
- dash.params(), dash.setParams({name: value}), dash.resetParams() — filters for this viewer; drawings rerun.
- dash.save(path, id, row) / dash.remove(path, id) → Promise — write saved rows of a store source after a press; dash.refresh(id) reloads a source (never from inside a drawing).
- dash.setLink(name) — remember the open section.
Declare calcs and loaders once, at a script's top level.

### Marks (every number shows where it came from)
The smallest element that shows a value gets data-source="<id>" and data-field="<column>", plus data-where="col=value" when it comes from one row (several columns: data-where="region=West&month=2026-09"; percent-encode & and = inside a value) or data-row="0"; a calc's single value is marked data-source="<calcId>" alone. A number in a sentence gets an element of its own. A chart and its legend: one data-source on the container, ids separated by spaces. A table is marked once: data-source and data-row-key on <table>, data-field on each <th>; the runtime marks its cells. data-row-key names the column(s) that tell rows apart ("region,month" when one isn't enough); each key column needs a <th data-field>, or put data-key="West,2026-09" on the <tr>. Give headings, cards, charts and tabs an id: that's how the person points at them. Every number you print must come from a dataset or a calc — a goal the person chose may be a constant in a script.

### Look
These tokens follow light/dark and any look, so never hard-code colours: --color-fg, --color-fg-muted, --color-bg, --color-panel, --color-border-line, --color-ok, --color-warn, --color-bad; --font-anthropic-sans, --font-anthropic-serif (weight 400 for big numbers and the title); --cds-font-size-caption|body|heading|title, --cds-font-weight-medium; --cds-gap-xs|sm|md|lg|xl, --cds-pad-xs|sm|md|lg|xl, --cds-radius; --cds-chart-grid, --cds-chart-axis, --cds-chart-reference, --cds-chart-muted, --cds-chart-status-critical; tooltips --cds-surface-popover, --cds-border, --cds-shadow-popover, --cds-text-secondary. Classes: .dash-card (panel card), .dash-select (styled select), .dash-skeleton (placeholder while loading: remove it once status isn't "loading"). Motion only inside @media (prefers-reduced-motion: no-preference), once, on the first draw with rows.

### Design defaults (the person's words win)
- Under the title, one sentence filled from the data says what the numbers say now.
- A headline figure has its signed change and comparison period; colour the change by whether it's good. A card names its window ("Last 28 days").
- Fit both a full window and ~400px beside the chat: no fixed widths, size drawings from el.clientWidth, margins from the widest tick label, few ticks when narrow; wide tables scroll inside a wrapper.
- Every chart that plots values has a tooltip kept inside the page (position:absolute inside a position:relative box) and still prints the values worth reading at a glance. Its svg has role="img" and an aria-label.
- Format numbers and dates; a date-only string parses as UTC midnight, so format with d3.utcFormat. Draw lines point to point.
- Charts' boxes get a min-height so the page doesn't jump while loading. Where a status is "error", say in that chart's own place that it failed.
- Shapes: dashboard (default), visual analysis (one finding top to bottom), scroll story (chapters beside a sticky chart that changes), letter (numbers inside sentences), tool (tracker/calculator: what people work with first).
- Printing: @media print rules apply to Download PDF; the page prints as one long page at its width.

## Checking your work
After a write, read {kind:"check"} (and again if it says the page hasn't run your revision yet). status passed means no code threw and every mark matched its data; failed lists what threw or looks wrong (page) and marks that match nothing or show a number different from their cell (marks), plus each source's status. shows is the page's text as drawn — use it to read the figures you printed. If check stays null, nobody has the dashboard open: say so; don't claim it works.
Fix what check confirms. When you change an existing dashboard, read files again first (the person may have edited words since) and tell the person which printed figures moved, old value and new.

## Handing over
Say in a few sentences what the page shows, which numbers are sample or assumed, and where the data comes from (attached file, live Sheet, saved rows). Mention once that they can open Sources to see where each number came from and download any source as CSV, edit text with the pencil, and ask you for any other chart, filter or control by name.`;

/*
 * Runs inside a Data artifact's sandboxed frame (no network, opaque origin). It mounts the
 * stored page in #dash-root, gives its scripts `dash` (and d3), feeds them the datasets the host
 * sends, redraws on data/filter/width changes, checks every mark against its data and reports
 * what it found. Everything the host sends is data; everything the page does stays in here.
 */
(() => {
  "use strict";
  const HOST = window.parent;
  const send = (type, body) => {
    try {
      HOST.postMessage(Object.assign({ __dash: 1, type }, body || {}), "*");
    } catch (_) {
      /* host gone */
    }
  };

  const root = document.getElementById("dash-root");
  const state = {
    files: {},
    datasetIds: new Set(),
    titles: {},
    raw: {},
    defaults: {},
    params: {},
    revision: 0,
    started: false,
    marksOn: false,
    editing: false,
  };
  const calcs = new Map();
  const loaders = new Map();
  const draws = new Map();
  const onDataFns = [];
  const errors = [];
  const eid = new WeakMap();
  const mounted = new Map(); // element -> {name, made, kind}
  const widths = new WeakMap();
  let version = 0;
  let currentScript = null;
  let currentWhere = null;
  let loaderCache = new Map();
  let calcCache = new Map();
  let calcStack = [];
  let link = null;

  /* ------------------------------------------------------------------ errors */

  function nearestName(el) {
    for (let n = el; n && n !== root && n.nodeType === 1; n = n.parentElement) {
      if (n.getAttribute && n.getAttribute("data-draw")) return `data-draw="${n.getAttribute("data-draw")}"`;
      if (n.id) return `#${n.id}`;
    }
    return undefined;
  }

  function report(err, where) {
    const message = err && err.message ? String(err.message) : String(err);
    const line = { problem: message.slice(0, 400), where: where || currentWhere || currentScript || undefined };
    if (!errors.some((e) => e.problem === line.problem && e.where === line.where)) errors.push(line);
    if (errors.length > 40) errors.shift();
    console.error("[dashboard]", line.where || "", err);
    scheduleReport();
  }

  window.addEventListener("error", (e) => {
    report(e.error || e.message, currentWhere || currentScript);
  });
  window.addEventListener("unhandledrejection", (e) => report(e.reason, currentWhere || "a promise"));

  /* -------------------------------------------------------------------- data */

  function statusOf(id) {
    return dataOf(id).status;
  }

  function rowsColumns(rows) {
    const seen = new Set();
    for (const r of rows.slice(0, 500)) if (r && typeof r === "object") for (const k of Object.keys(r)) seen.add(k);
    return [...seen];
  }

  function loaded(id) {
    const raw = state.raw[id];
    if (!raw) return null;
    const loader = loaders.get(id);
    if (!loader || raw.status !== "ok") return raw;
    const cached = loaderCache.get(id);
    if (cached && cached.raw === raw) return cached.value;
    let value;
    const prev = currentWhere;
    currentWhere = `loader ${id}`;
    try {
      const rows = loader.fn(raw.data);
      const isRows = Array.isArray(rows);
      value = Object.assign({}, raw, { data: rows, columns: isRows ? rowsColumns(rows) : [] });
    } catch (e) {
      report(e, `loader ${id}`);
      value = Object.assign({}, raw, { status: "error", data: [], columns: [], message: `Its loader threw: ${e && e.message}` });
    } finally {
      currentWhere = prev;
    }
    loaderCache.set(id, { raw, value });
    return value;
  }

  function calcOf(id) {
    const c = calcs.get(id);
    const hit = calcCache.get(id);
    if (hit && hit.version === version) return hit.value;
    if (calcStack.includes(id)) return { status: "error", data: null, columns: [], message: "This calc depends on itself." };
    calcStack.push(id);
    let value;
    try {
      const inputs = (c.inputs || []).map((i) => dataOf(i));
      const bad = inputs.find((d) => d.status !== "ok");
      if (bad) {
        value = { status: bad.status === "missing" ? "error" : bad.status, data: null, columns: [], message: bad.message, refreshing: false };
      } else {
        const prev = currentWhere;
        currentWhere = `calc ${id}`;
        try {
          const out = c.fn.apply(null, inputs.map((d) => (Array.isArray(d.data) && d.columns.length ? d.data.slice() : d.data)));
          const isRows = Array.isArray(out) && out.length > 0 && out.every((r) => r && typeof r === "object" && !Array.isArray(r));
          value = {
            status: "ok",
            data: out,
            columns: isRows ? rowsColumns(out) : [],
            refreshing: inputs.some((d) => d.refreshing),
            truncated: inputs.some((d) => d.truncated),
          };
        } catch (e) {
          report(e, `calc ${id}`);
          value = { status: "error", data: null, columns: [], message: `It threw: ${e && e.message}` };
        } finally {
          currentWhere = prev;
        }
      }
    } finally {
      calcStack.pop();
    }
    calcCache.set(id, { version, value });
    return value;
  }

  function dataOf(id) {
    if (calcs.has(id)) return calcOf(id);
    const d = loaded(id);
    if (!d) {
      if (state.datasetIds.has(id)) return { status: "loading", data: [], columns: [], refreshing: false, truncated: false };
      return { status: "missing", data: [], columns: [], message: `There is no source “${id}”.`, refreshing: false, truncated: false };
    }
    return d;
  }

  /* -------------------------------------------------------------------- dash */

  const PARAM_OK = (v) => {
    const scalar = (x) => x === null || typeof x === "number" || typeof x === "boolean" || (typeof x === "string" && !/[\r\n]/.test(x));
    return scalar(v) || (Array.isArray(v) && v.every(scalar));
  };

  const dash = {
    data(id) {
      const d = dataOf(String(id));
      const out = {
        status: d.status,
        data: Array.isArray(d.data) ? d.data.slice() : d.data,
        columns: (d.columns || []).slice(),
        message: d.message,
        refreshing: !!d.refreshing,
        truncated: !!d.truncated,
        meta: d.meta,
      };
      return out;
    },
    onData(fn) {
      if (typeof fn !== "function") return;
      onDataFns.push({ fn, where: currentScript });
      if (state.started) schedule();
    },
    calc(id, spec) {
      if (!spec || typeof spec.fn !== "function") throw new Error(`dash.calc("${id}") needs {inputs, fn}.`);
      calcs.set(String(id), {
        inputs: Array.isArray(spec.inputs) ? spec.inputs.map(String) : [],
        fn: spec.fn,
        title: spec.title ? String(spec.title) : String(id),
        description: spec.description ? String(spec.description) : "",
      });
      version++;
      if (state.started) schedule();
    },
    loader(id, spec) {
      if (!spec || typeof spec.fn !== "function") throw new Error(`dash.loader("${id}") needs {fn}.`);
      loaders.set(String(id), { fn: spec.fn, description: spec.description ? String(spec.description) : "" });
      loaderCache.delete(String(id));
      version++;
      if (state.started) schedule();
    },
    draw(name, spec) {
      name = String(name);
      if (spec === undefined) {
        rerunDraw(name);
        return;
      }
      if (typeof spec === "function") draws.set(name, { kind: "fn", fn: spec });
      else if (spec && typeof spec === "object") draws.set(name, { kind: "life", mount: spec.mount, update: spec.update, unmount: spec.unmount });
      else throw new Error(`dash.draw("${name}") takes a function or {mount, update, unmount}.`);
      if (state.started) schedule();
    },
    colors: Array.from({ length: 8 }, (_, i) => `var(--dash-series-${i + 1})`),
    refresh(id) {
      id = String(id);
      if (!state.datasetIds.has(id)) return;
      const d = state.raw[id];
      if (d) state.raw[id] = Object.assign({}, d, { refreshing: true });
      version++;
      send("refresh", { id });
      schedule();
    },
    params() {
      return JSON.parse(JSON.stringify(state.params));
    },
    setParams(obj) {
      if (!obj || typeof obj !== "object") return;
      let changed = false;
      for (const [k, v] of Object.entries(obj)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || !PARAM_OK(v)) continue;
        if (JSON.stringify(state.params[k]) === JSON.stringify(v)) continue;
        state.params[k] = v;
        changed = true;
      }
      if (!changed) return;
      version++;
      send("params", { params: state.params });
      schedule();
    },
    resetParams() {
      state.params = JSON.parse(JSON.stringify(state.defaults));
      version++;
      send("params", { params: state.params });
      schedule();
    },
    setLink(name) {
      link = name == null ? null : String(name);
      send("link", { name: link });
    },
    save(path, id, row) {
      return request("save", { path: String(path), id: String(id), row: row && typeof row === "object" ? JSON.parse(JSON.stringify(row)) : {} });
    },
    remove(path, id) {
      return request("remove", { path: String(path), id: String(id) });
    },
  };
  Object.freeze(dash.colors);

  const pending = new Map();
  let reqSeq = 0;
  function request(type, body) {
    const requestId = `r${++reqSeq}`;
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      send(type, Object.assign({ requestId }, body));
      setTimeout(() => {
        if (pending.has(requestId)) {
          pending.delete(requestId);
          reject(new Error("That wasn’t saved: no answer."));
        }
      }, 10000);
    });
  }

  window.dash = dash;
  window.claude = {
    use(name) {
      return Promise.reject(new Error(`claude.use("${name}") isn't available in Karli. Use dash.save / dash.remove for saved rows.`));
    },
  };

  /* --------------------------------------------------------------- scheduling */

  let scheduled = false;
  function schedule() {
    if (scheduled || !state.started) return;
    scheduled = true;
    // A frame where the window is hidden or covered gets no animation frames, yet Karli's
    // changes must still draw and report; whichever comes first runs.
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      scheduled = false;
      runAll();
    };
    const timer = setTimeout(run, 120);
    requestAnimationFrame(run);
  }

  function visible(el) {
    return el.isConnected && !el.closest("[hidden]");
  }

  function nestedInDrawing(el) {
    const p = el.parentElement && el.parentElement.closest("[data-draw]");
    return !!p && root.contains(p);
  }

  function callDraw(el, name) {
    const spec = draws.get(name);
    if (!spec) return;
    const prev = currentWhere;
    currentWhere = `data-draw="${name}"`;
    try {
      if (spec.kind === "fn") {
        spec.fn(el);
      } else {
        let m = mounted.get(el);
        if (!m || m.name !== name) {
          el.replaceChildren();
          m = { name, made: spec.mount ? spec.mount(el) : undefined };
          mounted.set(el, m);
        }
        if (spec.update) spec.update(el, m.made);
      }
    } catch (e) {
      report(e, `data-draw="${name}"`);
      const m = mounted.get(el);
      if (m && spec.kind === "life") {
        try {
          if (spec.unmount) spec.unmount(el, m.made);
        } catch (_) {
          /* ignore */
        }
        mounted.delete(el);
      }
    } finally {
      currentWhere = prev;
    }
    widths.set(el, el.clientWidth);
    if (ro) ro.observe(el);
  }

  function drawElements() {
    return [...root.querySelectorAll("[data-draw]")].filter((el) => visible(el) && !nestedInDrawing(el));
  }

  function rerunDraw(name) {
    for (const el of drawElements()) if (el.getAttribute("data-draw") === name) callDraw(el, name);
    afterDraw();
  }

  function runAll() {
    if (!state.started) return;
    calcCache = new Map();
    for (const { fn, where } of onDataFns.slice()) {
      const prev = currentWhere;
      currentWhere = where ? `${where} (onData)` : "onData";
      try {
        fn();
      } catch (e) {
        report(e);
      } finally {
        currentWhere = prev;
      }
    }
    for (const el of drawElements()) callDraw(el, el.getAttribute("data-draw"));
    for (const [el, m] of [...mounted]) {
      if (!el.isConnected) {
        const spec = draws.get(m.name);
        try {
          if (spec && spec.unmount) spec.unmount(el, m.made);
        } catch (e) {
          report(e, `data-draw="${m.name}"`);
        }
        mounted.delete(el);
      }
    }
    afterDraw();
  }

  /* ---------------------------------------------------------------- resizing */

  let lastRootWidth = 0;
  const ro =
    typeof ResizeObserver === "function"
      ? new ResizeObserver((entries) => {
          let all = false;
          const some = [];
          for (const e of entries) {
            const el = e.target;
            const w = Math.round(e.contentRect.width);
            if (el === root) {
              if (w !== lastRootWidth) {
                lastRootWidth = w;
                all = true;
              }
              continue;
            }
            const prev = widths.get(el);
            if (prev !== undefined && Math.abs(prev - el.clientWidth) >= 1) some.push(el);
          }
          if (all) schedule();
          else
            for (const el of some)
              if (visible(el)) {
                callDraw(el, el.getAttribute("data-draw"));
                afterDraw();
              }
        })
      : null;

  const mo = new MutationObserver((records) => {
    if (!state.started) return;
    for (const r of records) {
      if (r.type === "attributes" && r.attributeName === "hidden") return schedule();
      if (r.type === "childList" && !(r.target.closest && r.target.closest("[data-draw]")))
        for (const n of r.addedNodes)
          if (n.nodeType === 1 && (n.matches("[data-draw],[data-source]") || n.querySelector("[data-draw],[data-source]"))) return schedule();
    }
  });

  /* ------------------------------------------------------------------- marks */

  const enc = (s) => String(s).replace(/[%&=]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  const dec = (s) => {
    try {
      return decodeURIComponent(s);
    } catch (_) {
      return s;
    }
  };

  function cellText(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
  }

  function parseWhere(where) {
    return String(where)
      .split("&")
      .filter(Boolean)
      .map((pair) => {
        const i = pair.indexOf("=");
        return i === -1 ? [dec(pair), ""] : [dec(pair.slice(0, i)), dec(pair.slice(i + 1))];
      });
  }

  function matchRows(rows, el) {
    const where = el.getAttribute("data-where");
    const rowAttr = el.getAttribute("data-row");
    if (where != null) {
      const conds = parseWhere(where);
      const out = [];
      rows.forEach((r, i) => {
        if (conds.every(([k, v]) => cellText(r[k]) === v)) out.push(i);
      });
      return out;
    }
    if (rowAttr != null) {
      const i = Number(rowAttr);
      return Number.isInteger(i) && i >= 0 && i < rows.length ? [i] : [];
    }
    return null;
  }

  /** The number a mark shows, with how precisely it shows it. */
  function shownNumber(text) {
    let t = String(text).trim().replace(/−/g, "-").replace(/\s+/g, "");
    if (!t || t.length > 32) return null;
    let pct = false;
    if (t.endsWith("%")) {
      pct = true;
      t = t.slice(0, -1);
    }
    let paren = false;
    if (/^\(.*\)$/.test(t)) {
      paren = true;
      t = t.slice(1, -1);
    }
    t = t.replace(/^[+]/, "").replace(/^(-?)[$€£¥₹]/, "$1").replace(/[$€£¥₹]$/, "");
    const m = /^(-?)([0-9][0-9,]*(?:\.[0-9]+)?|\.[0-9]+)(k|K|m|M|bn|B|b|T|t)?$/.exec(t);
    if (!m) return null;
    const digits = m[2].replace(/,/g, "");
    let n = Number(digits);
    if (!Number.isFinite(n)) return null;
    const decimals = (digits.split(".")[1] || "").length;
    const scale = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, bn: 1e9, B: 1e9, b: 1e9, T: 1e12, t: 1e12 }[m[3]] || 1;
    if (m[1] === "-" || paren) n = -n;
    return { n: n * scale, tol: 0.5 * Math.pow(10, -decimals) * scale, pct };
  }

  function numeric(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string" && /^\s*-?[0-9][0-9,]*(\.[0-9]+)?\s*$/.test(v)) return Number(v.replace(/,/g, ""));
    return null;
  }

  function agrees(shown, value) {
    const eps = 1e-9 * Math.max(1, Math.abs(value));
    const near = (a) => Math.abs(Math.abs(shown.n) - Math.abs(a)) <= shown.tol + eps && Math.sign(shown.n) * Math.sign(a) >= 0;
    if (near(value)) return true;
    if (shown.pct && near(value * 100)) return true;
    return false;
  }

  function markTables() {
    for (const table of root.querySelectorAll("table[data-source][data-row-key]")) {
      const source = (table.getAttribute("data-source") || "").trim().split(/\s+/)[0];
      const keys = (table.getAttribute("data-row-key") || "").split(",").map((s) => s.trim()).filter(Boolean);
      const headRow = table.querySelector("thead tr") || table.querySelector("tr");
      if (!headRow || !source || !keys.length) continue;
      const fields = [];
      [...headRow.children].forEach((th, i) => {
        const f = th.getAttribute("data-field");
        if (f) fields[i] = { field: f, source: (th.getAttribute("data-source") || source).trim() };
      });
      const keyIdx = keys.map((k) => fields.findIndex((f) => f && f.field === k));
      const bodyRows = table.tBodies.length ? [...table.tBodies].flatMap((b) => [...b.rows]) : [...table.rows].slice(1);
      for (const tr of bodyRows) {
        if (tr.parentElement && tr.parentElement.tagName === "THEAD") continue;
        let keyVals;
        const dk = tr.getAttribute("data-key");
        if (dk != null) keyVals = dk.split(",").map(dec);
        else keyVals = keyIdx.map((i) => (i >= 0 && tr.children[i] ? tr.children[i].textContent.trim() : null));
        if (keyVals.some((v) => v == null)) continue;
        const where = keys.map((k, i) => `${enc(k)}=${enc(keyVals[i])}`).join("&");
        [...tr.children].forEach((td, i) => {
          const f = fields[i];
          if (!f) return;
          td.setAttribute("data-source", f.source);
          td.setAttribute("data-field", f.field);
          td.setAttribute("data-where", where);
          td.setAttribute("data-dash-cell", "");
        });
      }
    }
  }

  function markKey(el) {
    return [el.getAttribute("data-source") || "", el.getAttribute("data-field") || "", el.getAttribute("data-where") || el.getAttribute("data-row") || ""].join("|");
  }

  function markEls() {
    return [...root.querySelectorAll("[data-source]")].filter((el) => !(el.tagName === "TABLE" && el.hasAttribute("data-row-key")));
  }

  function isFigure(el) {
    if (el.children.length > 0) return false;
    const t = el.textContent.trim();
    return t.length > 0 && t.length <= 40;
  }

  function checkMarks() {
    const problems = [];
    const values = {};
    for (const el of markEls()) {
      const ids = (el.getAttribute("data-source") || "").trim().split(/\s+/).filter(Boolean);
      const field = el.getAttribute("data-field");
      el.toggleAttribute("data-dash-figure", isFigure(el));
      // States the type draws.
      const statuses = ids.map((id) => dataOf(id));
      let st = "";
      if (statuses.some((d) => d.status === "loading")) st = "loading";
      else if (statuses.some((d) => d.status === "error")) st = statuses.some((d) => d.status === "error" && Array.isArray(d.data) && d.data.length) ? "stale" : "error";
      else if (statuses.some((d) => d.refreshing)) st = "refreshing";
      else if (statuses.length && statuses.every((d) => d.status === "ok" && Array.isArray(d.data) && d.columns.length && d.data.length === 0)) st = "empty";
      if (st) el.setAttribute("data-dash-source-state", st);
      else el.removeAttribute("data-dash-source-state");
      const allOk = statuses.length > 0 && statuses.every((d) => d.status === "ok" && !d.refreshing);
      if (allOk && el.classList.contains("dash-skeleton") && el.textContent.trim() !== "—" && (el.childNodes.length > 0 || el.textContent.trim()))
        el.classList.remove("dash-skeleton");

      values[markKey(el)] = el.textContent.trim().slice(0, 80);
      for (const id of ids) {
        if (!state.datasetIds.has(id) && !calcs.has(id)) problems.push({ problem: "This mark names no source.", source: id, where: nearestName(el) });
      }
      if (ids.length !== 1) continue;
      const id = ids[0];
      const d = dataOf(id);
      if (d.status !== "ok") continue;
      const shown = shownNumber(el.textContent);
      if (!field) {
        if (calcs.has(id) && !Array.isArray(d.data) && shown) {
          const v = numeric(d.data);
          if (v !== null && !agrees(shown, v))
            problems.push({ problem: "The number shown differs from its calc.", source: id, shown: el.textContent.trim(), value: d.data, where: nearestName(el) });
        }
        continue;
      }
      if (!Array.isArray(d.data)) continue;
      if (d.columns.length && !d.columns.includes(field)) {
        problems.push({ problem: `“${field}” isn't a column of this source. Columns: ${d.columns.slice(0, 20).join(", ")}.`, source: id, field, where: nearestName(el) });
        continue;
      }
      const rows = matchRows(d.data, el);
      if (rows === null) continue;
      const whereText = el.getAttribute("data-where") || `row ${el.getAttribute("data-row")}`;
      if (rows.length !== 1) {
        problems.push({ problem: rows.length ? `It matches ${rows.length} rows, not one.` : "It matches no row.", source: id, field, where: whereText });
        continue;
      }
      if (!shown) continue;
      const v = numeric(d.data[rows[0]][field]);
      if (v !== null && !agrees(shown, v))
        problems.push({ problem: "The number shown differs from its cell.", source: id, field, where: whereText, shown: el.textContent.trim(), value: d.data[rows[0]][field] });
    }
    // One bad table can repeat a problem per cell: say each once, with how many marks have it.
    const grouped = new Map();
    for (const p of problems) {
      const key = [p.problem, p.source, p.where].join("|");
      const g = grouped.get(key);
      if (g) g.count = (g.count || 1) + 1;
      else grouped.set(key, Object.assign({}, p));
    }
    return { problems: [...grouped.values()].slice(0, 50), values };
  }

  function afterDraw() {
    markTables();
    lastMarks = checkMarks();
    const anyLoading = [...state.datasetIds].some((id) => statusOf(id) === "loading");
    const anyError = [...state.datasetIds].some((id) => statusOf(id) === "error");
    root.setAttribute("data-dash-state", anyLoading ? "loading" : anyError ? "error" : "ok");
    applyHot();
    // What a run itself changed (drawings, marked table cells) is not news to the observer.
    mo.takeRecords();
    scheduleReport();
  }

  /* ------------------------------------------------------------------ report */

  let lastMarks = { problems: [], values: {} };
  let reportTimer = 0;
  function scheduleReport() {
    if (!state.started) return;
    clearTimeout(reportTimer);
    reportTimer = setTimeout(sendReport, 450);
  }

  const KEEP_ATTRS = ["id", "data-source", "data-field", "data-where", "data-row", "data-draw", "role", "aria-label", "hidden", "lang"];
  const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "INPUT", "TEXTAREA"]);
  function shows(limit) {
    let out = "";
    const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    const walk = (node, depth) => {
      if (out.length > limit) return;
      if (node.nodeType === 3) {
        const t = node.nodeValue.replace(/\s+/g, " ");
        if (t.trim()) out += esc(t);
        return;
      }
      if (node.nodeType !== 1 || SKIP.has(node.tagName)) return;
      const el = node;
      const tag = el.tagName.toLowerCase();
      const attrs = KEEP_ATTRS.filter((a) => el.hasAttribute(a))
        .map((a) => (a === "hidden" ? " hidden" : ` ${a}="${esc(el.getAttribute(a)).replace(/"/g, "&quot;")}"`))
        .join("");
      if (tag === "svg") {
        const texts = [...el.querySelectorAll("text")].map((t) => t.textContent.trim()).filter(Boolean);
        out += `<svg${attrs}>${esc(texts.join(" · ").slice(0, 600))}</svg>`;
        return;
      }
      if (tag === "select") {
        const opt = el.selectedOptions && el.selectedOptions[0];
        out += `<output${attrs}>${esc(opt ? opt.textContent.trim() : "")}</output>`;
        return;
      }
      if (tag === "canvas" || tag === "img") {
        out += `<img${attrs}>`;
        return;
      }
      const block = /^(div|section|article|header|footer|main|aside|nav|p|h[1-6]|ul|ol|li|table|thead|tbody|tr|figure|figcaption|details|summary|form|label|button|blockquote)$/.test(tag);
      out += `<${tag}${attrs}>`;
      for (const c of el.childNodes) walk(c, depth + 1);
      out += `</${tag}>`;
      if (block) out += "\n";
    };
    for (const c of root.childNodes) walk(c, 0);
    return out.length > limit ? out.slice(0, limit) + "…" : out;
  }

  function sendReport() {
    const sources = {};
    for (const id of state.datasetIds) {
      const d = dataOf(id);
      sources[id] = Object.assign(
        { status: d.status },
        Array.isArray(d.data) && d.columns.length ? { rows: d.data.length } : {},
        d.message ? { message: d.message } : {},
      );
    }
    const calcInfo = {};
    for (const [id, c] of calcs) {
      const d = calcOf(id);
      let preview;
      try {
        preview = Array.isArray(d.data) ? d.data.slice(0, 50) : d.data;
        JSON.stringify(preview);
      } catch (_) {
        preview = String(d.data);
      }
      calcInfo[id] = { title: c.title, description: c.description, inputs: c.inputs, fn: String(c.fn).slice(0, 4000), status: d.status, value: preview, columns: d.columns, message: d.message };
      sources[id] = Object.assign({ status: d.status, calc: true }, d.message ? { message: d.message } : {});
    }
    const loaderInfo = {};
    for (const [id, l] of loaders) loaderInfo[id] = { description: l.description, fn: String(l.fn).slice(0, 4000) };
    const anyLoading = [...state.datasetIds].some((id) => statusOf(id) === "loading");
    const status = anyLoading ? "still_loading" : errors.length || lastMarks.problems.length ? "failed" : "passed";
    const filters = {};
    for (const [k, v] of Object.entries(state.params)) if (JSON.stringify(v) !== JSON.stringify(state.defaults[k])) filters[k] = v;
    send("report", {
      revision: state.revision,
      status,
      page: errors.slice(),
      marks: lastMarks.problems,
      sources,
      calcs: calcInfo,
      loaders: loaderInfo,
      values: lastMarks.values,
      shows: shows(60000),
      width: root.clientWidth,
      filters,
      link,
    });
  }

  /* ----------------------------------------------------------- marks on screen */

  let hot = null;
  function applyHot() {
    for (const el of root.querySelectorAll(".dash-mark-hot")) el.classList.remove("dash-mark-hot");
    if (!hot) return;
    let first = null;
    for (const el of markEls()) {
      const ids = (el.getAttribute("data-source") || "").split(/\s+/);
      if (!ids.includes(hot.source)) continue;
      if (hot.field && el.getAttribute("data-field") && el.getAttribute("data-field") !== hot.field) continue;
      if (hot.rowIndex != null) {
        const d = dataOf(hot.source);
        const rows = Array.isArray(d.data) ? matchRows(d.data, el) : null;
        if (rows && !rows.includes(hot.rowIndex)) continue;
      }
      el.classList.add("dash-mark-hot");
      first = first || el;
    }
    if (first && hot.scroll) {
      first.scrollIntoView({ block: "nearest", behavior: "smooth" });
      hot.scroll = false;
    }
  }

  function flash(keys) {
    const set = new Set(keys);
    for (const el of markEls()) {
      if (!set.has(markKey(el))) continue;
      el.classList.remove("dash-flash");
      void el.offsetWidth;
      el.classList.add("dash-flash");
      setTimeout(() => el.classList.remove("dash-flash"), 3200);
    }
  }

  root.addEventListener(
    "click",
    (e) => {
      if (!state.marksOn || state.editing) return;
      const el = e.target.closest && e.target.closest("[data-source]");
      if (!el || !root.contains(el)) return;
      e.preventDefault();
      e.stopPropagation();
      for (const s of root.querySelectorAll(".dash-mark-selected")) s.classList.remove("dash-mark-selected");
      el.classList.add("dash-mark-selected");
      const ids = (el.getAttribute("data-source") || "").trim().split(/\s+/).filter(Boolean);
      let rowIndex = null;
      if (ids.length === 1) {
        const d = dataOf(ids[0]);
        const rows = Array.isArray(d.data) ? matchRows(d.data, el) : null;
        if (rows && rows.length === 1) rowIndex = rows[0];
      }
      send("markClick", { sources: ids, field: el.getAttribute("data-field"), rowIndex, shown: el.textContent.trim().slice(0, 80), at: nearestName(el) });
    },
    true,
  );

  /* ------------------------------------------------------------ selection */

  document.addEventListener("mouseup", () => {
    if (state.editing) return;
    setTimeout(() => {
      const sel = document.getSelection();
      const text = sel ? sel.toString().trim() : "";
      if (!text || !sel.rangeCount) return send("selection", { text: "" });
      const range = sel.getRangeAt(0);
      const node = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
      const rect = range.getBoundingClientRect();
      send("selection", { text: text.slice(0, 500), at: node ? nearestName(node) : undefined, rect: { x: rect.left, y: rect.top, w: rect.width, h: rect.height } });
    }, 0);
  });

  /* ------------------------------------------------------------------ pencil */

  const INLINE = new Set(["B", "STRONG", "I", "EM", "U", "S", "SMALL", "SUP", "SUB", "CODE", "MARK", "A", "SPAN", "BR", "ABBR", "TIME", "Q", "DFN", "KBD", "VAR"]);
  const NEVER = new Set(["SCRIPT", "STYLE", "TEMPLATE", "SVG", "CANVAS", "IMG", "INPUT", "TEXTAREA", "SELECT", "OPTION", "IFRAME", "VIDEO", "AUDIO", "TABLE", "TBODY", "THEAD", "TR", "UL", "OL"]);
  let editables = [];
  let originals = new Map();
  let dirty = new Set();

  function canEdit(el) {
    if (!eid.has(el) || NEVER.has(el.tagName) || el.closest("svg")) return false;
    if (el.hasAttribute("data-draw") || el.closest("[data-draw]") !== null) return false;
    if (el.hasAttribute("data-dash-cell")) return false;
    if (el.closest("[hidden]")) return false;
    let text = false;
    for (const c of el.childNodes) {
      if (c.nodeType === 3 && c.nodeValue.trim()) text = true;
      if (c.nodeType === 1 && !INLINE.has(c.tagName) && !c.hasAttribute("data-draw")) return false;
    }
    if (!text) return false;
    // A drawing inside may only be a leaf the person writes around.
    for (const d of el.querySelectorAll("*")) if (!INLINE.has(d.tagName) && !d.closest("[data-draw]")) return false;
    return true;
  }

  function startEditing() {
    state.editing = true;
    document.documentElement.classList.add("dash-editing");
    editables = [...root.querySelectorAll("*")].filter(canEdit);
    originals = new Map();
    dirty = new Set();
    for (const el of editables) {
      originals.set(el, el.innerHTML);
      el.setAttribute("contenteditable", "true");
      el.setAttribute("spellcheck", "true");
      el.classList.add("dash-editable");
      for (const d of el.querySelectorAll("[data-draw]")) d.setAttribute("contenteditable", "false");
    }
    send("editables", { count: editables.length });
  }

  function stopEditing(revert) {
    for (const el of editables) {
      el.removeAttribute("contenteditable");
      el.removeAttribute("spellcheck");
      el.classList.remove("dash-editable");
      for (const d of el.querySelectorAll("[data-draw]")) d.removeAttribute("contenteditable");
      if (revert && dirty.has(el)) el.innerHTML = originals.get(el);
    }
    state.editing = false;
    document.documentElement.classList.remove("dash-editing");
    if (revert && dirty.size) runAll();
    editables = [];
    dirty = new Set();
  }

  document.addEventListener("input", (e) => {
    if (!state.editing) return;
    const el = e.target.closest && e.target.closest(".dash-editable");
    if (el) {
      dirty.add(el);
      send("editDirty", { count: dirty.size });
    }
  });
  document.addEventListener("paste", (e) => {
    if (!state.editing) return;
    e.preventDefault();
    const text = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
    document.execCommand("insertText", false, text.replace(/\s*\n\s*/g, " "));
  });
  document.addEventListener("keydown", (e) => {
    if (!state.editing) return;
    if (e.key === "Enter" && e.target.closest && e.target.closest(".dash-editable")) e.preventDefault();
    if (e.key === "Escape") send("editKey", { key: "Escape" });
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      send("editKey", { key: "save" });
    }
  });

  function collectEdits() {
    const edits = [];
    for (const el of dirty) {
      if (!el.isConnected) continue;
      const clone = el.cloneNode(true);
      const liveDraws = [...el.querySelectorAll("[data-draw]")];
      // Each drawing becomes a numbered placeholder: the host swaps it back for the stored one,
      // so drawn values never land in the saved page.
      [...clone.querySelectorAll("[data-draw]")].forEach((d, i) => {
        const live = liveDraws[i];
        const id = live && eid.get(live);
        if (id === undefined) {
          d.remove();
          return;
        }
        const ph = document.createElement("x-keep");
        ph.setAttribute("data-eid", String(id));
        d.replaceWith(ph);
      });
      edits.push({ eid: eid.get(el), html: clone.innerHTML });
    }
    return edits;
  }

  /* ------------------------------------------------------------- snapshot */

  async function snapshot() {
    window.dispatchEvent(new Event("beforeprint"));
    runAll();
    await new Promise((r) => setTimeout(r, 350));
    const canvases = [...document.querySelectorAll("canvas")].map((c) => {
      try {
        return c.toDataURL("image/png");
      } catch (_) {
        return "";
      }
    });
    for (const i of document.querySelectorAll("input")) i.setAttribute("value", i.value);
    const clone = document.documentElement.cloneNode(true);
    window.dispatchEvent(new Event("afterprint"));
    clone.querySelectorAll("script").forEach((s) => s.remove());
    clone.querySelectorAll(".dash-mark-hot,.dash-mark-selected,.dash-flash").forEach((e) => e.classList.remove("dash-mark-hot", "dash-mark-selected", "dash-flash"));
    clone.classList.remove("dash-marks-on", "dash-editing");
    [...clone.querySelectorAll("canvas")].forEach((c, i) => {
      const img = document.createElement("img");
      if (canvases[i]) img.src = canvases[i];
      img.style.cssText = c.style.cssText;
      img.width = c.width;
      img.height = c.height;
      c.replaceWith(img);
    });
    for (const s of clone.querySelectorAll("select")) {
      const live = document.querySelector(`select[data-draw="${s.getAttribute("data-draw")}"]`);
      if (live) [...s.options].forEach((o, i) => o.toggleAttribute("selected", i === live.selectedIndex));
    }
    const width = Math.ceil(document.documentElement.scrollWidth);
    const height = Math.ceil(document.documentElement.scrollHeight);
    const style = document.createElement("style");
    const pageH = height <= 14000 ? height + 2 : 1600;
    style.textContent = `@page{size:${width}px ${pageH}px;margin:0}html,body{overflow:visible!important;height:auto!important}`;
    clone.querySelector("head").appendChild(style);
    return { html: "<!doctype html>" + clone.outerHTML, width, height };
  }

  /* ------------------------------------------------------------------ mount */

  function mountPage(files) {
    const tpl = document.createElement("template");
    tpl.innerHTML = (files["index.html"] && files["index.html"].text) || "";
    let i = 0;
    for (const el of tpl.content.querySelectorAll("*")) eid.set(el, i++);
    tpl.content.querySelectorAll("iframe,object,embed,base,frame,frameset,portal").forEach((e) => e.remove());
    for (const el of tpl.content.querySelectorAll("*")) {
      for (const a of [...el.attributes]) {
        if (/^on/i.test(a.name)) el.removeAttribute(a.name);
        else if (/^(href|src|action|formaction|xlink:href)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
      }
    }
    for (const l of tpl.content.querySelectorAll("link")) {
      const href = l.getAttribute("href");
      if (/stylesheet/i.test(l.getAttribute("rel") || "") && href && files[href]) {
        const st = document.createElement("style");
        st.textContent = files[href].text;
        l.replaceWith(st);
      } else l.remove();
    }
    const scripts = [];
    let n = 0;
    for (const s of tpl.content.querySelectorAll("script")) {
      const type = (s.getAttribute("type") || "").trim().toLowerCase();
      if (type && type !== "text/javascript" && type !== "application/javascript") {
        if (type === "module") s.remove();
        continue;
      }
      const src = s.getAttribute("src");
      n++;
      if (src) {
        if (files[src]) scripts.push({ code: files[src].text, name: src });
      } else scripts.push({ code: s.textContent, name: `index.html script ${n}` });
      s.remove();
    }
    root.replaceChildren(tpl.content);
    for (const sc of scripts) {
      const el = document.createElement("script");
      el.textContent = `(function(){\n${sc.code}\n}).call(window);`;
      currentScript = sc.name;
      try {
        document.head.appendChild(el);
      } catch (e) {
        report(e, sc.name);
      }
      currentScript = null;
      el.remove();
    }
  }

  function setData(data) {
    for (const [id, d] of Object.entries(data || {})) state.raw[id] = d;
    loaderCache = new Map();
    version++;
  }

  window.addEventListener("message", async (e) => {
    if (e.source !== HOST) return;
    const msg = e.data;
    if (!msg || msg.__dash !== 1) return;
    switch (msg.type) {
      case "init": {
        state.revision = msg.revision || 0;
        state.datasetIds = new Set(msg.datasetIds || []);
        state.defaults = msg.defaults || {};
        state.params = JSON.parse(JSON.stringify(msg.params || state.defaults));
        setData(msg.data);
        if (msg.lang) document.documentElement.lang = msg.lang;
        setUi(msg.ui || {});
        mountPage(msg.files || {});
        state.started = true;
        if (ro) ro.observe(root);
        mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] });
        lastRootWidth = root.clientWidth;
        runAll();
        if (msg.link) {
          const target = document.getElementById(msg.link);
          if (target) target.scrollIntoView();
        }
        break;
      }
      case "data":
        setData(msg.data);
        if (msg.datasetIds) state.datasetIds = new Set(msg.datasetIds);
        if (typeof msg.revision === "number") state.revision = msg.revision;
        schedule();
        break;
      case "ui":
        setUi(msg.ui || {});
        break;
      case "theme": {
        const st = document.getElementById("dash-tokens");
        if (st && typeof msg.css === "string") st.textContent = msg.css;
        if (msg.theme) document.documentElement.setAttribute("data-theme", msg.theme);
        schedule();
        break;
      }
      case "highlight":
        hot = msg.target ? Object.assign({ scroll: true }, msg.target) : null;
        applyHot();
        break;
      case "flash":
        flash(msg.keys || []);
        break;
      case "result": {
        const p = pending.get(msg.requestId);
        if (!p) break;
        pending.delete(msg.requestId);
        if (msg.ok) p.resolve(msg.value);
        else p.reject(new Error(msg.message || "That wasn’t saved."));
        break;
      }
      case "snapshot": {
        try {
          const snap = await snapshot();
          send("snapshotResult", Object.assign({ requestId: msg.requestId }, snap));
        } catch (err) {
          send("snapshotResult", { requestId: msg.requestId, error: String(err && err.message) });
        }
        break;
      }
      case "editCollect":
        send("editResult", { requestId: msg.requestId, edits: collectEdits() });
        break;
    }
  });

  function setUi(ui) {
    if ("marksOn" in ui) {
      state.marksOn = !!ui.marksOn;
      document.documentElement.classList.toggle("dash-marks-on", state.marksOn);
      if (!state.marksOn) for (const s of root.querySelectorAll(".dash-mark-selected")) s.classList.remove("dash-mark-selected");
    }
    if ("editing" in ui) {
      if (ui.editing && !state.editing && state.started) startEditing();
      else if (!ui.editing && state.editing) stopEditing(!!ui.revert);
    }
    if (ui.theme) document.documentElement.setAttribute("data-theme", ui.theme);
  }

  send("ready", {});
})();

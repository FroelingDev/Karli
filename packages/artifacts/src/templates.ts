import type { Artifact, ArtifactCategory, ArtifactKind } from "@karli/protocol";
import {
  buildDesignSystemTemplate,
  buildDesignTemplate,
  buildVideoEditingTemplate,
  buildWhiteboardTemplate,
} from "./templates-media.js";

export interface ArtifactTemplateDefinition {
  category: ArtifactCategory;
  label: string;
  tagline: string;
  defaultTitle: string;
  defaultThreadTitle: string;
  defaultLayout: "full" | "split";
  kind: ArtifactKind;
  accent: string;
  gradient: string;
  promptPlaceholder: string;
  defaultPrompt: string;
  /** Whether to show in the primary "Make something new" template strip */
  showInStrip?: boolean;
}

export const ARTIFACT_TEMPLATE_CATALOG: ArtifactTemplateDefinition[] = [
  {
    category: "docs",
    label: "Docs",
    tagline: "Distraction-free collaborative docs, specs & checklists",
    defaultTitle: "Untitled",
    defaultThreadTitle: "Untitled document",
    defaultLayout: "full",
    kind: "html",
    accent: "#2563eb",
    gradient: "linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)",
    promptPlaceholder: "e.g. Q1 launch brief with goals, milestones & owners",
    defaultPrompt:
      "Create a clean, interactive collaborative document artifact (category: docs) with editable sections and checklists synced via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "slides",
    label: "Slides",
    tagline: "Decks to edit together, present and share",
    defaultTitle: "Untitled deck",
    defaultThreadTitle: "Untitled presentation",
    defaultLayout: "full",
    kind: "html",
    accent: "#c25e1e",
    gradient: "linear-gradient(135deg, #c25e1e 0%, #9a3412 100%)",
    promptPlaceholder: "e.g. 6-slide investor & launch deck with key metrics",
    defaultPrompt:
      "Create an interactive presentation slide deck artifact (category: slides) with slide navigation, editable slides, and speaker notes synced via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "sheets",
    label: "Sheets",
    tagline: "Full spreadsheet grid with formulas, CSV import & formatting",
    defaultTitle: "Untitled",
    defaultThreadTitle: "Untitled spreadsheet",
    defaultLayout: "full",
    kind: "html",
    accent: "#15803d",
    gradient: "linear-gradient(135deg, #15803d 0%, #166534 100%)",
    promptPlaceholder: "e.g. Q1 budget tracker with =SUM formulas & department totals",
    defaultPrompt:
      "Create an interactive collaborative spreadsheet artifact (category: sheets) with live formulas and CSV export synced via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "design",
    label: "Design",
    tagline: "Artboard canvas, prototypes & reusable design systems",
    defaultTitle: "Untitled",
    defaultThreadTitle: "Untitled design",
    defaultLayout: "split",
    kind: "html",
    accent: "#7c3aed",
    gradient: "linear-gradient(135deg, #7c3aed 0%, #5b21b6 100%)",
    promptPlaceholder: "e.g. Describe an idea and turn it into an interactive design",
    defaultPrompt:
      "Create an interactive UI design prototype artifact (category: design) with artboards and properties synced via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "data",
    label: "Data",
    tagline: "Dashboards, visual analysis, scrollytellers & visual shorts",
    defaultTitle: "Data",
    defaultThreadTitle: "Untitled dashboard",
    defaultLayout: "split",
    kind: "html",
    accent: "#b91c1c",
    gradient: "linear-gradient(135deg, #b91c1c 0%, #7f1d1d 100%)",
    promptPlaceholder: "e.g. Weekly SaaS ARR dashboard, funnel analysis or scrollyteller",
    defaultPrompt:
      "Create an interactive data analytics artifact (category: data) with KPI cards, charts, and editable rows synced via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "whiteboard",
    label: "Whiteboard",
    tagline: "Multiplayer grid board with stickies, draw, shapes & timer",
    defaultTitle: "Whiteboard",
    defaultThreadTitle: "Untitled whiteboard",
    defaultLayout: "full",
    kind: "html",
    accent: "#be185d",
    gradient: "linear-gradient(135deg, #be185d 0%, #831843 100%)",
    promptPlaceholder: "e.g. Sprint planning board with sticky notes & sections",
    defaultPrompt:
      "Create an interactive collaborative whiteboard artifact (category: whiteboard) with stickies, freehand drawing, sections, and shapes synced via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "video-editing",
    label: "Video Editing",
    tagline: "Interactive motion scenes, timeline & playback controls",
    defaultTitle: "Untitled",
    defaultThreadTitle: "Untitled video",
    defaultLayout: "split",
    kind: "html",
    accent: "#0d9488",
    gradient: "linear-gradient(135deg, #0d9488 0%, #115e59 100%)",
    promptPlaceholder: "e.g. A 20-second launch clip for LinkedIn",
    defaultPrompt:
      "Create an interactive video editing & motion scenes artifact (category: video-editing) with playable animated scenes and timeline synced via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "app",
    label: "App",
    tagline: "Interactive mini web apps & custom team tools",
    defaultTitle: "Untitled app",
    defaultThreadTitle: "Untitled app",
    defaultLayout: "split",
    kind: "html",
    accent: "#0f766e",
    gradient: "linear-gradient(135deg, #0f766e 0%, #134e4a 100%)",
    promptPlaceholder: "e.g. Interactive sprint tracker, calculator, or team poll app",
    defaultPrompt:
      "Create an interactive mini web app artifact (category: app) with persistent collaborative state via window.karliArtifact.setState",
    showInStrip: true,
  },
  {
    category: "design-system",
    label: "Design System",
    tagline: "Reusable brand palette, typography & component tokens",
    defaultTitle: "Design System",
    defaultThreadTitle: "Design System",
    defaultLayout: "split",
    kind: "html",
    accent: "#6d28d9",
    gradient: "linear-gradient(135deg, #6d28d9 0%, #4c1d95 100%)",
    promptPlaceholder: "e.g. Minimal obsidian & emerald SaaS design system",
    defaultPrompt:
      "Create a reusable design system artifact (category: design-system) with color tokens, typography scale, border radii, and live specimens",
    showInStrip: false,
  },
];

export const PRIMARY_TEMPLATE_STRIP = ARTIFACT_TEMPLATE_CATALOG.filter(
  (item) => item.showInStrip !== false,
);

export function getArtifactTemplateDefinition(
  category: ArtifactCategory,
): ArtifactTemplateDefinition {
  return (
    ARTIFACT_TEMPLATE_CATALOG.find((t) => t.category === category) ??
    ARTIFACT_TEMPLATE_CATALOG[0]!
  );
}

/**
 * Infers an ArtifactCategory for older artifacts that don't have an explicit category yet.
 */
export function inferArtifactCategory(
  artifact: Pick<Artifact, "category" | "kind" | "title" | "sourceCode">,
): ArtifactCategory {
  if (artifact.category) return artifact.category;
  const hay = `${artifact.title} ${artifact.sourceCode.slice(0, 400)}`.toLowerCase();
  if (/\b(design system|tokens|specimen)\b/.test(hay)) {
    return "design-system";
  }
  if (/\b(video editing|motion|storyboard|playhead|scene inspector|launch clip)\b/.test(hay)) {
    return "video-editing";
  }
  if (artifact.kind === "markdown" || /\b(doc|brief|spec|memo|proposal|runbook|notes)\b/.test(hay)) {
    return "docs";
  }
  if (/\b(slide|deck|presentation|pitch|keynote)\b/.test(hay)) {
    return "slides";
  }
  if (/\b(sheet|spreadsheet|budget|forecast|invoice|ledger)\b/.test(hay)) {
    return "sheets";
  }
  if (artifact.kind === "svg" || /\b(design|prototype|wireframe|artboard|mockup)\b/.test(hay)) {
    return "design";
  }
  if (/\b(data|analytics|metric|chart|dashboard|kpi|funnel|scrollyteller)\b/.test(hay)) {
    return "data";
  }
  if (artifact.kind === "mermaid" || /\b(whiteboard|sticky|brainstorm|kanban|board|canvas|planner)\b/.test(hay)) {
    return "whiteboard";
  }
  return "app";
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildDocsTemplate(title: string): string {
  const safeInitial = title === "Untitled" ? "" : escapeHtmlAttr(title);
  return `
<div class="cdoc-root">
  <div class="cdoc-top-left">
    <button id="cdoc-tabs-toggle" type="button" class="cdoc-pill-btn" title="Document tabs">≡</button>
  </div>
  <div class="cdoc-top-right">
    <select id="cdoc-mode" class="cdoc-pill-select" aria-label="Document mode">
      <option value="editing">✎ Editing</option>
      <option value="suggesting">💬 Suggesting</option>
      <option value="viewing">👁 Viewing</option>
    </select>
    <select id="cdoc-zoom" class="cdoc-pill-select" aria-label="Zoom">
      <option value="0.9">90%</option>
      <option value="1" selected>100%</option>
      <option value="1.15">115%</option>
    </select>
  </div>

  <aside id="cdoc-drawer" class="cdoc-drawer" hidden>
    <div class="cdoc-drawer-head">
      <strong>Document Tabs</strong>
      <button id="cdoc-add-tab" type="button" class="cdoc-sm-btn">+ Tab</button>
    </div>
    <div id="cdoc-tab-list" class="cdoc-tab-list"></div>
    <button id="cdoc-export-md" type="button" class="cdoc-sm-btn" style="margin-top:auto;">Export Markdown</button>
  </aside>

  <main class="cdoc-scroll">
    <article id="cdoc-page" class="cdoc-page">
      <input id="cdoc-title" class="cdoc-title" value="${safeInitial}" placeholder="Title" aria-label="Document title" />
      <div id="cdoc-blocks" class="cdoc-blocks"></div>
      <textarea id="cdoc-body" class="cdoc-body" rows="12" placeholder="Start typing"></textarea>
    </article>
  </main>

  <div class="cdoc-dock" role="toolbar" aria-label="Insert tools">
    <button id="ins-font" type="button" class="cdoc-tool" title="Toggle serif / sans font">Tт</button>
    <button id="ins-table" type="button" class="cdoc-tool" title="Insert table">⊞</button>
    <button id="ins-media" type="button" class="cdoc-tool" title="Insert image or video callout">🖼</button>
    <button id="ins-check" type="button" class="cdoc-tool" title="Insert checklist item">☑</button>
    <button id="ins-dropdown" type="button" class="cdoc-tool" title="Insert status dropdown">▾</button>
    <button id="ins-more" type="button" class="cdoc-tool" title="Insert divider">···</button>
    <span class="cdoc-sep"></span>
    <button id="ins-comment" type="button" class="cdoc-tool" title="Comment">💬</button>
    <button id="cdoc-ask-karli" type="button" class="cdoc-ask-btn">✦ Ask Karli</button>
  </div>
</div>

<style>
  body { padding: 0; overflow: hidden; background: var(--bg); }
  .cdoc-root { position: relative; display: flex; width: 100vw; height: 100vh; }
  .cdoc-top-left { position: fixed; top: 14px; left: 16px; z-index: 40; }
  .cdoc-top-right { position: fixed; top: 14px; right: 16px; z-index: 40; display: flex; gap: 6px; }
  .cdoc-pill-btn, .cdoc-pill-select { height: 30px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  .cdoc-drawer { width: 224px; border-right: 1px solid var(--border); background: var(--surface); padding: 54px 12px 16px; display: flex; flex-direction: column; gap: 10px; z-index: 30; }
  .cdoc-drawer[hidden] { display: none; }
  .cdoc-drawer-head { display: flex; align-items: center; justify-content: space-between; font-size: 12.5px; }
  .cdoc-tab-list { display: flex; flex-direction: column; gap: 4px; }
  .cdoc-tab-btn { border: 1px solid transparent; background: transparent; color: var(--muted); text-align: left; padding: 7px 9px; border-radius: 8px; font: inherit; font-size: 13px; cursor: pointer; }
  .cdoc-tab-btn[data-active="true"] { background: var(--subtle); border-color: var(--border); color: var(--text); font-weight: 600; }
  .cdoc-sm-btn { padding: 5px 9px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 11.5px; cursor: pointer; }
  .cdoc-scroll { flex: 1; overflow-y: auto; padding: 64px 36px 110px; }
  .cdoc-page { max-width: 680px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; transform-origin: top center; }
  .cdoc-page[data-serif="true"] { font-family: Georgia, "New York", serif; }
  .cdoc-title { border: none; background: transparent; color: var(--text); font-family: Georgia, "New York", serif; font-size: 36px; font-weight: 500; letter-spacing: -0.02em; outline: none; width: 100%; }
  .cdoc-title::placeholder { color: var(--muted); opacity: 0.55; }
  .cdoc-body { border: none; background: transparent; color: var(--text); font: inherit; font-size: 15.5px; line-height: 1.72; resize: none; outline: none; width: 100%; min-height: 300px; }
  .cdoc-body::placeholder { color: var(--muted); opacity: 0.55; }
  .cdoc-blocks { display: flex; flex-direction: column; gap: 10px; }
  .cdoc-check-row { display: flex; align-items: center; gap: 9px; font-size: 14.5px; }
  .cdoc-check-row input[type="text"] { flex: 1; border: none; background: transparent; color: var(--text); font: inherit; outline: none; }
  .cdoc-mini-table { width: 100%; border-collapse: collapse; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; font-size: 13px; }
  .cdoc-mini-table td { border: 1px solid var(--border); padding: 7px 9px; }
  .cdoc-mini-table input { width: 100%; border: none; background: transparent; color: var(--text); font: inherit; outline: none; }
  .cdoc-chip-row { display: inline-flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface); width: fit-content; font-size: 13px; }
  .cdoc-chip-row select { border: none; background: transparent; color: #18b89b; font: inherit; font-weight: 600; outline: none; }
  .cdoc-dock { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); z-index: 50; display: flex; align-items: center; gap: 3px; padding: 5px 7px; border-radius: 13px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 10px 30px rgba(0,0,0,0.28); }
  .cdoc-tool { width: 32px; height: 32px; border-radius: 8px; border: none; background: transparent; color: var(--muted); font: inherit; font-size: 13.5px; cursor: pointer; }
  .cdoc-tool:hover { background: var(--subtle); color: var(--text); }
  .cdoc-sep { width: 1px; height: 18px; background: var(--border); margin: 0 3px; }
  .cdoc-ask-btn { height: 32px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .cdoc-ask-btn:hover { background: #0e9f84; color: #fff; border-color: #0e9f84; }
</style>

<script>
(function () {
  function getDocState() {
    var st = window.karliArtifact.getState();
    var tabs = Array.isArray(st.tabs) && st.tabs.length
      ? st.tabs
      : [{ id: "tab1", name: "Tab 1", title: ${JSON.stringify(title === "Untitled" ? "" : title)}, body: "", blocks: [] }];
    var activeTabId = st.activeTabId && tabs.some(function (t) { return t.id === st.activeTabId; })
      ? st.activeTabId
      : tabs[0].id;
    return {
      tabs: tabs,
      activeTabId: activeTabId,
      mode: st.mode || "editing",
      zoom: typeof st.zoom === "number" ? st.zoom : 1,
      serif: Boolean(st.serif)
    };
  }

  function save(patch) {
    var cur = getDocState();
    window.karliArtifact.setState(Object.assign({}, cur, patch));
  }

  function patchActiveTab(fn) {
    var st = getDocState();
    var nextTabs = st.tabs.map(function (t) {
      if (t.id !== st.activeTabId) return t;
      return fn(Object.assign({}, t, { blocks: (t.blocks || []).slice() }));
    });
    save({ tabs: nextTabs });
  }

  function render() {
    var st = getDocState();
    var tab = st.tabs.find(function (t) { return t.id === st.activeTabId; }) || st.tabs[0];
    var readOnly = st.mode === "viewing";

    var page = document.getElementById("cdoc-page");
    page.setAttribute("data-serif", st.serif ? "true" : "false");
    page.style.transform = "scale(" + st.zoom + ")";
    document.getElementById("cdoc-mode").value = st.mode;
    document.getElementById("cdoc-zoom").value = String(st.zoom);

    var titleEl = document.getElementById("cdoc-title");
    var bodyEl = document.getElementById("cdoc-body");
    titleEl.readOnly = readOnly;
    bodyEl.readOnly = readOnly;
    if (document.activeElement !== titleEl) titleEl.value = tab.title || "";
    if (document.activeElement !== bodyEl) bodyEl.value = tab.body || "";

    var tabList = document.getElementById("cdoc-tab-list");
    tabList.innerHTML = "";
    st.tabs.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cdoc-tab-btn";
      b.setAttribute("data-active", t.id === tab.id ? "true" : "false");
      b.textContent = t.title || t.name;
      b.addEventListener("click", function () { save({ activeTabId: t.id }); render(); });
      tabList.appendChild(b);
    });

    var blocksWrap = document.getElementById("cdoc-blocks");
    blocksWrap.innerHTML = "";
    (tab.blocks || []).forEach(function (blk) {
      if (blk.type === "check") {
        var row = document.createElement("div");
        row.className = "cdoc-check-row";
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!blk.done;
        cb.addEventListener("change", function () {
          patchActiveTab(function (t) {
            t.blocks = t.blocks.map(function (b) { return b.id === blk.id ? Object.assign({}, b, { done: cb.checked }) : b; });
            return t;
          });
          render();
        });
        var txt = document.createElement("input");
        txt.type = "text";
        txt.value = blk.text || "";
        txt.placeholder = "Checklist item…";
        txt.addEventListener("change", function () {
          patchActiveTab(function (t) {
            t.blocks = t.blocks.map(function (b) { return b.id === blk.id ? Object.assign({}, b, { text: txt.value }) : b; });
            return t;
          });
        });
        row.appendChild(cb);
        row.appendChild(txt);
        blocksWrap.appendChild(row);
      } else if (blk.type === "dropdown") {
        var chip = document.createElement("div");
        chip.className = "cdoc-chip-row";
        chip.innerHTML = '<span>Status:</span><select><option value="Not started">Not started</option><option value="In progress">In progress</option><option value="Ready for review">Ready for review</option><option value="Approved">Approved</option></select>';
        var sel = chip.querySelector("select");
        sel.value = blk.value || "In progress";
        sel.addEventListener("change", function () {
          patchActiveTab(function (t) {
            t.blocks = t.blocks.map(function (b) { return b.id === blk.id ? Object.assign({}, b, { value: sel.value }) : b; });
            return t;
          });
        });
        blocksWrap.appendChild(chip);
      } else if (blk.type === "table") {
        var tbl = document.createElement("table");
        tbl.className = "cdoc-mini-table";
        (blk.rows || [["Column 1", "Column 2", "Owner"], ["Item A", "Details", "Team"]]).forEach(function (r, ri) {
          var tr = document.createElement("tr");
          r.forEach(function (val, ci) {
            var td = document.createElement("td");
            var inp = document.createElement("input");
            inp.value = val;
            inp.addEventListener("change", function () {
              patchActiveTab(function (t) {
                t.blocks = t.blocks.map(function (b) {
                  if (b.id !== blk.id) return b;
                  var nr = b.rows.map(function (rowArr) { return rowArr.slice(); });
                  nr[ri][ci] = inp.value;
                  return Object.assign({}, b, { rows: nr });
                });
                return t;
              });
            });
            td.appendChild(inp);
            tr.appendChild(td);
          });
          tbl.appendChild(tr);
        });
        blocksWrap.appendChild(tbl);
      }
    });
  }

  document.getElementById("cdoc-title").addEventListener("input", function (e) {
    patchActiveTab(function (t) { t.title = e.target.value; return t; });
  });
  document.getElementById("cdoc-body").addEventListener("input", function (e) {
    patchActiveTab(function (t) { t.body = e.target.value; return t; });
  });
  document.getElementById("cdoc-tabs-toggle").addEventListener("click", function () {
    var d = document.getElementById("cdoc-drawer");
    d.hidden = !d.hidden;
  });
  document.getElementById("cdoc-add-tab").addEventListener("click", function () {
    var st = getDocState();
    var id = "tab" + Date.now();
    save({
      tabs: st.tabs.concat([{ id: id, name: "Tab " + (st.tabs.length + 1), title: "", body: "", blocks: [] }]),
      activeTabId: id
    });
    render();
  });
  document.getElementById("cdoc-mode").addEventListener("change", function (e) { save({ mode: e.target.value }); render(); });
  document.getElementById("cdoc-zoom").addEventListener("change", function (e) { save({ zoom: Number(e.target.value) }); render(); });
  document.getElementById("ins-font").addEventListener("click", function () { save({ serif: !getDocState().serif }); render(); });
  document.getElementById("ins-check").addEventListener("click", function () {
    patchActiveTab(function (t) { t.blocks.push({ id: "b" + Date.now(), type: "check", text: "", done: false }); return t; });
    render();
  });
  document.getElementById("ins-table").addEventListener("click", function () {
    patchActiveTab(function (t) {
      t.blocks.push({ id: "b" + Date.now(), type: "table", rows: [["Topic", "Owner", "Status"], ["Milestone 1", "You", "In progress"]] });
      return t;
    });
    render();
  });
  document.getElementById("ins-dropdown").addEventListener("click", function () {
    patchActiveTab(function (t) { t.blocks.push({ id: "b" + Date.now(), type: "dropdown", value: "In progress" }); return t; });
    render();
  });
  document.getElementById("ins-media").addEventListener("click", function () {
    patchActiveTab(function (t) { t.body = (t.body ? t.body + "\\n\\n" : "") + "[Media embed placeholder — describe an image or diagram for Karli]"; return t; });
    render();
  });
  document.getElementById("ins-more").addEventListener("click", function () {
    patchActiveTab(function (t) { t.body = (t.body ? t.body + "\\n\\n---\\n\\n" : "---\\n"); return t; });
    render();
  });
  document.getElementById("cdoc-export-md").addEventListener("click", function () {
    var st = getDocState();
    var tab = st.tabs.find(function (t) { return t.id === st.activeTabId; }) || st.tabs[0];
    var md = "# " + (tab.title || "Untitled") + "\\n\\n" + (tab.body || "");
    var blob = new Blob([md], { type: "text/markdown" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = (tab.title || "document").toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".md";
    a.click();
    URL.revokeObjectURL(url);
  });
  document.getElementById("cdoc-ask-karli").addEventListener("click", function () {
    var st = getDocState();
    var tab = st.tabs.find(function (t) { return t.id === st.activeTabId; }) || st.tabs[0];
    window.karliArtifact.sendToKarli("Help me draft and refine this document '" + (tab.title || "Untitled") + "'. Current text: " + (tab.body || "(blank)"));
  });

  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

function buildSheetsTemplate(_title: string): string {
  return `
<div class="csheet-root">
  <header class="csheet-fbar">
    <div id="cs-ref" class="cs-ref">A1</div>
    <span class="cs-fx">fx</span>
    <input id="cs-formula" class="cs-formula" placeholder="Type a value, = for a formula, or @ to insert a person, date, or dropdown" aria-label="Formula bar" />
    <select id="cs-zoom" class="cs-pill-select" aria-label="Zoom">
      <option value="0.85">85%</option>
      <option value="1" selected>100%</option>
      <option value="1.15">115%</option>
    </select>
  </header>

  <div class="csheet-grid-wrap">
    <table id="cs-table" class="cs-table"></table>
  </div>

  <input id="cs-file-input" type="file" accept=".csv,.tsv,.txt" hidden />

  <div id="cs-quick-pill" class="cs-quick-pill">
    <button id="cs-quick-ask" type="button" class="cs-q-btn">✦ Ask Karli</button>
    <button id="cs-import-csv" type="button" class="cs-q-btn">📄 Import CSV</button>
    <button id="cs-import-xlsx" type="button" class="cs-q-btn">📊 Import from Excel</button>
  </div>

  <div class="cs-format-dock" role="toolbar" aria-label="Formatting">
    <button type="button" class="cs-fmt-btn" data-fmt="bold" title="Bold"><strong>B</strong></button>
    <button type="button" class="cs-fmt-btn" data-fmt="italic" title="Italic"><em>I</em></button>
    <button type="button" class="cs-fmt-btn" data-fmt="underline" title="Underline"><u>U</u></button>
    <span class="cs-sep"></span>
    <button type="button" class="cs-fmt-btn" data-fmt="align" title="Cycle alignment">≡</button>
    <button type="button" class="cs-fmt-btn" data-fmt="color" title="Highlight text color">A</button>
    <button type="button" class="cs-fmt-btn" data-fmt="fill" title="Cell fill">▧</button>
    <button type="button" class="cs-fmt-btn" data-fmt="currency" title="Format as currency">123</button>
    <span class="cs-sep"></span>
    <button type="button" class="cs-fmt-btn" data-insert="dropdown" title="Insert dropdown status">▾</button>
    <button type="button" class="cs-fmt-btn" data-insert="person" title="Insert person">👤</button>
    <button type="button" class="cs-fmt-btn" data-insert="date" title="Insert today's date">📅</button>
    <button type="button" class="cs-fmt-btn" data-insert="check" title="Insert checkbox">☑</button>
    <span class="cs-sep"></span>
    <button id="cs-export-csv" type="button" class="cs-fmt-btn" title="Export CSV">↓</button>
    <button id="cs-ask-karli" type="button" class="cs-ask-btn">✦ Ask Karli</button>
  </div>

  <footer class="cs-sheet-tabs">
    <button id="cs-add-sheet" type="button" class="cs-tab-add" title="Add sheet">+</button>
    <div id="cs-tab-list" class="cs-tab-list"></div>
  </footer>
</div>

<style>
  body { padding: 0; overflow: hidden; background: var(--bg); }
  .csheet-root { display: flex; flex-direction: column; width: 100vw; height: 100vh; position: relative; }
  .csheet-fbar { height: 38px; padding: 0 10px; border-bottom: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  .cs-ref { min-width: 56px; font-family: ui-monospace, monospace; font-size: 12px; font-weight: 600; padding: 3px 8px; border-right: 1px solid var(--border); color: var(--text); }
  .cs-fx { font-family: Georgia, serif; font-style: italic; font-size: 13px; color: var(--muted); }
  .cs-formula { flex: 1; border: none; background: transparent; color: var(--text); font: inherit; font-size: 12.5px; outline: none; }
  .cs-pill-select { height: 26px; padding: 0 7px; border-radius: 7px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 11.5px; }
  .csheet-grid-wrap { flex: 1; overflow: auto; position: relative; }
  .cs-table { border-collapse: collapse; table-layout: fixed; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .cs-table th, .cs-table td { border: 1px solid var(--border); padding: 0; height: 26px; }
  .cs-table th { background: var(--surface); color: var(--muted); font-size: 11px; font-weight: 500; position: sticky; top: 0; z-index: 2; width: 96px; }
  .cs-row-h { width: 40px !important; text-align: center; background: var(--surface); color: var(--muted); font-size: 11px; position: sticky; left: 0; z-index: 1; }
  .cs-cell { width: 100%; height: 25px; border: none; background: transparent; color: var(--text); font: inherit; padding: 0 7px; outline: none; box-sizing: border-box; }
  .cs-cell:focus { box-shadow: inset 0 0 0 1.5px #3b82f6; background: rgba(59,130,246,0.08); }
  .cs-quick-pill { position: fixed; bottom: 68px; left: 50%; transform: translateX(-50%); z-index: 42; display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 8px 24px rgba(0,0,0,0.28); }
  .cs-q-btn { border: none; background: transparent; color: var(--text); padding: 5px 10px; border-radius: 8px; font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; }
  .cs-q-btn:hover { background: var(--subtle); }
  .cs-format-dock { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 45; display: flex; align-items: center; gap: 2px; padding: 4px 6px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 10px 28px rgba(0,0,0,0.3); max-width: 96vw; overflow-x: auto; }
  .cs-fmt-btn { min-width: 28px; height: 28px; padding: 0 6px; border-radius: 7px; border: none; background: transparent; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; }
  .cs-fmt-btn:hover { background: var(--subtle); color: var(--text); }
  .cs-sep { width: 1px; height: 16px; background: var(--border); margin: 0 3px; }
  .cs-ask-btn { height: 28px; padding: 0 11px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .cs-ask-btn:hover { background: #0e9f84; color: #fff; border-color: #0e9f84; }
  .cs-sheet-tabs { height: 32px; border-top: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; gap: 4px; padding: 0 8px; flex-shrink: 0; }
  .cs-tab-add { width: 24px; height: 24px; border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 15px; border-radius: 6px; }
  .cs-tab-add:hover { background: var(--subtle); color: var(--text); }
  .cs-tab-list { display: flex; align-items: center; gap: 4px; }
  .cs-tab-btn { height: 24px; padding: 0 10px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--muted); font: inherit; font-size: 11.5px; cursor: pointer; }
  .cs-tab-btn[data-active="true"] { background: var(--subtle); border-color: var(--border); color: var(--text); font-weight: 600; }
</style>

<script>
(function () {
  var COLS = ["A","B","C","D","E","F","G","H","I","J","K","L"];
  var NUM_ROWS = 32;
  var active = { r: 0, c: 0 };

  function keyOf(r, c) { return COLS[c] + (r + 1); }

  function getWorkbook() {
    var st = window.karliArtifact.getState();
    var sheets = Array.isArray(st.sheets) && st.sheets.length
      ? st.sheets
      : [{ id: "sh1", name: "Sheet1", cells: {}, styles: {} }];
    var activeId = st.activeSheetId && sheets.some(function (s) { return s.id === st.activeSheetId; })
      ? st.activeSheetId
      : sheets[0].id;
    return { sheets: sheets, activeSheetId: activeId, zoom: typeof st.zoom === "number" ? st.zoom : 1 };
  }

  function save(patch) {
    var wb = getWorkbook();
    window.karliArtifact.setState(Object.assign({}, wb, patch));
  }

  function patchSheet(fn) {
    var wb = getWorkbook();
    var next = wb.sheets.map(function (s) {
      if (s.id !== wb.activeSheetId) return s;
      return fn({ id: s.id, name: s.name, cells: Object.assign({}, s.cells || {}), styles: Object.assign({}, s.styles || {}) });
    });
    save({ sheets: next });
  }

  function parseRef(ref) {
    var m = /^([A-L])(\\d+)$/i.exec(ref.trim());
    if (!m) return null;
    return { c: COLS.indexOf(m[1].toUpperCase()), r: parseInt(m[2], 10) - 1 };
  }

  function evalCell(cells, ref, depth) {
    if (depth > 8) return "0";
    var raw = cells[ref] != null ? String(cells[ref]).trim() : "";
    if (!raw.startsWith("=")) return raw;
    var expr = raw.slice(1).trim();
    var fnMatch = /^(SUM|AVG|MIN|MAX)\\(([A-L]\\d+):([A-L]\\d+)\\)$/i.exec(expr);
    if (fnMatch) {
      var fn = fnMatch[1].toUpperCase();
      var s = parseRef(fnMatch[2]), e = parseRef(fnMatch[3]);
      if (!s || !e) return "#REF!";
      var vals = [];
      for (var rr = Math.min(s.r, e.r); rr <= Math.max(s.r, e.r); rr++) {
        for (var cc = Math.min(s.c, e.c); cc <= Math.max(s.c, e.c); cc++) {
          var v = parseFloat(evalCell(cells, keyOf(rr, cc), depth + 1));
          if (!isNaN(v)) vals.push(v);
        }
      }
      if (!vals.length) return "0";
      var res = fn === "SUM" ? vals.reduce(function(a,b){return a+b;},0)
        : fn === "AVG" ? vals.reduce(function(a,b){return a+b;},0)/vals.length
        : fn === "MIN" ? Math.min.apply(null, vals) : Math.max.apply(null, vals);
      return Number.isInteger(res) ? String(res) : res.toFixed(2);
    }
    var sub = expr.replace(/\\b([A-L]\\d+)\\b/gi, function (tok) {
      var v = parseFloat(evalCell(cells, tok.toUpperCase(), depth + 1));
      return isNaN(v) ? "0" : String(v);
    });
    if (/^[0-9.+\\-*/()\\s]+$/.test(sub)) {
      try {
        var val = Function('"use strict"; return (' + sub + ')')();
        if (typeof val === "number" && isFinite(val)) return Number.isInteger(val) ? String(val) : val.toFixed(2);
      } catch (e) {}
    }
    return "#ERR";
  }

  function render() {
    var wb = getWorkbook();
    var sh = wb.sheets.find(function (s) { return s.id === wb.activeSheetId; }) || wb.sheets[0];
    var cells = sh.cells || {};
    var styles = sh.styles || {};

    var hasData = Object.keys(cells).some(function (k) { return String(cells[k] || "").trim().length > 0; });
    document.getElementById("cs-quick-pill").style.display = hasData ? "none" : "flex";

    var table = document.getElementById("cs-table");
    table.style.zoom = String(wb.zoom);
    table.innerHTML = "";
    var thead = document.createElement("thead");
    var hr = document.createElement("tr");
    hr.innerHTML = '<th class="cs-row-h"></th>' + COLS.map(function (c) { return "<th>" + c + "</th>"; }).join("");
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    for (var r = 0; r < NUM_ROWS; r++) {
      var tr = document.createElement("tr");
      var rh = document.createElement("td");
      rh.className = "cs-row-h";
      rh.textContent = String(r + 1);
      tr.appendChild(rh);

      for (var c = 0; c < COLS.length; c++) {
        (function (rr, cc) {
          var ref = keyOf(rr, cc);
          var td = document.createElement("td");
          var inp = document.createElement("input");
          inp.className = "cs-cell";
          var raw = cells[ref] != null ? String(cells[ref]) : "";
          var val = evalCell(cells, ref, 0);
          var st = styles[ref] || {};
          if (st.currency && val && !isNaN(Number(val))) val = "$" + Number(val).toLocaleString();
          inp.value = val;
          if (st.bold) inp.style.fontWeight = "700";
          if (st.italic) inp.style.fontStyle = "italic";
          if (st.underline) inp.style.textDecoration = "underline";
          if (st.align) inp.style.textAlign = st.align;
          if (st.color) inp.style.color = st.color;
          if (st.fill) td.style.background = st.fill;
          inp.addEventListener("focus", function () {
            active = { r: rr, c: cc };
            inp.value = raw;
            document.getElementById("cs-ref").textContent = ref;
            document.getElementById("cs-formula").value = raw;
          });
          inp.addEventListener("change", function () {
            patchSheet(function (s) { s.cells[ref] = inp.value; return s; });
            render();
          });
          td.appendChild(inp);
          tr.appendChild(td);
        })(r, c);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    var tabs = document.getElementById("cs-tab-list");
    tabs.innerHTML = "";
    wb.sheets.forEach(function (s) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cs-tab-btn";
      b.setAttribute("data-active", s.id === sh.id ? "true" : "false");
      b.textContent = s.name;
      b.addEventListener("click", function () { save({ activeSheetId: s.id }); render(); });
      tabs.appendChild(b);
    });
  }

  document.getElementById("cs-formula").addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var ref = keyOf(active.r, active.c);
    patchSheet(function (s) { s.cells[ref] = e.target.value; return s; });
    render();
  });

  document.querySelectorAll("[data-fmt]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var fmt = btn.getAttribute("data-fmt");
      var ref = keyOf(active.r, active.c);
      patchSheet(function (s) {
        var cur = Object.assign({}, s.styles[ref] || {});
        if (fmt === "bold" || fmt === "italic" || fmt === "underline" || fmt === "currency") cur[fmt] = !cur[fmt];
        if (fmt === "align") cur.align = cur.align === "center" ? "right" : cur.align === "right" ? "left" : "center";
        if (fmt === "color") cur.color = cur.color ? "" : "#18b89b";
        if (fmt === "fill") cur.fill = cur.fill ? "" : "rgba(14,159,132,0.14)";
        s.styles[ref] = cur;
        return s;
      });
      render();
    });
  });

  document.querySelectorAll("[data-insert]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var kind = btn.getAttribute("data-insert");
      var ref = keyOf(active.r, active.c);
      var val = kind === "date" ? new Date().toISOString().slice(0, 10)
        : kind === "person" ? "@Nicolas"
        : kind === "dropdown" ? "In Progress"
        : "☑ Done";
      patchSheet(function (s) { s.cells[ref] = val; return s; });
      render();
    });
  });

  function triggerImport() { document.getElementById("cs-file-input").click(); }
  document.getElementById("cs-import-csv").addEventListener("click", triggerImport);
  document.getElementById("cs-import-xlsx").addEventListener("click", triggerImport);
  document.getElementById("cs-file-input").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var lines = String(reader.result || "").split(/\\r?\\n/).filter(Boolean);
      patchSheet(function (s) {
        lines.slice(0, NUM_ROWS).forEach(function (line, r) {
          var cols = line.split(/[\\t,]/);
          cols.slice(0, COLS.length).forEach(function (val, c) {
            s.cells[keyOf(r, c)] = val.replace(/^"|"$/g, "").trim();
          });
        });
        return s;
      });
      render();
    };
    reader.readAsText(file);
  });

  document.getElementById("cs-add-sheet").addEventListener("click", function () {
    var wb = getWorkbook();
    var id = "sh" + Date.now();
    save({ sheets: wb.sheets.concat([{ id: id, name: "Sheet" + (wb.sheets.length + 1), cells: {}, styles: {} }]), activeSheetId: id });
    render();
  });
  document.getElementById("cs-zoom").addEventListener("change", function (e) { save({ zoom: Number(e.target.value) }); render(); });
  document.getElementById("cs-export-csv").addEventListener("click", function () {
    var wb = getWorkbook();
    var sh = wb.sheets.find(function (s) { return s.id === wb.activeSheetId; }) || wb.sheets[0];
    var rows = [];
    for (var r = 0; r < NUM_ROWS; r++) {
      var line = COLS.map(function (_c, c) { return '"' + String(evalCell(sh.cells || {}, keyOf(r, c), 0)).replace(/"/g, '""') + '"'; });
      if (line.some(function (x) { return x !== '""'; })) rows.push(line.join(","));
    }
    var blob = new Blob([rows.join("\\n")], { type: "text/csv" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = sh.name + ".csv";
    a.click();
    URL.revokeObjectURL(url);
  });

  function askKarli() {
    window.karliArtifact.sendToKarli("Fill and structure this spreadsheet with formulas, totals, and clean formatting.");
  }
  document.getElementById("cs-quick-ask").addEventListener("click", askKarli);
  document.getElementById("cs-ask-karli").addEventListener("click", askKarli);

  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

function buildDataTemplate(title: string): string {
  const safeTitle = escapeHtmlAttr(title);
  return `
<div class="cdata-root">
  <div id="cdata-picker" class="cdata-picker">
    <h3>Nothing here yet</h3>
    <p>Choose a format.</p>
    <div class="cdata-format-grid">
      <button type="button" class="cdata-fmt-card" data-format="dashboard">
        <div class="cdata-fmt-art" style="border-color:rgba(185,28,28,0.55);background:rgba(185,28,28,0.14);">▦</div>
        <span>Dashboard</span>
      </button>
      <button type="button" class="cdata-fmt-card" data-format="analysis">
        <div class="cdata-fmt-art">📈</div>
        <span>Visual analysis</span>
      </button>
      <button type="button" class="cdata-fmt-card" data-format="scrollyteller">
        <div class="cdata-fmt-art">📖</div>
        <span>Scrollyteller</span>
      </button>
      <button type="button" class="cdata-fmt-card" data-format="short">
        <div class="cdata-fmt-art">▶</div>
        <span>Visual short</span>
      </button>
    </div>
  </div>

  <div id="cdata-studio" class="cdata-studio" hidden>
    <header class="cdata-head">
      <div>
        <h2 class="cdata-title">${safeTitle}</h2>
        <span id="cdata-fmt-label" class="cdata-fmt-badge">Dashboard</span>
      </div>
      <div class="cdata-head-actions">
        <select id="cdata-fmt-switch" class="cdata-select" aria-label="Format">
          <option value="dashboard">Dashboard</option>
          <option value="analysis">Visual analysis</option>
          <option value="scrollyteller">Scrollyteller</option>
          <option value="short">Visual short</option>
        </select>
        <button id="cdata-add-row" type="button" class="cdata-btn">+ Row</button>
      </div>
    </header>

    <div id="cdata-kpis" class="cdata-kpis"></div>
    <div id="cdata-viz" class="cdata-viz-card"></div>
    <div class="cdata-table-card">
      <table class="cdata-table">
        <thead><tr><th>Label</th><th>Actual</th><th>Target</th></tr></thead>
        <tbody id="cdata-tbody"></tbody>
      </table>
    </div>
  </div>

  <div class="cdata-dock">
    <button type="button" class="cdata-dock-btn" title="Comments">💬</button>
    <button id="cdata-ask-karli" type="button" class="cdata-ask-btn">✦ Ask Karli</button>
  </div>
</div>

<style>
  body { padding: 0; background: var(--bg); }
  .cdata-root { min-height: 100vh; padding: 24px 28px 90px; display: flex; flex-direction: column; }
  .cdata-picker { margin: auto; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; max-width: 640px; }
  .cdata-picker h3 { margin: 0; font-size: 16px; font-weight: 600; }
  .cdata-picker p { margin: 0 0 12px; font-size: 13px; color: var(--muted); }
  .cdata-format-grid { display: grid; grid-template-columns: repeat(4, minmax(112px, 1fr)); gap: 14px; }
  .cdata-fmt-card { border: none; background: transparent; color: var(--text); font: inherit; font-size: 12.5px; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .cdata-fmt-art { width: 100%; aspect-ratio: 1.35 / 1; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); display: grid; place-items: center; font-size: 24px; transition: border-color 140ms ease, transform 140ms ease; }
  .cdata-fmt-card:hover .cdata-fmt-art { border-color: #0e9f84; transform: translateY(-2px); }
  .cdata-studio { max-width: 880px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
  .cdata-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .cdata-title { margin: 0; font-size: 20px; letter-spacing: -0.02em; display: inline; margin-right: 10px; }
  .cdata-fmt-badge { font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: rgba(185,28,28,0.16); color: #f87171; }
  .cdata-head-actions { display: flex; gap: 8px; }
  .cdata-select, .cdata-btn { padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  .cdata-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .cdata-kpi { border: 1px solid var(--border); background: var(--surface); border-radius: 12px; padding: 14px; }
  .cdata-kpi-l { font-size: 11.5px; color: var(--muted); }
  .cdata-kpi-v { font-size: 22px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .cdata-viz-card, .cdata-table-card { border: 1px solid var(--border); background: var(--surface); border-radius: 14px; padding: 16px; }
  .cdata-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .cdata-table th, .cdata-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
  .cdata-table input { width: 100%; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font: inherit; }
  .cdata-dock { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 10px 28px rgba(0,0,0,0.28); }
  .cdata-dock-btn { width: 30px; height: 30px; border: none; background: transparent; color: var(--muted); cursor: pointer; }
  .cdata-ask-btn { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
  .cdata-ask-btn:hover { background: #0e9f84; color: #fff; border-color: #0e9f84; }
</style>

<script>
(function () {
  var defaultPoints = [
    { label: "Jan", actual: 42, target: 40 },
    { label: "Feb", actual: 58, target: 50 },
    { label: "Mar", actual: 71, target: 62 },
    { label: "Apr", actual: 89, target: 76 }
  ];

  function getDataState() {
    var st = window.karliArtifact.getState();
    return {
      format: st.format || null,
      points: Array.isArray(st.points) && st.points.length ? st.points : defaultPoints,
      accent: (st.designSystemTokens && st.designSystemTokens.accent) || "#18b89b"
    };
  }

  function save(patch) {
    var cur = window.karliArtifact.getState();
    window.karliArtifact.setState(Object.assign({}, cur, patch));
  }

  function render() {
    var d = getDataState();
    var picker = document.getElementById("cdata-picker");
    var studio = document.getElementById("cdata-studio");
    if (!d.format) {
      picker.style.display = "flex";
      studio.hidden = true;
      return;
    }
    picker.style.display = "none";
    studio.hidden = false;

    var labels = { dashboard: "Dashboard", analysis: "Visual analysis", scrollyteller: "Scrollyteller", short: "Visual short" };
    document.getElementById("cdata-fmt-label").textContent = labels[d.format] || "Dashboard";
    document.getElementById("cdata-fmt-switch").value = d.format;

    var total = d.points.reduce(function (a, p) { return a + Number(p.actual || 0); }, 0);
    var target = d.points.reduce(function (a, p) { return a + Number(p.target || 0); }, 0);
    var pct = target ? Math.round((total / target) * 100) : 100;
    document.getElementById("cdata-kpis").innerHTML =
      '<div class="cdata-kpi"><div class="cdata-kpi-l">Total Actual</div><div class="cdata-kpi-v">' + total.toLocaleString() + '</div></div>' +
      '<div class="cdata-kpi"><div class="cdata-kpi-l">Plan Target</div><div class="cdata-kpi-v">' + target.toLocaleString() + '</div></div>' +
      '<div class="cdata-kpi"><div class="cdata-kpi-l">Attainment</div><div class="cdata-kpi-v" style="color:' + d.accent + '">' + pct + '%</div></div>';

    var maxV = Math.max(10, Math.max.apply(null, d.points.map(function (p) { return Math.max(Number(p.actual||0), Number(p.target||0)); })));
    var w = 760, h = 210, step = 680 / d.points.length;
    var bars = d.points.map(function (p, i) {
      var x = 40 + i * step + step * 0.16;
      var bw = Math.max(14, step * 0.3);
      var ah = (Number(p.actual||0) / maxV) * 165;
      var th = (Number(p.target||0) / maxV) * 165;
      return '<rect x="' + x + '" y="' + (182 - ah) + '" width="' + bw + '" height="' + ah + '" rx="5" fill="' + d.accent + '" />' +
        '<rect x="' + (x + bw + 4) + '" y="' + (182 - th) + '" width="' + bw + '" height="' + th + '" rx="5" fill="#64748b" opacity="0.5" />' +
        '<text x="' + (x + bw) + '" y="200" text-anchor="middle" fill="currentColor" opacity="0.65" font-size="11">' + p.label + '</text>';
    }).join("");
    document.getElementById("cdata-viz").innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;display:block;">' + bars + '</svg>';

    var tbody = document.getElementById("cdata-tbody");
    tbody.innerHTML = "";
    d.points.forEach(function (pt, idx) {
      var tr = document.createElement("tr");
      ["label", "actual", "target"].forEach(function (f) {
        var td = document.createElement("td");
        var inp = document.createElement("input");
        inp.type = f === "label" ? "text" : "number";
        inp.value = String(pt[f]);
        inp.addEventListener("change", function () {
          var next = getDataState().points.map(function (row, i) {
            return i === idx ? Object.assign({}, row, { [f]: f === "label" ? inp.value : Number(inp.value) }) : row;
          });
          save({ points: next });
          render();
        });
        td.appendChild(inp);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  document.querySelectorAll("[data-format]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      save({ format: btn.getAttribute("data-format"), points: getDataState().points });
      render();
    });
  });
  document.getElementById("cdata-fmt-switch").addEventListener("change", function (e) { save({ format: e.target.value }); render(); });
  document.getElementById("cdata-add-row").addEventListener("click", function () {
    var d = getDataState();
    save({ points: d.points.concat([{ label: "P" + (d.points.length + 1), actual: 95, target: 85 }]) });
    render();
  });
  document.getElementById("cdata-ask-karli").addEventListener("click", function () {
    var d = getDataState();
    window.karliArtifact.sendToKarli("Build a compelling " + (d.format || "dashboard") + " visualization and narrative insights from our numbers.");
  });

  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

function buildSlidesTemplate(title: string): string {
  return `
<div class="deck-shell">
  <aside class="deck-rail">
    <div class="deck-rail-head">
      <span>Slides</span>
      <button id="slide-add" type="button" class="btn-sm">+ Slide</button>
    </div>
    <div id="slide-thumbs" class="deck-thumbs"></div>
  </aside>
  <main class="deck-stage-wrap">
    <div class="deck-toolbar">
      <div class="deck-nav">
        <button id="slide-prev" type="button" class="btn-sm">← Prev</button>
        <span id="slide-counter" class="deck-counter">1 / 3</span>
        <button id="slide-next" type="button" class="btn-sm">Next →</button>
      </div>
      <div class="deck-nav">
        <select id="slide-theme" class="btn-sm" aria-label="Slide theme">
          <option value="obsidian">Obsidian</option>
          <option value="emerald">Emerald</option>
          <option value="editorial">Editorial</option>
        </select>
        <button id="slide-ask-karli" type="button" class="btn-brand">✦ Ask Karli</button>
      </div>
    </div>
    <div id="slide-canvas" class="slide-canvas" data-theme="obsidian">
      <input id="slide-kicker" class="slide-kicker" aria-label="Slide kicker" />
      <input id="slide-headline" class="slide-headline" aria-label="Slide headline" />
      <textarea id="slide-body" class="slide-body" rows="6" aria-label="Slide bullets"></textarea>
    </div>
    <div class="slide-notes-bar">
      <span class="slide-notes-label">Speaker Notes</span>
      <textarea id="slide-notes" class="slide-notes-input" rows="2" placeholder="Presenter notes…"></textarea>
    </div>
  </main>
</div>

<style>
  body { padding: 0; }
  .deck-shell { display: grid; grid-template-columns: 196px minmax(0, 1fr); min-height: 100vh; }
  .deck-rail { border-right: 1px solid var(--border); background: var(--subtle); padding: 14px 10px; display: flex; flex-direction: column; gap: 10px; }
  .deck-rail-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 600; color: var(--muted); }
  .deck-thumbs { display: flex; flex-direction: column; gap: 8px; }
  .deck-thumb { border: 1px solid var(--border); background: var(--surface); border-radius: 10px; padding: 9px; text-align: left; cursor: pointer; color: var(--text); font: inherit; display: flex; flex-direction: column; gap: 3px; }
  .deck-thumb[data-active="true"] { border-color: #0e9f84; }
  .deck-stage-wrap { padding: 20px 28px 80px; display: flex; flex-direction: column; gap: 14px; max-width: 880px; width: 100%; margin: 0 auto; }
  .deck-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .deck-nav { display: flex; align-items: center; gap: 8px; }
  .deck-counter { font-size: 12px; color: var(--muted); }
  .slide-canvas { aspect-ratio: 16 / 9; border-radius: 16px; padding: 38px 42px; display: flex; flex-direction: column; justify-content: center; gap: 12px; border: 1px solid var(--border); }
  .slide-canvas[data-theme="obsidian"] { background: #14161b; color: #f4f5f7; }
  .slide-canvas[data-theme="emerald"] { background: linear-gradient(135deg, #0d3b33 0%, #0a2420 100%); color: #f0fdf9; }
  .slide-canvas[data-theme="editorial"] { background: #ffffff; color: #14161a; }
  .slide-kicker { border: none; background: transparent; color: #18b89b; font: inherit; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; outline: none; }
  .slide-headline { border: none; background: transparent; color: inherit; font: inherit; font-size: 32px; font-weight: 700; letter-spacing: -0.03em; outline: none; }
  .slide-body { border: none; background: transparent; color: inherit; opacity: 0.88; font: inherit; font-size: 17px; line-height: 1.6; resize: none; outline: none; }
  .slide-notes-bar { border: 1px solid var(--border); background: var(--surface); border-radius: 12px; padding: 10px 14px; display: flex; flex-direction: column; gap: 5px; }
  .slide-notes-label { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; }
  .slide-notes-input { border: none; background: transparent; color: var(--text); font: inherit; font-size: 13px; resize: vertical; outline: none; }
  .btn-sm { padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  .btn-brand { padding: 7px 12px; border-radius: 8px; border: none; background: #0e9f84; color: #fff; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
</style>

<script>
(function () {
  var defaults = {
    theme: "obsidian",
    index: 0,
    slides: [
      { id: "sl1", kicker: "OVERVIEW", headline: ${JSON.stringify(title)}, body: "• Shared deck built live in Karli\\n• Edit any slide directly or ask Karli to add slides", notes: "" },
      { id: "sl2", kicker: "KEY INSIGHT", headline: "Core Opportunity", body: "• Point one\\n• Point two", notes: "" },
      { id: "sl3", kicker: "NEXT STEPS", headline: "Launch Plan", body: "• Owners & timeline", notes: "" }
    ]
  };
  function getDeck() {
    var st = window.karliArtifact.getState();
    var slides = Array.isArray(st.slides) && st.slides.length ? st.slides : defaults.slides;
    return { theme: st.theme || defaults.theme, index: Math.max(0, Math.min(slides.length - 1, Number(st.index || 0))), slides: slides };
  }
  function save(p) { window.karliArtifact.setState(Object.assign({}, getDeck(), p)); }
  function render() {
    var d = getDeck(), cur = d.slides[d.index];
    document.getElementById("slide-counter").textContent = (d.index + 1) + " / " + d.slides.length;
    document.getElementById("slide-canvas").setAttribute("data-theme", d.theme);
    document.getElementById("slide-theme").value = d.theme;
    if (document.activeElement !== document.getElementById("slide-kicker")) document.getElementById("slide-kicker").value = cur.kicker || "";
    if (document.activeElement !== document.getElementById("slide-headline")) document.getElementById("slide-headline").value = cur.headline || "";
    if (document.activeElement !== document.getElementById("slide-body")) document.getElementById("slide-body").value = cur.body || "";
    if (document.activeElement !== document.getElementById("slide-notes")) document.getElementById("slide-notes").value = cur.notes || "";
    var thumbs = document.getElementById("slide-thumbs");
    thumbs.innerHTML = "";
    d.slides.forEach(function (s, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "deck-thumb";
      b.setAttribute("data-active", i === d.index ? "true" : "false");
      b.textContent = (i + 1) + ". " + (s.headline || "Slide");
      b.addEventListener("click", function () { save({ index: i }); render(); });
      thumbs.appendChild(b);
    });
  }
  function patchCur(f, v) {
    var d = getDeck();
    save({ slides: d.slides.map(function (s, i) { return i === d.index ? Object.assign({}, s, { [f]: v }) : s; }) });
  }
  document.getElementById("slide-kicker").addEventListener("input", function (e) { patchCur("kicker", e.target.value); });
  document.getElementById("slide-headline").addEventListener("input", function (e) { patchCur("headline", e.target.value); });
  document.getElementById("slide-body").addEventListener("input", function (e) { patchCur("body", e.target.value); });
  document.getElementById("slide-notes").addEventListener("input", function (e) { patchCur("notes", e.target.value); });
  document.getElementById("slide-theme").addEventListener("change", function (e) { save({ theme: e.target.value }); render(); });
  document.getElementById("slide-prev").addEventListener("click", function () { var d = getDeck(); if (d.index > 0) { save({ index: d.index - 1 }); render(); } });
  document.getElementById("slide-next").addEventListener("click", function () { var d = getDeck(); if (d.index < d.slides.length - 1) { save({ index: d.index + 1 }); render(); } });
  document.getElementById("slide-add").addEventListener("click", function () {
    var d = getDeck();
    var next = d.slides.concat([{ id: "sl" + Date.now(), kicker: "SLIDE", headline: "New Slide", body: "• Key point", notes: "" }]);
    save({ slides: next, index: next.length - 1 });
    render();
  });
  document.getElementById("slide-ask-karli").addEventListener("click", function () {
    window.karliArtifact.sendToKarli("Expand this slide deck with crisp slides and speaker notes.");
  });
  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

function buildAppTemplate(title: string): string {
  const safeTitle = escapeHtmlAttr(title);
  return `
<div class="app-wrap">
  <header class="app-header">
    <div>
      <span class="app-badge">Interactive App</span>
      <h2 class="app-title">${safeTitle}</h2>
      <p id="app-subtitle" class="app-sub"></p>
    </div>
    <button id="app-ask-karli" type="button" class="btn-brand">✦ Ask Karli</button>
  </header>
  <form id="app-form" class="app-form">
    <input id="app-input" placeholder="Add an item…" aria-label="New item" />
    <button type="submit" class="btn-sm">Add</button>
  </form>
  <ul id="app-list" class="app-list"></ul>
</div>

<style>
  .app-wrap { max-width: 660px; margin: 0 auto; padding-bottom: 84px; display: flex; flex-direction: column; gap: 14px; }
  .app-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .app-badge { font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: rgba(14, 159, 132, 0.14); color: #18b89b; }
  .app-title { margin: 8px 0 2px; font-size: 22px; }
  .app-sub { margin: 0; font-size: 13px; color: var(--muted); }
  .app-form { display: flex; gap: 8px; }
  .app-form input { flex: 1; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; }
  .app-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
  .app-row { display: flex; align-items: center; gap: 10px; padding: 11px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); }
  .btn-sm { padding: 8px 14px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; cursor: pointer; }
  .btn-brand { padding: 8px 13px; border-radius: 10px; border: none; background: #0e9f84; color: #fff; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
</style>

<script>
(function () {
  var defaults = [{ id: "a1", title: "Describe what this interactive app should do in chat", done: false }];
  function getItems() {
    var st = window.karliArtifact.getState();
    return Array.isArray(st.items) && st.items.length ? st.items : defaults;
  }
  function render() {
    var items = getItems();
    document.getElementById("app-subtitle").textContent = items.filter(function(i){return !i.done;}).length + " open · synced live";
    var ul = document.getElementById("app-list");
    ul.innerHTML = "";
    items.forEach(function (item) {
      var li = document.createElement("li");
      li.className = "app-row";
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!item.done;
      cb.addEventListener("change", function () {
        window.karliArtifact.setState({ items: getItems().map(function (x) { return x.id === item.id ? Object.assign({}, x, { done: cb.checked }) : x; }) });
        render();
      });
      var span = document.createElement("span");
      span.textContent = item.title;
      li.appendChild(cb);
      li.appendChild(span);
      ul.appendChild(li);
    });
  }
  document.getElementById("app-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var inp = document.getElementById("app-input");
    if (!inp.value.trim()) return;
    window.karliArtifact.setState({ items: getItems().concat([{ id: "a" + Date.now(), title: inp.value.trim(), done: false }]) });
    inp.value = "";
    render();
  });
  document.getElementById("app-ask-karli").addEventListener("click", function () {
    window.karliArtifact.sendToKarli("Upgrade this interactive app with richer controls and persistence.");
  });
  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

/**
 * Generates an interactive starter sourceCode for any of Karli's artifact categories.
 */
export function createArtifactTemplateSource(
  category: ArtifactCategory,
  customTitle?: string,
): { title: string; kind: ArtifactKind; sourceCode: string } {
  const def = getArtifactTemplateDefinition(category);
  const title = customTitle?.trim() || def.defaultTitle;

  switch (category) {
    case "docs":
      return { title, kind: "html", sourceCode: buildDocsTemplate(title) };
    case "slides":
      return { title, kind: "html", sourceCode: buildSlidesTemplate(title) };
    case "sheets":
      return { title, kind: "html", sourceCode: buildSheetsTemplate(title) };
    case "design":
      return { title, kind: "html", sourceCode: buildDesignTemplate(title) };
    case "design-system":
      return { title, kind: "html", sourceCode: buildDesignSystemTemplate(title) };
    case "data":
      return { title, kind: "html", sourceCode: buildDataTemplate(title) };
    case "whiteboard":
      return { title, kind: "html", sourceCode: buildWhiteboardTemplate(title) };
    case "video-editing":
      return { title, kind: "html", sourceCode: buildVideoEditingTemplate(title) };
    case "app":
    default:
      return { title, kind: "html", sourceCode: buildAppTemplate(title) };
  }
}

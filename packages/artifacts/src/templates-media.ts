function escapeAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildWhiteboardTemplate(title: string): string {
  return `
<div class="wb-root">
  <div class="wb-top-left">
    <select id="wb-page-select" class="wb-pill-select" aria-label="Whiteboard page"></select>
    <button id="wb-add-page" type="button" class="wb-pill-btn" title="Add page">+</button>
  </div>

  <div class="wb-top-right">
    <button id="wb-timer-btn" type="button" class="wb-pill-btn" title="Shared team timer">
      <span id="wb-timer-label">⏱ 05:00</span>
    </button>
    <select id="wb-zoom-select" class="wb-pill-select" aria-label="Zoom">
      <option value="0.5">50%</option>
      <option value="0.75">75%</option>
      <option value="1" selected>100%</option>
      <option value="1.25">125%</option>
      <option value="1.5">150%</option>
    </select>
  </div>

  <div id="wb-viewport" class="wb-viewport" data-tool="select">
    <div id="wb-world" class="wb-world">
      <svg id="wb-draw-layer" class="wb-draw-layer" viewBox="0 0 2400 1600"></svg>
      <div id="wb-items-layer" class="wb-items-layer"></div>
    </div>
    <div id="wb-empty-hint" class="wb-empty-hint">
      Click any tool below to add notes, shapes, sections, or draw — or click <strong>Ask Karli</strong>.
    </div>
  </div>

  <div class="wb-dock" role="toolbar" aria-label="Board tools">
    <button type="button" class="wb-tool" data-tool="select" data-active="true" title="Select (V)">↖</button>
    <button type="button" class="wb-tool" data-tool="hand" title="Hand / Pan (H)">✋</button>
    <span class="wb-sep"></span>
    <button type="button" class="wb-tool" data-tool="text" title="Text (T)">T</button>
    <button type="button" class="wb-tool" data-tool="section" title="Section (#)">#</button>
    <button type="button" class="wb-tool" data-tool="sticky" title="Sticky note (S)">🗒</button>
    <button type="button" class="wb-tool" data-tool="draw" title="Draw (P)">✎</button>
    <button type="button" class="wb-tool" data-tool="arrow" title="Arrow (A)">↗</button>
    <button type="button" class="wb-tool" data-tool="shape" title="Shape (R)">▢</button>
    <button type="button" class="wb-tool" data-tool="sticker" title="Sticker">☺</button>
    <button type="button" class="wb-tool" data-tool="comment" title="Comment pin">💬</button>
    <span class="wb-sep"></span>
    <button id="wb-ask-karli" type="button" class="wb-ask-btn">✦ Ask Karli</button>
  </div>
</div>

<style>
  body { padding: 0; overflow: hidden; background: var(--bg); }
  .wb-root { position: relative; width: 100vw; height: 100vh; overflow: hidden; }
  .wb-top-left { position: fixed; top: 14px; left: 14px; z-index: 40; display: flex; align-items: center; gap: 6px; }
  .wb-top-right { position: fixed; top: 14px; right: 14px; z-index: 40; display: flex; align-items: center; gap: 6px; }
  .wb-pill-select, .wb-pill-btn { height: 30px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; }
  .wb-viewport { width: 100%; height: 100%; overflow: auto; position: relative; background-color: var(--bg); background-image: linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px); background-size: 36px 36px; }
  .wb-viewport[data-tool="hand"] { cursor: grab; }
  .wb-viewport[data-tool="draw"] { cursor: crosshair; }
  .wb-world { position: relative; width: 2400px; height: 1600px; transform-origin: 0 0; }
  .wb-draw-layer { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .wb-items-layer { position: absolute; inset: 0; }
  .wb-empty-hint { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; color: var(--muted); font-size: 13.5px; gap: 5px; }
  .wb-dock { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); z-index: 50; display: flex; align-items: center; gap: 3px; padding: 5px 7px; border-radius: 13px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 10px 30px rgba(0,0,0,0.28); }
  .wb-tool { width: 32px; height: 32px; border-radius: 8px; border: none; background: transparent; color: var(--muted); font: inherit; font-size: 14px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
  .wb-tool:hover { background: var(--subtle); color: var(--text); }
  .wb-tool[data-active="true"] { background: rgba(37, 99, 235, 0.22); color: #60a5fa; }
  .wb-sep { width: 1px; height: 18px; background: var(--border); margin: 0 3px; }
  .wb-ask-btn { height: 32px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .wb-ask-btn:hover { background: #0e9f84; color: #fff; border-color: #0e9f84; }
  .wb-item { position: absolute; border-radius: 10px; user-select: none; }
  .wb-item-head { display: flex; align-items: center; justify-content: space-between; cursor: grab; font-size: 10.5px; font-weight: 700; opacity: 0.65; padding-bottom: 4px; }
  .wb-item-del { border: none; background: transparent; color: inherit; cursor: pointer; font-size: 13px; padding: 0 3px; }
  .wb-sticky { width: 204px; min-height: 136px; padding: 10px 12px; color: #18181b; box-shadow: 0 8px 20px rgba(0,0,0,0.2); display: flex; flex-direction: column; }
  .wb-sticky textarea { flex: 1; border: none; background: transparent; color: #18181b; font: inherit; font-size: 13.5px; line-height: 1.45; resize: none; outline: none; }
  .wb-text-box { min-width: 160px; padding: 6px 10px; border: 1px dashed transparent; }
  .wb-text-box:hover { border-color: var(--border); }
  .wb-text-box input { border: none; background: transparent; color: var(--text); font: inherit; font-size: 18px; font-weight: 600; outline: none; width: 100%; }
  .wb-section-box { width: 380px; height: 260px; border: 1.5px solid var(--border); background: rgba(14,159,132,0.05); border-radius: 14px; padding: 10px 14px; }
  .wb-section-box input { border: none; background: transparent; color: var(--text); font: inherit; font-size: 13px; font-weight: 700; outline: none; }
  .wb-shape-box { width: 160px; height: 100px; border: 2px solid #0e9f84; background: rgba(14,159,132,0.12); border-radius: 12px; display: flex; flex-direction: column; padding: 8px 10px; }
  .wb-shape-box input { border: none; background: transparent; color: var(--text); text-align: center; font: inherit; font-size: 13px; font-weight: 600; outline: none; margin: auto 0; }
  .wb-sticker-box { font-size: 40px; line-height: 1; cursor: grab; padding: 4px; }
  .wb-comment-pin { background: #2563eb; color: #fff; padding: 7px 11px; border-radius: 12px 12px 12px 2px; max-width: 220px; box-shadow: 0 6px 16px rgba(0,0,0,0.28); }
  .wb-comment-pin input { border: none; background: transparent; color: #fff; font: inherit; font-size: 12.5px; outline: none; width: 100%; }
</style>

<script>
(function () {
  var STICKY_COLORS = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa"];
  var STICKERS = ["🚀", "🔥", "💡", "✅", "🎯", "⚡"];
  var activeTool = "select";
  var drawingPath = null;
  var timerInterval = null;

  function getState() {
    var st = window.karliArtifact.getState();
    var pages = Array.isArray(st.pages) && st.pages.length
      ? st.pages
      : [{ id: "p1", name: "Page 1", items: [], strokes: [] }];
    var pageId = st.activePageId && pages.some(function (p) { return p.id === st.activePageId; })
      ? st.activePageId
      : pages[0].id;
    return {
      pages: pages,
      activePageId: pageId,
      zoom: typeof st.zoom === "number" ? st.zoom : 1,
      timerSeconds: typeof st.timerSeconds === "number" ? st.timerSeconds : 300,
      timerRunning: Boolean(st.timerRunning)
    };
  }

  function saveState(patch) {
    var cur = getState();
    window.karliArtifact.setState(Object.assign({}, cur, patch));
  }

  function patchActivePage(mutator) {
    var st = getState();
    var nextPages = st.pages.map(function (p) {
      if (p.id !== st.activePageId) return p;
      return mutator(Object.assign({}, p, { items: (p.items || []).slice(), strokes: (p.strokes || []).slice() }));
    });
    saveState({ pages: nextPages });
  }

  function formatTime(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function setTool(tool) {
    activeTool = tool;
    document.getElementById("wb-viewport").setAttribute("data-tool", tool);
    document.querySelectorAll(".wb-tool").forEach(function (b) {
      b.setAttribute("data-active", b.getAttribute("data-tool") === tool ? "true" : "false");
    });
  }

  function render() {
    var st = getState();
    var page = st.pages.find(function (p) { return p.id === st.activePageId; }) || st.pages[0];

    var sel = document.getElementById("wb-page-select");
    sel.innerHTML = "";
    st.pages.forEach(function (p) {
      var opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      if (p.id === page.id) opt.selected = true;
      sel.appendChild(opt);
    });

    document.getElementById("wb-zoom-select").value = String(st.zoom);
    document.getElementById("wb-world").style.transform = "scale(" + st.zoom + ")";
    document.getElementById("wb-timer-label").textContent = (st.timerRunning ? "⏸ " : "⏱ ") + formatTime(st.timerSeconds);

    var svg = document.getElementById("wb-draw-layer");
    var strokesHtml = (page.strokes || []).map(function (s) {
      if (s.type === "arrow") {
        return '<line x1="' + s.x1 + '" y1="' + s.y1 + '" x2="' + s.x2 + '" y2="' + s.y2 + '" stroke="#18b89b" stroke-width="2.5" stroke-linecap="round" />';
      }
      return '<path d="' + s.d + '" fill="none" stroke="' + (s.color || "#18b89b") + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />';
    }).join("");
    svg.innerHTML = strokesHtml;

    var layer = document.getElementById("wb-items-layer");
    layer.innerHTML = "";
    var items = page.items || [];
    document.getElementById("wb-empty-hint").style.display = (items.length === 0 && (page.strokes || []).length === 0) ? "flex" : "none";

    items.forEach(function (item) {
      var el = document.createElement("div");
      el.className = "wb-item";
      el.style.left = item.x + "px";
      el.style.top = item.y + "px";

      function bindDrag(handle) {
        handle.addEventListener("pointerdown", function (e) {
          if (e.target.tagName === "BUTTON" || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
          e.stopPropagation();
          var sx = e.clientX, sy = e.clientY, ox = item.x, oy = item.y;
          var zoom = getState().zoom || 1;
          function onMove(ev) {
            el.style.left = Math.max(8, ox + (ev.clientX - sx) / zoom) + "px";
            el.style.top = Math.max(8, oy + (ev.clientY - sy) / zoom) + "px";
          }
          function onUp(ev) {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            var nx = Math.max(8, ox + (ev.clientX - sx) / zoom);
            var ny = Math.max(8, oy + (ev.clientY - sy) / zoom);
            patchActivePage(function (p) {
              p.items = p.items.map(function (it) { return it.id === item.id ? Object.assign({}, it, { x: nx, y: ny }) : it; });
              return p;
            });
          }
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
        });
      }

      if (item.kind === "sticky") {
        el.className += " wb-sticky";
        el.style.background = item.color || "#fef08a";
        el.innerHTML = '<div class="wb-item-head"><span>Sticky</span><button type="button" class="wb-item-del">×</button></div>';
        var ta = document.createElement("textarea");
        ta.value = item.text || "";
        ta.placeholder = "Write an idea…";
        ta.addEventListener("change", function () {
          patchActivePage(function (p) {
            p.items = p.items.map(function (it) { return it.id === item.id ? Object.assign({}, it, { text: ta.value }) : it; });
            return p;
          });
        });
        el.appendChild(ta);
        el.querySelector(".wb-item-del").addEventListener("click", function () {
          patchActivePage(function (p) { p.items = p.items.filter(function (it) { return it.id !== item.id; }); return p; });
          render();
        });
        bindDrag(el.querySelector(".wb-item-head"));
      } else if (item.kind === "text") {
        el.className += " wb-text-box";
        var inp = document.createElement("input");
        inp.value = item.text || "Heading";
        inp.addEventListener("change", function () {
          patchActivePage(function (p) {
            p.items = p.items.map(function (it) { return it.id === item.id ? Object.assign({}, it, { text: inp.value }) : it; });
            return p;
          });
        });
        el.appendChild(inp);
        bindDrag(el);
      } else if (item.kind === "section") {
        el.className += " wb-section-box";
        el.innerHTML = '<div class="wb-item-head"><span>Section</span><button type="button" class="wb-item-del">×</button></div>';
        var sInp = document.createElement("input");
        sInp.value = item.text || "Section";
        sInp.addEventListener("change", function () {
          patchActivePage(function (p) {
            p.items = p.items.map(function (it) { return it.id === item.id ? Object.assign({}, it, { text: sInp.value }) : it; });
            return p;
          });
        });
        el.appendChild(sInp);
        el.querySelector(".wb-item-del").addEventListener("click", function () {
          patchActivePage(function (p) { p.items = p.items.filter(function (it) { return it.id !== item.id; }); return p; });
          render();
        });
        bindDrag(el.querySelector(".wb-item-head"));
      } else if (item.kind === "shape") {
        el.className += " wb-shape-box";
        el.innerHTML = '<div class="wb-item-head"><span>Shape</span><button type="button" class="wb-item-del">×</button></div>';
        var shInp = document.createElement("input");
        shInp.value = item.text || "Step";
        shInp.addEventListener("change", function () {
          patchActivePage(function (p) {
            p.items = p.items.map(function (it) { return it.id === item.id ? Object.assign({}, it, { text: shInp.value }) : it; });
            return p;
          });
        });
        el.appendChild(shInp);
        el.querySelector(".wb-item-del").addEventListener("click", function () {
          patchActivePage(function (p) { p.items = p.items.filter(function (it) { return it.id !== item.id; }); return p; });
          render();
        });
        bindDrag(el.querySelector(".wb-item-head"));
      } else if (item.kind === "sticker") {
        el.className += " wb-sticker-box";
        el.textContent = item.text || "🚀";
        bindDrag(el);
      } else if (item.kind === "comment") {
        el.className += " wb-comment-pin";
        var cInp = document.createElement("input");
        cInp.value = item.text || "Comment…";
        cInp.addEventListener("change", function () {
          patchActivePage(function (p) {
            p.items = p.items.map(function (it) { return it.id === item.id ? Object.assign({}, it, { text: cInp.value }) : it; });
            return p;
          });
        });
        el.appendChild(cInp);
        bindDrag(el);
      }

      layer.appendChild(el);
    });
  }

  var viewport = document.getElementById("wb-viewport");
  viewport.addEventListener("pointerdown", function (e) {
    if (e.target !== viewport && e.target.id !== "wb-world" && e.target.id !== "wb-items-layer") return;
    var rect = document.getElementById("wb-world").getBoundingClientRect();
    var zoom = getState().zoom || 1;
    var x = Math.round((e.clientX - rect.left) / zoom);
    var y = Math.round((e.clientY - rect.top) / zoom);

    if (activeTool === "draw" || activeTool === "arrow") {
      drawingPath = activeTool === "arrow"
        ? { type: "arrow", x1: x, y1: y, x2: x, y2: y }
        : { type: "path", d: "M " + x + " " + y, color: "#18b89b" };
      function onDrawMove(ev) {
        var r2 = document.getElementById("wb-world").getBoundingClientRect();
        var nx = Math.round((ev.clientX - r2.left) / zoom);
        var ny = Math.round((ev.clientY - r2.top) / zoom);
        if (drawingPath.type === "arrow") {
          drawingPath.x2 = nx;
          drawingPath.y2 = ny;
        } else {
          drawingPath.d += " L " + nx + " " + ny;
        }
      }
      function onDrawUp() {
        window.removeEventListener("pointermove", onDrawMove);
        window.removeEventListener("pointerup", onDrawUp);
        if (drawingPath) {
          var finalized = drawingPath;
          drawingPath = null;
          patchActivePage(function (p) { p.strokes.push(finalized); return p; });
          render();
        }
      }
      window.addEventListener("pointermove", onDrawMove);
      window.addEventListener("pointerup", onDrawUp);
      return;
    }

    if (activeTool === "select" || activeTool === "hand") return;

    var count = (getState().pages.find(function (p) { return p.id === getState().activePageId; }).items || []).length;
    var newItem = { id: "it-" + Date.now(), kind: activeTool, x: x, y: y };
    if (activeTool === "sticky") {
      newItem.color = STICKY_COLORS[count % STICKY_COLORS.length];
      newItem.text = "";
    } else if (activeTool === "text") {
      newItem.text = "New text";
    } else if (activeTool === "section") {
      newItem.text = "Section " + (count + 1);
    } else if (activeTool === "shape") {
      newItem.text = "Box " + (count + 1);
    } else if (activeTool === "sticker") {
      newItem.text = STICKERS[count % STICKERS.length];
    } else if (activeTool === "comment") {
      newItem.text = "Leave feedback…";
    }
    patchActivePage(function (p) { p.items.push(newItem); return p; });
    setTool("select");
    render();
  });

  document.querySelectorAll(".wb-tool").forEach(function (btn) {
    btn.addEventListener("click", function () { setTool(btn.getAttribute("data-tool")); });
  });

  document.getElementById("wb-page-select").addEventListener("change", function (e) {
    saveState({ activePageId: e.target.value });
    render();
  });

  document.getElementById("wb-add-page").addEventListener("click", function () {
    var st = getState();
    var id = "p" + Date.now();
    saveState({
      pages: st.pages.concat([{ id: id, name: "Page " + (st.pages.length + 1), items: [], strokes: [] }]),
      activePageId: id
    });
    render();
  });

  document.getElementById("wb-zoom-select").addEventListener("change", function (e) {
    saveState({ zoom: Number(e.target.value) });
    render();
  });

  document.getElementById("wb-timer-btn").addEventListener("click", function () {
    var st = getState();
    var nextRunning = !st.timerRunning;
    saveState({ timerRunning: nextRunning, timerSeconds: st.timerSeconds <= 0 ? 300 : st.timerSeconds });
    render();
  });

  timerInterval = setInterval(function () {
    var st = getState();
    if (st.timerRunning && st.timerSeconds > 0) {
      saveState({ timerSeconds: st.timerSeconds - 1 });
      render();
    }
  }, 1000);

  document.getElementById("wb-ask-karli").addEventListener("click", function () {
    var st = getState();
    var page = st.pages.find(function (p) { return p.id === st.activePageId; }) || st.pages[0];
    var items = (page.items || []).map(function (i) { return "[" + i.kind + "] " + (i.text || ""); }).join("; ");
    window.karliArtifact.sendToKarli(
      items
        ? "Organize and expand this whiteboard (" + ${JSON.stringify(title)} + "). Current items: " + items
        : "Populate this whiteboard (" + ${JSON.stringify(title)} + ") with a clear brainstorm map, sticky notes, and sections."
    );
  });

  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

export function buildDesignTemplate(title: string): string {
  return `
<div class="des-root">
  <header class="des-subbar">
    <div class="des-sub-left">
      <select id="des-page" class="des-pill" aria-label="Design page">
        <option value="Page 1">Page 1</option>
      </select>
      <div class="des-mode-tabs">
        <button type="button" class="des-mode-btn" data-view="canvas" data-active="true">Canvas</button>
        <button type="button" class="des-mode-btn" data-view="prototype">Prototype</button>
      </div>
    </div>
    <div class="des-sub-right">
      <button id="des-play" type="button" class="des-pill" title="Play prototype">▶ Play</button>
      <button id="des-props-toggle" type="button" class="des-pill" title="Properties panel">⚙ Properties</button>
    </div>
  </header>

  <div class="des-body">
    <div id="des-stage" class="des-stage">
      <div id="des-empty" class="des-empty">
        <p>This canvas has no artboards yet. Add one, or let Karli add some.</p>
        <button id="des-add-artboard" type="button" class="des-empty-btn">Add an artboard</button>
      </div>
      <div id="des-artboards" class="des-artboards"></div>
    </div>

    <aside id="des-props" class="des-props" hidden>
      <div class="des-props-head">
        <strong>Properties</strong>
        <button id="des-props-close" type="button" class="des-icon-x">×</button>
      </div>
      <label class="des-field"><span>Artboard Name</span><input id="p-name" /></label>
      <label class="des-field"><span>Accent Color</span><input id="p-accent" type="color" value="#0e9f84" /></label>
      <label class="des-field"><span>Corner Radius (<span id="p-rad-v">14</span>px)</span><input id="p-radius" type="range" min="0" max="28" value="14" /></label>
      <label class="des-field"><span>Surface Mode</span>
        <select id="p-mode"><option value="dark">Dark</option><option value="light">Light</option></select>
      </label>
      <button id="des-add-block" type="button" class="des-pill">+ Add Component Block</button>
    </aside>
  </div>

  <div class="des-dock" role="toolbar" aria-label="Canvas tools">
    <button type="button" class="des-tool" data-tool="select" data-active="true" title="Select">↖</button>
    <button type="button" class="des-tool" data-tool="hand" title="Hand">✋</button>
    <button type="button" class="des-tool" data-tool="text" title="Text">T</button>
    <button type="button" class="des-tool" data-tool="artboard" title="Add Artboard">#</button>
    <button type="button" class="des-tool" data-tool="note" title="Note">🗒</button>
    <button type="button" class="des-tool" data-tool="pencil" title="Pencil">✎</button>
    <button type="button" class="des-tool" data-tool="shape" title="Shapes">▢</button>
    <button type="button" class="des-tool" data-tool="comment" title="Comment">💬</button>
    <span class="des-sep"></span>
    <button id="des-ask-karli" type="button" class="des-ask-btn">✦ Ask Karli</button>
  </div>

  <div class="des-zoom-corner">
    <select id="des-zoom" class="des-pill" aria-label="Zoom">
      <option value="0.5">50%</option>
      <option value="0.75">75%</option>
      <option value="1" selected>100%</option>
    </select>
  </div>
</div>

<style>
  body { padding: 0; overflow: hidden; }
  .des-root { display: flex; flex-direction: column; height: 100vh; position: relative; }
  .des-subbar { height: 42px; padding: 0 14px; border-bottom: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .des-sub-left, .des-sub-right { display: flex; align-items: center; gap: 8px; }
  .des-pill { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  .des-mode-tabs { display: inline-flex; padding: 2px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); }
  .des-mode-btn { border: none; background: transparent; color: var(--muted); padding: 3px 9px; border-radius: 6px; font: inherit; font-size: 11.5px; cursor: pointer; }
  .des-mode-btn[data-active="true"] { background: var(--surface); color: var(--text); font-weight: 600; }
  .des-body { flex: 1; display: flex; min-height: 0; overflow: hidden; }
  .des-stage { flex: 1; overflow: auto; position: relative; padding: 36px 36px 96px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .des-empty { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; color: var(--muted); font-size: 13.5px; }
  .des-empty p { margin: 0; }
  .des-empty-btn { padding: 8px 16px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 13px; font-weight: 550; cursor: pointer; }
  .des-empty-btn:hover { border-color: #0e9f84; color: #0e9f84; }
  .des-artboards { display: flex; gap: 24px; flex-wrap: wrap; align-items: flex-start; justify-content: center; width: 100%; transform-origin: top center; }
  .artboard { width: 380px; min-height: 460px; border-radius: var(--ab-rad, 14px); border: 1px solid var(--border); padding: 22px; display: flex; flex-direction: column; gap: 14px; transition: box-shadow 140ms ease; cursor: pointer; }
  .artboard[data-selected="true"] { box-shadow: 0 0 0 2px var(--ab-accent, #0e9f84); }
  .artboard[data-mode="dark"] { background: #16181d; color: #f3f4f6; }
  .artboard[data-mode="light"] { background: #ffffff; color: #14161a; }
  .ab-head { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; opacity: 0.7; }
  .ab-block { border: 1px solid rgba(128,128,128,0.22); border-radius: calc(var(--ab-rad, 14px) * 0.7); padding: 14px; display: flex; flex-direction: column; gap: 6px; }
  .ab-block input, .ab-block textarea { border: none; background: transparent; color: inherit; font: inherit; outline: none; resize: none; }
  .ab-block-title { font-size: 16px; font-weight: 700; }
  .ab-cta { padding: 9px 14px; border: none; border-radius: calc(var(--ab-rad, 14px) * 0.65); background: var(--ab-accent, #0e9f84); color: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; align-self: flex-start; }
  .des-props { width: 256px; border-left: 1px solid var(--border); background: var(--surface); padding: 14px; display: flex; flex-direction: column; gap: 12px; }
  .des-props[hidden] { display: none; }
  .des-props-head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; }
  .des-icon-x { border: none; background: transparent; color: var(--muted); cursor: pointer; font-size: 16px; }
  .des-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--muted); }
  .des-field input, .des-field select { padding: 7px 9px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; }
  .des-dock { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); z-index: 40; display: flex; align-items: center; gap: 3px; padding: 5px 7px; border-radius: 13px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 10px 28px rgba(0,0,0,0.28); }
  .des-tool { width: 32px; height: 32px; border-radius: 8px; border: none; background: transparent; color: var(--muted); font: inherit; font-size: 14px; cursor: pointer; }
  .des-tool:hover { background: var(--subtle); color: var(--text); }
  .des-tool[data-active="true"] { background: rgba(37,99,235,0.22); color: #60a5fa; }
  .des-sep { width: 1px; height: 18px; background: var(--border); margin: 0 3px; }
  .des-ask-btn { height: 32px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .des-ask-btn:hover { background: #0e9f84; color: #fff; border-color: #0e9f84; }
  .des-zoom-corner { position: fixed; bottom: 18px; right: 16px; z-index: 40; }
</style>

<script>
(function () {
  function getDesignState() {
    var st = window.karliArtifact.getState();
    var tokens = st.designSystemTokens || {};
    return {
      artboards: Array.isArray(st.artboards) ? st.artboards : [],
      selectedId: st.selectedId || null,
      view: st.view || "canvas",
      zoom: typeof st.zoom === "number" ? st.zoom : 1,
      defaultAccent: tokens.accent || "#0e9f84",
      defaultRadius: typeof tokens.radius === "number" ? tokens.radius : 14,
      defaultMode: tokens.mode || "dark"
    };
  }

  function save(patch) {
    var cur = window.karliArtifact.getState();
    window.karliArtifact.setState(Object.assign({}, cur, patch));
  }

  function addArtboard() {
    var st = getDesignState();
    var num = st.artboards.length + 1;
    var ab = {
      id: "ab-" + Date.now(),
      name: num === 1 ? ${JSON.stringify(title || "Screen 1")} : "Screen " + num,
      accent: st.defaultAccent,
      radius: st.defaultRadius,
      mode: st.defaultMode,
      blocks: [
        { id: "b1", title: "Hero Section", body: "Click to edit copy, tweak properties on the right, or ask Karli to refine this screen.", cta: "Get Started" }
      ]
    };
    save({ artboards: st.artboards.concat([ab]), selectedId: ab.id });
    render();
  }

  function render() {
    var st = getDesignState();
    var empty = document.getElementById("des-empty");
    var wrap = document.getElementById("des-artboards");
    empty.style.display = st.artboards.length === 0 ? "flex" : "none";
    wrap.style.display = st.artboards.length === 0 ? "none" : "flex";
    wrap.style.transform = "scale(" + st.zoom + ")";
    document.getElementById("des-zoom").value = String(st.zoom);

    document.querySelectorAll(".des-mode-btn").forEach(function (b) {
      b.setAttribute("data-active", b.getAttribute("data-view") === st.view ? "true" : "false");
    });

    wrap.innerHTML = "";
    st.artboards.forEach(function (ab) {
      var card = document.createElement("div");
      card.className = "artboard";
      card.setAttribute("data-mode", ab.mode || "dark");
      card.setAttribute("data-selected", ab.id === st.selectedId ? "true" : "false");
      card.style.setProperty("--ab-accent", ab.accent || "#0e9f84");
      card.style.setProperty("--ab-rad", (ab.radius != null ? ab.radius : 14) + "px");
      card.addEventListener("click", function () {
        save({ selectedId: ab.id });
        render();
      });

      var head = document.createElement("div");
      head.className = "ab-head";
      head.innerHTML = '<span>' + ab.name + '</span><span>' + (ab.mode === "light" ? "Light" : "Dark") + '</span>';
      card.appendChild(head);

      (ab.blocks || []).forEach(function (blk) {
        var box = document.createElement("div");
        box.className = "ab-block";
        var tInp = document.createElement("input");
        tInp.className = "ab-block-title";
        tInp.value = blk.title || "";
        tInp.addEventListener("change", function () {
          var next = getDesignState().artboards.map(function (a) {
            if (a.id !== ab.id) return a;
            return Object.assign({}, a, { blocks: a.blocks.map(function (b) { return b.id === blk.id ? Object.assign({}, b, { title: tInp.value }) : b; }) });
          });
          save({ artboards: next });
        });
        var bTa = document.createElement("textarea");
        bTa.rows = 3;
        bTa.value = blk.body || "";
        bTa.addEventListener("change", function () {
          var next = getDesignState().artboards.map(function (a) {
            if (a.id !== ab.id) return a;
            return Object.assign({}, a, { blocks: a.blocks.map(function (b) { return b.id === blk.id ? Object.assign({}, b, { body: bTa.value }) : b; }) });
          });
          save({ artboards: next });
        });
        box.appendChild(tInp);
        box.appendChild(bTa);
        if (blk.cta) {
          var cta = document.createElement("button");
          cta.type = "button";
          cta.className = "ab-cta";
          cta.textContent = blk.cta;
          box.appendChild(cta);
        }
        card.appendChild(box);
      });

      wrap.appendChild(card);
    });

    var selAb = st.artboards.find(function (a) { return a.id === st.selectedId; });
    if (selAb) {
      document.getElementById("p-name").value = selAb.name;
      document.getElementById("p-accent").value = selAb.accent || "#0e9f84";
      document.getElementById("p-radius").value = selAb.radius != null ? selAb.radius : 14;
      document.getElementById("p-rad-v").textContent = String(selAb.radius != null ? selAb.radius : 14);
      document.getElementById("p-mode").value = selAb.mode || "dark";
    }
  }

  function patchSelected(patch) {
    var st = getDesignState();
    if (!st.selectedId) return;
    var next = st.artboards.map(function (a) { return a.id === st.selectedId ? Object.assign({}, a, patch) : a; });
    save({ artboards: next });
    render();
  }

  document.getElementById("des-add-artboard").addEventListener("click", addArtboard);
  document.getElementById("des-props-toggle").addEventListener("click", function () {
    var el = document.getElementById("des-props");
    el.hidden = !el.hidden;
  });
  document.getElementById("des-props-close").addEventListener("click", function () {
    document.getElementById("des-props").hidden = true;
  });
  document.getElementById("p-name").addEventListener("input", function (e) { patchSelected({ name: e.target.value }); });
  document.getElementById("p-accent").addEventListener("input", function (e) { patchSelected({ accent: e.target.value }); });
  document.getElementById("p-radius").addEventListener("input", function (e) { patchSelected({ radius: Number(e.target.value) }); });
  document.getElementById("p-mode").addEventListener("change", function (e) { patchSelected({ mode: e.target.value }); });
  document.getElementById("des-add-block").addEventListener("click", function () {
    var st = getDesignState();
    var sel = st.artboards.find(function (a) { return a.id === st.selectedId; });
    if (!sel) { addArtboard(); return; }
    patchSelected({ blocks: sel.blocks.concat([{ id: "b" + Date.now(), title: "Feature Card", body: "Describe this component.", cta: "" }]) });
  });
  document.getElementById("des-zoom").addEventListener("change", function (e) { save({ zoom: Number(e.target.value) }); render(); });
  document.querySelectorAll(".des-mode-btn").forEach(function (b) {
    b.addEventListener("click", function () { save({ view: b.getAttribute("data-view") }); render(); });
  });
  document.querySelectorAll(".des-tool").forEach(function (b) {
    b.addEventListener("click", function () {
      var tool = b.getAttribute("data-tool");
      if (tool === "artboard") { addArtboard(); return; }
      document.querySelectorAll(".des-tool").forEach(function (x) { x.setAttribute("data-active", x === b ? "true" : "false"); });
    });
  });
  document.getElementById("des-ask-karli").addEventListener("click", function () {
    var st = getDesignState();
    window.karliArtifact.sendToKarli("Design a polished interactive screen for '" + ${JSON.stringify(title)} + "' (" + st.artboards.length + " artboards currently on canvas).");
  });

  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

export function buildDesignSystemTemplate(title: string): string {
  const safeTitle = escapeAttr(title);
  return `
<div class="ds-wrap">
  <header class="ds-header">
    <div>
      <span class="ds-badge">SAVED DESIGN SYSTEM</span>
      <input id="ds-name" class="ds-title" value="${safeTitle}" aria-label="Design system name" />
      <p class="ds-sub">Reusable across every Design &amp; Data artifact in Karli. Edit tokens live below.</p>
    </div>
    <button id="ds-ask-karli" type="button" class="ds-brand-btn">✦ Ask Karli to expand system</button>
  </header>

  <section class="ds-grid">
    <div class="ds-card">
      <h3>Color Tokens</h3>
      <div class="ds-token-rows">
        <label><span>Primary Accent</span><input id="t-accent" type="color" value="#0e9f84" /></label>
        <label><span>Background</span><input id="t-bg" type="color" value="#111215" /></label>
        <label><span>Surface</span><input id="t-surface" type="color" value="#1b1d22" /></label>
        <label><span>Text Ink</span><input id="t-text" type="color" value="#f3f4f6" /></label>
      </div>
    </div>

    <div class="ds-card">
      <h3>Shape &amp; Typography</h3>
      <div class="ds-token-rows">
        <label><span>Radius (<span id="t-rad-v">12</span>px)</span><input id="t-radius" type="range" min="2" max="24" value="12" /></label>
        <label><span>Mode</span><select id="t-mode"><option value="dark">Obsidian Dark</option><option value="light">Porcelain Light</option></select></label>
        <label><span>Font Family</span><select id="t-font"><option value="system-ui, -apple-system, sans-serif">SF Pro / Inter</option><option value="Georgia, serif">Editorial Serif</option><option value="ui-monospace, monospace">Technical Mono</option></select></label>
      </div>
    </div>
  </section>

  <section id="ds-preview" class="ds-specimen-card">
    <div class="ds-spec-label">LIVE COMPONENT SPECIMENS</div>
    <h2 class="ds-spec-h2">Clean, calm interface primitives</h2>
    <p class="ds-spec-p">All Design prototypes and Data dashboards referencing this design system inherit these live tokens automatically.</p>
    <div class="ds-spec-row">
      <button type="button" class="ds-btn-pri">Primary Action</button>
      <button type="button" class="ds-btn-sec">Secondary</button>
      <span class="ds-chip">Emerald Token</span>
      <input class="ds-input" value="Interactive field" readonly />
    </div>
  </section>
</div>

<style>
  .ds-wrap { max-width: 820px; margin: 0 auto; padding-bottom: 84px; display: flex; flex-direction: column; gap: 18px; }
  .ds-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
  .ds-badge { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; padding: 3px 9px; border-radius: 999px; background: rgba(124,58,237,0.16); color: #a78bfa; }
  .ds-title { display: block; width: 100%; border: none; background: transparent; color: var(--text); font: inherit; font-size: 26px; font-weight: 700; letter-spacing: -0.03em; outline: none; margin-top: 6px; }
  .ds-sub { margin: 4px 0 0; font-size: 13px; color: var(--muted); }
  .ds-brand-btn { padding: 8px 14px; border-radius: 9px; border: none; background: #0e9f84; color: #fff; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .ds-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .ds-card { border: 1px solid var(--border); background: var(--surface); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
  .ds-card h3 { margin: 0; font-size: 14px; }
  .ds-token-rows { display: flex; flex-direction: column; gap: 10px; }
  .ds-token-rows label { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--muted); }
  .ds-token-rows select { padding: 5px 8px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; }
  .ds-specimen-card { border: 1px solid var(--border); border-radius: var(--ds-rad, 12px); padding: 24px; background: var(--ds-bg, #111215); color: var(--ds-text, #f3f4f6); font-family: var(--ds-font, system-ui); display: flex; flex-direction: column; gap: 12px; }
  .ds-spec-label { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; color: var(--ds-accent, #0e9f84); }
  .ds-spec-h2 { margin: 0; font-size: 22px; letter-spacing: -0.025em; }
  .ds-spec-p { margin: 0; opacity: 0.75; font-size: 14px; }
  .ds-spec-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 6px; }
  .ds-btn-pri { padding: 8px 15px; border: none; border-radius: var(--ds-rad, 12px); background: var(--ds-accent, #0e9f84); color: #fff; font: inherit; font-size: 13px; font-weight: 600; }
  .ds-btn-sec { padding: 8px 15px; border: 1px solid rgba(128,128,128,0.3); border-radius: var(--ds-rad, 12px); background: var(--ds-surface, #1b1d22); color: inherit; font: inherit; font-size: 13px; font-weight: 550; }
  .ds-chip { padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: color-mix(in srgb, var(--ds-accent, #0e9f84) 20%, transparent); color: var(--ds-accent, #0e9f84); }
  .ds-input { padding: 7px 11px; border-radius: var(--ds-rad, 12px); border: 1px solid rgba(128,128,128,0.3); background: var(--ds-surface, #1b1d22); color: inherit; font: inherit; font-size: 13px; }
</style>

<script>
(function () {
  var defaults = {
    name: ${JSON.stringify(title)},
    accent: "#0e9f84",
    bg: "#111215",
    surface: "#1b1d22",
    text: "#f3f4f6",
    radius: 12,
    mode: "dark",
    font: "system-ui, -apple-system, sans-serif"
  };

  function getTokens() {
    var st = window.karliArtifact.getState();
    return Object.assign({}, defaults, st.tokens || {});
  }

  function saveTokens(patch) {
    var next = Object.assign({}, getTokens(), patch);
    window.karliArtifact.setState({ tokens: next });
    render();
  }

  function render() {
    var t = getTokens();
    var p = document.getElementById("ds-preview");
    p.style.setProperty("--ds-accent", t.accent);
    p.style.setProperty("--ds-bg", t.bg);
    p.style.setProperty("--ds-surface", t.surface);
    p.style.setProperty("--ds-text", t.text);
    p.style.setProperty("--ds-rad", t.radius + "px");
    p.style.setProperty("--ds-font", t.font);

    if (document.activeElement !== document.getElementById("ds-name")) {
      document.getElementById("ds-name").value = t.name;
    }
    document.getElementById("t-accent").value = t.accent;
    document.getElementById("t-bg").value = t.bg;
    document.getElementById("t-surface").value = t.surface;
    document.getElementById("t-text").value = t.text;
    document.getElementById("t-radius").value = t.radius;
    document.getElementById("t-rad-v").textContent = String(t.radius);
    document.getElementById("t-mode").value = t.mode;
    document.getElementById("t-font").value = t.font;
  }

  document.getElementById("ds-name").addEventListener("input", function (e) { saveTokens({ name: e.target.value }); });
  document.getElementById("t-accent").addEventListener("input", function (e) { saveTokens({ accent: e.target.value }); });
  document.getElementById("t-bg").addEventListener("input", function (e) { saveTokens({ bg: e.target.value }); });
  document.getElementById("t-surface").addEventListener("input", function (e) { saveTokens({ surface: e.target.value }); });
  document.getElementById("t-text").addEventListener("input", function (e) { saveTokens({ text: e.target.value }); });
  document.getElementById("t-radius").addEventListener("input", function (e) { saveTokens({ radius: Number(e.target.value) }); });
  document.getElementById("t-mode").addEventListener("change", function (e) {
    var isLight = e.target.value === "light";
    saveTokens({ mode: e.target.value, bg: isLight ? "#f7f8fa" : "#111215", surface: isLight ? "#ffffff" : "#1b1d22", text: isLight ? "#14161a" : "#f3f4f6" });
  });
  document.getElementById("t-font").addEventListener("change", function (e) { saveTokens({ font: e.target.value }); });
  document.getElementById("ds-ask-karli").addEventListener("click", function () {
    var t = getTokens();
    window.karliArtifact.sendToKarli("Expand this design system '" + t.name + "' (accent " + t.accent + ", radius " + t.radius + "px) with full typography scale, semantic status tokens, and spacing guidelines.");
  });

  window.karliArtifact.subscribe(render);
  render();
})();
</script>`;
}

export function buildVideoEditingTemplate(title: string): string {
  return `
<div class="vid-root">
  <header class="vid-topbar">
    <div class="vid-controls-left">
      <button id="v-play" type="button" class="v-btn" title="Play / Pause">▶</button>
      <button id="v-restart" type="button" class="v-btn" title="Restart">↺</button>
      <button id="v-loop" type="button" class="v-btn" data-active="true" title="Loop">⇄</button>
      <span id="v-time" class="v-time">0:00 / 0:15</span>
      <button id="v-mute" type="button" class="v-btn" title="Mute / Unmute">🔇</button>
    </div>
    <div class="vid-controls-right">
      <select id="v-aspect" class="v-select" aria-label="Aspect ratio">
        <option value="16:9">16:9 Landscape</option>
        <option value="9:16">9:16 Vertical</option>
        <option value="1:1">1:1 Square</option>
      </select>
      <button id="v-export" type="button" class="v-btn" title="Export storyboard JSON">↓ Export</button>
      <button id="v-props-btn" type="button" class="v-btn" data-active="true" title="Toggle scenes & properties">⚙ Scenes</button>
    </div>
  </header>

  <div class="vid-main">
    <div class="vid-stage-col">
      <div id="v-stage" class="vid-stage" data-aspect="16:9">
        <div id="v-scene-bg" class="vid-scene-bg"></div>
        <div id="v-scene-content" class="vid-scene-content">
          <span id="v-kicker" class="vid-kicker"></span>
          <h1 id="v-headline" class="vid-headline"></h1>
          <p id="v-sub" class="vid-sub"></p>
        </div>
        <div id="v-scene-badge" class="vid-scene-badge">Scene 1</div>
      </div>

      <div class="vid-timeline-strip" id="v-timeline"></div>
    </div>

    <aside id="v-props" class="vid-props">
      <div class="vid-props-head">
        <strong>Scene Inspector</strong>
        <button id="v-add-scene" type="button" class="v-btn">+ Scene</button>
      </div>
      <label class="v-field"><span>Kicker</span><input id="s-kicker" /></label>
      <label class="v-field"><span>Headline</span><input id="s-headline" /></label>
      <label class="v-field"><span>Subtitle</span><textarea id="s-sub" rows="2"></textarea></label>
      <label class="v-field"><span>Duration (seconds)</span><input id="s-dur" type="number" min="1" max="30" /></label>
      <label class="v-field"><span>Accent</span><input id="s-accent" type="color" /></label>
      <label class="v-field"><span>Transition</span>
        <select id="s-anim">
          <option value="rise">Smooth Rise</option>
          <option value="zoom">Kinetic Zoom</option>
          <option value="slide">Editorial Slide</option>
        </select>
      </label>
    </aside>
  </div>

  <div class="vid-bottom-dock">
    <button id="v-comment-btn" type="button" class="v-btn" title="Comment">💬</button>
    <button id="v-ask-karli" type="button" class="v-ask-btn">✦ Ask Karli</button>
  </div>

  <div class="vid-scrubber-bar">
    <input id="v-scrubber" type="range" min="0" max="1500" value="0" aria-label="Playhead" />
  </div>
</div>

<style>
  body { padding: 0; overflow: hidden; }
  .vid-root { display: flex; flex-direction: column; height: 100vh; position: relative; }
  .vid-topbar { height: 46px; padding: 0 14px; border-bottom: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .vid-controls-left, .vid-controls-right { display: flex; align-items: center; gap: 6px; }
  .v-btn, .v-select { height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  .v-btn[data-active="true"] { border-color: #0e9f84; color: #18b89b; }
  .v-time { font-family: ui-monospace, monospace; font-size: 12px; color: var(--muted); padding: 0 6px; }
  .vid-main { flex: 1; display: flex; min-height: 0; overflow: hidden; }
  .vid-stage-col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; padding: 20px 24px 72px; overflow: auto; }
  .vid-stage { position: relative; width: min(760px, 100%); aspect-ratio: 16 / 9; border-radius: 16px; border: 1px solid var(--border); overflow: hidden; display: flex; align-items: center; justify-content: center; background: #0d0f12; color: #ffffff; }
  .vid-stage[data-aspect="9:16"] { width: 290px; aspect-ratio: 9 / 16; }
  .vid-stage[data-aspect="1:1"] { width: 420px; aspect-ratio: 1 / 1; }
  .vid-scene-bg { position: absolute; inset: 0; opacity: 0.42; transition: background 300ms ease; }
  .vid-scene-content { position: relative; z-index: 2; text-align: center; padding: 32px; max-width: 88%; display: flex; flex-direction: column; gap: 10px; }
  .vid-kicker { font-size: 11.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; }
  .vid-headline { margin: 0; font-size: clamp(22px, 4vw, 42px); font-weight: 700; letter-spacing: -0.035em; line-height: 1.08; }
  .vid-sub { margin: 0; font-size: 15px; opacity: 0.82; line-height: 1.5; }
  .vid-scene-badge { position: absolute; top: 12px; left: 12px; z-index: 3; font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: rgba(0,0,0,0.45); color: #fff; }
  .vid-timeline-strip { display: flex; gap: 6px; width: min(760px, 100%); overflow-x: auto; }
  .v-clip { flex: 1; min-width: 110px; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--text); text-align: left; cursor: pointer; font: inherit; }
  .v-clip[data-active="true"] { border-color: #18b89b; box-shadow: inset 0 0 0 1px #18b89b; }
  .v-clip-name { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .v-clip-dur { font-size: 10.5px; color: var(--muted); }
  .vid-props { width: 258px; border-left: 1px solid var(--border); background: var(--surface); padding: 14px; display: flex; flex-direction: column; gap: 10px; overflow-y: auto; }
  .vid-props[hidden] { display: none; }
  .vid-props-head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; }
  .v-field { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: var(--muted); }
  .v-field input, .v-field textarea, .v-field select { padding: 7px 9px; border-radius: 8px; border: 1px solid var(--border); background: var(--subtle); color: var(--text); font: inherit; font-size: 12.5px; }
  .vid-bottom-dock { position: fixed; bottom: 26px; left: 50%; transform: translateX(-50%); z-index: 40; display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); box-shadow: 0 10px 26px rgba(0,0,0,0.28); }
  .v-ask-btn { height: 30px; padding: 0 12px; border-radius: 8px; border: none; background: #0e9f84; color: #fff; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
  .vid-scrubber-bar { position: fixed; bottom: 0; left: 0; right: 0; height: 22px; background: var(--surface); border-top: 1px solid var(--border); display: flex; align-items: center; padding: 0 12px; z-index: 35; }
  .vid-scrubber-bar input { width: 100%; accent-color: #18b89b; cursor: pointer; }
</style>

<script>
(function () {
  var defaultScenes = [
    { id: "sc1", kicker: "INTRODUCING", headline: ${JSON.stringify(title || "Launch Clip")}, sub: "Built live with Karli Video Editing & real-time team review.", duration: 5, accent: "#18b89b", anim: "rise" },
    { id: "sc2", kicker: "THE SHIFT", headline: "One Studio. Every Format.", sub: "Whiteboards, Docs, Sheets, Designs, Data & Motion — all synced live.", duration: 5, accent: "#2563eb", anim: "zoom" },
    { id: "sc3", kicker: "START NOW", headline: "Ship Faster Together.", sub: "Invite your team in one click and iterate live with Karli.", duration: 5, accent: "#7c3aed", anim: "slide" }
  ];

  var playing = false;
  var loop = true;
  var currentSec = 0;
  var lastTick = 0;

  function getVideoState() {
    var st = window.karliArtifact.getState();
    var scenes = Array.isArray(st.scenes) && st.scenes.length ? st.scenes : defaultScenes;
    var activeSceneId = st.activeSceneId && scenes.some(function (s) { return s.id === st.activeSceneId; })
      ? st.activeSceneId
      : scenes[0].id;
    return { scenes: scenes, activeSceneId: activeSceneId, aspect: st.aspect || "16:9" };
  }

  function save(patch) {
    var cur = getVideoState();
    window.karliArtifact.setState(Object.assign({}, cur, patch));
  }

  function totalDuration(scenes) {
    return Math.max(1, scenes.reduce(function (sum, s) { return sum + Math.max(1, Number(s.duration || 4)); }, 0));
  }

  function fmt(sec) {
    var s = Math.floor(sec);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  function resolveSceneAt(scenes, t) {
    var acc = 0;
    for (var i = 0; i < scenes.length; i++) {
      var d = Math.max(1, Number(scenes[i].duration || 4));
      if (t <= acc + d || i === scenes.length - 1) {
        return { scene: scenes[i], index: i, localProgress: Math.min(1, Math.max(0, (t - acc) / d)) };
      }
      acc += d;
    }
    return { scene: scenes[0], index: 0, localProgress: 0 };
  }

  function renderStage() {
    var vs = getVideoState();
    var total = totalDuration(vs.scenes);
    var resolved = resolveSceneAt(vs.scenes, currentSec);
    var sc = resolved.scene;
    var p = resolved.localProgress;
    var enter = Math.min(1, p * 4);

    document.getElementById("v-stage").setAttribute("data-aspect", vs.aspect);
    document.getElementById("v-aspect").value = vs.aspect;
    document.getElementById("v-time").textContent = fmt(currentSec) + " / " + fmt(total);
    var scrub = document.getElementById("v-scrubber");
    scrub.max = String(Math.round(total * 100));
    scrub.value = String(Math.round(currentSec * 100));

    document.getElementById("v-scene-bg").style.background =
      "radial-gradient(circle at 50% 35%, " + (sc.accent || "#18b89b") + " 0%, transparent 68%)";
    document.getElementById("v-kicker").style.color = sc.accent || "#18b89b";
    document.getElementById("v-kicker").textContent = sc.kicker || "";
    document.getElementById("v-headline").textContent = sc.headline || "";
    document.getElementById("v-sub").textContent = sc.sub || "";
    document.getElementById("v-scene-badge").textContent = "Scene " + (resolved.index + 1) + " · " + sc.duration + "s";

    var content = document.getElementById("v-scene-content");
    content.style.opacity = String(0.25 + enter * 0.75);
    if (sc.anim === "zoom") {
      content.style.transform = "scale(" + (0.9 + enter * 0.1) + ")";
    } else if (sc.anim === "slide") {
      content.style.transform = "translateX(" + ((1 - enter) * 28) + "px)";
    } else {
      content.style.transform = "translateY(" + ((1 - enter) * 22) + "px)";
    }
  }

  function renderAll() {
    var vs = getVideoState();
    renderStage();

    var tl = document.getElementById("v-timeline");
    tl.innerHTML = "";
    var offset = 0;
    vs.scenes.forEach(function (sc, idx) {
      var startAt = offset;
      offset += Math.max(1, Number(sc.duration || 4));
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v-clip";
      btn.setAttribute("data-active", sc.id === vs.activeSceneId ? "true" : "false");
      btn.innerHTML = '<div class="v-clip-name">' + (idx + 1) + '. ' + (sc.headline || "Scene") + '</div><div class="v-clip-dur">' + sc.duration + 's · ' + sc.anim + '</div>';
      btn.addEventListener("click", function () {
        currentSec = startAt + 0.05;
        save({ activeSceneId: sc.id });
        renderAll();
      });
      tl.appendChild(btn);
    });

    var active = vs.scenes.find(function (s) { return s.id === vs.activeSceneId; }) || vs.scenes[0];
    if (document.activeElement !== document.getElementById("s-kicker")) document.getElementById("s-kicker").value = active.kicker || "";
    if (document.activeElement !== document.getElementById("s-headline")) document.getElementById("s-headline").value = active.headline || "";
    if (document.activeElement !== document.getElementById("s-sub")) document.getElementById("s-sub").value = active.sub || "";
    document.getElementById("s-dur").value = String(active.duration || 5);
    document.getElementById("s-accent").value = active.accent || "#18b89b";
    document.getElementById("s-anim").value = active.anim || "rise";
  }

  function tick(ts) {
    if (playing) {
      var dt = lastTick ? (ts - lastTick) / 1000 : 0;
      lastTick = ts;
      var total = totalDuration(getVideoState().scenes);
      currentSec += dt;
      if (currentSec >= total) {
        if (loop) {
          currentSec = 0;
        } else {
          currentSec = total;
          playing = false;
          document.getElementById("v-play").textContent = "▶";
        }
      }
      renderStage();
    } else {
      lastTick = 0;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  function patchActiveScene(patch) {
    var vs = getVideoState();
    var next = vs.scenes.map(function (s) { return s.id === vs.activeSceneId ? Object.assign({}, s, patch) : s; });
    save({ scenes: next });
    renderAll();
  }

  document.getElementById("v-play").addEventListener("click", function () {
    playing = !playing;
    document.getElementById("v-play").textContent = playing ? "⏸" : "▶";
  });
  document.getElementById("v-restart").addEventListener("click", function () { currentSec = 0; renderStage(); });
  document.getElementById("v-loop").addEventListener("click", function (e) {
    loop = !loop;
    e.currentTarget.setAttribute("data-active", loop ? "true" : "false");
  });
  document.getElementById("v-mute").addEventListener("click", function (e) {
    e.currentTarget.textContent = e.currentTarget.textContent === "🔇" ? "🔊" : "🔇";
  });
  document.getElementById("v-scrubber").addEventListener("input", function (e) {
    currentSec = Number(e.target.value) / 100;
    renderStage();
  });
  document.getElementById("v-aspect").addEventListener("change", function (e) { save({ aspect: e.target.value }); renderStage(); });
  document.getElementById("v-props-btn").addEventListener("click", function (e) {
    var p = document.getElementById("v-props");
    p.hidden = !p.hidden;
    e.currentTarget.setAttribute("data-active", p.hidden ? "false" : "true");
  });
  document.getElementById("v-add-scene").addEventListener("click", function () {
    var vs = getVideoState();
    var sc = { id: "sc" + Date.now(), kicker: "NEW SCENE", headline: "Scene " + (vs.scenes.length + 1), sub: "Edit copy & timing.", duration: 4, accent: "#18b89b", anim: "rise" };
    save({ scenes: vs.scenes.concat([sc]), activeSceneId: sc.id });
    renderAll();
  });

  document.getElementById("s-kicker").addEventListener("input", function (e) { patchActiveScene({ kicker: e.target.value }); });
  document.getElementById("s-headline").addEventListener("input", function (e) { patchActiveScene({ headline: e.target.value }); });
  document.getElementById("s-sub").addEventListener("input", function (e) { patchActiveScene({ sub: e.target.value }); });
  document.getElementById("s-dur").addEventListener("change", function (e) { patchActiveScene({ duration: Math.max(1, Number(e.target.value)) }); });
  document.getElementById("s-accent").addEventListener("input", function (e) { patchActiveScene({ accent: e.target.value }); });
  document.getElementById("s-anim").addEventListener("change", function (e) { patchActiveScene({ anim: e.target.value }); });

  document.getElementById("v-export").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(getVideoState(), null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "video-storyboard.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("v-ask-karli").addEventListener("click", function () {
    window.karliArtifact.sendToKarli("Generate a punchy 20-second multi-scene video storyboard for '" + ${JSON.stringify(title)} + "' with crisp headlines and transitions.");
  });

  window.karliArtifact.subscribe(renderAll);
  renderAll();
})();
</script>`;
}

import { tokensToCssVars, type DesignBoard, type DesignTokens } from "@karli/design";

const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const BASE_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  min-height: 100%;
  background: var(--ds-board-bg, var(--ds-bg, #ffffff));
  color: var(--ds-ink, #14161a);
  font-family: var(--ds-font-body, -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
#karli-design-root {
  width: 100%;
  min-height: 100%;
  position: relative;
}
.kd-edit-active [data-kd-editable="1"] {
  cursor: text;
  border-radius: 4px;
  transition: outline-color 120ms ease, background-color 120ms ease;
}
.kd-edit-active [data-kd-editable="1"]:hover {
  outline: 1.5px dashed rgba(14, 159, 132, 0.55);
  outline-offset: 2px;
}
.kd-edit-active [data-kd-editable="1"]:focus {
  outline: 2px solid #0e9f84;
  outline-offset: 2px;
  background: rgba(14, 159, 132, 0.06);
}
.kd-inspect-active * {
  cursor: crosshair !important;
}
.kd-inspect-hover {
  outline: 1.5px solid #257de0 !important;
  outline-offset: 1px;
}
.kd-inspect-selected {
  outline: 2px solid #0e9f84 !important;
  outline-offset: 2px;
}
`;

function safeScriptText(s: string): string {
  return s.replace(/<\/(script)/gi, "<\\/$1");
}

function buildBridgeScript(boardId: string, initialMode: "view" | "edit" | "inspect" | "play"): string {
  return `
(function() {
  var BOARD_ID = ${JSON.stringify(boardId)};
  var mode = ${JSON.stringify(initialMode)};
  var errors = [];
  var editTimer = null;
  var hoveredEl = null;
  var selectedEl = null;
  var EDITABLE_TAGS = { H1:1, H2:1, H3:1, H4:1, H5:1, H6:1, P:1, SPAN:1, A:1, BUTTON:1, LI:1, LABEL:1, TD:1, TH:1, FIGCAPTION:1, BLOCKQUOTE:1, SMALL:1, STRONG:1, EM:1 };

  function post(type, extra) {
    try {
      var msg = Object.assign({ __karliDesign: 1, boardId: BOARD_ID, type: type }, extra || {});
      window.parent.postMessage(msg, "*");
    } catch (_) {}
  }

  window.addEventListener("error", function(ev) {
    var text = ev && ev.message ? String(ev.message) : "Script error";
    errors.push(text);
    scheduleReport();
  });
  window.addEventListener("unhandledrejection", function(ev) {
    var reason = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : "Unhandled rejection";
    errors.push(reason);
    scheduleReport();
  });

  function shortSelector(el) {
    if (!el || el.nodeType !== 1) return "";
    var tag = el.tagName.toLowerCase();
    if (el.id) return tag + "#" + el.id;
    var cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/).filter(function(c){ return c && c.indexOf("kd-") !== 0; }).slice(0, 2) : [];
    return cls.length ? tag + "." + cls.join(".") : tag;
  }

  function isLeafText(el) {
    if (!el || el.nodeType !== 1 || !EDITABLE_TAGS[el.tagName]) return false;
    var text = (el.textContent || "").trim();
    if (!text) return false;
    for (var i = 0; i < el.children.length; i++) {
      var child = el.children[i];
      if (!EDITABLE_TAGS[child.tagName] && child.tagName !== "BR") return false;
      if (child.children && child.children.length > 0) return false;
    }
    return true;
  }

  function applyMode(nextMode) {
    mode = nextMode || "view";
    document.documentElement.classList.toggle("kd-edit-active", mode === "edit");
    document.documentElement.classList.toggle("kd-inspect-active", mode === "inspect");
    if (hoveredEl) { hoveredEl.classList.remove("kd-inspect-hover"); hoveredEl = null; }
    if (mode !== "inspect" && selectedEl) { selectedEl.classList.remove("kd-inspect-selected"); selectedEl = null; }
    var root = document.getElementById("karli-design-root");
    if (!root) return;
    var all = root.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (mode === "edit" && isLeafText(el)) {
        el.setAttribute("data-kd-editable", "1");
        el.setAttribute("contenteditable", "true");
        el.setAttribute("spellcheck", "false");
      } else {
        el.removeAttribute("data-kd-editable");
        el.removeAttribute("contenteditable");
        el.removeAttribute("spellcheck");
      }
    }
  }

  function cleanRootHtml() {
    var root = document.getElementById("karli-design-root");
    if (!root) return "";
    var clone = root.cloneNode(true);
    var els = clone.querySelectorAll("[data-kd-editable],[contenteditable],[spellcheck],.kd-inspect-hover,.kd-inspect-selected");
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      el.removeAttribute("data-kd-editable");
      el.removeAttribute("contenteditable");
      el.removeAttribute("spellcheck");
      el.classList.remove("kd-inspect-hover");
      el.classList.remove("kd-inspect-selected");
    }
    return clone.innerHTML;
  }

  document.addEventListener("input", function() {
    if (mode !== "edit") return;
    if (editTimer) clearTimeout(editTimer);
    editTimer = setTimeout(function() {
      post("htmlChanged", { html: cleanRootHtml() });
    }, 220);
  }, true);

  document.addEventListener("keydown", function(ev) {
    if (ev.key === "Escape" && (mode === "edit" || mode === "inspect")) {
      post("escape");
    }
  }, true);

  document.addEventListener("mouseover", function(ev) {
    if (mode !== "inspect") return;
    var target = ev.target;
    if (!target || target.nodeType !== 1 || target.id === "karli-design-root" || target === document.body || target === document.documentElement) return;
    if (hoveredEl && hoveredEl !== target) hoveredEl.classList.remove("kd-inspect-hover");
    hoveredEl = target;
    hoveredEl.classList.add("kd-inspect-hover");
  }, true);

  document.addEventListener("mouseout", function() {
    if (mode !== "inspect") return;
    if (hoveredEl) { hoveredEl.classList.remove("kd-inspect-hover"); hoveredEl = null; }
  }, true);

  document.addEventListener("click", function(ev) {
    var target = ev.target;
    if (!target || target.nodeType !== 1) return;

    if (mode === "inspect") {
      ev.preventDefault();
      ev.stopPropagation();
      if (selectedEl) selectedEl.classList.remove("kd-inspect-selected");
      selectedEl = target;
      selectedEl.classList.add("kd-inspect-selected");
      post("elementPicked", {
        tag: target.tagName.toLowerCase(),
        text: (target.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 80),
        selector: shortSelector(target)
      });
      return;
    }

    if (mode === "edit") {
      var a = target.closest ? target.closest("a") : null;
      if (a) ev.preventDefault();
      return;
    }

    // Prototype navigation links: data-nav="boardId" or href="#artboard-boardId"
    var navEl = target.closest ? target.closest("[data-nav], a[href^='#artboard-']") : null;
    if (navEl) {
      ev.preventDefault();
      var dest = navEl.getAttribute("data-nav");
      if (!dest) {
        var href = navEl.getAttribute("href") || "";
        if (href.indexOf("#artboard-") === 0) dest = href.slice("#artboard-".length);
      }
      if (dest) post("nav", { target: dest.trim() });
    }
  }, true);

  var reportTimer = null;
  function scheduleReport() {
    if (reportTimer) clearTimeout(reportTimer);
    reportTimer = setTimeout(sendReport, 180);
  }

  function sendReport() {
    var root = document.getElementById("karli-design-root");
    var navEls = root ? root.querySelectorAll("[data-nav], a[href^='#artboard-']") : [];
    var navTargets = [];
    for (var i = 0; i < navEls.length; i++) {
      var d = navEls[i].getAttribute("data-nav") || (navEls[i].getAttribute("href") || "").replace(/^#artboard-/, "");
      if (d && navTargets.indexOf(d) === -1) navTargets.push(d);
    }
    var overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
    var overflowY = document.documentElement.scrollHeight > document.documentElement.clientHeight + 4;
    var textPreview = root ? (root.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 220) : "";
    post("report", {
      status: errors.length > 0 ? "error" : "ok",
      errors: errors.slice(0, 6),
      overflowX: overflowX,
      overflowY: overflowY,
      navTargets: navTargets,
      textPreview: textPreview
    });
  }

  window.addEventListener("message", function(ev) {
    var d = ev.data;
    if (!d || d.__karliDesign !== 1) return;
    if (d.type === "setMode") {
      applyMode(d.mode);
    } else if (d.type === "setTokens" && typeof d.css === "string") {
      var el = document.getElementById("karli-design-tokens");
      if (el) el.textContent = d.css;
    } else if (d.type === "requestReport") {
      sendReport();
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function() {
      applyMode(mode);
      scheduleReport();
    });
  } else {
    applyMode(mode);
    scheduleReport();
  }
})();
`;
}

/** Builds a sealed sandboxed HTML document for one live artboard iframe. */
export function buildArtboardSrcDoc(
  board: DesignBoard,
  tokens: DesignTokens,
  sharedCss: string,
  initialMode: "view" | "edit" | "inspect" | "play" = "view",
): string {
  const boardBgVar = board.background ? `:root { --ds-board-bg: ${board.background}; }` : "";
  const tokenCss = `${tokensToCssVars(tokens)}\n${boardBgVar}`;
  const safeHtml = board.html || "";
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<style id="karli-design-tokens">${tokenCss}</style>`,
    `<style>${BASE_CSS}</style>`,
    sharedCss ? `<style id="karli-design-shared">${sharedCss}</style>` : "",
    board.css ? `<style id="karli-design-board">${board.css}</style>` : "",
    "</head>",
    "<body>",
    `<div id="karli-design-root">${safeHtml}</div>`,
    `<script>${safeScriptText(buildBridgeScript(board.id, initialMode))}</script>`,
    "</body>",
    "</html>",
  ].join("");
}

/** Builds a clean standalone downloadable HTML file for exporting an artboard. */
export function buildExportArtboardHtml(
  board: DesignBoard,
  tokens: DesignTokens,
  sharedCss: string,
): string {
  const title = board.title.replace(/[<>&"]/g, "");
  const boardBgVar = board.background ? `:root { --ds-board-bg: ${board.background}; }` : "";
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${title}</title>`,
    `<style>${tokensToCssVars(tokens)}\n${boardBgVar}\n*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0;min-height:100%;background:var(--ds-board-bg,var(--ds-bg,#fff));color:var(--ds-ink,#14161a);font-family:var(--ds-font-body,system-ui,sans-serif)}</style>`,
    sharedCss ? `<style>${sharedCss}</style>` : "",
    board.css ? `<style>${board.css}</style>` : "",
    "</head>",
    "<body>",
    board.html,
    "</body>",
    "</html>",
  ].join("\n");
}

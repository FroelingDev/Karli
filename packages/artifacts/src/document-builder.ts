import type { Artifact } from "@karli/protocol";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function buildBridgeScript(artifactId: string, initialState: Record<string, unknown>): string {
  return `
<script>
(function () {
  var ARTIFACT_ID = ${safeInlineJson(artifactId)};
  var state = ${safeInlineJson(initialState)};
  var listeners = [];
  var collabListeners = [];
  var collaborators = [];
  var customAgent = null;
  var lastCursorSent = 0;

  function post(msg) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(msg, "*");
    } else if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    }
  }

  function formatConsoleArg(arg) {
    if (typeof arg === "string") return arg;
    if (arg instanceof Error) return arg.stack || arg.message || String(arg);
    try { return JSON.stringify(arg); } catch (_) { return String(arg); }
  }

  ["log", "info", "warn", "error"].forEach(function (level) {
    var orig = console[level];
    console[level] = function () {
      try {
        var parts = [];
        for (var i = 0; i < arguments.length; i++) parts.push(formatConsoleArg(arguments[i]));
        post({
          type: "karli:artifact:runtime-log",
          artifactId: ARTIFACT_ID,
          level: level,
          text: parts.join(" ").slice(0, 1200)
        });
      } catch (_) {}
      if (orig) return orig.apply(console, arguments);
    };
  });

  window.addEventListener("error", function (ev) {
    var err = ev && ev.error;
    post({
      type: "karli:artifact:runtime-error",
      artifactId: ARTIFACT_ID,
      message: String((ev && ev.message) || (err && err.message) || "Runtime error").slice(0, 600),
      line: typeof ev.lineno === "number" ? ev.lineno : undefined,
      col: typeof ev.colno === "number" ? ev.colno : undefined,
      stack: err && err.stack ? String(err.stack).slice(0, 1200) : undefined
    });
  });

  window.addEventListener("unhandledrejection", function (ev) {
    var reason = ev && ev.reason;
    var msg = reason && reason.message ? String(reason.message) : String(reason || "Unhandled promise rejection");
    post({
      type: "karli:artifact:runtime-error",
      artifactId: ARTIFACT_ID,
      message: msg.slice(0, 600),
      stack: reason && reason.stack ? String(reason.stack).slice(0, 1200) : undefined
    });
  });

  function renderRemoteCursors() {
    var layer = document.getElementById("__karli-collab-cursors");
    if (!layer && document.body) {
      layer = document.createElement("div");
      layer.id = "__karli-collab-cursors";
      layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:99999;overflow:hidden;";
      document.body.appendChild(layer);
    }
    if (!layer) return;
    layer.innerHTML = "";
    collaborators.forEach(function (c) {
      if (!c || !c.cursor || typeof c.cursor.x !== "number" || typeof c.cursor.y !== "number") return;
      var tag = document.createElement("div");
      tag.style.cssText = "position:absolute;transform:translate(" + Math.round(c.cursor.x * window.innerWidth) + "px," + Math.round(c.cursor.y * window.innerHeight) + "px);transition:transform 90ms linear;display:flex;align-items:center;gap:4px;";
      var dot = document.createElement("span");
      dot.style.cssText = "width:9px;height:9px;border-radius:999px;background:" + (c.color || "#0e9f84") + ";box-shadow:0 0 0 2px rgba(255,255,255,0.85);";
      var lbl = document.createElement("span");
      lbl.textContent = c.name || "Teammate";
      lbl.style.cssText = "font:600 11px/1.2 -apple-system,BlinkMacSystemFont,sans-serif;padding:2px 7px;border-radius:999px;background:" + (c.color || "#0e9f84") + ";color:#fff;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.2);";
      tag.appendChild(dot);
      tag.appendChild(lbl);
      layer.appendChild(tag);
    });
  }

  function defaultSnapshot() {
    var nodes = Array.from(document.querySelectorAll("button, input, textarea, select, [data-karli-control]"));
    return nodes.slice(0, 100).map(function (el, idx) {
      var label = el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || el.tagName.toLowerCase();
      return {
        ref: "c" + (idx + 1),
        component: el.tagName.toLowerCase(),
        label: String(label).trim().slice(0, 80),
        value: "value" in el ? el.value : undefined,
        checked: "checked" in el ? el.checked : undefined,
        actions: el.tagName === "BUTTON" ? ["press"] : ["setValue"]
      };
    });
  }

  window.karliArtifact = {
    id: ARTIFACT_ID,
    getState: function () { return Object.assign({}, state); },
    setState: function (patch) {
      state = Object.assign({}, state, patch);
      listeners.forEach(function (fn) { try { fn(state); } catch (e) {} });
      post({ type: "karli:artifact:state-change", artifactId: ARTIFACT_ID, uiState: state });
    },
    subscribe: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (l) { return l !== fn; }); };
    },
    getCollaborators: function () { return collaborators.slice(); },
    onCollaboratorsChange: function (fn) {
      collabListeners.push(fn);
      try { fn(collaborators.slice()); } catch (e) {}
      return function () { collabListeners = collabListeners.filter(function (l) { return l !== fn; }); };
    },
    emitCursor: function (x, y, section) {
      post({ type: "karli:artifact:cursor", artifactId: ARTIFACT_ID, x: x, y: y, section: section });
    },
    sendToKarli: function (text) {
      post({ type: "karli:artifact:prompt", artifactId: ARTIFACT_ID, text: String(text) });
    },
    registerAgent: function (agent) {
      customAgent = agent;
    }
  };

  window.addEventListener("message", async function (event) {
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "karli:host:hydrate" && data.artifactId === ARTIFACT_ID) {
      state = Object.assign({}, data.uiState || {});
      listeners.forEach(function (fn) { try { fn(state); } catch (e) {} });
    }
    if (data.type === "karli:host:collaborators" && data.artifactId === ARTIFACT_ID) {
      collaborators = Array.isArray(data.collaborators) ? data.collaborators : [];
      collabListeners.forEach(function (fn) { try { fn(collaborators.slice()); } catch (e) {} });
      renderRemoteCursors();
    }
    if (data.type === "karli:host:agent-call" && data.artifactId === ARTIFACT_ID) {
      try {
        var agent = customAgent || window.agent;
        var result;
        if (agent && typeof agent[data.method] === "function") {
          result = await agent[data.method](data.args);
        } else if (data.method === "snapshot") {
          result = defaultSnapshot();
        } else {
          throw new Error("Method " + data.method + " is not available in this artifact");
        }
        post({
          type: "karli:artifact:agent-response",
          artifactId: ARTIFACT_ID,
          requestId: data.requestId,
          ok: true,
          result: result
        });
      } catch (err) {
        post({
          type: "karli:artifact:agent-response",
          artifactId: ARTIFACT_ID,
          requestId: data.requestId,
          ok: false,
          error: err && err.message ? err.message : String(err)
        });
      }
    }
  });

  window.addEventListener("DOMContentLoaded", function () {
    post({ type: "karli:artifact:ready", artifactId: ARTIFACT_ID });
    renderRemoteCursors();
  });

  document.addEventListener("pointermove", function (e) {
    var now = Date.now();
    if (now - lastCursorSent < 120) return;
    lastCursorSent = now;
    if (window.innerWidth > 0 && window.innerHeight > 0) {
      post({
        type: "karli:artifact:cursor",
        artifactId: ARTIFACT_ID,
        x: Math.max(0, Math.min(1, e.clientX / window.innerWidth)),
        y: Math.max(0, Math.min(1, e.clientY / window.innerHeight))
      });
    }
  });

  function emitSelection() {
    var sel = window.getSelection ? String(window.getSelection()).trim() : "";
    post({ type: "karli:artifact:text-select", artifactId: ARTIFACT_ID, text: sel.slice(0, 800) });
  }
  document.addEventListener("mouseup", function () { setTimeout(emitSelection, 10); });
  document.addEventListener("keyup", function () { setTimeout(emitSelection, 10); });
})();
</script>`;
}

const BASE_STYLES = `
<style>
  :root {
    --bg: #f7f8fa;
    --surface: #ffffff;
    --subtle: #eef0f4;
    --border: rgba(15, 18, 26, 0.1);
    --text: #14161a;
    --muted: #5c6270;
    --accent: #0e9f84;
    --accent-fg: #ffffff;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #111215;
      --surface: #1b1d22;
      --subtle: #23252c;
      --border: rgba(255, 255, 255, 0.09);
      --text: #f3f4f6;
      --muted: #9aa0ac;
      --accent: #18b89b;
      --accent-fg: #0b1613;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 24px;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  pre {
    margin: 0;
    padding: 16px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    overflow: auto;
    font-family: "SF Mono", "JetBrains Mono", ui-monospace, monospace;
    font-size: 13px;
  }
  code {
    font-family: "SF Mono", "JetBrains Mono", ui-monospace, monospace;
    font-size: 0.9em;
  }
</style>`;

function renderInlineMarkdown(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code style="padding:2px 5px;border-radius:5px;background:var(--subtle);">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

function renderRichMarkdownHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inCode = false;
  let codeBuf: string[] = [];
  let inList = false;
  let taskIdx = 0;

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      closeList();
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1]!.length;
      out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2]!)}</h${level}>`);
      continue;
    }

    const taskMatch = /^[-*]\s+\[( |x|X)\]\s+(.+)$/.exec(trimmed);
    if (taskMatch) {
      if (!inList) {
        out.push('<ul class="md-list md-checklist">');
        inList = true;
      }
      const checked = taskMatch[1]!.toLowerCase() === "x";
      const idx = taskIdx++;
      out.push(
        `<li><label class="md-check-row"><input type="checkbox" data-md-task="${idx}" ${checked ? "checked" : ""} /><span>${renderInlineMarkdown(taskMatch[2]!)}</span></label></li>`,
      );
      continue;
    }

    const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      if (!inList) {
        out.push('<ul class="md-list">');
        inList = true;
      }
      out.push(`<li>${renderInlineMarkdown(bulletMatch[1]!)}</li>`);
      continue;
    }

    const quoteMatch = /^>\s+(.+)$/.exec(trimmed);
    if (quoteMatch) {
      closeList();
      out.push(`<blockquote>${renderInlineMarkdown(quoteMatch[1]!)}</blockquote>`);
      continue;
    }

    closeList();
    out.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
  }

  closeList();
  if (inCode && codeBuf.length > 0) {
    out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
  }
  return out.join("\n");
}

/** Renders a clean mobile/web fallback view for native studio uiState when sourceCode is empty. */
function renderNativeStudioFallback(artifact: Artifact): string | null {
  const st = artifact.uiState ?? {};

  // Docs studio
  if (Array.isArray(st.docTabs) && st.docTabs.length > 0) {
    const tabs = st.docTabs as Array<{ id?: string; title?: string; html?: string }>;
    const active = tabs.find((t) => t.id === st.activeDocTabId) ?? tabs[0]!;
    return `<article style="max-width:700px;margin:0 auto 64px;"><h1 style="font-size:28px;letter-spacing:-0.03em;margin:0 0 16px;">${escapeHtml(active.title || artifact.title)}</h1><div>${active.html || ""}</div></article>`;
  }

  // Design studio
  if (typeof st.design === "object" && st.design !== null) {
    const design = st.design as {
      order?: string[];
      boards?: Record<string, { title?: string; w?: number; h?: number; html?: string; css?: string; background?: string }>;
    };
    const ids = Array.isArray(design.order) ? design.order : Object.keys(design.boards ?? {});
    const cards = ids
      .map((id) => design.boards?.[id])
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
      .map(
        (b) => `<section style="margin:0 auto 24px;max-width:960px;border:1px solid var(--border);border-radius:14px;overflow:hidden;background:var(--surface);">
          <div style="padding:10px 14px;border-bottom:1px solid var(--border);font-size:12.5px;font-weight:600;display:flex;justify-content:space-between;">
            <span>${escapeHtml(b.title || "Artboard")}</span>
            <span style="color:var(--muted);font-weight:400;">${b.w ?? 1280}×${b.h ?? 820}</span>
          </div>
          ${b.css ? `<style>${b.css}</style>` : ""}
          <div style="background:${escapeHtml(b.background || "#ffffff")};color:#14161a;overflow:auto;">${b.html || ""}</div>
        </section>`,
      )
      .join("");
    if (cards) return cards;
  }

  // Sheets studio
  if (typeof st.workbook === "object" && st.workbook !== null) {
    const wb = st.workbook as {
      sheets?: Array<{ name?: string; cells?: Record<string, { v?: unknown; f?: string }> }>;
    };
    const sh = wb.sheets?.[0];
    if (sh?.cells) {
      let maxR = 0;
      let maxC = 0;
      const entries = Object.entries(sh.cells);
      for (const [k] of entries) {
        const [r, c] = k.split(":").map(Number);
        if (Number.isInteger(r) && Number.isInteger(c)) {
          maxR = Math.max(maxR, Math.min(r!, 100));
          maxC = Math.max(maxC, Math.min(c!, 20));
        }
      }
      if (entries.length > 0) {
        const rowsHtml: string[] = [];
        for (let r = 0; r <= maxR; r++) {
          const cellsHtml: string[] = [];
          for (let c = 0; c <= maxC; c++) {
            const rec = sh.cells[`${r}:${c}`];
            const val = rec?.v !== undefined ? String(rec.v) : rec?.f ?? "";
            const tag = r === 0 ? "th" : "td";
            cellsHtml.push(`<${tag} style="padding:7px 10px;border:1px solid var(--border);text-align:left;white-space:nowrap;">${escapeHtml(val)}</${tag}>`);
          }
          rowsHtml.push(`<tr>${cellsHtml.join("")}</tr>`);
        }
        return `<div style="overflow:auto;border-radius:12px;border:1px solid var(--border);background:var(--surface);"><table style="border-collapse:collapse;width:100%;font-size:13px;">${rowsHtml.join("")}</table></div>`;
      }
    }
  }

  // Data dashboard studio
  if (typeof st.dashboard === "object" && st.dashboard !== null) {
    const dash = st.dashboard as { files?: Record<string, { text?: string }>; meta?: { title?: string } };
    const indexHtml = dash.files?.["index.html"]?.text;
    if (indexHtml) return indexHtml;
    return `<div style="max-width:720px;margin:0 auto;"><h1>${escapeHtml(dash.meta?.title || artifact.title)}</h1><p style="color:var(--muted);">Open on Karli Desktop for live interactive Data charts.</p></div>`;
  }

  // Slides studio
  if (typeof st.deck === "object" && st.deck !== null) {
    const deck = st.deck as { css?: string; slides?: Array<{ id?: string; html?: string }> };
    if (Array.isArray(deck.slides) && deck.slides.length > 0) {
      return `${deck.css ? `<style>${deck.css}</style>` : ""}${deck.slides
        .map(
          (sl, i) =>
            `<div style="margin:0 auto 20px;max-width:900px;border:1px solid var(--border);border-radius:14px;padding:24px;background:var(--surface);"><div style="font-size:11px;color:var(--muted);margin-bottom:8px;">Slide ${i + 1}</div>${sl.html || ""}</div>`,
        )
        .join("")}`;
    }
  }

  // Whiteboard studio
  if (typeof st.whiteboard === "object" && st.whiteboard !== null) {
    const wb = st.whiteboard as {
      activePageId?: string;
      pages?: Array<{ id?: string; elements?: Array<{ type?: string; text?: string; color?: string }> }>;
    };
    const page = wb.pages?.find((p) => p.id === wb.activePageId) ?? wb.pages?.[0];
    const items = (page?.elements ?? []).filter((e) => e.text?.trim());
    if (items.length > 0) {
      return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;">${items
        .map(
          (e) =>
            `<div style="padding:14px;border-radius:10px;border:1px solid var(--border);background:${escapeHtml(e.color || "var(--surface)")};color:#14161a;font-size:13.5px;">${escapeHtml(e.text || "")}</div>`,
        )
        .join("")}</div>`;
    }
  }

  return null;
}

/**
 * Builds a self-contained sandboxed HTML document for rendering any Karli artifact
 * identically inside Desktop (sandboxed iframe), Live Multiplayer Web, and Mobile (WebView).
 */
export function buildArtifactSrcDoc(artifact: Artifact): string {
  const bridge = buildBridgeScript(artifact.id, artifact.uiState ?? {});

  if (artifact.kind === "html" || artifact.kind === "react-ui-sdk") {
    const trimmed = artifact.sourceCode.trim();
    if (!trimmed) {
      const nativeHtml = renderNativeStudioFallback(artifact);
      if (nativeHtml) {
        return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(artifact.title)}</title>
  ${BASE_STYLES}
  ${bridge}
</head>
<body>
${nativeHtml}
</body>
</html>`;
      }
    }
    if (/^<!doctype html/i.test(trimmed) || /^<html/i.test(trimmed)) {
      if (trimmed.includes("</head>")) {
        return trimmed.replace("</head>", `${bridge}</head>`);
      }
      return `${bridge}${trimmed}`;
    }

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(artifact.title)}</title>
  ${BASE_STYLES}
  ${bridge}
</head>
<body>
${artifact.sourceCode}
</body>
</html>`;
  }

  if (artifact.kind === "svg") {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  ${BASE_STYLES}
  ${bridge}
  <style>
    body { display: grid; place-items: center; min-height: 100vh; }
    svg { max-width: 100%; height: auto; }
  </style>
</head>
<body>${artifact.sourceCode}</body>
</html>`;
  }

  if (artifact.kind === "markdown") {
    const bodyHtml = renderRichMarkdownHtml(artifact.sourceCode);
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  ${BASE_STYLES}
  ${bridge}
  <style>
    article { max-width: 720px; margin: 12px auto 80px; font-size: 15px; line-height: 1.68; }
    h1 { font-size: 28px; letter-spacing: -0.03em; margin: 0 0 14px; }
    h2 { font-size: 20px; letter-spacing: -0.02em; margin: 24px 0 10px; }
    h3 { font-size: 16px; margin: 18px 0 8px; }
    blockquote { margin: 14px 0; padding: 10px 14px; border-left: 3px solid var(--accent); background: var(--surface); border-radius: 0 10px 10px 0; color: var(--muted); }
    .md-list { padding-left: 20px; }
    .md-checklist { list-style: none; padding-left: 0; display: flex; flex-direction: column; gap: 8px; }
    .md-check-row { display: flex; align-items: center; gap: 10px; cursor: pointer; }
  </style>
</head>
<body>
  <article>
    <h1>${escapeHtml(artifact.title)}</h1>
    ${bodyHtml}
  </article>
  <script>
  (function () {
    function syncChecks() {
      var st = window.karliArtifact.getState();
      var checks = st._mdChecks || {};
      document.querySelectorAll("[data-md-task]").forEach(function (cb) {
        var idx = cb.getAttribute("data-md-task");
        if (idx in checks) cb.checked = !!checks[idx];
      });
    }
    document.querySelectorAll("[data-md-task]").forEach(function (cb) {
      cb.addEventListener("change", function () {
        var st = window.karliArtifact.getState();
        var next = Object.assign({}, st._mdChecks || {});
        next[cb.getAttribute("data-md-task")] = cb.checked;
        window.karliArtifact.setState({ _mdChecks: next });
      });
    });
    window.karliArtifact.subscribe(syncChecks);
    syncChecks();
  })();
  </script>
</body>
</html>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  ${BASE_STYLES}
  ${bridge}
</head>
<body>
  <pre><code>${escapeHtml(artifact.sourceCode)}</code></pre>
</body>
</html>`;
}

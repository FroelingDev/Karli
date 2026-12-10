import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Notification } from "electron";

interface DaemonInfo {
  port: number;
  url: string;
  wsUrl: string;
  hostId: string;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
let daemonChild: ChildProcess | null = null;
let daemonInfo: DaemonInfo | null = null;

/**
 * Spawns @karli/daemon in an isolated child process so Electron's main startup path
 * never loads native modules or blocks UI rendering.
 */
async function startDaemonChild(): Promise<DaemonInfo> {
  const require = createRequire(import.meta.url);
  const daemonEntry = require.resolve("@karli/daemon");
  const dataDir = join(app.getPath("userData"), "karli-data");

  return new Promise<DaemonInfo>((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", daemonEntry], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        KARLI_PORT: "0",
        KARLI_DATA_DIR: dataDir,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    daemonChild = child;
    let settled = false;
    let buffer = "";

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error("Timed out waiting for Karli daemon to start"));
      }
    }, 10_000);

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("KARLI_DAEMON_READY ")) {
          try {
            const info = JSON.parse(
              line.slice("KARLI_DAEMON_READY ".length),
            ) as DaemonInfo;
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              resolve(info);
            }
          } catch (err) {
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              reject(err);
            }
          }
        }
      }
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      process.stderr.write(`[karli-daemon] ${chunk}`);
    });

    child.on("exit", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(`Karli daemon exited prematurely with code ${code}`));
      }
    });
  });
}

function createWindow(): BrowserWindow {
  const isMac = process.platform === "darwin";
  const win = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 860,
    minHeight: 580,
    title: "Karli",
    titleBarStyle: isMac ? "hiddenInset" : "default",
    ...(isMac
      ? {
          trafficLightPosition: { x: 16, y: 18 },
          vibrancy: "under-window" as const,
          visualEffectState: "active" as const,
        }
      : {}),
    backgroundColor: isMac ? "#00000000" : "#faf9f6",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Karli changes artifacts while the window is hidden or covered; studios (a dashboard's
      // page, its report back to Karli) must keep running then, not wait for a minute-long timer.
      backgroundThrottling: false,
    },
  });

  // The Slides presenter view is a same-origin about:blank window the renderer draws into.
  // Every other window.open keeps Electron's default behaviour.
  win.webContents.setWindowOpenHandler(({ frameName, url }) => {
    if (frameName === "karli-presenter" && (url === "" || url === "about:blank")) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1180,
          height: 760,
          minWidth: 720,
          minHeight: 480,
          title: "Presenter view",
          backgroundColor: "#141413",
          autoHideMenuBar: true,
        },
      };
    }
    return { action: "allow" };
  });

  const devUrl = process.env.KARLI_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl).catch(console.error);
  } else {
    win.loadFile(join(__dirname, "../dist/index.html")).catch(console.error);
  }

  return win;
}

app.whenReady().then(async () => {
  daemonInfo = await startDaemonChild();

  ipcMain.handle("karli:get-daemon-info", () => daemonInfo);

  const mainWindow = createWindow();

  ipcMain.handle(
    "karli:notify",
    (_event, payload: { title?: string; body?: string }) => {
      if (!Notification.isSupported()) return false;
      const notification = new Notification({
        title: payload.title || "Karli",
        body: payload.body || "",
      });
      notification.on("click", () => {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      });
      notification.show();
      return true;
    },
  );

  ipcMain.handle("karli:export-pdf", (event, payload: unknown) => exportPdf(event.sender, payload));
  ipcMain.handle("karli:capture-deck", (_event, payload: unknown) => captureDeck(payload));
  ipcMain.handle("karli:save-export", (event, payload: unknown) => saveExport(event.sender, payload));

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

type ExportPdfResult = { status: "saved"; path: string } | { status: "canceled" } | { status: "error"; message: string };

const MAX_EXPORT_HTML = 150 * 1024 * 1024;

/**
 * Prints renderer-built deck HTML to a PDF. The HTML is loaded from a temp file into a hidden
 * window with JavaScript off and navigation/popups blocked; @page CSS sets one slide per page.
 */
async function exportPdf(sender: Electron.WebContents, payload: unknown): Promise<ExportPdfResult> {
  const p = (payload ?? {}) as { html?: unknown; fileName?: unknown };
  if (typeof p.html !== "string" || p.html.length === 0 || p.html.length > MAX_EXPORT_HTML) {
    return { status: "error", message: "Nothing to export." };
  }
  const base =
    (typeof p.fileName === "string" ? p.fileName : "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
      .trim()
      .slice(0, 120) || "Presentation";
  const parent = BrowserWindow.fromWebContents(sender);
  const dir = await mkdtemp(join(app.getPath("temp"), "karli-pdf-"));
  const htmlPath = join(dir, "deck.html");
  const printer = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  printer.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  printer.webContents.on("will-navigate", (e) => e.preventDefault());
  try {
    await writeFile(htmlPath, p.html, "utf8");
    await printer.loadFile(htmlPath);
    // Give web fonts and images a moment to settle after load.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const pdf = await printer.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    const options = {
      title: "Save PDF",
      defaultPath: join(app.getPath("downloads"), `${base}.pdf`),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    };
    const res = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return { status: "canceled" };
    await writeFile(res.filePath, pdf);
    return { status: "saved", path: res.filePath };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err) };
  } finally {
    printer.destroy();
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/* ---------------------------------------------------- slide live embeds */

const EMBED_FRAME_NAME = "karli-embed";

/**
 * Slide `<x-embed>`s run in sandboxed srcdoc frames whose CSP blocks every request. A frame can
 * still try to navigate itself (location, meta refresh), so frames that start as embeds — and
 * any frames inside them — are never allowed to leave about:srcdoc / about:blank.
 */
function guardEmbedFrames(contents: Electron.WebContents): void {
  const embedFrames = new Set<number>();
  contents.on("frame-created", (_event, { frame }) => {
    if (!frame) return;
    const parent = frame.parent;
    if (frame.name === EMBED_FRAME_NAME || (parent && embedFrames.has(parent.frameTreeNodeId))) {
      embedFrames.add(frame.frameTreeNodeId);
    }
  });
  contents.on("will-frame-navigate", (details) => {
    const frame = details.frame;
    if (!frame || !embedFrames.has(frame.frameTreeNodeId)) return;
    if (!/^about:(srcdoc|blank)(#.*)?$/.test(details.url)) details.preventDefault();
  });
}

app.on("web-contents-created", (_event, contents) => guardEmbedFrames(contents));

/* ------------------------------------------------- slide image capture */

type CaptureShot = { page: number; mode: "page" | "bg" | "el"; id?: string };
type CaptureResult =
  | { status: "ok"; shots: Array<{ png: string; rect: { x: number; y: number; width: number; height: number } } | null> }
  | { status: "error"; message: string };

const MAX_SHOTS = 3000;

/**
 * Photographs pages (or single objects) of a renderer-built deck document. The document is the
 * sanitized deck (no scripts of its own); it loads in an off-screen, sandboxed window with
 * navigation and popups blocked. `bg` shows a page's background only; `el` shows one marked
 * object (`data-karli-px`) with everything else hidden, on a transparent background.
 */
async function captureDeck(payload: unknown): Promise<CaptureResult> {
  const p = (payload ?? {}) as { html?: unknown; width?: unknown; height?: unknown; shots?: unknown };
  const width = Math.round(Number(p.width));
  const height = Math.round(Number(p.height));
  if (typeof p.html !== "string" || p.html.length === 0 || p.html.length > MAX_EXPORT_HTML) {
    return { status: "error", message: "Nothing to capture." };
  }
  if (!(width >= 100 && width <= 4000 && height >= 100 && height <= 4000)) return { status: "error", message: "Bad slide size." };
  if (!Array.isArray(p.shots) || p.shots.length > MAX_SHOTS) return { status: "error", message: "Bad capture list." };
  const shots: CaptureShot[] = [];
  for (const raw of p.shots as unknown[]) {
    const s = (raw ?? {}) as { page?: unknown; mode?: unknown; id?: unknown };
    const page = Number(s.page);
    const mode = s.mode === "bg" || s.mode === "el" ? s.mode : "page";
    if (!Number.isInteger(page) || page < 0) return { status: "error", message: "Bad capture list." };
    shots.push({ page, mode, id: typeof s.id === "string" ? s.id.slice(0, 64) : undefined });
  }

  const dir = await mkdtemp(join(app.getPath("temp"), "karli-capture-"));
  const htmlPath = join(dir, "deck.html");
  const cam = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    enableLargerThanScreen: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  cam.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  cam.webContents.on("will-navigate", (e) => e.preventDefault());
  cam.webContents.setFrameRate(30);
  const run = <T>(code: string) => cam.webContents.executeJavaScript(code, true) as Promise<T>;
  try {
    await writeFile(htmlPath, p.html, "utf8");
    await cam.loadFile(htmlPath);
    await run(`Promise.race([
      Promise.all([document.fonts.ready, ...Array.from(document.images).map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))]),
      new Promise((r) => setTimeout(r, 8000)),
    ]).then(() => true)`);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const out: Array<{ png: string; rect: { x: number; y: number; width: number; height: number } } | null> = [];
    for (const shot of shots) {
      const rect = await run<{ x: number; y: number; width: number; height: number } | null>(`(() => {
        const page = ${shot.page};
        const mode = ${JSON.stringify(shot.mode)};
        const id = ${JSON.stringify(shot.id ?? "")};
        const pages = Array.from(document.querySelectorAll(".karli-export-page"));
        if (!pages[page]) return null;
        pages.forEach((p, i) => { p.style.display = i === page ? "" : "none"; });
        document.body.dataset.cap = mode;
        for (const el of Array.from(document.querySelectorAll("[data-karli-cap]"))) el.removeAttribute("data-karli-cap");
        let target = pages[page];
        if (mode === "el") {
          target = pages[page].querySelector('[data-karli-px="' + CSS.escape(id) + '"]');
          if (!target) return null;
          target.setAttribute("data-karli-cap", "");
        }
        const r = target.getBoundingClientRect();
        const x1 = Math.max(0, Math.floor(r.left)), y1 = Math.max(0, Math.floor(r.top));
        const x2 = Math.min(${width}, Math.ceil(r.right)), y2 = Math.min(${height}, Math.ceil(r.bottom));
        if (mode !== "el") return { x: 0, y: 0, width: ${width}, height: ${height} };
        if (x2 - x1 < 1 || y2 - y1 < 1) return null;
        return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
      })()`);
      if (!rect) {
        out.push(null);
        continue;
      }
      // Let the change paint before the photo.
      await run(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
      const image = await cam.webContents.capturePage(rect);
      out.push({ png: image.toPNG().toString("base64"), rect });
    }
    return { status: "ok", shots: out };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err) };
  } finally {
    cam.destroy();
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/* --------------------------------------------------------- saving files */

type SaveExportResult = { status: "saved"; path: string } | { status: "canceled" } | { status: "error"; message: string };

const EXPORT_KINDS = {
  png: { name: "PNG image", ext: "png" },
  pptx: { name: "PowerPoint", ext: "pptx" },
} as const;

/** Saves renderer-made export files: one file through a save dialog, several into a chosen folder. */
async function saveExport(sender: Electron.WebContents, payload: unknown): Promise<SaveExportResult> {
  const p = (payload ?? {}) as { kind?: unknown; baseName?: unknown; files?: unknown };
  const kind = p.kind === "png" || p.kind === "pptx" ? EXPORT_KINDS[p.kind] : null;
  if (!kind || !Array.isArray(p.files) || p.files.length === 0 || p.files.length > 1000) {
    return { status: "error", message: "Nothing to save." };
  }
  const clean = (v: unknown) =>
    (typeof v === "string" ? v : "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
      .replace(/^\.+/, "")
      .trim()
      .slice(0, 120);
  const base = clean(p.baseName) || "Presentation";
  const files: Array<{ name: string; data: Buffer }> = [];
  let total = 0;
  for (const raw of p.files as unknown[]) {
    const f = (raw ?? {}) as { name?: unknown; base64?: unknown };
    if (typeof f.base64 !== "string") return { status: "error", message: "Bad file." };
    const data = Buffer.from(f.base64, "base64");
    total += data.length;
    if (total > 500 * 1024 * 1024) return { status: "error", message: "The export is too large." };
    files.push({ name: `${clean(f.name) || base}.${kind.ext}`, data });
  }
  const parent = BrowserWindow.fromWebContents(sender);
  try {
    if (files.length === 1) {
      const options = {
        title: `Save ${kind.name}`,
        defaultPath: join(app.getPath("downloads"), files[0]!.name),
        filters: [{ name: kind.name, extensions: [kind.ext] }],
      };
      const res = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
      if (res.canceled || !res.filePath) return { status: "canceled" };
      await writeFile(res.filePath, files[0]!.data);
      return { status: "saved", path: res.filePath };
    }
    const options = {
      title: "Choose a folder for the images",
      buttonLabel: "Save here",
      defaultPath: app.getPath("downloads"),
      properties: ["openDirectory", "createDirectory"] as Array<"openDirectory" | "createDirectory">,
    };
    const res = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    const folder = res.filePaths[0];
    if (res.canceled || !folder) return { status: "canceled" };
    const target = join(folder, base);
    await mkdir(target, { recursive: true });
    for (const f of files) await writeFile(join(target, f.name), f.data);
    return { status: "saved", path: target };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err) };
  }
}

app.on("before-quit", () => {
  if (daemonChild && !daemonChild.killed) {
    daemonChild.kill("SIGTERM");
    daemonChild = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

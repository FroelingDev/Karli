import electron = require("electron");

electron.contextBridge.exposeInMainWorld("karliDesktop", {
  getDaemonInfo: () => electron.ipcRenderer.invoke("karli:get-daemon-info"),
  notify: (payload: { title?: string; body: string; threadId?: string; silent?: boolean }) =>
    electron.ipcRenderer.invoke("karli:notify", payload),
  setBadgeCount: (count: number) =>
    electron.ipcRenderer.invoke("karli:set-badge-count", count),
  onFocusThread: (callback: (threadId: string) => void) => {
    const listener = (_event: unknown, threadId: string) => callback(threadId);
    electron.ipcRenderer.on("karli:focus-thread", listener);
    return () => {
      electron.ipcRenderer.removeListener("karli:focus-thread", listener);
    };
  },
  onWindowFocus: (callback: () => void) => {
    const listener = () => callback();
    electron.ipcRenderer.on("karli:window-focus", listener);
    return () => {
      electron.ipcRenderer.removeListener("karli:window-focus", listener);
    };
  },
  getBackgroundServiceStatus: () =>
    electron.ipcRenderer.invoke("karli:get-background-service-status"),
  setKeepRunningInBackground: (enabled: boolean) =>
    electron.ipcRenderer.invoke("karli:set-keep-running-in-background", enabled),
  setLaunchAgentEnabled: (enabled: boolean) =>
    electron.ipcRenderer.invoke("karli:set-launch-agent-enabled", enabled),
  exportPdf: (payload: { html: string; fileName: string }) =>
    electron.ipcRenderer.invoke("karli:export-pdf", payload),
  captureDeck: (payload: {
    html: string;
    width: number;
    height: number;
    shots: Array<{ page: number; mode: "page" | "bg" | "el"; id?: string }>;
  }) => electron.ipcRenderer.invoke("karli:capture-deck", payload),
  saveExport: (payload: { kind: "png" | "pptx"; baseName: string; files: Array<{ name: string; base64: string }> }) =>
    electron.ipcRenderer.invoke("karli:save-export", payload),
});

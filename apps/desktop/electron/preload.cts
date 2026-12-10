import electron = require("electron");

electron.contextBridge.exposeInMainWorld("karliDesktop", {
  getDaemonInfo: () => electron.ipcRenderer.invoke("karli:get-daemon-info"),
  notify: (payload: { title?: string; body: string }) =>
    electron.ipcRenderer.invoke("karli:notify", payload),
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

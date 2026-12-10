import * as React from "react";
import { createRoot } from "react-dom/client";
import { KarliAgentBridgeProvider } from "@karli/ui-desktop";
import { App } from "./App.js";
import "./styles.css";
import "./studio-canvas.css";
import "./docs-studio.css";
import "./slides-studio.css";
import "./sheets-studio.css";
import "./data-studio.css";
import "./design-studio.css";
import "./studio-chrome.css";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <KarliAgentBridgeProvider>
        <App />
      </KarliAgentBridgeProvider>
    </React.StrictMode>,
  );
}

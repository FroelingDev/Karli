import { describe, expect, it } from "vitest";
import { runMacConnector, testMacConnectorAccess } from "../macos/connectors.js";

describe("Native macOS connectors", () => {
  it("gracefully reports unavailability on non-macOS hosts (e.g. Linux VPS)", async () => {
    const res = await runMacConnector("notes", "list", {}, { platform: "linux" });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/only available when Karli Daemon runs on macOS/i);
  });

  it("parses JXA JSON output cleanly on macOS", async () => {
    let seenInput: Record<string, unknown> | null = null;
    const res = await runMacConnector(
      "notes",
      "search",
      { query: "roadmap", limit: 5 },
      {
        platform: "darwin",
        runJxa: async (_script, input) => {
          seenInput = input;
          return JSON.stringify({
            matches: [{ id: "n1", name: "Q4 Roadmap", folder: "Work", snippet: "Ship Karli" }],
          });
        },
      },
    );

    expect(res.ok).toBe(true);
    expect(seenInput).toEqual({ query: "roadmap", limit: 5 });
    expect(res.data).toEqual({
      matches: [{ id: "n1", name: "Q4 Roadmap", folder: "Work", snippet: "Ship Karli" }],
    });
  });

  it("returns an actionable Automation permission hint on macOS error -1743", async () => {
    const res = await testMacConnectorAccess("calendar", {
      platform: "darwin",
      runJxa: async () => {
        throw new Error("execution error: Not authorized to send Apple events to Calendar. (-1743)");
      },
    });

    expect(res.ok).toBe(false);
    expect(res.permissionHint).toMatch(/Privacy & Security → Automation/i);
  });

  it("rejects unknown connector actions cleanly", async () => {
    const res = await runMacConnector("mail", "delete_everything", {}, { platform: "darwin" });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Unsupported action/i);
  });
});

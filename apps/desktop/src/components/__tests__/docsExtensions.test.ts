import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOC_SETTINGS,
  DOC_TEMPLATES,
  countWords,
  filterSlashItems,
  fontKind,
  readDocSettings,
  templateHtml,
} from "../studios/docsExtensions.js";

describe("docs slash menu", () => {
  it("ranks label matches ahead of keyword matches", () => {
    const ids = filterSlashItems("ta").map((i) => i.id);
    // "Table" starts with "ta"; "Checklist" only matches through its "task" keyword.
    expect(ids[0]).toBe("table");
    expect(ids).toContain("check");
    expect(ids.indexOf("table")).toBeLessThan(ids.indexOf("check"));
  });

  it("ranks word-start label matches before mid-word ones", () => {
    expect(filterSlashItems("list").map((i) => i.id)).toEqual(["ul", "ol", "check"]);
  });

  it("returns every item for an empty query", () => {
    expect(filterSlashItems("").length).toBeGreaterThan(10);
  });

  it("gives every block a Notion-style description", () => {
    expect(filterSlashItems("").every((i) => Boolean(i.description))).toBe(true);
  });

  it("filters a custom list, so Karli actions rank alongside blocks", () => {
    const karli = { id: "ai-summary", label: "Summarize", group: "Karli" as const, keywords: ["tldr"], run: () => undefined };
    const items = [karli, ...filterSlashItems("")];
    expect(filterSlashItems("sum", items)[0]?.id).toBe("ai-summary");
    expect(filterSlashItems("tl", items).map((i) => i.id)).toContain("ai-summary");
    expect(filterSlashItems("ta", items)[0]?.id).toBe("table");
  });
});

describe("docs settings", () => {
  it("defaults to serif headings, sans body, default width", () => {
    expect(readDocSettings(undefined)).toEqual(DEFAULT_DOC_SETTINGS);
    expect(DEFAULT_DOC_SETTINGS).toEqual({ headingFont: "serif", bodyFont: "sans", width: "default" });
  });

  it("drops unknown values instead of trusting them", () => {
    expect(readDocSettings({ headingFont: "Comic Sans", bodyFont: "mono", width: "huge" })).toEqual({
      headingFont: "serif",
      bodyFont: "mono",
      width: "default",
    });
  });

  it("classifies device fonts by family", () => {
    expect(fontKind("Times New Roman")).toBe("serif");
    expect(fontKind("Courier New")).toBe("mono");
    expect(fontKind("Helvetica")).toBe("sans");
  });
});

describe("docs templates and counts", () => {
  it("builds H2 sections, with action items as a checklist", () => {
    const meeting = DOC_TEMPLATES.find((t) => t.id === "meeting")!;
    const html = templateHtml(meeting);
    expect(html.startsWith("<h2>Attendees</h2><p></p>")).toBe(true);
    expect(html).toContain('<h2>Action items</h2><ul data-type="taskList">');
  });

  it("counts words", () => {
    expect(countWords("  one two\nthree ")).toBe(3);
    expect(countWords("")).toBe(0);
  });
});

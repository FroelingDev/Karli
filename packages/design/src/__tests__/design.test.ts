import { describe, expect, it } from "vitest";
import {
  applyDesignOps,
  blankDesignCanvas,
  designRead,
  extractNavLinks,
  parseDesignCanvas,
  starterBoardHtml,
  tokensToCssVars,
} from "../index.js";

describe("@karli/design engine", () => {
  it("creates and parses a blank design canvas cleanly", () => {
    const blank = blankDesignCanvas("Launch Site");
    expect(blank.v).toBe(1);
    expect(blank.revision).toBe(0);
    expect(blank.title).toBe("Launch Site");
    expect(blank.pages).toHaveLength(1);
    expect(blank.order).toEqual([]);

    const parsed = parseDesignCanvas({ design: blank });
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe("Launch Site");
    expect(parsed?.tokens.accent).toBe("#0e9f84");
    expect(parseDesignCanvas({})).toBeNull();
  });

  it("applies atomic ops, auto-places artboards, and extracts prototype nav links", () => {
    const c0 = blankDesignCanvas("Mobile Flow");
    const r1 = applyDesignOps(c0, 0, [
      {
        op: "set_meta",
        tokens: { accent: "#2563eb", radius: 16 },
        sharedCss: ".btn { border-radius: var(--ds-radius); }",
      },
      {
        op: "set_board",
        id: "home",
        title: "Home Screen",
        w: 390,
        h: 844,
        radius: 36,
        isInteractive: true,
        html: `<main><h1>Home</h1><button data-nav="checkout">Buy</button></main>`,
      },
      {
        op: "set_board",
        id: "checkout",
        title: "Checkout",
        w: 390,
        h: 844,
        radius: 36,
        isInteractive: true,
        html: `<main><h1>Checkout</h1><a href="#artboard-home">Back</a></main>`,
      },
      {
        op: "set_note",
        id: "flow-title",
        kind: "title",
        x: 0,
        y: -110,
        text: "Mobile Checkout Flow",
      },
    ]);

    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.revision).toBe(1);
    expect(r1.canvas.order).toEqual(["home", "checkout"]);
    expect(r1.canvas.boards.home?.x).toBe(0);
    expect(r1.canvas.boards.checkout?.x).toBe(390 + 80);
    expect(r1.canvas.tokens.accent).toBe("#2563eb");
    expect(r1.canvas.tokens.radius).toBe(16);

    const links = extractNavLinks(r1.canvas);
    expect(links).toEqual([
      { fromBoardId: "home", toBoardId: "checkout", label: "Checkout" },
      { fromBoardId: "checkout", toBoardId: "home", label: "Home Screen" },
    ]);
  });

  it("refuses stale revisions and enforces artboard locks", () => {
    const c0 = blankDesignCanvas("Locked Demo");
    const r1 = applyDesignOps(c0, 0, [
      {
        op: "set_board",
        id: "hero",
        title: "Hero",
        w: 1280,
        h: 820,
        locked: true,
        html: "<h1>Original</h1>",
      },
    ]);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    // Stale base refused
    const stale = applyDesignOps(r1.canvas, 0, [{ op: "update_board", id: "hero", title: "New" }]);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.refusal).toBe("baseIsNotTheRevision");

    // Moving a locked board refused
    const moveLocked = applyDesignOps(r1.canvas, 1, [{ op: "update_board", id: "hero", x: 500 }]);
    expect(moveLocked.ok).toBe(false);
    if (!moveLocked.ok) expect(moveLocked.refusal).toBe("boardLocked");

    // Deleting a locked board refused
    const delLocked = applyDesignOps(r1.canvas, 1, [{ op: "delete_board", id: "hero" }]);
    expect(delLocked.ok).toBe(false);
    if (!delLocked.ok) expect(delLocked.refusal).toBe("boardLocked");

    // Copy edits inside a locked board are still allowed
    const editCopy = applyDesignOps(r1.canvas, 1, [
      { op: "str_replace_board", id: "hero", old: "Original", new: "Updated Copy" },
    ]);
    expect(editCopy.ok).toBe(true);
    if (editCopy.ok) {
      expect(editCopy.canvas.boards.hero?.html).toBe("<h1>Updated Copy</h1>");
    }
  });

  it("rejects non-unique str_replace_board atomically without mutating prior ops", () => {
    const c0 = blankDesignCanvas("Atomic");
    const r1 = applyDesignOps(c0, 0, [
      { op: "set_board", id: "main", title: "Main", html: "<p>foo</p><p>foo</p>" },
    ]);
    if (!r1.ok) throw new Error("setup failed");

    const r2 = applyDesignOps(r1.canvas, 1, [
      { op: "set_meta", title: "Should Not Commit" },
      { op: "str_replace_board", id: "main", old: "foo", new: "bar" },
    ]);
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.refusal).toBe("notUnique");
      expect(r2.at).toBe(1);
    }
    expect(r1.canvas.title).toBe("Atomic");
  });

  it("answers designRead queries (guide, overview, get_board, get_tokens, check)", () => {
    const c0 = blankDesignCanvas("Brand Kit");
    const r1 = applyDesignOps(c0, 0, [
      { op: "set_board", id: "desktop", title: "Desktop", html: starterBoardHtml("desktop", "Desktop") },
    ]);
    if (!r1.ok) throw new Error("setup failed");

    const guide = designRead(r1.canvas, { kind: "guide" });
    expect(typeof guide.guide).toBe("string");
    expect(String(guide.guide)).toContain("karli_design_update");

    const overview = designRead(r1.canvas, { kind: "overview" });
    expect(overview.revision).toBe(1);
    expect(Array.isArray(overview.boards)).toBe(true);
    expect((overview.boards as unknown[]).length).toBe(1);

    const board = designRead(r1.canvas, { kind: "get_board", id: "desktop" });
    expect((board.board as { id: string }).id).toBe("desktop");

    const css = tokensToCssVars(r1.canvas.tokens);
    expect(css).toContain("--ds-accent:");
  });
});

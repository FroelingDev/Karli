import { describe, expect, it } from "vitest";
import {
  SLIDE_LAYOUTS,
  createDefaultDeck,
  duplicateSlide,
  isSlideSkipped,
  moveSlide,
  newSlideId,
  parseDeck,
  removeSlide,
  sanitizeDeckCss,
  setSlideSkipped,
  withSectionId,
} from "../studios/slidesModel";

describe("slides model", () => {
  it("returns null without a deck and drops malformed slides, fonts and sections", () => {
    expect(parseDeck({})).toBeNull();
    const deck = parseDeck({
      deck: {
        size: "4:3",
        css: "section{}",
        fonts: [
          { family: "Inter", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" },
          { family: "Evil", href: "https://evil.example/font.css" },
        ],
        sections: [
          { id: "s1", description: "Intro", start: "a" },
          { id: "s2", description: "Ghost", start: "missing" },
        ],
        slides: [
          { id: "a", html: "<section id=\"a\"></section>" },
          { id: "a", html: "dup" },
          { id: "bad id!", html: "x" },
          { id: "b" },
        ],
      },
    })!;
    expect(deck.size).toBe("4:3");
    expect(deck.slides.map((s) => s.id)).toEqual(["a"]);
    expect(deck.fonts.map((f) => f.family)).toEqual(["Inter"]);
    expect(deck.sections.map((s) => s.id)).toEqual(["s1"]);
  });

  it("strips imports and remote urls from deck css and maps body to the deck wrapper", () => {
    const css = sanitizeDeckCss(
      "@import url(https://x.test/a.css);\nbody { color: red }\n:root{--a:1}\n.x{background:url(https://x.test/p.png)}",
    );
    expect(css).not.toMatch(/@import|https:/);
    expect(css).toContain(".karli-deck { color: red }");
    expect(css).toContain(".karli-deck{--a:1}");
    expect(css).toContain("background:none");
  });

  it("builds every layout with the requested id", () => {
    for (const layout of SLIDE_LAYOUTS) {
      expect(layout.build("x-1")).toMatch(/^<section id="x-1"/);
    }
  });

  it("uses the deck title on the cover", () => {
    expect(createDefaultDeck("Q3 plan").slides[0]!.html).toContain("<h1>Q3 plan</h1>");
    expect(createDefaultDeck("Untitled deck").slides[0]!.html).toContain("Presentation title");
  });

  it("duplicates, moves and removes slides while keeping sections valid", () => {
    let deck = createDefaultDeck("T");
    deck = { ...deck, sections: [{ id: "s1", description: "", start: "cover" }] };
    const dup = duplicateSlide(deck, "cover");
    expect(dup.deck.slides.map((s) => s.id)).toEqual(["cover", dup.newId]);
    expect(dup.deck.slides[1]!.html).toMatch(new RegExp(`^<section id="${dup.newId}"`));
    const moved = moveSlide(dup.deck, dup.newId, 0);
    expect(moved.slides[0]!.id).toBe(dup.newId);
    const removed = removeSlide(dup.deck, "cover");
    expect(removed.sections[0]!.start).toBe(dup.newId);
    expect(newSlideId(dup.deck)).not.toBe(dup.newId);
  });

  it("rewrites the section id and toggles skipped slides", () => {
    expect(withSectionId('<section id="a" class="c">x</section>', "b")).toBe('<section id="b" class="c">x</section>');
    expect(withSectionId("<section>x</section>", "b")).toBe('<section id="b">x</section>');
    const skipped = setSlideSkipped('<section id="a">x</section>', true);
    expect(isSlideSkipped(skipped)).toBe(true);
    expect(isSlideSkipped(setSlideSkipped(skipped, false))).toBe(false);
  });
});

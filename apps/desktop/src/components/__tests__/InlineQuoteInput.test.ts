import { describe, expect, it } from "vitest";
import { formatInlineQuotePreview } from "../InlineQuoteInput.js";

describe("formatInlineQuotePreview", () => {
  it("wraps short selections in curly quotes without truncating", () => {
    expect(formatInlineQuotePreview("Ship it today")).toBe("\u201CShip it today\u201D");
  });

  it("truncates long selections with opening quote and ellipsis", () => {
    expect(
      formatInlineQuotePreview("From its latest message about the rollout"),
    ).toBe("\u201CFrom its latest mess...");
  });

  it("collapses multiline whitespace cleanly", () => {
    expect(
      formatInlineQuotePreview("  Run the\n   backfill,\twith dry-run  "),
    ).toBe("\u201CRun the backfill, wi...");
  });
});

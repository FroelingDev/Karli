import { describe, expect, it } from "vitest";
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_SNAP_COLLAPSE_THRESHOLD,
  clampSidebarWidth,
  resolveSidebarDrag,
} from "../useSidebarLayout.js";

describe("sidebar resize & collapse helpers", () => {
  it("keeps collapsed icon rail wide enough for macOS traffic lights", () => {
    expect(SIDEBAR_COLLAPSED_WIDTH).toBeGreaterThanOrEqual(84);
  });

  it("clamps expanded sidebar width between min and max bounds", () => {
    expect(clampSidebarWidth(120)).toBe(SIDEBAR_MIN_WIDTH);
    expect(clampSidebarWidth(260)).toBe(260);
    expect(clampSidebarWidth(640)).toBe(SIDEBAR_MAX_WIDTH);
  });

  it("snaps to collapsed icon rail when dragged past the collapse threshold", () => {
    expect(resolveSidebarDrag(SIDEBAR_SNAP_COLLAPSE_THRESHOLD - 1)).toEqual({
      collapsed: true,
    });
    expect(resolveSidebarDrag(70)).toEqual({ collapsed: true });
  });

  it("expands and clamps cleanly when dragged past the threshold", () => {
    expect(resolveSidebarDrag(SIDEBAR_SNAP_COLLAPSE_THRESHOLD)).toEqual({
      collapsed: false,
      width: SIDEBAR_MIN_WIDTH,
    });
    expect(resolveSidebarDrag(310)).toEqual({
      collapsed: false,
      width: 310,
    });
    expect(resolveSidebarDrag(500)).toEqual({
      collapsed: false,
      width: SIDEBAR_MAX_WIDTH,
    });
  });
});

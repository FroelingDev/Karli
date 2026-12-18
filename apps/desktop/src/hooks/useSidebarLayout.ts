import * as React from "react";

export const SIDEBAR_COLLAPSED_WIDTH = 86;
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_DEFAULT_WIDTH = 252;
export const SIDEBAR_MAX_WIDTH = 380;
export const SIDEBAR_SNAP_COLLAPSE_THRESHOLD = 144;

const STORAGE_KEY = "karli_sidebar_layout_v1";

interface StoredSidebarLayout {
  width: number;
  collapsed: boolean;
}

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

export function resolveSidebarDrag(clientX: number): {
  collapsed: boolean;
  width?: number;
} {
  if (clientX < SIDEBAR_SNAP_COLLAPSE_THRESHOLD) {
    return { collapsed: true };
  }
  return {
    collapsed: false,
    width: clampSidebarWidth(clientX),
  };
}

function loadSidebarLayout(): StoredSidebarLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { width: SIDEBAR_DEFAULT_WIDTH, collapsed: false };
    }
    const parsed = JSON.parse(raw) as Partial<StoredSidebarLayout>;
    return {
      width:
        typeof parsed.width === "number" && Number.isFinite(parsed.width)
          ? clampSidebarWidth(parsed.width)
          : SIDEBAR_DEFAULT_WIDTH,
      collapsed: Boolean(parsed.collapsed),
    };
  } catch {
    return { width: SIDEBAR_DEFAULT_WIDTH, collapsed: false };
  }
}

function saveSidebarLayout(layout: StoredSidebarLayout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota issues
  }
}

export function useSidebarLayout(railOffset = 0) {
  const [layout, setLayout] = React.useState<StoredSidebarLayout>(loadSidebarLayout);
  const [isResizing, setIsResizing] = React.useState(false);
  const layoutRef = React.useRef(layout);
  layoutRef.current = layout;

  React.useEffect(() => {
    saveSidebarLayout(layout);
  }, [layout]);

  const toggleCollapsed = React.useCallback(() => {
    setLayout((prev) => ({ ...prev, collapsed: !prev.collapsed }));
  }, []);

  const resetWidth = React.useCallback(() => {
    setLayout((prev) =>
      prev.collapsed
        ? { ...prev, collapsed: false }
        : { width: SIDEBAR_DEFAULT_WIDTH, collapsed: false },
    );
  }, []);

  const handleResizePointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      setIsResizing(true);

      const onPointerMove = (moveEvent: PointerEvent) => {
        const next = resolveSidebarDrag(moveEvent.clientX - railOffset);
        setLayout((prev) => {
          if (next.collapsed) {
            return prev.collapsed ? prev : { ...prev, collapsed: true };
          }
          const nextWidth = next.width ?? prev.width;
          if (!prev.collapsed && prev.width === nextWidth) return prev;
          return { width: nextWidth, collapsed: false };
        });
      };

      const onPointerUp = () => {
        setIsResizing(false);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);
    },
    [railOffset],
  );

  const effectiveWidth = layout.collapsed ? SIDEBAR_COLLAPSED_WIDTH : layout.width;

  return {
    collapsed: layout.collapsed,
    expandedWidth: layout.width,
    effectiveWidth,
    isResizing,
    toggleCollapsed,
    resetWidth,
    handleResizePointerDown,
  };
}

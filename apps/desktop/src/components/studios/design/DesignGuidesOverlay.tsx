import * as React from "react";
import type { DesignGuide } from "@karli/design";

export interface DesignGuidesOverlayProps {
  guides?: DesignGuide[];
  visible: boolean;
}

/** Non-destructive Figma/Claude layout guides overlay drawn over an artboard on the canvas. */
export function DesignGuidesOverlay({
  guides,
  visible,
}: DesignGuidesOverlayProps): React.ReactElement | null {
  if (!visible || !guides || guides.length === 0) return null;

  return (
    <div className="kd-guides-overlay" aria-hidden="true">
      {guides.map((g, idx) => {
        if (g.hidden) return null;
        const color = g.color || "rgba(239, 68, 68, 0.11)";
        if (g.kind === "columns") {
          const count = Math.max(1, Math.min(24, g.count ?? 12));
          const gutter = g.gutter ?? 24;
          const margin = g.margin ?? 40;
          return (
            <div
              key={idx}
              className="kd-guide-cols"
              style={{
                paddingInline: `${margin}px`,
                gap: `${gutter}px`,
                gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: count }).map((_, c) => (
                <div key={c} style={{ background: color }} />
              ))}
            </div>
          );
        }
        if (g.kind === "rows") {
          const count = Math.max(1, Math.min(24, g.count ?? 8));
          const gutter = g.gutter ?? 16;
          const margin = g.margin ?? 0;
          return (
            <div
              key={idx}
              className="kd-guide-rows"
              style={{
                paddingBlock: `${margin}px`,
                gap: `${gutter}px`,
                gridTemplateRows: `repeat(${count}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: count }).map((_, r) => (
                <div key={r} style={{ background: color }} />
              ))}
            </div>
          );
        }
        const size = Math.max(4, Math.min(128, g.size ?? 8));
        return (
          <div
            key={idx}
            className="kd-guide-grid"
            style={{
              backgroundSize: `${size}px ${size}px`,
              backgroundImage: `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`,
            }}
          />
        );
      })}
    </div>
  );
}

import * as React from "react";

/**
 * Karli's avatar: a soft clay circle with a "K". Used wherever the UI talks to Karli
 * (Ask Karli, chat previews, comment authors) instead of a generic AI sparkle.
 */
export function KarliMark({
  size = 18,
  working = false,
  className,
}: {
  size?: number;
  working?: boolean;
  className?: string;
}): React.ReactElement {
  return (
    <span
      className={["karli-mark", className].filter(Boolean).join(" ")}
      data-working={working ? "true" : "false"}
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.56) }}
    >
      K
    </span>
  );
}

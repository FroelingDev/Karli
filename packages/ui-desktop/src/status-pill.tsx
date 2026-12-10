import * as React from "react";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";

export interface KarliStatusPillProps {
  label: string;
  state: "running" | "completed" | "failed";
  detail?: string;
}

/**
 * Quiet, expandable Muse-style activity pill for tool executions and virtual computer steps.
 */
export function KarliStatusPill({
  label,
  state,
  detail,
}: KarliStatusPillProps): React.ReactElement {
  const dotColor =
    state === "running"
      ? "var(--karli-status-warn)"
      : state === "completed"
        ? "var(--karli-status-online)"
        : "var(--karli-status-danger)";

  if (!detail) {
    return (
      <div
        role="status"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          padding: "5px 12px",
          borderRadius: "var(--karli-radius-pill)",
          border: "1px solid var(--karli-border)",
          background: "var(--karli-surface-solid)",
          color: "var(--karli-text-muted)",
          fontSize: 12,
          fontFamily: "var(--karli-font-sans)",
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: dotColor,
          }}
        />
        <span>{label}</span>
      </div>
    );
  }

  return (
    <Collapsible>
      <CollapsibleTrigger
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          padding: "5px 12px",
          borderRadius: "var(--karli-radius-pill)",
          border: "1px solid var(--karli-border)",
          background: "var(--karli-surface-solid)",
          color: "var(--karli-text-muted)",
          fontSize: 12,
          fontFamily: "var(--karli-font-sans)",
          cursor: "pointer",
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: dotColor,
          }}
        />
        <span>{label}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel
        style={{
          marginTop: 6,
          padding: "8px 12px",
          borderRadius: "var(--karli-radius-sm)",
          border: "1px solid var(--karli-border)",
          background: "var(--karli-surface)",
          color: "var(--karli-text-muted)",
          fontSize: 12,
          fontFamily: "var(--karli-font-mono)",
          whiteSpace: "pre-wrap",
        }}
      >
        {detail}
      </CollapsiblePanel>
    </Collapsible>
  );
}

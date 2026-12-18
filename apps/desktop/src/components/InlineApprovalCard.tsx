import * as React from "react";
import type {
  ApprovalCategory,
  ApprovalDecision,
  ApprovalRequest,
  ApprovalStatus,
} from "@karli/protocol";
import { Check, ShieldCheck, ShieldWarning, X } from "@phosphor-icons/react";
import { Button } from "@ui-sdk/react/button";
import "../styles/approvals.css";

export interface InlineApprovalCardProps {
  request: ApprovalRequest;
  onResolve: (
    approvalId: string,
    decision: ApprovalDecision,
  ) => void | Promise<void>;
  disabled?: boolean;
}

const CATEGORY_LABELS: Record<ApprovalCategory, string> = {
  communication: "Communication",
  purchase: "Purchase",
  destructive: "Destructive action",
  external: "External action",
  system: "System",
};

function getRiskLabel(risk: ApprovalRequest["risk"]): string {
  return risk === "high" ? "High risk" : "Confirm action";
}

function getResolvedLabel(status: ApprovalStatus): string {
  switch (status) {
    case "approved":
      return "Approved";
    case "approved_for_thread":
      return "Allowed for this chat";
    case "denied":
      return "Denied";
    case "timed_out":
      return "Timed out";
    default:
      return "Pending";
  }
}

function formatTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function isMonospaceKey(key: string): boolean {
  const lower = key.trim().toLowerCase();
  return (
    lower === "command" ||
    lower === "cmd" ||
    lower === "path" ||
    lower === "url" ||
    lower === "endpoint" ||
    lower === "host"
  );
}

/**
 * Muse-style flat inline Sentinel approval card rendered inside the chat stream
 * when Karli requests permission before executing a risky action.
 */
export function InlineApprovalCard({
  request,
  onResolve,
  disabled = false,
}: InlineApprovalCardProps): React.ReactElement {
  const [busy, setBusy] = React.useState<ApprovalDecision | null>(null);

  const isPending = request.status === "pending";
  const isHighRisk = request.risk === "high";
  const controlsDisabled = disabled || busy !== null;

  const detailEntries = React.useMemo(() => {
    const entries: Array<[string, string]> = [];
    const hasTargetKey = Object.keys(request.details ?? {}).some(
      (k) => k.trim().toLowerCase() === "target",
    );
    if (request.target && !hasTargetKey) {
      entries.push(["Target", request.target]);
    }
    if (request.details) {
      for (const [key, value] of Object.entries(request.details)) {
        if (value !== undefined && value !== "") {
          entries.push([key, value]);
        }
      }
    }
    return entries;
  }, [request.details, request.target]);

  const handleDecision = async (decision: ApprovalDecision) => {
    if (controlsDisabled || !isPending) return;
    setBusy(decision);
    try {
      await onResolve(request.id, decision);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      className="karli-approval-card"
      data-risk={request.risk}
      data-status={request.status}
      role="region"
      aria-label={`Sentinel approval: ${request.title}`}
    >
      <header className="karli-approval-card-head">
        <span
          className="karli-approval-card-icon"
          data-risk={request.risk}
          aria-hidden="true"
        >
          {isHighRisk ? (
            <ShieldWarning size={17} weight="light" />
          ) : (
            <ShieldCheck size={17} weight="light" />
          )}
        </span>

        <div className="karli-approval-card-copy">
          <div className="karli-approval-card-title-row">
            <strong className="karli-approval-card-title">{request.title}</strong>
            <span className="karli-approval-risk-pill" data-risk={request.risk}>
              {getRiskLabel(request.risk)}
            </span>
          </div>
          {request.description ? (
            <p className="karli-approval-card-desc">{request.description}</p>
          ) : null}
        </div>
      </header>

      {detailEntries.length > 0 ? (
        <dl className="karli-approval-details">
          {detailEntries.map(([key, value]) => (
            <div key={key} className="karli-approval-detail-row">
              <dt className="karli-approval-detail-key">{key}</dt>
              <dd
                className={
                  isMonospaceKey(key)
                    ? "karli-approval-detail-val karli-approval-detail-val-mono"
                    : "karli-approval-detail-val"
                }
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      <footer className="karli-approval-card-foot">
        <span className="karli-approval-card-meta">
          {CATEGORY_LABELS[request.category] ?? "External action"}
        </span>

        {isPending ? (
          <div className="karli-approval-actions">
            <Button
              className="karli-approval-btn karli-approval-btn-deny"
              disabled={controlsDisabled}
              onClick={() => {
                void handleDecision("deny");
              }}
            >
              <X size={13} weight="regular" aria-hidden="true" />
              <span>{busy === "deny" ? "Denying…" : "Deny"}</span>
            </Button>
            <Button
              className="karli-approval-btn karli-approval-btn-thread"
              disabled={controlsDisabled}
              onClick={() => {
                void handleDecision("approve_for_thread");
              }}
            >
              <span>
                {busy === "approve_for_thread"
                  ? "Allowing…"
                  : "Allow for this chat"}
              </span>
            </Button>
            <Button
              className="karli-approval-btn karli-approval-btn-approve"
              disabled={controlsDisabled}
              onClick={() => {
                void handleDecision("approve");
              }}
            >
              <Check size={13} weight="regular" aria-hidden="true" />
              <span>{busy === "approve" ? "Approving…" : "Approve"}</span>
            </Button>
          </div>
        ) : (
          <div className="karli-approval-resolved-meta">
            <span
              className="karli-approval-status-badge"
              data-status={request.status}
            >
              {getResolvedLabel(request.status)}
            </span>
            {request.resolvedAt ? (
              <span className="karli-approval-resolved-time">
                {formatTime(request.resolvedAt)}
              </span>
            ) : null}
          </div>
        )}
      </footer>
    </section>
  );
}

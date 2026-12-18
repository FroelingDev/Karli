import * as React from "react";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalStatus,
} from "@karli/protocol";
import { Check, Shield, ShieldCheck, ShieldWarning, X } from "@phosphor-icons/react";
import { Button } from "@ui-sdk/react/button";
import "../styles/approvals.css";

export interface ApprovalsInspectorSectionProps {
  approvals: ApprovalRequest[];
  onResolve: (
    approvalId: string,
    decision: ApprovalDecision,
  ) => void | Promise<void>;
  onSelectThread?: (threadId: string) => void;
}

function getRiskLabel(risk: ApprovalRequest["risk"]): string {
  return risk === "high" ? "High risk" : "Confirm action";
}

function getStatusBadgeLabel(status: ApprovalStatus): string {
  switch (status) {
    case "approved":
    case "approved_for_thread":
      return "Approved";
    case "denied":
      return "Denied";
    case "timed_out":
      return "Timed out";
    default:
      return "Pending";
  }
}

function formatApprovalTimestamp(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Sentinel Approvals section rendered inside the Karli Inspector's Shield tab.
 */
export function ApprovalsInspectorSection({
  approvals,
  onResolve,
  onSelectThread,
}: ApprovalsInspectorSectionProps): React.ReactElement {
  const [busyMap, setBusyMap] = React.useState<
    Record<string, ApprovalDecision | undefined>
  >({});

  const pending = React.useMemo(
    () => approvals.filter((item) => item.status === "pending"),
    [approvals],
  );
  const history = React.useMemo(
    () => approvals.filter((item) => item.status !== "pending"),
    [approvals],
  );

  const handleResolve = async (
    approvalId: string,
    decision: ApprovalDecision,
  ) => {
    if (busyMap[approvalId]) return;
    setBusyMap((prev) => ({ ...prev, [approvalId]: decision }));
    try {
      await onResolve(approvalId, decision);
    } finally {
      setBusyMap((prev) => {
        const next = { ...prev };
        delete next[approvalId];
        return next;
      });
    }
  };

  if (approvals.length === 0) {
    return (
      <div className="karli-inspector-approvals karli-inspector-approvals-empty">
        <div className="karli-inspector-empty-center">
          <span
            className="karli-inspector-approvals-empty-icon"
            aria-hidden="true"
          >
            <Shield size={28} weight="light" />
          </span>
          <strong>Approvals</strong>
          <span>No approvals yet</span>
        </div>
      </div>
    );
  }

  return (
    <div className="karli-inspector-approvals">
      {pending.length > 0 ? (
        <div className="karli-inspector-approvals-group">
          <div className="karli-inspector-approvals-heading">
            <span>Pending</span>
            <span className="karli-inspector-approvals-count">
              {pending.length}
            </span>
          </div>

          <div className="karli-inspector-approvals-stack">
            {pending.map((item) => {
              const busy = busyMap[item.id];
              const isHighRisk = item.risk === "high";
              return (
                <article
                  key={item.id}
                  className="karli-inspector-approval-card"
                  data-risk={item.risk}
                >
                  <div className="karli-inspector-approval-top">
                    <span
                      className="karli-inspector-approval-icon"
                      data-risk={item.risk}
                      aria-hidden="true"
                    >
                      {isHighRisk ? (
                        <ShieldWarning size={15} weight="light" />
                      ) : (
                        <ShieldCheck size={15} weight="light" />
                      )}
                    </span>
                    <div className="karli-inspector-approval-copy">
                      <div className="karli-inspector-approval-title-row">
                        <strong className="karli-inspector-approval-title">
                          {item.title}
                        </strong>
                        <span
                          className="karli-approval-risk-pill karli-approval-risk-pill-compact"
                          data-risk={item.risk}
                        >
                          {getRiskLabel(item.risk)}
                        </span>
                      </div>
                      {item.description ? (
                        <p className="karli-inspector-approval-desc">
                          {item.description}
                        </p>
                      ) : null}
                      {item.target ? (
                        <span className="karli-inspector-approval-target">
                          {item.target}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="karli-inspector-approval-actions">
                    <Button
                      className="karli-approval-btn karli-approval-btn-sm karli-approval-btn-deny"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        void handleResolve(item.id, "deny");
                      }}
                    >
                      <X size={12} weight="regular" aria-hidden="true" />
                      <span>{busy === "deny" ? "Denying…" : "Deny"}</span>
                    </Button>
                    <Button
                      className="karli-approval-btn karli-approval-btn-sm karli-approval-btn-approve"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        void handleResolve(item.id, "approve");
                      }}
                    >
                      <Check size={12} weight="regular" aria-hidden="true" />
                      <span>
                        {busy === "approve" ? "Approving…" : "Approve"}
                      </span>
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}

      {history.length > 0 ? (
        <div className="karli-inspector-approvals-group">
          <div className="karli-inspector-approvals-heading">
            <span>History</span>
            <span className="karli-inspector-approvals-count">
              {history.length}
            </span>
          </div>

          <ul className="karli-inspector-approval-history" role="list">
            {history.map((item) => {
              const timestamp = formatApprovalTimestamp(
                item.resolvedAt ?? item.createdAt,
              );
              const badgeLabel = getStatusBadgeLabel(item.status);
              const badgeTitle =
                item.status === "approved_for_thread"
                  ? "Approved for this chat"
                  : badgeLabel;

              return (
                <li
                  key={item.id}
                  className="karli-inspector-approval-history-row"
                >
                  <div className="karli-inspector-approval-history-main">
                    {onSelectThread ? (
                      <button
                        type="button"
                        className="karli-inspector-approval-history-link"
                        onClick={() => onSelectThread(item.threadId)}
                        title={item.description || item.title}
                      >
                        {item.title}
                      </button>
                    ) : (
                      <span
                        className="karli-inspector-approval-history-title"
                        title={item.description || item.title}
                      >
                        {item.title}
                      </span>
                    )}
                    {item.target ? (
                      <span className="karli-inspector-approval-history-sub">
                        {item.target}
                      </span>
                    ) : null}
                  </div>

                  <div className="karli-inspector-approval-history-meta">
                    <span
                      className="karli-approval-status-badge"
                      data-status={item.status}
                      title={badgeTitle}
                    >
                      {badgeLabel}
                    </span>
                    {timestamp ? (
                      <time
                        className="karli-inspector-approval-history-time"
                        dateTime={item.resolvedAt ?? item.createdAt}
                      >
                        {timestamp}
                      </time>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

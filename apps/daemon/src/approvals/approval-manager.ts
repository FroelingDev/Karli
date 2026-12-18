import { randomUUID } from "node:crypto";
import type {
  ApprovalCategory,
  ApprovalDecision,
  ApprovalRequest,
  ApprovalRiskLevel,
  ApprovalStatus,
} from "@karli/protocol";

export const DEFAULT_APPROVAL_TIMEOUT_MS = 5 * 60 * 1000;
export const DEFAULT_MAX_RESOLVED_HISTORY = 100;

export interface ApprovalRequestInput {
  id?: string;
  threadId: string;
  action: string;
  title: string;
  description: string;
  target?: string;
  risk: ApprovalRiskLevel;
  category?: ApprovalCategory;
  details?: Record<string, string>;
}

export interface ApprovalManagerOptions {
  onRequested?: (request: ApprovalRequest) => void;
  onResolved?: (request: ApprovalRequest) => void;
  maxResolvedHistory?: number;
  defaultTimeoutMs?: number;
}

interface PendingApprovalEntry {
  request: ApprovalRequest;
  resolve: (resolved: ApprovalRequest) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

function decisionToStatus(
  decision: ApprovalDecision,
): Exclude<ApprovalStatus, "pending"> {
  switch (decision) {
    case "approve":
      return "approved";
    case "approve_for_thread":
      return "approved_for_thread";
    case "deny":
      return "denied";
  }
}

function threadActionKey(threadId: string, action: string): string {
  return `${threadId}:${action}`;
}

function cloneRequest(request: ApprovalRequest): ApprovalRequest {
  return {
    ...request,
    details: request.details ? { ...request.details } : undefined,
  };
}

/**
 * Sentinel Approvals Gate manager for the Karli host daemon.
 * Holds pending permission gates, remembers per-thread "allow for this chat"
 * decisions, enforces timeouts, and retains a bounded resolved history.
 */
export class ApprovalManager {
  private readonly pending = new Map<string, PendingApprovalEntry>();
  private readonly resolved: ApprovalRequest[] = [];
  private readonly approvedForThread = new Set<string>();
  private readonly onRequested?: (request: ApprovalRequest) => void;
  private readonly onResolved?: (request: ApprovalRequest) => void;
  private readonly maxResolvedHistory: number;
  private readonly defaultTimeoutMs: number;

  constructor(options: ApprovalManagerOptions = {}) {
    this.onRequested = options.onRequested;
    this.onResolved = options.onResolved;
    this.maxResolvedHistory = Math.max(
      1,
      options.maxResolvedHistory ?? DEFAULT_MAX_RESOLVED_HISTORY,
    );
    this.defaultTimeoutMs =
      options.defaultTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS;
  }

  /**
   * Requests user approval for a risky action.
   * If the same `${threadId}:${action}` was previously approved for this thread,
   * returns an immediately resolved `approved_for_thread` record without blocking.
   */
  requestApproval(
    input: ApprovalRequestInput,
    timeoutMs: number = this.defaultTimeoutMs,
  ): Promise<ApprovalRequest> {
    const now = new Date().toISOString();
    const id = input.id?.trim() || randomUUID();
    const base: Omit<ApprovalRequest, "status" | "resolvedAt"> = {
      id,
      threadId: input.threadId,
      action: input.action,
      title: input.title,
      description: input.description,
      ...(input.target !== undefined ? { target: input.target } : {}),
      risk: input.risk,
      category: input.category ?? "external",
      ...(input.details !== undefined ? { details: { ...input.details } } : {}),
      createdAt: now,
    };

    const key = threadActionKey(input.threadId, input.action);
    if (this.approvedForThread.has(key)) {
      const autoApproved: ApprovalRequest = {
        ...base,
        status: "approved_for_thread",
        resolvedAt: now,
      };
      this.pushResolved(autoApproved);
      const snapshot = cloneRequest(autoApproved);
      this.onResolved?.(snapshot);
      return Promise.resolve(snapshot);
    }

    const request: ApprovalRequest = {
      ...base,
      status: "pending",
    };

    return new Promise<ApprovalRequest>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timer = setTimeout(() => {
          this.settlePending(id, "timed_out");
        }, timeoutMs);
        timer.unref?.();
      }

      this.pending.set(id, {
        request,
        resolve,
        timer,
      });

      this.onRequested?.(cloneRequest(request));
    });
  }

  /**
   * Resolves a pending approval request with the user's decision.
   * Returns null if no pending approval exists for `id`.
   */
  resolveApproval(
    id: string,
    decision: ApprovalDecision,
  ): ApprovalRequest | null {
    const entry = this.pending.get(id);
    if (!entry) return null;

    if (decision === "approve_for_thread") {
      this.approvedForThread.add(
        threadActionKey(entry.request.threadId, entry.request.action),
      );
    }

    return this.settlePending(id, decisionToStatus(decision));
  }

  /**
   * Lists all pending and recent resolved approvals, newest first.
   */
  listApprovals(threadId?: string): ApprovalRequest[] {
    const pendingList = this.listPending(threadId);
    const resolvedList = (
      threadId
        ? this.resolved.filter((item) => item.threadId === threadId)
        : this.resolved
    )
      .slice()
      .reverse()
      .map(cloneRequest);
    return [...pendingList, ...resolvedList];
  }

  /**
   * Lists currently pending approvals, newest first.
   */
  listPending(threadId?: string): ApprovalRequest[] {
    const items: ApprovalRequest[] = [];
    for (const entry of this.pending.values()) {
      if (!threadId || entry.request.threadId === threadId) {
        items.push(cloneRequest(entry.request));
      }
    }
    return items.reverse();
  }

  /**
   * Retrieves a single pending or recently resolved approval by id.
   */
  getApproval(id: string): ApprovalRequest | null {
    const pendingEntry = this.pending.get(id);
    if (pendingEntry) {
      return cloneRequest(pendingEntry.request);
    }
    for (let i = this.resolved.length - 1; i >= 0; i -= 1) {
      const item = this.resolved[i];
      if (item && item.id === id) {
        return cloneRequest(item);
      }
    }
    return null;
  }

  /**
   * Checks whether `action` is currently allowlisted for `threadId`.
   */
  isApprovedForThread(threadId: string, action: string): boolean {
    return this.approvedForThread.has(threadActionKey(threadId, action));
  }

  /**
   * Denies all pending approvals for a thread (e.g., when a run is cancelled).
   */
  cancelPendingForThread(threadId: string): void {
    const pendingIds: string[] = [];
    for (const [id, entry] of this.pending.entries()) {
      if (entry.request.threadId === threadId) {
        pendingIds.push(id);
      }
    }
    for (const id of pendingIds) {
      this.resolveApproval(id, "deny");
    }
  }

  /**
   * Clears thread-scoped allowlist rules for `threadId`.
   */
  clearThreadApprovals(threadId: string): void {
    const prefix = `${threadId}:`;
    for (const key of Array.from(this.approvedForThread)) {
      if (key.startsWith(prefix)) {
        this.approvedForThread.delete(key);
      }
    }
  }

  /**
   * Denies all remaining pending requests and clears active timers on shutdown.
   */
  dispose(): void {
    for (const id of Array.from(this.pending.keys())) {
      this.resolveApproval(id, "deny");
    }
  }

  private settlePending(
    id: string,
    status: Exclude<ApprovalStatus, "pending">,
  ): ApprovalRequest | null {
    const entry = this.pending.get(id);
    if (!entry) return null;

    this.pending.delete(id);
    if (entry.timer) {
      clearTimeout(entry.timer);
    }

    const finished: ApprovalRequest = {
      ...entry.request,
      status,
      resolvedAt: new Date().toISOString(),
    };

    this.pushResolved(finished);
    const snapshot = cloneRequest(finished);

    try {
      this.onResolved?.(snapshot);
    } finally {
      entry.resolve(snapshot);
    }

    return snapshot;
  }

  private pushResolved(request: ApprovalRequest): void {
    this.resolved.push(request);
    while (this.resolved.length > this.maxResolvedHistory) {
      this.resolved.shift();
    }
  }
}

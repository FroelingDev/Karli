import {
  ApprovalRequestSchema,
  ChannelCommandSchema,
  ChannelMessageSchema,
  type ApprovalRequest,
} from "@karli/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApprovalManager } from "../approvals/approval-manager.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("ApprovalManager (Sentinel Approvals Gate)", () => {
  it("creates a pending request, fires onRequested, and resolves on approve", async () => {
    const requested: ApprovalRequest[] = [];
    const resolved: ApprovalRequest[] = [];
    const manager = new ApprovalManager({
      onRequested: (req) => requested.push(req),
      onResolved: (req) => resolved.push(req),
    });

    const promise = manager.requestApproval({
      threadId: "thread-1",
      action: "email.send",
      title: "Send email to Alex",
      description: "Send Q4 board update email with attached summary.",
      target: "alex@example.com",
      risk: "high",
      category: "communication",
      details: {
        To: "alex@example.com",
        Subject: "Q4 Board Update",
      },
    });

    expect(requested).toHaveLength(1);
    const firstReq = requested[0]!;
    expect(firstReq.status).toBe("pending");
    expect(firstReq.risk).toBe("high");
    expect(firstReq.category).toBe("communication");
    expect(ApprovalRequestSchema.safeParse(firstReq).success).toBe(true);
    expect(manager.listPending("thread-1")).toHaveLength(1);
    expect(manager.listPending("thread-other")).toHaveLength(0);

    const immediate = manager.resolveApproval(firstReq.id, "approve");
    expect(immediate).not.toBeNull();
    expect(immediate?.status).toBe("approved");
    expect(immediate?.resolvedAt).toBeTruthy();

    const settled = await promise;
    expect(settled.id).toBe(firstReq.id);
    expect(settled.status).toBe("approved");
    expect(settled.resolvedAt).toBeTruthy();
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.status).toBe("approved");
    expect(manager.listPending()).toHaveLength(0);
    expect(manager.listApprovals("thread-1")).toHaveLength(1);

    // Resolving a non-pending or unknown id returns null
    expect(manager.resolveApproval(firstReq.id, "deny")).toBeNull();
    expect(manager.resolveApproval("missing-id", "approve")).toBeNull();
  });

  it("resolves promise as denied when decision is deny", async () => {
    const requested: ApprovalRequest[] = [];
    const manager = new ApprovalManager({
      onRequested: (req) => requested.push(req),
    });

    const promise = manager.requestApproval({
      threadId: "thread-1",
      action: "shell.delete",
      title: "Delete build cache",
      description: "Remove all files under ./dist and ./tmp.",
      risk: "high",
      category: "destructive",
      details: { Command: "rm -rf ./dist ./tmp" },
    });

    expect(requested).toHaveLength(1);
    const result = manager.resolveApproval(requested[0]!.id, "deny");
    expect(result?.status).toBe("denied");

    const settled = await promise;
    expect(settled.status).toBe("denied");
    expect(settled.resolvedAt).toBeTruthy();
  });

  it("auto-approves repeated identical actions in the same thread after approve_for_thread, but not in a different thread", async () => {
    const requested: ApprovalRequest[] = [];
    const resolved: ApprovalRequest[] = [];
    const manager = new ApprovalManager({
      onRequested: (req) => requested.push(req),
      onResolved: (req) => resolved.push(req),
    });

    const firstPromise = manager.requestApproval({
      threadId: "thread-A",
      action: "slack.post_message",
      title: "Post to #engineering",
      description: "Share deployment status update.",
      risk: "medium",
      category: "communication",
    });

    expect(requested).toHaveLength(1);
    manager.resolveApproval(requested[0]!.id, "approve_for_thread");
    const first = await firstPromise;
    expect(first.status).toBe("approved_for_thread");
    expect(manager.isApprovedForThread("thread-A", "slack.post_message")).toBe(true);

    // Identical action in SAME thread auto-approves immediately without calling onRequested
    const second = await manager.requestApproval({
      threadId: "thread-A",
      action: "slack.post_message",
      title: "Post follow-up to #engineering",
      description: "Share rollback verification.",
      risk: "medium",
      category: "communication",
    });
    expect(second.status).toBe("approved_for_thread");
    expect(second.resolvedAt).toBeTruthy();
    expect(requested).toHaveLength(1); // still only 1 prompt!
    expect(resolved).toHaveLength(2);

    // Same action in a DIFFERENT thread MUST still prompt
    const otherThreadPromise = manager.requestApproval({
      threadId: "thread-B",
      action: "slack.post_message",
      title: "Post to #general",
      description: "Share announcement.",
      risk: "medium",
      category: "communication",
    });
    expect(requested).toHaveLength(2);
    expect(requested[1]?.threadId).toBe("thread-B");
    expect(manager.listPending("thread-B")).toHaveLength(1);

    manager.resolveApproval(requested[1]!.id, "deny");
    const otherThreadResult = await otherThreadPromise;
    expect(otherThreadResult.status).toBe("denied");

    // Different action in thread-A MUST still prompt
    const differentActionPromise = manager.requestApproval({
      threadId: "thread-A",
      action: "stripe.charge",
      title: "Charge customer",
      description: "Process invoice payment.",
      risk: "high",
      category: "purchase",
    });
    expect(requested).toHaveLength(3);
    manager.resolveApproval(requested[2]!.id, "deny");
    expect((await differentActionPromise).status).toBe("denied");
  });

  it("denies only matching thread pending requests on cancelPendingForThread", async () => {
    const requested: ApprovalRequest[] = [];
    const manager = new ApprovalManager({
      onRequested: (req) => requested.push(req),
    });

    const p1 = manager.requestApproval({
      threadId: "thread-1",
      action: "action.one",
      title: "Action One",
      description: "First pending action",
      risk: "medium",
    });
    const p2 = manager.requestApproval({
      threadId: "thread-1",
      action: "action.two",
      title: "Action Two",
      description: "Second pending action",
      risk: "high",
    });
    const pOther = manager.requestApproval({
      threadId: "thread-2",
      action: "action.other",
      title: "Other Thread Action",
      description: "Should stay pending",
      risk: "low",
    });

    expect(manager.listPending("thread-1")).toHaveLength(2);
    expect(manager.listPending("thread-2")).toHaveLength(1);

    manager.cancelPendingForThread("thread-1");

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe("denied");
    expect(r2.status).toBe("denied");
    expect(manager.listPending("thread-1")).toHaveLength(0);
    expect(manager.listPending("thread-2")).toHaveLength(1);

    // Clean up thread-2 pending approval
    const otherPending = manager.listPending("thread-2")[0]!;
    manager.resolveApproval(otherPending.id, "approve");
    expect((await pOther).status).toBe("approved");
  });

  it("resolves pending approval as timed_out when timeoutMs elapses", async () => {
    vi.useFakeTimers();
    const requested: ApprovalRequest[] = [];
    const resolved: ApprovalRequest[] = [];
    const manager = new ApprovalManager({
      onRequested: (req) => requested.push(req),
      onResolved: (req) => resolved.push(req),
    });

    const promise = manager.requestApproval(
      {
        threadId: "thread-timeout",
        action: "external.webhook",
        title: "Trigger production deploy webhook",
        description: "Send POST request to deploy pipeline.",
        risk: "high",
      },
      1_500,
    );

    expect(requested).toHaveLength(1);
    expect(manager.listPending()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1_500);

    const settled = await promise;
    expect(settled.status).toBe("timed_out");
    expect(settled.resolvedAt).toBeTruthy();
    expect(manager.listPending()).toHaveLength(0);
    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.status).toBe("timed_out");
  });

  it("caps resolved history at the last 100 entries by default", async () => {
    const manager = new ApprovalManager();

    for (let i = 0; i < 110; i += 1) {
      const id = `req-${i}`;
      const p = manager.requestApproval({
        id,
        threadId: "thread-cap",
        action: `action-${i}`,
        title: `Action ${i}`,
        description: `Description ${i}`,
        risk: "low",
      });
      manager.resolveApproval(id, "approve");
      await p;
    }

    const all = manager.listApprovals();
    expect(all).toHaveLength(100);
    // Most recent entry is kept, oldest 10 are evicted
    expect(all[0]?.id).toBe("req-109");
    expect(all[all.length - 1]?.id).toBe("req-10");
  });

  it("validates protocol schemas for resolve_approval, approval_requested, and approval_resolved", () => {
    const sampleRequest: ApprovalRequest = ApprovalRequestSchema.parse({
      id: "apr-1",
      threadId: "thread-1",
      action: "purchase.checkout",
      title: "Purchase domain name",
      description: "Register karli.ai for 1 year.",
      risk: "high",
      status: "pending",
      createdAt: new Date().toISOString(),
    });
    expect(sampleRequest.category).toBe("external");

    const cmd = ChannelCommandSchema.parse({
      type: "resolve_approval",
      approvalId: "apr-1",
      decision: "approve_for_thread",
    });
    expect(cmd.type).toBe("resolve_approval");

    const msgRequested = ChannelMessageSchema.parse({
      type: "approval_requested",
      request: sampleRequest,
    });
    expect(msgRequested.type).toBe("approval_requested");

    const msgResolved = ChannelMessageSchema.parse({
      type: "approval_resolved",
      request: {
        ...sampleRequest,
        status: "approved",
        resolvedAt: new Date().toISOString(),
      },
    });
    expect(msgResolved.type).toBe("approval_resolved");
  });
});

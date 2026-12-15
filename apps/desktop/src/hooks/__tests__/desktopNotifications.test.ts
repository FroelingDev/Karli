import { describe, expect, it } from "vitest";
import type { ComputerSignInRequest, KarliEvent, Thread } from "@karli/protocol";
import {
  formatEventNotification,
  formatSignInNotification,
} from "../useDesktopNotifications.js";

const mockThread: Thread = {
  id: "thread-1",
  userId: "user-1",
  hostId: "host-1",
  title: "Morning Brief",
  activeDriver: "claude-code",
  pinned: false,
  archived: false,
  lastSeq: 2,
  createdAt: "2026-12-15T08:00:00.000Z",
  updatedAt: "2026-12-15T08:00:00.000Z",
};

describe("desktop notifications formatting", () => {
  it("formats proactive Karli messages cleanly without markdown clutter", () => {
    const ev: KarliEvent = {
      id: "ev-1",
      threadId: "thread-1",
      seq: 1,
      createdAt: "2026-12-15T08:30:00.000Z",
      kind: "karli_message",
      payload: {
        text: "## Morning Brief\n- **3 urgent emails** from [Acme](https://acme.com)\n```ts\nconst x = 1;\n```",
        driver: "claude-code",
        proactive: true,
      },
    };

    const result = formatEventNotification(ev, mockThread);
    expect(result).toEqual({
      title: "Karli · Morning Brief",
      body: "Morning Brief - 3 urgent emails from Acme [code]",
      threadId: "thread-1",
    });
  });

  it("formats error system notices and ignores info notices", () => {
    const errEv: KarliEvent = {
      id: "ev-2",
      threadId: "thread-1",
      seq: 2,
      createdAt: "2026-12-15T08:31:00.000Z",
      kind: "system_notice",
      payload: {
        level: "error",
        message: "Scheduled task failed: API quota exceeded.",
      },
    };
    expect(formatEventNotification(errEv, mockThread)).toEqual({
      title: "Karli needs attention",
      body: "Scheduled task failed: API quota exceeded.",
      threadId: "thread-1",
    });

    const infoEv: KarliEvent = {
      id: "ev-3",
      threadId: "thread-1",
      seq: 3,
      createdAt: "2026-12-15T08:32:00.000Z",
      kind: "system_notice",
      payload: { level: "info", message: "Falling back to secondary model" },
    };
    expect(formatEventNotification(infoEv, mockThread)).toBeNull();
  });

  it("formats private browser Take Control sign-in notifications", () => {
    const req: ComputerSignInRequest = {
      requestId: "req-1",
      threadId: "thread-1",
      url: "https://www.linkedin.com/login",
      service: "LinkedIn",
      reason: "Sign in to LinkedIn so Karli can draft your post.",
      createdAt: "2026-12-15T08:35:00.000Z",
    };

    expect(formatSignInNotification(req)).toEqual({
      title: "Sign in to LinkedIn",
      body: "Sign in to LinkedIn so Karli can draft your post.",
      threadId: "thread-1",
    });
  });
});

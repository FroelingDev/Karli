import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ComposerActionButton,
  resolveComposerActionMode,
} from "../ComposerActionButton.js";

describe("resolveComposerActionMode", () => {
  it("returns disabled when idle and cannot send", () => {
    expect(
      resolveComposerActionMode({ isWorking: false, canSend: false }),
    ).toBe("disabled");
  });

  it("returns send when idle and can send", () => {
    expect(
      resolveComposerActionMode({ isWorking: false, canSend: true }),
    ).toBe("send");
  });

  it("returns stop when working and composer has no draft or attachments", () => {
    expect(
      resolveComposerActionMode({ isWorking: true, canSend: false }),
    ).toBe("stop");
  });

  it("returns stop-and-send when working and user has a sendable follow-up", () => {
    expect(
      resolveComposerActionMode({ isWorking: true, canSend: true }),
    ).toBe("stop-and-send");
  });

  it("keeps stop mode while isStopping is true and run is still active", () => {
    expect(
      resolveComposerActionMode({
        isWorking: true,
        canSend: false,
        isStopping: true,
      }),
    ).toBe("stop");
    expect(
      resolveComposerActionMode({
        isWorking: true,
        canSend: true,
        isStopping: true,
      }),
    ).toBe("stop-and-send");
  });

  it("ignores stale isStopping once the run is no longer working", () => {
    expect(
      resolveComposerActionMode({
        isWorking: false,
        canSend: false,
        isStopping: true,
      }),
    ).toBe("disabled");
    expect(
      resolveComposerActionMode({
        isWorking: false,
        canSend: true,
        isStopping: true,
      }),
    ).toBe("send");
  });
});

describe("ComposerActionButton markup", () => {
  const noop = () => undefined;

  it("renders a single disabled send button when idle and empty", () => {
    const html = renderToStaticMarkup(
      React.createElement(ComposerActionButton, {
        isWorking: false,
        canSend: false,
        onSend: noop,
        onStop: noop,
      }),
    );

    expect(html).toContain('data-mode="disabled"');
    expect(html).toContain('class="karli-send-btn"');
    expect(html).toContain('aria-label="Send message"');
    expect(html).toContain("disabled");
    expect(html).not.toContain("karli-stop-btn");
  });

  it("renders a single enabled send button when idle with sendable content", () => {
    const html = renderToStaticMarkup(
      React.createElement(ComposerActionButton, {
        isWorking: false,
        canSend: true,
        onSend: noop,
        onStop: noop,
      }),
    );

    expect(html).toContain('data-mode="send"');
    expect(html).toContain('class="karli-send-btn"');
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("karli-stop-btn");
  });

  it("renders the primary stop button when working without a draft", () => {
    const html = renderToStaticMarkup(
      React.createElement(ComposerActionButton, {
        isWorking: true,
        canSend: false,
        onSend: noop,
        onStop: noop,
      }),
    );

    expect(html).toContain('data-mode="stop"');
    expect(html).toContain('class="karli-stop-btn"');
    expect(html).toContain('aria-label="Stop Karli"');
    expect(html).toContain('title="Stop generating (Esc)"');
    expect(html).not.toContain("karli-send-btn");
  });

  it("renders the secondary stop button beside send when working with a draft", () => {
    const html = renderToStaticMarkup(
      React.createElement(ComposerActionButton, {
        isWorking: true,
        canSend: true,
        onSend: noop,
        onStop: noop,
      }),
    );

    expect(html).toContain('data-mode="stop-and-send"');
    expect(html).toContain('class="karli-stop-btn-secondary"');
    expect(html).toContain('class="karli-send-btn"');
    expect(html).toContain('aria-label="Stop Karli"');
    expect(html).toContain('aria-label="Send message"');
    expect(html.indexOf("karli-stop-btn-secondary")).toBeLessThan(
      html.indexOf("karli-send-btn"),
    );
  });

  it("marks the stop button as stopping and aria-disabled while awaiting cancellation", () => {
    const html = renderToStaticMarkup(
      React.createElement(ComposerActionButton, {
        isWorking: true,
        canSend: false,
        isStopping: true,
        onSend: noop,
        onStop: noop,
      }),
    );

    expect(html).toContain('data-stopping="true"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-label="Stopping Karli"');
  });

  it("merges custom className onto the actions container", () => {
    const html = renderToStaticMarkup(
      React.createElement(ComposerActionButton, {
        isWorking: false,
        canSend: true,
        onSend: noop,
        onStop: noop,
        className: "karli-composer-send-slot custom-extra",
      }),
    );

    expect(html).toContain(
      'class="karli-composer-actions karli-composer-send-slot custom-extra"',
    );
  });
});

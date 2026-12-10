import * as React from "react";
import { createStickToBottom, type StickToBottomState } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";

export interface KarliMessageStreamProps {
  children: React.ReactNode;
  className?: string;
  jumpLabel?: string;
}

/**
 * Calm, Muse-inspired scrolling message stream built on @ui-sdk/core's `createStickToBottom`.
 * Automatically follows streaming Karli multi-messages, releases immediately when the user
 * scrolls up to read history, and shows a refined floating scroll-to-bottom button (compact
 * circular arrow normally, expanding into a crisp pill with a live accent dot on unseen messages).
 */
export function KarliMessageStream({
  children,
  className,
  jumpLabel = "New messages",
}: KarliMessageStreamProps): React.ReactElement {
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const [stick] = React.useState(() => createStickToBottom({ threshold: 48 }));
  const scrollState: StickToBottomState = React.useSyncExternalStore(
    stick.subscribe,
    stick.get,
    stick.get,
  );

  React.useEffect(() => {
    const el = scrollerRef.current;
    return el ? stick.connect(el) : undefined;
  }, [stick]);

  const showJump = !scrollState.following && !scrollState.atBottom;

  return (
    <div style={{ position: "relative", display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div
        ref={scrollerRef}
        role="log"
        aria-live="polite"
        tabIndex={0}
        className={className}
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "24px 20px",
          fontFamily: "var(--karli-font-sans)",
        }}
      >
        {children}
      </div>

      {showJump ? (
        <div className="karli-jump-latest-wrap">
          <Button
            aria-label={scrollState.unseen ? jumpLabel : "Scroll to latest messages"}
            title={scrollState.unseen ? jumpLabel : "Scroll to bottom"}
            data-unseen={scrollState.unseen ? "true" : "false"}
            className="karli-jump-latest-btn"
            onClick={() => stick.scrollToBottom({ behavior: "smooth" })}
          >
            {scrollState.unseen ? (
              <>
                <span className="karli-jump-latest-dot" aria-hidden="true" />
                <span>{jumpLabel}</span>
              </>
            ) : null}
            <svg
              className="karli-jump-latest-arrow"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M12 5.5V18.5M12 18.5L6.5 13M12 18.5L17.5 13"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

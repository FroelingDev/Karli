import * as React from "react";
import { Button } from "@ui-sdk/react/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import {
  CheckGlassIcon,
  CopyGlassIcon,
  MoreDotsGlassIcon,
  PlusGlassIcon,
  ReactGlassIcon,
  ReplyGlassIcon,
} from "./GlassIcons.js";

const QUICK_NATIVE_EMOJIS = ["👍", "❤️", "😂", "🔥", "😮", "🙏", "🎉", "👀"];

const EXTENDED_NATIVE_EMOJIS = [
  "👍", "👎", "❤️", "🔥", "✨", "🎉", "😂", "😮",
  "🙏", "👀", "💯", "🚀", "🤔", "👏", "😍", "🤯",
  "✅", "⚡", "💡", "🎯", "🧠", "🫡", "🙌", "🥳",
];

export interface MessageHoverActionsProps {
  messageId: string;
  messageText: string;
  align: "left" | "right";
  reactions: string[];
  onToggleReaction: (messageId: string, emoji: string) => void;
  onReply: (messageId: string, text: string) => void;
}

/**
 * Grokbot-style hover action bar beside each chat bubble:
 * - Native macOS Emoji Reaction picker
 * - Reply / Reference arrow (quotes message in composer)
 * - `...` More menu (Copy full message, Copy message ID)
 */
export function MessageHoverActions({
  messageId,
  messageText,
  align,
  reactions,
  onToggleReaction,
  onReply,
}: MessageHoverActionsProps): React.ReactElement {
  const [emojiOpen, setEmojiOpen] = React.useState(false);
  const [showAllEmojis, setShowAllEmojis] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [copiedField, setCopiedField] = React.useState<"text" | "id" | null>(null);

  const copyValue = async (field: "text" | "id", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField(null);
        setMenuOpen(false);
      }, 900);
    } catch {
      setMenuOpen(false);
    }
  };

  const anyOpen = emojiOpen || menuOpen;

  return (
    <div
      className="karli-msg-actions"
      data-align={align}
      data-open={anyOpen ? "true" : "false"}
    >
      {/* 1. Native macOS Emoji Reaction Picker */}
      <Popover
        open={emojiOpen}
        onOpenChange={(next) => {
          setEmojiOpen(next);
          if (!next) setShowAllEmojis(false);
        }}
      >
        <PopoverTrigger
          aria-label="React with emoji"
          title="React"
          className="karli-msg-action-btn"
        >
          <ReactGlassIcon size={15} />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align={align === "left" ? "start" : "end"}
          sideOffset={8}
          className="karli-emoji-popover"
        >
          {showAllEmojis ? (
            <div className="karli-emoji-grid">
              {EXTENDED_NATIVE_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="karli-emoji-btn"
                  data-selected={reactions.includes(emoji) ? "true" : "false"}
                  onClick={() => {
                    onToggleReaction(messageId, emoji);
                    setEmojiOpen(false);
                    setShowAllEmojis(false);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : (
            <div className="karli-emoji-strip">
              {QUICK_NATIVE_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="karli-emoji-btn"
                  data-selected={reactions.includes(emoji) ? "true" : "false"}
                  onClick={() => {
                    onToggleReaction(messageId, emoji);
                    setEmojiOpen(false);
                  }}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                aria-label="More emojis"
                title="More emojis"
                className="karli-emoji-more-btn"
                onClick={() => setShowAllEmojis(true)}
              >
                <PlusGlassIcon size={13} />
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>

      {/* 2. Reply / Reference arrow */}
      <Button
        aria-label="Reply and reference message"
        title="Reply"
        className="karli-msg-action-btn"
        onClick={() => onReply(messageId, messageText)}
      >
        <ReplyGlassIcon size={15} />
      </Button>

      {/* 3. More (...) menu: Copy / Copy message ID */}
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger
          aria-label="More message actions"
          title="More"
          className="karli-msg-action-btn"
        >
          <MoreDotsGlassIcon size={15} />
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align={align === "left" ? "start" : "end"}
          sideOffset={6}
          className="karli-msg-more-popover"
        >
          <button
            type="button"
            className="karli-account-menu-item"
            onClick={() => copyValue("text", messageText).catch(() => undefined)}
          >
            {copiedField === "text" ? (
              <CheckGlassIcon size={15} />
            ) : (
              <CopyGlassIcon size={15} />
            )}
            <span>{copiedField === "text" ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            className="karli-account-menu-item"
            onClick={() => copyValue("id", messageId).catch(() => undefined)}
          >
            {copiedField === "id" ? (
              <CheckGlassIcon size={15} />
            ) : (
              <CopyGlassIcon size={15} />
            )}
            <span>{copiedField === "id" ? "Copied ID" : "Copy message ID"}</span>
          </button>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export interface MessageReactionsBarProps {
  messageId: string;
  reactions: string[];
  align: "left" | "right";
  onToggleReaction: (messageId: string, emoji: string) => void;
}

export function MessageReactionsBar({
  messageId,
  reactions,
  align,
  onToggleReaction,
}: MessageReactionsBarProps): React.ReactElement | null {
  if (reactions.length === 0) return null;
  return (
    <div className="karli-reactions-bar" data-align={align}>
      {reactions.map((emoji) => (
        <button
          key={emoji}
          type="button"
          className="karli-reaction-pill"
          title="Click to remove reaction"
          onClick={() => onToggleReaction(messageId, emoji)}
        >
          <span className="karli-native-emoji">{emoji}</span>
        </button>
      ))}
    </div>
  );
}

import * as React from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { CloseGlassIcon } from "./GlassIcons.js";

export interface KeyboardShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ label: string; keys: string[] }>;
}> = [
  {
    title: "Navigation",
    items: [
      { label: "Search chats, artifacts & commands", keys: ["⌘", "K"] },
      { label: "Toggle side panel", keys: ["⌘", "B"] },
      { label: "New side chat", keys: ["⌘", "N"] },
      { label: "Open Settings", keys: ["⌘", ","] },
      { label: "Keyboard shortcuts", keys: ["⌘", "/"] },
    ],
  },
  {
    title: "Chat & Composer",
    items: [
      { label: "Send message", keys: ["Enter"] },
      { label: "Insert newline", keys: ["Shift", "Enter"] },
      { label: "Quote highlighted chat text", keys: ["⌘", "L"] },
    ],
  },
];

export function KeyboardShortcutsModal({
  open,
  onOpenChange,
}: KeyboardShortcutsModalProps): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="karli-dialog-backdrop" />
      <DialogContent className="karli-dialog-content karli-shortcuts-modal">
        <div className="karli-dialog-header">
          <div>
            <DialogTitle className="karli-dialog-title">Keyboard shortcuts</DialogTitle>
            <DialogDescription className="karli-dialog-desc">
              Navigate Karli without leaving the keyboard.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close keyboard shortcuts" className="karli-glass-icon-btn">
            <CloseGlassIcon size={15} />
          </DialogClose>
        </div>

        <div className="karli-shortcuts-groups">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="karli-shortcuts-group">
              <div className="karli-shortcuts-group-title">{group.title}</div>
              <div className="karli-shortcuts-list">
                {group.items.map((item) => (
                  <div key={item.label} className="karli-shortcut-row">
                    <span>{item.label}</span>
                    <span className="karli-shortcut-keys">
                      {item.keys.map((k) => (
                        <kbd key={k} className="karli-palette-kbd">
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

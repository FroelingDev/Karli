import * as React from "react";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import {
  ChangelogGlassIcon,
  CloseGlassIcon,
  IosAppGlassIcon,
  KeyboardGlassIcon,
  MenuEqualsGlassIcon,
  SettingsGlassIcon,
  SignOutGlassIcon,
  SupportGlassIcon,
} from "./GlassIcons.js";

export interface AccountModalProps {
  userName?: string;
  userEmail?: string;
  userInitials?: string;
  userAvatarUrl?: string;
  hostName: string;
  isConnected: boolean;
  collapsed?: boolean;
  variant?: "rail-menu" | "profile";
  onOpenSettings: () => void;
  onOpenShortcuts?: () => void;
  onOpenIosApp: () => void;
  onSignOut: () => void;
}

const CHANGELOG_ENTRIES = [
  {
    version: "v0.5.0",
    date: "Dec 18, 2026",
    items: [
      "Muse-inspired dual-layer shell: permanent 76px icon rail + contextual secondary sidebar",
      "Full-canvas Spaces & Artifacts Library, Scheduled Tasks, and Connect Apps workspaces",
      "Day-grouped Activity Timeline & collapsible scheduled tasks in the Karli Inspector",
      "Centered chat timestamp dividers, grouped iMessage bubble corners & Keyboard Shortcuts (⌘/)",
    ],
  },
  {
    version: "v0.4.0",
    date: "Dec 9, 2026",
    items: [
      "Floating Karli center medallion with animated mascot slot & live step status",
      "Antigravity CLI (ACP) protocol support alongside Claude Code & Codex BYO subscriptions",
      "iMessage-style chat bubbles with universal file attachments (+ button)",
      "Full Settings modal with Default, Secondary & Tertiary AI model routing",
    ],
  },
  {
    version: "v0.3.0",
    date: "Dec 8, 2026",
    items: [
      "Full Karli MCP app-control tools (schedules, conversations, models, artifacts)",
      "Encrypted Supabase Mobile Channel for Karli iOS companion app",
    ],
  },
];

/**
 * Grokbot-style bottom sidebar user bar + Liquid Glass popover menu
 * exposing Settings, Changelogs, Support, Get the iOS App, and Sign Out.
 */
export function AccountModal({
  userName = "Karli User",
  userEmail,
  userInitials = "KU",
  userAvatarUrl,
  hostName,
  isConnected,
  collapsed = false,
  variant = "profile",
  onOpenSettings,
  onOpenShortcuts,
  onOpenIosApp,
  onSignOut,
}: AccountModalProps): React.ReactElement {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [infoModal, setInfoModal] = React.useState<"changelogs" | "support" | null>(
    null,
  );

  const isRail = variant === "rail-menu";

  return (
    <>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        {isRail ? (
          <PopoverTrigger
            aria-label="Menu and Settings"
            title="Menu & Settings (⌘,)"
            className="karli-rail-btn"
            data-active={menuOpen ? "true" : "false"}
          >
            <MenuEqualsGlassIcon size={20} />
          </PopoverTrigger>
        ) : (
          <PopoverTrigger
            aria-label={`Account menu for ${userName}`}
            title={userName}
            className="karli-account-trigger"
          >
            <span className="karli-user-avatar" aria-hidden="true">
              {userAvatarUrl ? (
                <img src={userAvatarUrl} alt="" className="karli-user-avatar-img" />
              ) : (
                userInitials
              )}
            </span>
            {!collapsed ? <span className="karli-user-name">{userName}</span> : null}
          </PopoverTrigger>
        )}

        <PopoverContent
          side={isRail || collapsed ? "right" : "top"}
          align={isRail || collapsed ? "end" : "start"}
          sideOffset={10}
          className="karli-account-popover"
        >
          <div className="karli-account-popover-head">
            <span className="karli-user-avatar karli-user-avatar-lg" aria-hidden="true">
              {userAvatarUrl ? (
                <img src={userAvatarUrl} alt="" className="karli-user-avatar-img" />
              ) : (
                userInitials
              )}
            </span>
            <div className="karli-account-popover-copy">
              <strong>{userName}</strong>
              <span>
                <span
                  className="karli-dot"
                  data-online={isConnected ? "true" : "false"}
                />
                {userEmail ? `${userEmail} · ${hostName}` : hostName}
              </span>
            </div>
          </div>

          <div className="karli-account-menu-divider" />

          <div className="karli-account-menu-list">
            {onOpenShortcuts ? (
              <Button
                className="karli-account-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenShortcuts();
                }}
              >
                <KeyboardGlassIcon size={16} />
                <span className="karli-account-menu-label">Keyboard shortcuts</span>
                <kbd className="karli-account-menu-kbd">⌘/</kbd>
              </Button>
            ) : null}

            <Button
              className="karli-account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                onOpenIosApp();
              }}
            >
              <IosAppGlassIcon size={16} />
              <span className="karli-account-menu-label">Get the iOS App</span>
            </Button>

            <Button
              className="karli-account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                setInfoModal("changelogs");
              }}
            >
              <ChangelogGlassIcon size={16} />
              <span className="karli-account-menu-label">Changelogs</span>
            </Button>

            <Button
              className="karli-account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                setInfoModal("support");
              }}
            >
              <SupportGlassIcon size={16} />
              <span className="karli-account-menu-label">Support</span>
            </Button>
          </div>

          <div className="karli-account-menu-divider" />

          <div className="karli-account-menu-list">
            <Button
              className="karli-account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                onOpenSettings();
              }}
            >
              <SettingsGlassIcon size={16} />
              <span className="karli-account-menu-label">Settings</span>
              <kbd className="karli-account-menu-kbd">⌘,</kbd>
            </Button>

            <Button
              className="karli-account-menu-item karli-account-menu-danger"
              onClick={() => {
                setMenuOpen(false);
                onSignOut();
              }}
            >
              <SignOutGlassIcon size={16} />
              <span className="karli-account-menu-label">Sign Out</span>
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <Dialog
        open={infoModal !== null}
        onOpenChange={(open) => {
          if (!open) setInfoModal(null);
        }}
      >
        <DialogBackdrop className="karli-dialog-backdrop" />
        <DialogContent className="karli-dialog-content">
          <div className="karli-dialog-header">
            <div>
              <DialogTitle className="karli-dialog-title">
                {infoModal === "changelogs" ? "Karli Changelogs" : "Karli Support"}
              </DialogTitle>
              <DialogDescription className="karli-dialog-desc">
                {infoModal === "changelogs"
                  ? "Recent updates and improvements to Karli Desktop."
                  : "Get help with local BYO subscriptions, Antigravity ACP, or Mobile pairing."}
              </DialogDescription>
            </div>
            <DialogClose aria-label="Close" className="karli-glass-icon-btn">
              <CloseGlassIcon size={16} />
            </DialogClose>
          </div>

          {infoModal === "changelogs" ? (
            <div className="karli-schedule-list">
              {CHANGELOG_ENTRIES.map((release) => (
                <div
                  key={release.version}
                  className="karli-schedule-card"
                  style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 13.5 }}>{release.version}</strong>
                    <span className="karli-thread-meta">{release.date}</span>
                  </div>
                  <ul className="karli-changelog-list">
                    {release.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <div className="karli-schedule-list">
              <div
                className="karli-schedule-card"
                style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}
              >
                <div className="karli-schedule-name">Local BYO Subscriptions</div>
                <div className="karli-schedule-goal">
                  Karli uses your local Claude Code, Antigravity CLI (ACP), Codex CLI, and
                  OpenCode subscriptions directly on your Mac. Run <code>agy acp --login</code> or{" "}
                  <code>opencode auth login</code> in Terminal to connect providers.
                </div>
              </div>
              <div
                className="karli-schedule-card"
                style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}
              >
                <div className="karli-schedule-name">Need Help?</div>
                <div className="karli-schedule-goal">
                  Reach out anytime at <strong>support@karli.app</strong> or ask Karli
                  directly in Main Chat to inspect your host status and settings.
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

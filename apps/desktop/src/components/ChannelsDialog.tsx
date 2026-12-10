import * as React from "react";
import { createKarliSupabaseClient } from "@karli/client-runtime";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import {
  CloseGlassIcon,
  PluginsGlassIcon,
  ShieldCheckGlassIcon,
} from "./GlassIcons.js";

export interface ChannelTunnelStatus {
  connected: boolean;
  hostId: string;
  hostName: string;
  hostPublicKey: string;
  userId: string | null;
  connectedClients: number;
  pairingPayload: string;
}

export interface ChannelsDialogProps {
  status: ChannelTunnelStatus | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  activeSession?: {
    supabaseUrl: string;
    supabaseAnonKey: string;
    accessToken: string;
    refreshToken: string;
    userId: string;
    email: string;
  } | null;
  onConnect: (input: {
    supabaseUrl: string;
    supabaseAnonKey: string;
    accessToken: string;
    refreshToken: string;
    userId: string;
  }) => Promise<void>;
  onDisconnect: () => Promise<void>;
}

/**
 * Supabase Channels & Plugins dialog built with @ui-sdk/react Dialog.
 */
export function ChannelsDialog({
  status,
  open,
  onOpenChange,
  activeSession,
  onConnect,
  onDisconnect,
}: ChannelsDialogProps): React.ReactElement {
  const envUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || "";
  const envAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || "";

  const [supabaseUrl, setSupabaseUrl] = React.useState(() => {
    const stored = localStorage.getItem("karli_supabase_url")?.trim() || "";
    if (stored && stored !== "http://127.0.0.1:54321") return stored;
    return envUrl || stored || "http://127.0.0.1:54321";
  });
  const [supabaseAnonKey, setSupabaseAnonKey] = React.useState(
    () => localStorage.getItem("karli_supabase_anon_key")?.trim() || envAnonKey,
  );
  const [authMode, setAuthMode] = React.useState<"signin" | "signup">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const handleSignInAndConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const cleanUrl = supabaseUrl.trim();
      const cleanKey = supabaseAnonKey.trim();
      localStorage.setItem("karli_supabase_url", cleanUrl);
      localStorage.setItem("karli_supabase_anon_key", cleanKey);

      const supabase = createKarliSupabaseClient({
        supabaseUrl: cleanUrl,
        supabaseAnonKey: cleanKey,
      });

      const authResult =
        authMode === "signup"
          ? await supabase.auth.signUp({
              email: email.trim(),
              password,
            })
          : await supabase.auth.signInWithPassword({
              email: email.trim(),
              password,
            });

      if (authResult.error) {
        throw new Error(authResult.error.message);
      }

      if (authMode === "signup" && !authResult.data.session) {
        setNotice(
          "Account created! Check your email to confirm your address, then sign in.",
        );
        setAuthMode("signin");
        setPassword("");
        return;
      }

      if (!authResult.data.session || !authResult.data.user) {
        throw new Error("Authentication did not return an active session");
      }

      await onConnect({
        supabaseUrl: cleanUrl,
        supabaseAnonKey: cleanKey,
        accessToken: authResult.data.session.access_token,
        refreshToken: authResult.data.session.refresh_token,
        userId: authResult.data.user.id,
      });
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger className="karli-sidebar-option-row">
        <span className="karli-sidebar-option-icon">
          <PluginsGlassIcon size={16} />
        </span>
        <span className="karli-sidebar-option-label">Plugins &amp; iOS</span>
        <span
          className="karli-dot"
          style={{ marginLeft: "auto" }}
          data-online={status?.connected ? "true" : "false"}
        />
      </DialogTrigger>

      <DialogBackdrop className="karli-dialog-backdrop" />
      <DialogContent className="karli-dialog-content">
        <div className="karli-dialog-header">
          <div>
            <DialogTitle className="karli-dialog-title">
              Karli Mobile Channel
            </DialogTitle>
            <DialogDescription className="karli-dialog-desc">
              Sign into Supabase to expose your local Claude Code, Antigravity CLI (ACP),
              Codex, and OpenCode subscriptions to Karli Mobile over an end-to-end encrypted tunnel.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close mobile channel" className="karli-glass-icon-btn">
            <CloseGlassIcon size={16} />
          </DialogClose>
        </div>

        {status?.connected ? (
          <div
            className="karli-schedule-card"
            style={{ flexDirection: "column", alignItems: "stretch" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <ShieldCheckGlassIcon size={18} />
              <strong style={{ fontSize: 13 }}>
                Channel Live · {status.hostName}
              </strong>
            </div>
            <div className="karli-schedule-meta">
              <span>Host ID: {status.hostId}</span>
              <span>· E2EE Clients: {status.connectedClients}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
              <Button
                className="karli-glass-btn karli-glass-pill"
                onClick={() => onDisconnect().catch(() => undefined)}
              >
                Disconnect Channel
              </Button>
            </div>
          </div>
        ) : activeSession ? (
          <div
            className="karli-schedule-card"
            style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
          >
            <div style={{ fontSize: 13 }}>
              Signed in as <strong>{activeSession.email}</strong>. Open the encrypted
              Supabase Realtime tunnel to connect Karli Mobile to this Mac.
            </div>
            {error ? (
              <div className="karli-notice" data-level="error">
                {error}
              </div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button
                type="button"
                disabled={busy}
                className="karli-glass-primary-btn karli-glass-pill"
                onClick={async () => {
                  setError(null);
                  setBusy(true);
                  try {
                    await onConnect({
                      supabaseUrl: activeSession.supabaseUrl,
                      supabaseAnonKey: activeSession.supabaseAnonKey,
                      accessToken: activeSession.accessToken,
                      refreshToken: activeSession.refreshToken,
                      userId: activeSession.userId,
                    });
                  } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Connecting tunnel…" : "Open Encrypted Channel"}
              </Button>
            </div>
          </div>
        ) : (
          <form className="karli-schedule-form" onSubmit={handleSignInAndConnect}>
            <Input
              aria-label="Supabase URL"
              placeholder="https://your-project.supabase.co"
              value={supabaseUrl}
              onChange={(e) => setSupabaseUrl(e.target.value)}
              className="karli-input"
              required
            />
            <Input
              aria-label="Supabase Anon Key"
              placeholder="Supabase anon public key"
              value={supabaseAnonKey}
              onChange={(e) => setSupabaseAnonKey(e.target.value)}
              className="karli-input"
              required
            />
            <div className="karli-schedule-form-row">
              <Input
                aria-label="Account email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="karli-input"
                required
              />
              <Input
                aria-label="Account password"
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="karli-input"
                required
              />
            </div>
            {notice ? (
              <div className="karli-notice" data-level="info">
                {notice}
              </div>
            ) : null}
            {error ? (
              <div className="karli-notice" data-level="error">
                {error}
              </div>
            ) : null}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <Button
                type="button"
                className="karli-glass-btn karli-glass-pill"
                onClick={() => {
                  setAuthMode((m) => (m === "signin" ? "signup" : "signin"));
                  setError(null);
                  setNotice(null);
                }}
              >
                {authMode === "signin" ? "Create account" : "Have an account? Sign in"}
              </Button>
              <Button
                type="submit"
                disabled={busy || !supabaseUrl || !supabaseAnonKey || !email || !password}
                className="karli-glass-primary-btn karli-glass-pill"
              >
                {busy
                  ? authMode === "signup"
                    ? "Creating account…"
                    : "Connecting tunnel…"
                  : authMode === "signup"
                    ? "Sign up & Connect"
                    : "Sign in & Open Encrypted Channel"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

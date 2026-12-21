import * as React from "react";
import { Button } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import type { SupabaseAuthState } from "../hooks/useSupabaseAuth.js";
import {
  ArrowRightGlassIcon,
  BackGlassIcon,
  BrandGlassIcon,
  DesktopGlassIcon,
  EyeSlashGlassIcon,
  LockGlassIcon,
  MailGlassIcon,
  PreviewGlassIcon,
  ServerGlassIcon,
  ShieldCheckGlassIcon,
} from "./GlassIcons.js";
import { KarliAvatar } from "./KarliAvatar.js";
import { DEFAULT_KARLI_AVATAR } from "./defaultAvatar.js";

export type AuthView =
  | "signin"
  | "signup"
  | "forgot-password"
  | "verify-email"
  | "self-host";

export interface AuthScreenProps {
  auth: SupabaseAuthState;
  onContinueLocal?: () => void;
  onConnectSelfHosted?: (input: { url: string; authToken: string }) => void;
}

/**
 * Full-window Muse-inspired authentication & connection gate for Karli.
 * Supports Karli Cloud (Supabase sign-in + auto-provisioned Railway daemon),
 * Local Mac mode (no account required), and Self-Hosted server mode.
 */
export function AuthScreen({
  auth,
  onContinueLocal,
  onConnectSelfHosted,
}: AuthScreenProps): React.ReactElement {
  const runtimeDefaultDaemonUrl =
    typeof window !== "undefined"
      ? (window.__KARLI_RUNTIME_CONFIG__?.defaultDaemonUrl?.trim() ?? "")
      : "";
  const [view, setView] = React.useState<AuthView>(() =>
    !auth.configured && runtimeDefaultDaemonUrl && onConnectSelfHosted
      ? "self-host"
      : "signin",
  );
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);

  // Self-hosted server fields (Railway / VPS)
  const [selfHostUrl, setSelfHostUrl] = React.useState(runtimeDefaultDaemonUrl);
  const [selfHostToken, setSelfHostToken] = React.useState("");

  // Fallback setup fields shown only if VITE_SUPABASE_* env vars are absent
  const [setupUrl, setSetupUrl] = React.useState(auth.supabaseUrl);
  const [setupKey, setSetupKey] = React.useState(auth.supabaseAnonKey);

  const switchView = (next: AuthView) => {
    setView(next);
    setError(null);
    setInfo(null);
    if (next !== "verify-email") {
      setPassword("");
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await auth.signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      const result = await auth.signUp({ fullName, email, password });
      if (result.needsEmailConfirmation) {
        setView("verify-email");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await auth.resetPassword(email);
      setInfo(`Password reset instructions sent to ${email.trim()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResendConfirmation = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await auth.resendConfirmation(email);
      setInfo(`We sent a fresh confirmation email to ${email.trim()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!setupUrl.trim() || !setupKey.trim()) {
      setError("Both Supabase URL and publishable key are required.");
      return;
    }
    auth.updateConfig(setupUrl, setupKey);
  };

  const handleConnectSelfHost = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = selfHostUrl.trim().replace(/\/+$/, "");
    if (!cleaned) {
      setError("Enter your Karli daemon server URL (e.g. https://my-karli.up.railway.app).");
      return;
    }
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("URL must start with http:// or https://");
      }
    } catch {
      setError("Enter a valid http:// or https:// server URL.");
      return;
    }
    onConnectSelfHosted?.({ url: cleaned, authToken: selfHostToken.trim() });
  };

  const projectLabel = React.useMemo(() => {
    try {
      const host = new URL(auth.supabaseUrl).hostname;
      return host.split(".")[0] || "supabase";
    } catch {
      return "supabase";
    }
  }, [auth.supabaseUrl]);

  return (
    <div className="karli-auth-shell">
      {/* macOS traffic-light draggable titlebar region */}
      <div className="karli-auth-titlebar" />

      <main className="karli-auth-stage">
        <div className="karli-auth-container">
          {/* Living Character Brand Mark */}
          <div className="karli-auth-brand">
            <div className="karli-auth-brand-tile">
              <KarliAvatar
                avatar={DEFAULT_KARLI_AVATAR}
                state="idle"
                daemonUrl=""
                size={84}
                fallback={<BrandGlassIcon size={28} />}
              />
            </div>
            <span className="karli-auth-brand-wordmark">Karli</span>
          </div>

          {view === "self-host" ? (
            <section className="karli-auth-card" aria-label="Connect self-hosted server">
              <button
                type="button"
                className="karli-auth-back-btn"
                onClick={() => switchView("signin")}
              >
                <BackGlassIcon size={14} />
                <span>Back</span>
              </button>

              <header className="karli-auth-card-head">
                <h1 className="karli-auth-title">Connect your server</h1>
                <p className="karli-auth-subtitle">
                  Point Karli at your own Railway, Docker, or VPS daemon instance. No cloud account required.
                </p>
              </header>

              <form className="karli-auth-form" onSubmit={handleConnectSelfHost}>
                <Field name="selfHostUrl" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Server URL</FieldLabel>
                  <Input
                    type="url"
                    autoFocus
                    placeholder="https://my-karli.up.railway.app"
                    value={selfHostUrl}
                    onChange={(e) => setSelfHostUrl(e.target.value)}
                    className="karli-auth-input"
                    required
                  />
                </Field>

                <Field name="selfHostToken" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">
                    Daemon token (KARLI_DAEMON_TOKEN)
                  </FieldLabel>
                  <Input
                    type="password"
                    placeholder="Optional bearer token"
                    value={selfHostToken}
                    onChange={(e) => setSelfHostToken(e.target.value)}
                    className="karli-auth-input"
                  />
                </Field>

                {error ? (
                  <div className="karli-auth-alert" data-tone="error" role="alert">
                    {error}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  className="karli-glass-primary-btn karli-auth-submit"
                  disabled={!selfHostUrl.trim()}
                >
                  <span>Connect server</span>
                  <ArrowRightGlassIcon size={14} />
                </Button>
              </form>
            </section>
          ) : !auth.configured ? (
            <section className="karli-auth-card" aria-label="Connect Supabase">
              <header className="karli-auth-card-head">
                <h1 className="karli-auth-title">Connect Supabase</h1>
                <p className="karli-auth-subtitle">
                  Enter your Supabase project URL and publishable key to sign in.
                </p>
              </header>

              <form className="karli-auth-form" onSubmit={handleSaveConfig}>
                <Field name="supabaseUrl" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Project URL</FieldLabel>
                  <Input
                    type="url"
                    placeholder="https://your-project.supabase.co"
                    value={setupUrl}
                    onChange={(e) => setSetupUrl(e.target.value)}
                    className="karli-auth-input"
                    required
                  />
                </Field>

                <Field name="supabaseAnonKey" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Publishable key</FieldLabel>
                  <Input
                    type="text"
                    placeholder="sb_publishable_..."
                    value={setupKey}
                    onChange={(e) => setSetupKey(e.target.value)}
                    className="karli-auth-input"
                    required
                  />
                </Field>

                {error ? (
                  <div className="karli-auth-alert" data-tone="error" role="alert">
                    {error}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  className="karli-glass-primary-btn karli-auth-submit"
                  disabled={!setupUrl.trim() || !setupKey.trim()}
                >
                  <span>Continue</span>
                  <ArrowRightGlassIcon size={14} />
                </Button>
              </form>
            </section>
          ) : view === "signin" ? (
            <section className="karli-auth-card" aria-label="Sign in">
              <header className="karli-auth-card-head">
                <h1 className="karli-auth-title">Welcome back</h1>
                <p className="karli-auth-subtitle">
                  Sign in to access your local AI subscriptions, workspace, and encrypted sync.
                </p>
              </header>

              <form className="karli-auth-form" onSubmit={handleSignIn}>
                <Field name="email" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Email</FieldLabel>
                  <Input
                    type="email"
                    autoComplete="email"
                    autoFocus
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="karli-auth-input"
                    required
                  />
                </Field>

                <Field name="password" className="karli-auth-field">
                  <div className="karli-auth-label-row">
                    <FieldLabel className="karli-auth-label">Password</FieldLabel>
                    <button
                      type="button"
                      className="karli-auth-inline-link"
                      onClick={() => switchView("forgot-password")}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="karli-auth-password-wrap">
                    <Input
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="karli-auth-input karli-auth-input-password"
                      required
                    />
                    <button
                      type="button"
                      className="karli-auth-eye-btn"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? (
                        <EyeSlashGlassIcon size={15} />
                      ) : (
                        <PreviewGlassIcon size={15} />
                      )}
                    </button>
                  </div>
                </Field>

                {info ? (
                  <div className="karli-auth-alert" data-tone="info" role="status">
                    {info}
                  </div>
                ) : null}

                {error ? (
                  <div className="karli-auth-alert" data-tone="error" role="alert">
                    {error}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  className="karli-glass-primary-btn karli-auth-submit"
                  disabled={busy || !email.trim() || !password}
                >
                  <span>{busy ? "Signing in…" : "Continue to Karli"}</span>
                  {!busy ? <ArrowRightGlassIcon size={14} /> : null}
                </Button>
              </form>

              <footer className="karli-auth-card-foot">
                <span>New to Karli?</span>
                <button
                  type="button"
                  className="karli-auth-switch-link"
                  onClick={() => switchView("signup")}
                >
                  Create an account
                </button>
              </footer>
            </section>
          ) : view === "signup" ? (
            <section className="karli-auth-card" aria-label="Create account">
              <header className="karli-auth-card-head">
                <h1 className="karli-auth-title">Create your account</h1>
                <p className="karli-auth-subtitle">
                  Get started with your personal AI workspace and encrypted Mac-to-iOS channel.
                </p>
              </header>

              <form className="karli-auth-form" onSubmit={handleSignUp}>
                <Field name="fullName" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Full name</FieldLabel>
                  <Input
                    type="text"
                    autoComplete="name"
                    autoFocus
                    placeholder="Your name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="karli-auth-input"
                    required
                  />
                </Field>

                <Field name="email" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Email</FieldLabel>
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="karli-auth-input"
                    required
                  />
                </Field>

                <Field name="password" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Password</FieldLabel>
                  <div className="karli-auth-password-wrap">
                    <Input
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="karli-auth-input karli-auth-input-password"
                      minLength={6}
                      required
                    />
                    <button
                      type="button"
                      className="karli-auth-eye-btn"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? (
                        <EyeSlashGlassIcon size={15} />
                      ) : (
                        <PreviewGlassIcon size={15} />
                      )}
                    </button>
                  </div>
                </Field>

                {error ? (
                  <div className="karli-auth-alert" data-tone="error" role="alert">
                    {error}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  className="karli-glass-primary-btn karli-auth-submit"
                  disabled={busy || !fullName.trim() || !email.trim() || password.length < 6}
                >
                  <span>{busy ? "Creating account…" : "Create account"}</span>
                  {!busy ? <ArrowRightGlassIcon size={14} /> : null}
                </Button>
              </form>

              <footer className="karli-auth-card-foot">
                <span>Already have an account?</span>
                <button
                  type="button"
                  className="karli-auth-switch-link"
                  onClick={() => switchView("signin")}
                >
                  Sign in
                </button>
              </footer>
            </section>
          ) : view === "verify-email" ? (
            <section className="karli-auth-card" aria-label="Verify your email">
              <div className="karli-auth-status-icon" aria-hidden="true">
                <MailGlassIcon size={22} />
              </div>

              <header className="karli-auth-card-head karli-auth-card-head-centered">
                <h1 className="karli-auth-title">Check your inbox</h1>
                <p className="karli-auth-subtitle">
                  We sent a confirmation link to{" "}
                  <strong className="karli-auth-email-strong">{email.trim()}</strong>.
                  Confirm your email, then return here to sign in.
                </p>
              </header>

              {info ? (
                <div className="karli-auth-alert" data-tone="info" role="status">
                  {info}
                </div>
              ) : null}

              {error ? (
                <div className="karli-auth-alert" data-tone="error" role="alert">
                  {error}
                </div>
              ) : null}

              <div className="karli-auth-actions-col">
                <Button
                  type="button"
                  className="karli-glass-primary-btn karli-auth-submit"
                  onClick={() => switchView("signin")}
                >
                  <span>Back to sign in</span>
                </Button>
                <Button
                  type="button"
                  className="karli-glass-btn karli-auth-secondary-btn"
                  disabled={busy}
                  onClick={handleResendConfirmation}
                >
                  {busy ? "Resending…" : "Resend confirmation email"}
                </Button>
              </div>
            </section>
          ) : (
            <section className="karli-auth-card" aria-label="Reset password">
              <button
                type="button"
                className="karli-auth-back-btn"
                onClick={() => switchView("signin")}
              >
                <BackGlassIcon size={14} />
                <span>Back to sign in</span>
              </button>

              <header className="karli-auth-card-head">
                <h1 className="karli-auth-title">Reset your password</h1>
                <p className="karli-auth-subtitle">
                  Enter the email for your Karli account and we&apos;ll send a reset link.
                </p>
              </header>

              <form className="karli-auth-form" onSubmit={handleForgotPassword}>
                <Field name="resetEmail" className="karli-auth-field">
                  <FieldLabel className="karli-auth-label">Email</FieldLabel>
                  <Input
                    type="email"
                    autoComplete="email"
                    autoFocus
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="karli-auth-input"
                    required
                  />
                </Field>

                {info ? (
                  <div className="karli-auth-alert" data-tone="info" role="status">
                    {info}
                  </div>
                ) : null}

                {error ? (
                  <div className="karli-auth-alert" data-tone="error" role="alert">
                    {error}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  className="karli-glass-primary-btn karli-auth-submit"
                  disabled={busy || !email.trim()}
                >
                  <span>{busy ? "Sending link…" : "Send reset link"}</span>
                </Button>
              </form>
            </section>
          )}

          {view !== "self-host" && (onContinueLocal || onConnectSelfHosted) ? (
            <div className="karli-auth-selfhost-strip" aria-label="Self-hosted and local options">
              <div className="karli-auth-divider">
                <span>or run open-source without an account</span>
              </div>
              <div className="karli-auth-selfhost-actions">
                {onContinueLocal ? (
                  <Button
                    type="button"
                    className="karli-glass-btn karli-auth-selfhost-btn"
                    onClick={onContinueLocal}
                  >
                    <DesktopGlassIcon size={15} />
                    <span>Use locally on this Mac</span>
                  </Button>
                ) : null}
                {onConnectSelfHosted ? (
                  <Button
                    type="button"
                    className="karli-glass-btn karli-auth-selfhost-btn"
                    onClick={() => switchView("self-host")}
                  >
                    <ServerGlassIcon size={15} />
                    <span>Connect my own server</span>
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Subtle Security & Connection Trust Strip */}
          <div className="karli-auth-trust-strip">
            <span className="karli-auth-trust-item">
              <ShieldCheckGlassIcon size={14} />
              <span>Private RLS &amp; E2EE Realtime</span>
            </span>
            <span className="karli-auth-trust-dot" aria-hidden="true">
              ·
            </span>
            <span className="karli-auth-trust-item">
              <LockGlassIcon size={13} />
              <span>Supabase · {projectLabel}</span>
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * Calm splash screen shown briefly while checking the persisted Supabase session.
 */
export function AuthLoadingScreen(): React.ReactElement {
  return (
    <div className="karli-auth-shell">
      <div className="karli-auth-titlebar" />
      <main className="karli-auth-stage">
        <div className="karli-auth-loading">
          <div className="karli-auth-brand-tile">
            <KarliAvatar
              avatar={DEFAULT_KARLI_AVATAR}
              state="connecting"
              daemonUrl=""
              size={84}
              fallback={<BrandGlassIcon size={28} />}
            />
          </div>
          <span className="karli-auth-loading-copy">Checking your session…</span>
        </div>
      </main>
    </div>
  );
}

export interface CloudProvisioningScreenProps {
  status: "checking" | "provisioning" | "error";
  daemonUrl?: string | null;
  error?: string | null;
  onRetry: () => void;
  onUseLocal: () => void;
  onSignOut: () => void;
}

/**
 * Calm flat Muse onboarding card shown while Karli Cloud provisions
 * a dedicated per-user `@karli/daemon` container + `/data` volume on Railway.
 */
export function CloudProvisioningScreen({
  status,
  daemonUrl,
  error,
  onRetry,
  onUseLocal,
  onSignOut,
}: CloudProvisioningScreenProps): React.ReactElement {
  const title =
    status === "error"
      ? "Couldn't finish starting your server"
      : status === "checking"
        ? "Connecting to Karli Cloud…"
        : "Setting up your personal server";

  const subtitle =
    status === "error"
      ? "You can retry connecting to Railway, or switch to your local Mac daemon."
      : daemonUrl
        ? `Booting your isolated Railway workspace (${daemonUrl.replace(/^https?:\/\//, "")}). This usually takes 20–45 seconds on first sign-in.`
        : "Spinning up your private Railway container with persistent storage so Karli is ready out of the box.";

  return (
    <div className="karli-auth-shell">
      <div className="karli-auth-titlebar" />
      <main className="karli-auth-stage">
        <div className="karli-auth-container">
          <div className="karli-auth-brand">
            <div className="karli-auth-brand-tile">
              <KarliAvatar
                avatar={DEFAULT_KARLI_AVATAR}
                state={status === "error" ? "error" : "connecting"}
                daemonUrl=""
                size={84}
                fallback={<BrandGlassIcon size={28} />}
              />
            </div>
            <span className="karli-auth-brand-wordmark">Karli Cloud</span>
          </div>

          <section className="karli-auth-card" aria-label="Provisioning Karli Cloud">
            <header className="karli-auth-card-head karli-auth-card-head-centered">
              <h1 className="karli-auth-title">{title}</h1>
              <p className="karli-auth-subtitle">{subtitle}</p>
            </header>

            {error ? (
              <div className="karli-auth-alert" data-tone="error" role="alert">
                {error}
              </div>
            ) : (
              <div className="karli-auth-alert" data-tone="info" role="status">
                {status === "checking"
                  ? "Checking your cloud instance…"
                  : "Waiting for your Railway daemon health check…"}
              </div>
            )}

            <div className="karli-auth-actions-col">
              {status === "error" ? (
                <Button
                  type="button"
                  className="karli-glass-primary-btn karli-auth-submit"
                  onClick={onRetry}
                >
                  <span>Retry Railway connection</span>
                </Button>
              ) : null}
              <Button
                type="button"
                className="karli-glass-btn karli-auth-secondary-btn"
                onClick={onUseLocal}
              >
                <DesktopGlassIcon size={15} />
                <span>Use local Mac instead</span>
              </Button>
            </div>

            <footer className="karli-auth-card-foot">
              <button
                type="button"
                className="karli-auth-switch-link"
                onClick={onSignOut}
              >
                Sign out
              </button>
            </footer>
          </section>
        </div>
      </main>
    </div>
  );
}

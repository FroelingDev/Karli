import * as React from "react";
import type { PendingSecretRequest, SecretCategory } from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import { ShieldCheckGlassIcon } from "./GlassIcons.js";

export interface SecretRequestModalProps {
  request: PendingSecretRequest | null;
  onSubmit: (input: {
    name: string;
    value: string;
    category: SecretCategory;
    service: string;
    username?: string;
    requestId: string;
  }) => Promise<void>;
  onCancel: (requestId: string) => Promise<void>;
}

/**
 * Masked secure credential request modal (T3 Code `request_secret` pattern).
 * Pops up whenever Karli requests a password, API key, or token — stores directly in
 * Karli's Keychain-backed vault without ever leaking the value into chat history.
 */
export function SecretRequestModal({
  request,
  onSubmit,
  onCancel,
}: SecretRequestModalProps): React.ReactElement | null {
  const [value, setValue] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    setValue("");
    setUsername(request?.usernameHint ?? "");
  }, [request?.requestId, request?.usernameHint]);

  if (!request) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value) return;
    setBusy(true);
    try {
      await onSubmit({
        name: request.name,
        value,
        category: request.category,
        service: request.service,
        username: username.trim() || undefined,
        requestId: request.requestId,
      });
      setValue("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel(request.requestId).catch(() => undefined);
      }}
    >
      <DialogBackdrop className="karli-t3-settings-backdrop" />
      <DialogContent className="karli-dialog-content">
        <div className="karli-dialog-header">
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <ShieldCheckGlassIcon size={20} />
            <div>
              <DialogTitle className="karli-dialog-title">
                Karli needs a credential
              </DialogTitle>
              <DialogDescription className="karli-dialog-desc">
                {request.reason}
              </DialogDescription>
            </div>
          </div>
        </div>

        <form className="karli-schedule-form" onSubmit={handleSubmit}>
          <div className="karli-share-link-box">
            <code>
              {request.name}
              {request.service ? ` · ${request.service}` : ""}
            </code>
          </div>

          {request.category === "password" ? (
            <Input
              aria-label="Username or email"
              placeholder="Username or email (optional)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="karli-input"
            />
          ) : null}

          <Input
            aria-label="Secret value"
            type="password"
            placeholder="Paste password, API key, or token…"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="karli-input"
            autoFocus
            required
          />

          <div className="karli-vault-security-note">
            <ShieldCheckGlassIcon size={15} />
            <span>
              Encrypted with AES-256-GCM backed by macOS Keychain. Never written into chat
              history.
            </span>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
            <Button
              type="button"
              className="karli-glass-btn karli-glass-pill"
              onClick={() => onCancel(request.requestId).catch(() => undefined)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={busy || !value}
              className="karli-glass-primary-btn karli-glass-pill"
            >
              {busy ? "Saving…" : "Save to Keychain Vault"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

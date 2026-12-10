import * as React from "react";
import type { PluginConfig, PluginTransport } from "@karli/protocol";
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
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import type { PluginCatalogItem } from "../hooks/useDaemonConnection.js";
import {
  CheckGlassIcon,
  CloseGlassIcon,
  PluginsGlassIcon,
  PlusGlassIcon,
  PrimaryTierGlassIcon,
  SearchGlassIcon,
  ShieldCheckGlassIcon,
  TrashGlassIcon,
} from "./GlassIcons.js";

export interface PluginsPageProps {
  plugins: PluginConfig[];
  catalog: PluginCatalogItem[];
  onSavePlugin: (input: {
    slug: string;
    name: string;
    description?: string;
    category?: string;
    transport: PluginTransport;
    enabled?: boolean;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
    secretName?: string;
    secretValue?: string;
  }) => Promise<void>;
  onTogglePlugin: (idOrSlug: string, enabled: boolean) => Promise<void>;
  onDeletePlugin: (idOrSlug: string) => Promise<void>;
}

/**
 * Full-page Plugins & MCP Connectors hub featuring Composio (500+ apps),
 * Vercel Labs `agent-desktop`, GitHub, Notion, Linear, Slack, and Custom MCP servers.
 * All credentials are stored encrypted in Karli's OS Keychain-backed Secrets Vault.
 */
export function PluginsPage({
  plugins,
  catalog,
  onSavePlugin,
  onTogglePlugin,
  onDeletePlugin,
}: PluginsPageProps): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const [configuring, setConfiguring] = React.useState<PluginCatalogItem | null>(null);
  const [customOpen, setCustomOpen] = React.useState(false);

  // Configure template dialog state
  const [tplUrl, setTplUrl] = React.useState("");
  const [tplSecret, setTplSecret] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Custom MCP dialog state
  const [customName, setCustomName] = React.useState("");
  const [customTransport, setCustomTransport] = React.useState<PluginTransport>("http");
  const [customUrl, setCustomUrl] = React.useState("");
  const [customCommand, setCustomCommand] = React.useState("npx");
  const [customArgs, setCustomArgs] = React.useState("");
  const [customSecretName, setCustomSecretName] = React.useState("");
  const [customSecretValue, setCustomSecretValue] = React.useState("");

  const installedBySlug = React.useMemo(() => {
    const map = new Map<string, PluginConfig>();
    for (const p of plugins) map.set(p.slug, p);
    return map;
  }, [plugins]);

  const filteredCatalog = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
  }, [catalog, query]);

  const openConfigure = (item: PluginCatalogItem) => {
    const existing = installedBySlug.get(item.slug);
    setConfiguring(item);
    setTplUrl(existing?.url ?? item.defaultUrl ?? "");
    setTplSecret("");
    setError(null);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configuring) return;
    setSubmitting(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      const env: Record<string, string> = {};
      const hint = configuring.secretHint;

      if (hint) {
        const placeholder = `{{SECRET:${hint.secretName}}}`;
        if (hint.injectAs === "header-bearer") {
          headers.Authorization = `Bearer ${placeholder}`;
        } else if (hint.injectAs === "header-api-key") {
          headers[hint.headerName ?? "x-api-key"] = placeholder;
        } else if (hint.injectAs === "env") {
          env[hint.envKey ?? hint.secretName] = placeholder;
        }
      }

      await onSavePlugin({
        slug: configuring.slug,
        name: configuring.name,
        description: configuring.description,
        category: configuring.category,
        transport: configuring.transport,
        enabled: true,
        command: configuring.command,
        args: configuring.args ?? [],
        env,
        url: configuring.transport === "http" ? tplUrl.trim() : undefined,
        headers,
        secretName: hint && tplSecret.trim() ? hint.secretName : undefined,
        secretValue: hint && tplSecret.trim() ? tplSecret.trim() : undefined,
      });
      setConfiguring(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect plugin");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const slug = customName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-");
      const cleanSecretName = customSecretName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
      const headers: Record<string, string> = {};
      const env: Record<string, string> = {};
      if (cleanSecretName && customSecretValue.trim()) {
        if (customTransport === "http") {
          headers.Authorization = `Bearer {{SECRET:${cleanSecretName}}}`;
        } else {
          env[cleanSecretName] = `{{SECRET:${cleanSecretName}}}`;
        }
      }

      await onSavePlugin({
        slug,
        name: customName.trim(),
        description: "Custom MCP connector",
        category: "custom",
        transport: customTransport,
        enabled: true,
        url: customTransport === "http" ? customUrl.trim() : undefined,
        headers,
        command: customTransport === "stdio" ? customCommand.trim() : undefined,
        args:
          customTransport === "stdio"
            ? customArgs
                .trim()
                .split(/\s+/)
                .filter(Boolean)
            : [],
        env,
        secretName: cleanSecretName && customSecretValue.trim() ? cleanSecretName : undefined,
        secretValue: cleanSecretName && customSecretValue.trim() ? customSecretValue.trim() : undefined,
      });
      setCustomName("");
      setCustomUrl("");
      setCustomArgs("");
      setCustomSecretName("");
      setCustomSecretValue("");
      setCustomOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save custom MCP server");
    } finally {
      setSubmitting(false);
    }
  };

  const composioItem = catalog.find((c) => c.slug === "composio");
  const composioInstalled = composioItem ? installedBySlug.get("composio") : undefined;

  return (
    <div className="karli-fullpage-view">
      <div className="karli-fullpage-drag-strip" />
      <div className="karli-fullpage-scroll">
        <div className="karli-fullpage-inner">
          <div className="karli-fullpage-header">
            <h1 className="karli-fullpage-title">Plugins &amp; MCP Connectors</h1>
          </div>

          <div className="karli-fullpage-subbar">
            <div className="karli-plugins-sub-copy">
              Connected MCP servers are automatically available across Claude Code,
              Antigravity CLI (ACP), Codex, and OpenCode. Credentials stay encrypted in macOS Keychain.
            </div>

            <div className="karli-fullpage-tools">
              <div className="karli-inline-search">
                <SearchGlassIcon size={14} />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search plugins…"
                  aria-label="Search plugins"
                />
              </div>

              <Dialog open={customOpen} onOpenChange={setCustomOpen}>
                <DialogTrigger className="karli-glass-primary-btn karli-glass-pill">
                  <PlusGlassIcon size={14} />
                  <span>Custom MCP</span>
                </DialogTrigger>
                <DialogBackdrop className="karli-dialog-backdrop" />
                <DialogContent className="karli-dialog-content">
                  <div className="karli-dialog-header">
                    <div>
                      <DialogTitle className="karli-dialog-title">
                        Add Custom MCP Server
                      </DialogTitle>
                      <DialogDescription className="karli-dialog-desc">
                        Connect any HTTP/SSE or local stdio MCP server. Tokens are stored
                        in Karli&apos;s Keychain vault.
                      </DialogDescription>
                    </div>
                    <DialogClose aria-label="Close" className="karli-glass-icon-btn">
                      <CloseGlassIcon size={16} />
                    </DialogClose>
                  </div>

                  <form className="karli-schedule-form" onSubmit={handleSaveCustom}>
                    <Input
                      aria-label="Plugin name"
                      placeholder="e.g. Stripe MCP or Composio Workspace"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      className="karli-input"
                      required
                    />

                    <div className="karli-plugin-transport-row">
                      <button
                        type="button"
                        className="karli-inspector-tab"
                        data-active={customTransport === "http" ? "true" : "false"}
                        onClick={() => setCustomTransport("http")}
                      >
                        HTTP / SSE URL
                      </button>
                      <button
                        type="button"
                        className="karli-inspector-tab"
                        data-active={customTransport === "stdio" ? "true" : "false"}
                        onClick={() => setCustomTransport("stdio")}
                      >
                        Local Stdio Command
                      </button>
                    </div>

                    {customTransport === "http" ? (
                      <Input
                        aria-label="MCP Server URL"
                        placeholder="https://mcp.composio.dev/..."
                        value={customUrl}
                        onChange={(e) => setCustomUrl(e.target.value)}
                        className="karli-input"
                        required
                      />
                    ) : (
                      <div className="karli-schedule-form-row">
                        <Input
                          aria-label="Command"
                          placeholder="npx"
                          value={customCommand}
                          onChange={(e) => setCustomCommand(e.target.value)}
                          className="karli-input karli-input-mono"
                          required
                        />
                        <Input
                          aria-label="Arguments"
                          placeholder="-y @modelcontextprotocol/server-..."
                          value={customArgs}
                          onChange={(e) => setCustomArgs(e.target.value)}
                          className="karli-input"
                        />
                      </div>
                    )}

                    <div className="karli-schedule-form-row">
                      <Input
                        aria-label="Optional secret name"
                        placeholder="Secret name (optional, e.g. MY_API_KEY)"
                        value={customSecretName}
                        onChange={(e) => setCustomSecretName(e.target.value)}
                        className="karli-input"
                      />
                      <Input
                        aria-label="Optional secret value"
                        type="password"
                        placeholder="Secret token (stored in Keychain)"
                        value={customSecretValue}
                        onChange={(e) => setCustomSecretValue(e.target.value)}
                        className="karli-input"
                      />
                    </div>

                    {error ? (
                      <div className="karli-notice" data-level="error">
                        {error}
                      </div>
                    ) : null}

                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                      <Button
                        type="submit"
                        disabled={submitting || !customName.trim()}
                        className="karli-glass-primary-btn karli-glass-pill"
                      >
                        {submitting ? "Connecting…" : "Connect MCP Server"}
                      </Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
          </div>

          {/* Featured Composio Hero Banner */}
          {composioItem && !query.trim() ? (
            <div className="karli-composio-banner">
              <div className="karli-composio-banner-copy">
                <div className="karli-composio-badge-row">
                  <PrimaryTierGlassIcon size={18} />
                  <strong>Composio MCP Connector</strong>
                  <span className="karli-schedule-tag">500+ Apps</span>
                </div>
                <p>
                  Connect Gmail, Google Calendar, Slack, Linear, Notion, HubSpot, Stripe,
                  and GitHub in one step through Composio&apos;s MCP server. Your API key is
                  encrypted in macOS Keychain.
                </p>
              </div>
              <div className="karli-composio-banner-actions">
                {composioInstalled ? (
                  <>
                    <Switch
                      aria-label="Toggle Composio"
                      checked={composioInstalled.enabled}
                      onCheckedChange={(checked) => {
                        onTogglePlugin(composioInstalled.id, checked).catch(() => undefined);
                      }}
                      className="karli-switch"
                    >
                      <SwitchThumb className="karli-switch-thumb" />
                    </Switch>
                    <Button
                      className="karli-glass-btn karli-glass-pill"
                      onClick={() => openConfigure(composioItem)}
                    >
                      Configure
                    </Button>
                  </>
                ) : (
                  <Button
                    className="karli-glass-primary-btn karli-glass-pill"
                    onClick={() => openConfigure(composioItem)}
                  >
                    <PlusGlassIcon size={14} />
                    <span>Connect Composio</span>
                  </Button>
                )}
              </div>
            </div>
          ) : null}

          {/* Curated Connector Grid */}
          <div className="karli-schedules-grid">
            {filteredCatalog.map((item) => {
              const installed = installedBySlug.get(item.slug);
              return (
                <div key={item.slug} className="karli-schedule-grid-card">
                  <div className="karli-schedule-grid-head">
                    <div className="karli-schedule-grid-title-row">
                      <PluginsGlassIcon size={16} />
                      <strong className="karli-schedule-grid-title">{item.name}</strong>
                      <span className="karli-schedule-tag">{item.transport.toUpperCase()}</span>
                    </div>
                    {installed ? (
                      <span
                        className="karli-schedule-active-dot"
                        data-active={installed.enabled ? "true" : "false"}
                      />
                    ) : null}
                  </div>

                  <p className="karli-schedule-grid-goal">{item.description}</p>

                  <div className="karli-schedule-grid-footer">
                    <div className="karli-schedule-grid-meta">
                      {installed ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <CheckGlassIcon size={13} />
                          {installed.enabled ? "Connected" : "Paused"}
                        </span>
                      ) : (
                        <span>{item.category}</span>
                      )}
                    </div>

                    <div className="karli-schedule-grid-actions">
                      {installed ? (
                        <>
                          <Switch
                            aria-label={`Toggle ${item.name}`}
                            checked={installed.enabled}
                            onCheckedChange={(checked) => {
                              onTogglePlugin(installed.id, checked).catch(() => undefined);
                            }}
                            className="karli-switch"
                          >
                            <SwitchThumb className="karli-switch-thumb" />
                          </Switch>
                          <Button
                            className="karli-glass-btn karli-glass-pill"
                            onClick={() => openConfigure(item)}
                          >
                            Edit
                          </Button>
                          <Button
                            aria-label={`Remove ${item.name}`}
                            className="karli-glass-icon-btn"
                            onClick={() => onDeletePlugin(installed.id).catch(() => undefined)}
                          >
                            <TrashGlassIcon size={14} />
                          </Button>
                        </>
                      ) : (
                        <Button
                          className="karli-glass-btn karli-glass-pill"
                          onClick={() => openConfigure(item)}
                        >
                          <PlusGlassIcon size={14} />
                          <span>Connect</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Custom Installed Plugins not in curated catalog */}
          {plugins.filter((p) => !catalog.some((c) => c.slug === p.slug)).length > 0 ? (
            <section className="karli-templates-section">
              <div className="karli-templates-heading">Custom MCP Servers</div>
              <div className="karli-schedules-grid">
                {plugins
                  .filter((p) => !catalog.some((c) => c.slug === p.slug))
                  .map((p) => (
                    <div key={p.id} className="karli-schedule-grid-card">
                      <div className="karli-schedule-grid-head">
                        <div className="karli-schedule-grid-title-row">
                          <PluginsGlassIcon size={16} />
                          <strong className="karli-schedule-grid-title">{p.name}</strong>
                          <span className="karli-schedule-tag">{p.transport.toUpperCase()}</span>
                        </div>
                      </div>
                      <p className="karli-schedule-grid-goal">
                        {p.url || `${p.command ?? ""} ${(p.args ?? []).join(" ")}`.trim()}
                      </p>
                      <div className="karli-schedule-grid-footer">
                        <div className="karli-schedule-grid-meta">
                          <span>{p.enabled ? "Active" : "Paused"}</span>
                        </div>
                        <div className="karli-schedule-grid-actions">
                          <Switch
                            aria-label={`Toggle ${p.name}`}
                            checked={p.enabled}
                            onCheckedChange={(checked) => {
                              onTogglePlugin(p.id, checked).catch(() => undefined);
                            }}
                            className="karli-switch"
                          >
                            <SwitchThumb className="karli-switch-thumb" />
                          </Switch>
                          <Button
                            aria-label={`Delete ${p.name}`}
                            className="karli-glass-icon-btn"
                            onClick={() => onDeletePlugin(p.id).catch(() => undefined)}
                          >
                            <TrashGlassIcon size={14} />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {/* Configure Curated Plugin Dialog */}
      <Dialog
        open={configuring !== null}
        onOpenChange={(open) => {
          if (!open) setConfiguring(null);
        }}
      >
        <DialogBackdrop className="karli-dialog-backdrop" />
        <DialogContent className="karli-dialog-content">
          <div className="karli-dialog-header">
            <div>
              <DialogTitle className="karli-dialog-title">
                Connect {configuring?.name}
              </DialogTitle>
              <DialogDescription className="karli-dialog-desc">
                {configuring?.description}
              </DialogDescription>
            </div>
            <DialogClose aria-label="Close" className="karli-glass-icon-btn">
              <CloseGlassIcon size={16} />
            </DialogClose>
          </div>

          <form className="karli-schedule-form" onSubmit={handleSaveTemplate}>
            {configuring?.transport === "http" ? (
              <Input
                aria-label="MCP Endpoint URL"
                placeholder={configuring.defaultUrl ?? "https://..."}
                value={tplUrl}
                onChange={(e) => setTplUrl(e.target.value)}
                className="karli-input"
                required
              />
            ) : (
              <div className="karli-share-link-box">
                <code>
                  {configuring?.command} {(configuring?.args ?? []).join(" ")}
                </code>
              </div>
            )}

            {configuring?.secretHint ? (
              <div className="karli-settings-field">
                <span className="karli-settings-field-label">
                  {configuring.secretHint.label} (encrypted in Keychain as{" "}
                  <code>{configuring.secretHint.secretName}</code>)
                </span>
                <Input
                  aria-label={configuring.secretHint.label}
                  type="password"
                  placeholder={configuring.secretHint.placeholder}
                  value={tplSecret}
                  onChange={(e) => setTplSecret(e.target.value)}
                  className="karli-input"
                />
              </div>
            ) : null}

            <div className="karli-vault-security-note">
              <ShieldCheckGlassIcon size={15} />
              <span>
                Credentials are encrypted with AES-256-GCM backed by macOS Keychain and
                injected only when spawning MCP connectors.
              </span>
            </div>

            {error ? (
              <div className="karli-notice" data-level="error">
                {error}
              </div>
            ) : null}

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
              <Button
                type="submit"
                disabled={submitting}
                className="karli-glass-primary-btn karli-glass-pill"
              >
                {submitting ? "Saving…" : "Enable Connector"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

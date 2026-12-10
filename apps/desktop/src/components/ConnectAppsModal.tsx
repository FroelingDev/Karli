import * as React from "react";
import type { PluginConfig, PluginTransport } from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { BrandLogo } from "runeicons-react/brands";
import type { PluginCatalogItem } from "../hooks/useDaemonConnection.js";
import {
  BackGlassIcon,
  ChangelogGlassIcon,
  CheckGlassIcon,
  CloseGlassIcon,
  PluginsGlassIcon,
  PlusGlassIcon,
  PrimaryTierGlassIcon,
  ScheduleGlassIcon,
  SearchGlassIcon,
  ShieldCheckGlassIcon,
  SlidersGlassIcon,
  ThreadGlassIcon,
  TrashGlassIcon,
} from "./GlassIcons.js";

export interface ConnectAppsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plugins: PluginConfig[];
  catalog: PluginCatalogItem[];
  composioReady?: boolean;
  composioManagedByEnv?: boolean;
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
  onConnectViaComposio: (input: {
    slug: string;
    name?: string;
    toolkit?: string;
    description?: string;
    category?: string;
    apiKey?: string;
  }) => Promise<{ connectUrl?: string }>;
  onTogglePlugin: (idOrSlug: string, enabled: boolean) => Promise<void>;
  onDeletePlugin: (idOrSlug: string) => Promise<void>;
  onTrySkillInChat?: (prompt: string) => void;
}

const QUICK_COMPOSIO_APPS: Array<{ slug: string; name: string; toolkit: string; category: string }> = [
  { slug: "gmail", name: "Gmail", toolkit: "gmail", category: "communication" },
  { slug: "googlecalendar", name: "Google Calendar", toolkit: "googlecalendar", category: "productivity" },
  { slug: "hubspot", name: "HubSpot", toolkit: "hubspot", category: "automation" },
  { slug: "jira", name: "Jira", toolkit: "jira", category: "developer-tools" },
  { slug: "airtable", name: "Airtable", toolkit: "airtable", category: "productivity" },
];

const CATEGORIES: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "mac", label: "Mac" },
  { id: "password-managers", label: "Password managers" },
  { id: "productivity", label: "Productivity" },
  { id: "communication", label: "Communication" },
  { id: "design-media", label: "Design & media" },
  { id: "developer-tools", label: "Developer tools" },
  { id: "automation", label: "Automation" },
];

function ConnectorLogoTile({
  item,
  size = "md",
}: {
  item: Pick<PluginCatalogItem, "brandSlug" | "tileKind" | "tileBg" | "name">;
  size?: "sm" | "md" | "lg";
}): React.ReactElement {
  const iconSize = size === "lg" ? 30 : size === "sm" ? 13 : 22;

  if (item.brandSlug) {
    return (
      <span className={`karli-app-logo-tile karli-app-logo-tile-${size} karli-app-logo-brand`}>
        <BrandLogo name={item.brandSlug} size={iconSize} title={item.name} />
      </span>
    );
  }

  let glyph: React.ReactNode = <PluginsGlassIcon size={iconSize} />;
  if (item.tileKind === "composio") glyph = <PrimaryTierGlassIcon size={iconSize} />;
  else if (item.tileKind === "messages") glyph = <ThreadGlassIcon size={iconSize} />;
  else if (item.tileKind === "mail") glyph = <ChangelogGlassIcon size={iconSize} />;
  else if (item.tileKind === "notes") glyph = <ChangelogGlassIcon size={iconSize} />;
  else if (item.tileKind === "reminders") glyph = <CheckGlassIcon size={iconSize} />;
  else if (item.tileKind === "calendar") glyph = <ScheduleGlassIcon size={iconSize} />;

  return (
    <span
      className={`karli-app-logo-tile karli-app-logo-tile-${size}`}
      style={item.tileBg ? { background: item.tileBg } : undefined}
    >
      {glyph}
    </span>
  );
}

/**
 * Large Grokbot-style "Connect apps" Modal:
 * - Catalog view with search across apps & skills, category pills, official logos, and Custom MCP builder
 * - Clean detail view modeled on Apple App Store / Grokbot:
 *   Hero logo + title + crisp Connect pill, 1-line description, Apps list box, Skills list box,
 *   and hairline-separated Information metadata rows.
 */
export function ConnectAppsModal({
  open,
  onOpenChange,
  plugins,
  catalog,
  composioReady = false,
  composioManagedByEnv = false,
  onSavePlugin,
  onConnectViaComposio,
  onTogglePlugin,
  onDeletePlugin,
  onTrySkillInChat,
}: ConnectAppsModalProps): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState("all");
  const [onlyConnected, setOnlyConnected] = React.useState(false);
  const [selectedItem, setSelectedItem] = React.useState<PluginCatalogItem | null>(null);
  const [customMode, setCustomMode] = React.useState(false);
  const [configDrawerOpen, setConfigDrawerOpen] = React.useState(false);
  const [expandedSkillId, setExpandedSkillId] = React.useState<string | null>(null);

  // Quick Composio app connection & key state
  const [composioAppInput, setComposioAppInput] = React.useState("");
  const [composioKeyOpen, setComposioKeyOpen] = React.useState(false);
  const [composioKeyInput, setComposioKeyInput] = React.useState("");
  const [connectingSlug, setConnectingSlug] = React.useState<string | null>(null);

  // Connector detail config form state
  const [endpointUrl, setEndpointUrl] = React.useState("");
  const [secretInput, setSecretInput] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Custom MCP state
  const [customName, setCustomName] = React.useState("");
  const [customTransport, setCustomTransport] = React.useState<PluginTransport>("http");
  const [customUrl, setCustomUrl] = React.useState("");
  const [customCommand, setCustomCommand] = React.useState("npx");
  const [customArgs, setCustomArgs] = React.useState("");
  const [customSecretName, setCustomSecretName] = React.useState("");
  const [customSecretValue, setCustomSecretValue] = React.useState("");

  React.useEffect(() => {
    if (!open) {
      setSelectedItem(null);
      setCustomMode(false);
      setConfigDrawerOpen(false);
      setExpandedSkillId(null);
      setError(null);
    }
  }, [open]);

  const installedBySlug = React.useMemo(() => {
    const map = new Map<string, PluginConfig>();
    for (const p of plugins) map.set(p.slug, p);
    return map;
  }, [plugins]);

  const connectedPlugins = React.useMemo(
    () => plugins.filter((p) => p.enabled),
    [plugins],
  );

  const composioGateway = installedBySlug.get("composio");
  const composioAppsConnected = React.useMemo(
    () =>
      plugins.filter(
        (p) =>
          p.slug !== "composio" &&
          p.enabled &&
          typeof p.url === "string" &&
          p.url.includes("mcp.composio.dev"),
      ),
    [plugins],
  );

  const handleQuickComposioConnect = async (input: {
    slug: string;
    name?: string;
    toolkit?: string;
    description?: string;
    category?: string;
  }) => {
    setConnectingSlug(input.slug);
    setError(null);
    try {
      await onConnectViaComposio(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect via Composio");
    } finally {
      setConnectingSlug(null);
    }
  };

  const handleAddAnyComposioApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = composioAppInput.trim();
    if (!clean) return;
    const slug = clean.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!slug) return;
    await handleQuickComposioConnect({
      slug,
      name: clean,
      toolkit: slug,
      category: "automation",
    });
    setComposioAppInput("");
  };

  const handleSaveComposioKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!composioKeyInput.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSavePlugin({
        slug: "composio",
        name: "Composio",
        description:
          "Default OAuth & MCP gateway for connecting Gmail, Calendar, Slack, Linear, Notion, GitHub, and 500+ SaaS apps.",
        category: "automation",
        transport: "http",
        enabled: true,
        url: composioGateway?.url ?? "https://mcp.composio.dev/composio/server",
        headers: { "x-api-key": "{{SECRET:COMPOSIO_API_KEY}}" },
        secretName: "COMPOSIO_API_KEY",
        secretValue: composioKeyInput.trim(),
      });
      setComposioKeyInput("");
      setComposioKeyOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save Composio API key");
    } finally {
      setSubmitting(false);
    }
  };

  const openDetail = (item: PluginCatalogItem, openConfig = false) => {
    const existing = installedBySlug.get(item.slug);
    setSelectedItem(item);
    setCustomMode(false);
    setConfigDrawerOpen(openConfig);
    setExpandedSkillId(null);
    setEndpointUrl(existing?.url ?? item.defaultUrl ?? "");
    setSecretInput("");
    setError(null);
  };

  const filteredCatalog = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((item) => {
      if (onlyConnected && !installedBySlug.get(item.slug)?.enabled) return false;
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      const skillMatch = (item.skills ?? []).some(
        (s) =>
          s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
      );
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        skillMatch
      );
    });
  }, [catalog, query, category, onlyConnected, installedBySlug]);

  const recommendedItems = React.useMemo(
    () => filteredCatalog.filter((c) => c.recommended),
    [filteredCatalog],
  );
  const macItems = React.useMemo(
    () => filteredCatalog.filter((c) => c.category === "mac"),
    [filteredCatalog],
  );
  const otherItems = React.useMemo(
    () => filteredCatalog.filter((c) => !c.recommended && c.category !== "mac"),
    [filteredCatalog],
  );

  const commitConnect = async (item: PluginCatalogItem, urlVal: string, secretVal: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      const env: Record<string, string> = {};
      const hint = item.secretHint;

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
        slug: item.slug,
        name: item.name,
        description: item.description,
        category: item.category,
        transport: item.transport,
        enabled: true,
        command: item.command,
        args: item.args ?? [],
        env,
        url: item.transport === "http" ? (urlVal.trim() || item.defaultUrl) : undefined,
        headers,
        secretName: hint && secretVal.trim() ? hint.secretName : undefined,
        secretValue: hint && secretVal.trim() ? secretVal.trim() : undefined,
      });
      setSecretInput("");
      setConfigDrawerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect app");
    } finally {
      setSubmitting(false);
    }
  };

  const handleHeroConnectClick = async () => {
    if (!selectedItem) return;
    const existing = installedBySlug.get(selectedItem.slug);
    if (existing?.enabled) {
      setConfigDrawerOpen((prev) => !prev);
      return;
    }
    if (selectedItem.composioToolkit) {
      setSubmitting(true);
      setError(null);
      try {
        await onConnectViaComposio({
          slug: selectedItem.slug,
          name: selectedItem.name,
          toolkit: selectedItem.composioToolkit,
          description: selectedItem.description,
          category: selectedItem.category,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to connect via Composio");
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (selectedItem.secretHint) {
      setConfigDrawerOpen(true);
      return;
    }
    await commitConnect(selectedItem, endpointUrl || selectedItem.defaultUrl || "", "");
  };

  const handleSaveSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    await commitConnect(selectedItem, endpointUrl, secretInput);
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
      const cleanSecretName = customSecretName
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, "_");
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
        category: "developer-tools",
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
        secretName:
          cleanSecretName && customSecretValue.trim() ? cleanSecretName : undefined,
        secretValue:
          cleanSecretName && customSecretValue.trim()
            ? customSecretValue.trim()
            : undefined,
      });
      setCustomName("");
      setCustomUrl("");
      setCustomArgs("");
      setCustomSecretName("");
      setCustomSecretValue("");
      setCustomMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add custom MCP server");
    } finally {
      setSubmitting(false);
    }
  };

  const renderAppRow = (item: PluginCatalogItem) => {
    const installed = installedBySlug.get(item.slug);
    const isConnected = Boolean(installed?.enabled);
    const isRowConnecting = connectingSlug === item.slug;
    const viaComposio = Boolean(
      installed?.enabled &&
        item.slug !== "composio" &&
        typeof installed.url === "string" &&
        installed.url.includes("mcp.composio.dev"),
    );

    return (
      <div
        key={item.slug}
        role="button"
        tabIndex={0}
        className="karli-connect-row"
        onClick={() => openDetail(item)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openDetail(item);
          }
        }}
      >
        <ConnectorLogoTile item={item} />
        <div className="karli-connect-row-copy">
          <div className="karli-connect-row-title-line">
            <strong>{item.name}</strong>
            {viaComposio ? (
              <span className="karli-connect-skill-count">via Composio</span>
            ) : item.slug === "composio" && isConnected ? (
              <span className="karli-connect-skill-count">Default gateway</span>
            ) : (item.skills?.length ?? 0) > 0 ? (
              <span className="karli-connect-skill-count">
                {item.skills!.length} skills
              </span>
            ) : null}
          </div>
          <span>{item.description}</span>
        </div>
        <Button
          disabled={isRowConnecting}
          className={
            isConnected
              ? "karli-glass-primary-btn karli-glass-pill karli-connect-btn"
              : "karli-glass-btn karli-glass-pill karli-connect-btn"
          }
          onClick={(e) => {
            e.stopPropagation();
            if (!isConnected && item.composioToolkit) {
              handleQuickComposioConnect({
                slug: item.slug,
                name: item.name,
                toolkit: item.composioToolkit,
                description: item.description,
                category: item.category,
              }).catch(() => undefined);
              return;
            }
            openDetail(item);
          }}
        >
          {isRowConnecting ? "Connecting…" : isConnected ? "Connected" : "Connect"}
        </Button>
      </div>
    );
  };

  const selectedInstalled = selectedItem
    ? installedBySlug.get(selectedItem.slug)
    : undefined;
  const selectedSkills = selectedItem?.skills ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="karli-t3-settings-backdrop" />
      <DialogContent className="karli-large-modal karli-connect-modal">
        <DialogTitle className="karli-sr-only">Connect apps</DialogTitle>

        {/* Minimal Top Header */}
        <header className="karli-connect-header">
          <div className="karli-connect-header-left">
            {selectedItem || customMode ? (
              <button
                type="button"
                aria-label="Back to all apps"
                className="karli-connect-nav-icon-btn"
                onClick={() => {
                  setSelectedItem(null);
                  setCustomMode(false);
                  setConfigDrawerOpen(false);
                  setError(null);
                }}
              >
                <BackGlassIcon size={16} />
              </button>
            ) : (
              <h2 className="karli-connect-title">Connect apps</h2>
            )}
          </div>

          <div className="karli-connect-header-right">
            {!selectedItem && !customMode ? (
              <button
                type="button"
                className="karli-connected-summary-btn"
                data-active={onlyConnected ? "true" : "false"}
                onClick={() => setOnlyConnected((prev) => !prev)}
              >
                <span className="karli-connected-stack">
                  {connectedPlugins.slice(0, 4).map((p) => {
                    const tpl = catalog.find((c) => c.slug === p.slug);
                    return (
                      <span key={p.id} className="karli-connected-mini">
                        {tpl ? (
                          <ConnectorLogoTile item={tpl} size="sm" />
                        ) : (
                          <PluginsGlassIcon size={12} />
                        )}
                      </span>
                    );
                  })}
                </span>
                <span>
                  {connectedPlugins.length} connected {onlyConnected ? "×" : "›"}
                </span>
              </button>
            ) : null}

            <DialogClose
              aria-label="Close Connect apps"
              className="karli-connect-nav-icon-btn"
              onClick={() => onOpenChange(false)}
            >
              <CloseGlassIcon size={16} />
            </DialogClose>
          </div>
        </header>

        {/* Body: Clean Connector Detail View, Custom MCP Form, or Browse Catalog */}
        {selectedItem ? (
          <div className="karli-connect-body karli-plugin-detail-body">
            {/* Hero Row: Logo + Title on left, solid Connect pill on right */}
            <div className="karli-plugin-detail-hero">
              <div className="karli-plugin-detail-identity">
                <ConnectorLogoTile item={selectedItem} size="lg" />
                <h2 className="karli-plugin-detail-name">{selectedItem.name}</h2>
              </div>

              <div className="karli-plugin-detail-actions">
                {selectedInstalled ? (
                  <>
                    <Switch
                      aria-label={`Toggle ${selectedItem.name}`}
                      checked={selectedInstalled.enabled}
                      onCheckedChange={(checked) => {
                        onTogglePlugin(selectedInstalled.id, checked).catch(() => undefined);
                      }}
                      className="karli-switch"
                    >
                      <SwitchThumb className="karli-switch-thumb" />
                    </Switch>
                    <button
                      type="button"
                      className="karli-plugin-configure-pill"
                      onClick={() => setConfigDrawerOpen((prev) => !prev)}
                    >
                      <SlidersGlassIcon size={13} />
                      <span>{configDrawerOpen ? "Hide setup" : "Configure"}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Disconnect ${selectedItem.name}`}
                      title="Remove connector"
                      className="karli-connect-nav-icon-btn"
                      onClick={() => {
                        onDeletePlugin(selectedInstalled.id).catch(() => undefined);
                      }}
                    >
                      <TrashGlassIcon size={15} />
                    </button>
                  </>
                ) : (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {selectedItem.composioToolkit ? (
                      <button
                        type="button"
                        className="karli-plugin-configure-pill"
                        onClick={() => setConfigDrawerOpen((prev) => !prev)}
                      >
                        <SlidersGlassIcon size={13} />
                        <span>Direct MCP</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={submitting}
                      className="karli-plugin-connect-cta"
                      onClick={() => handleHeroConnectClick().catch(() => undefined)}
                    >
                      {submitting
                        ? "Connecting…"
                        : selectedItem.composioToolkit
                          ? "Connect via Composio"
                          : "Connect"}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Clean 1-line description right below hero */}
            <p className="karli-plugin-detail-desc">{selectedItem.description}</p>

            {/* Focused inline credential / endpoint drawer (shown on Connect or Configure) */}
            {configDrawerOpen ? (
              <form className="karli-plugin-setup-drawer" onSubmit={handleSaveSelected}>
                <div className="karli-plugin-setup-drawer-head">
                  <strong>Connect {selectedItem.name}</strong>
                  <span>
                    <ShieldCheckGlassIcon size={13} />
                    Credentials encrypted in macOS Keychain
                  </span>
                </div>

                {selectedItem.transport === "http" ? (
                  <label className="karli-plugin-setup-field">
                    <span>MCP Server URL</span>
                    <Input
                      aria-label="MCP Server URL"
                      value={endpointUrl}
                      onChange={(e) => setEndpointUrl(e.target.value)}
                      placeholder={selectedItem.defaultUrl ?? "https://..."}
                      className="karli-input"
                      required
                    />
                  </label>
                ) : (
                  <div className="karli-plugin-setup-field">
                    <span>Local Stdio Command</span>
                    <div className="karli-share-link-box">
                      <code>
                        {selectedItem.command} {(selectedItem.args ?? []).join(" ")}
                      </code>
                    </div>
                  </div>
                )}

                {selectedItem.secretHint ? (
                  <label className="karli-plugin-setup-field">
                    <span>
                      {selectedItem.secretHint.label}{" "}
                      <code>({selectedItem.secretHint.secretName})</code>
                    </span>
                    <Input
                      aria-label={selectedItem.secretHint.label}
                      type="password"
                      value={secretInput}
                      onChange={(e) => setSecretInput(e.target.value)}
                      placeholder={
                        selectedInstalled
                          ? "Leave blank to keep existing Keychain secret"
                          : selectedItem.secretHint.placeholder
                      }
                      className="karli-input"
                      autoFocus
                    />
                  </label>
                ) : null}

                {error ? (
                  <div className="karli-notice" data-level="error">
                    {error}
                  </div>
                ) : null}

                <div className="karli-plugin-setup-footer">
                  <button
                    type="button"
                    className="karli-plugin-configure-pill"
                    onClick={() => setConfigDrawerOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="karli-plugin-connect-cta karli-plugin-connect-cta-sm"
                  >
                    {submitting
                      ? "Saving…"
                      : selectedInstalled
                        ? "Save changes"
                        : `Connect ${selectedItem.name}`}
                  </button>
                </div>
              </form>
            ) : null}

            {/* Apps Section (or Connected via Composio list when inspecting Composio) */}
            {selectedItem.slug === "composio" ? (
              <section className="karli-plugin-section">
                <div className="karli-plugin-section-label">
                  <span>Connected apps via Composio</span>
                  <span className="karli-plugin-section-count">
                    {composioAppsConnected.length}
                  </span>
                </div>
                <div className="karli-plugin-list-box">
                  {composioAppsConnected.length === 0 ? (
                    <div className="karli-plugin-list-row">
                      <span className="karli-plugin-list-icon">
                        <PluginsGlassIcon size={16} />
                      </span>
                      <span className="karli-plugin-list-copy">
                        <span className="karli-plugin-list-title">
                          No individual apps added yet
                        </span>
                        <span className="karli-plugin-list-sub">
                          Connect any app below or pick from the catalog in 1 click.
                        </span>
                      </span>
                    </div>
                  ) : (
                    composioAppsConnected.map((app) => (
                      <div key={app.id} className="karli-plugin-list-row">
                        <span className="karli-plugin-list-icon">
                          <CheckGlassIcon size={15} />
                        </span>
                        <span className="karli-plugin-list-copy">
                          <span className="karli-plugin-list-title">{app.name}</span>
                          <span className="karli-plugin-list-sub">
                            {app.url ?? "Connected via Composio"}
                          </span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${app.name}`}
                          className="karli-connect-nav-icon-btn"
                          onClick={() => onDeletePlugin(app.id).catch(() => undefined)}
                        >
                          <TrashGlassIcon size={14} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            ) : (
              <section className="karli-plugin-section">
                <div className="karli-plugin-section-label">
                  <span>Apps</span>
                  <span className="karli-plugin-section-count">1</span>
                </div>
                <div className="karli-plugin-list-box">
                  <button
                    type="button"
                    className="karli-plugin-list-row karli-plugin-list-row-clickable"
                    onClick={() => setConfigDrawerOpen((prev) => !prev)}
                  >
                    <span className="karli-plugin-list-icon">
                      <PluginsGlassIcon size={16} />
                    </span>
                    <span className="karli-plugin-list-copy">
                      <span className="karli-plugin-list-title">{selectedItem.slug}</span>
                      <span className="karli-plugin-list-sub">
                        {selectedInstalled?.enabled
                          ? selectedInstalled.url?.includes("mcp.composio.dev")
                            ? "Connected via Composio"
                            : "Connector · Connected"
                          : selectedItem.composioToolkit
                            ? "1-click via Composio or direct MCP"
                            : "Connector"}
                      </span>
                    </span>
                    {selectedInstalled?.enabled ? (
                      <span className="karli-plugin-connected-dot" title="Connected" />
                    ) : null}
                  </button>
                </div>
              </section>
            )}

            {/* Skills N Section */}
            <section className="karli-plugin-section">
              <div className="karli-plugin-section-label">
                <span>Skills</span>
                <span className="karli-plugin-section-count">{selectedSkills.length}</span>
              </div>
              <div className="karli-plugin-list-box">
                {selectedSkills.map((skill) => {
                  const isExpanded = expandedSkillId === skill.id;
                  return (
                    <div
                      key={skill.id}
                      role="button"
                      tabIndex={0}
                      className="karli-plugin-list-row karli-plugin-list-row-clickable"
                      data-expanded={isExpanded ? "true" : "false"}
                      onClick={() =>
                        setExpandedSkillId((prev) => (prev === skill.id ? null : skill.id))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setExpandedSkillId((prev) =>
                            prev === skill.id ? null : skill.id,
                          );
                        }
                      }}
                    >
                      <span className="karli-plugin-list-icon">
                        <ChangelogGlassIcon size={16} />
                      </span>
                      <span className="karli-plugin-list-copy">
                        <span className="karli-plugin-list-title">{skill.name}</span>
                        <span
                          className={
                            isExpanded
                              ? "karli-plugin-list-sub karli-plugin-list-sub-expanded"
                              : "karli-plugin-list-sub"
                          }
                        >
                          {skill.description}
                        </span>
                        {isExpanded &&
                        skill.promptHint &&
                        onTrySkillInChat &&
                        selectedInstalled?.enabled ? (
                          <button
                            type="button"
                            className="karli-inspector-link-btn"
                            style={{ alignSelf: "flex-start", marginTop: 6 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenChange(false);
                              onTrySkillInChat(skill.promptHint!);
                            }}
                          >
                            Try in chat →
                          </button>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Information Section */}
            <section className="karli-plugin-section">
              <div className="karli-plugin-section-label">
                <span>Information</span>
              </div>
              <div className="karli-plugin-info-table">
                <div className="karli-plugin-info-row">
                  <span className="karli-plugin-info-key">Capabilities</span>
                  <span className="karli-plugin-info-val">
                    1 app, {selectedSkills.length}{" "}
                    {selectedSkills.length === 1 ? "skill" : "skills"}
                  </span>
                </div>
                <div className="karli-plugin-info-row">
                  <span className="karli-plugin-info-key">Developer</span>
                  <span className="karli-plugin-info-val">
                    {selectedItem.developer ?? selectedItem.name}
                  </span>
                </div>
                <div className="karli-plugin-info-row">
                  <span className="karli-plugin-info-key">Transport</span>
                  <span className="karli-plugin-info-val">
                    {selectedItem.transport === "http" ? "MCP HTTP / SSE" : "Local MCP Stdio"}
                  </span>
                </div>
                <div className="karli-plugin-info-row">
                  <span className="karli-plugin-info-key">Credentials</span>
                  <span className="karli-plugin-info-val">
                    {selectedItem.secretHint
                      ? `macOS Keychain (${selectedItem.secretHint.secretName})`
                      : "No API key required"}
                  </span>
                </div>
              </div>
            </section>
          </div>
        ) : customMode ? (
          <div className="karli-connect-body karli-plugin-detail-body">
            <h3 style={{ margin: 0, fontSize: 19, fontWeight: 600 }}>
              Add Custom MCP Server
            </h3>
            <p className="karli-plugin-detail-desc" style={{ marginTop: -8 }}>
              Connect any HTTP/SSE or local stdio MCP server. Tokens are encrypted in macOS
              Keychain.
            </p>

            <form className="karli-schedule-form" onSubmit={handleSaveCustom}>
              <Input
                aria-label="Connector name"
                placeholder="e.g. Custom Composio Workspace or Internal MCP"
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
                  placeholder="Secret value (stored in Keychain)"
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

              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                <button
                  type="submit"
                  disabled={submitting || !customName.trim()}
                  className="karli-plugin-connect-cta karli-plugin-connect-cta-sm"
                >
                  {submitting ? "Connecting…" : "Connect MCP Server"}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="karli-connect-body">
            {/* Composio Hub Card — hidden automatically when COMPOSIO_API_KEY is already configured via .env */}
            {!composioManagedByEnv ? (
              <div className="karli-composio-hub-card">
                <div className="karli-composio-hub-top">
                  <div className="karli-composio-hub-identity">
                    <span
                      className="karli-app-logo-tile karli-app-logo-tile-md"
                      style={{ background: "var(--karli-brand)", color: "#ffffff" }}
                    >
                      <PrimaryTierGlassIcon size={20} />
                    </span>
                    <div className="karli-composio-hub-copy">
                      <div className="karli-composio-hub-title-row">
                        <strong>Composio</strong>
                        <span
                          className="karli-composio-status-pill"
                          data-connected={composioGateway?.enabled ? "true" : "false"}
                        >
                          <span className="karli-composio-status-dot" aria-hidden="true" />
                          {composioGateway?.enabled ? "Connected by default" : "Paused"}
                        </span>
                        {composioReady ? (
                          <span className="karli-composio-key-pill">
                            <ShieldCheckGlassIcon size={12} />
                            API key saved
                          </span>
                        ) : null}
                      </div>
                      <span>
                        Connect any SaaS plugin below in 1 click through Composio — or type any
                        of 500+ apps (Gmail, Jira, HubSpot, Airtable, Salesforce…).
                      </span>
                    </div>
                  </div>

                  <div className="karli-composio-hub-actions">
                    <button
                      type="button"
                      className="karli-plugin-configure-pill"
                      onClick={() => setComposioKeyOpen((prev) => !prev)}
                    >
                      <SlidersGlassIcon size={13} />
                      <span>{composioReady ? "Update Key" : "Set API Key"}</span>
                    </button>
                    {composioGateway ? (
                      <Switch
                        aria-label="Toggle Composio gateway"
                        checked={composioGateway.enabled}
                        onCheckedChange={(checked) => {
                          onTogglePlugin(composioGateway.id, checked).catch(() => undefined);
                        }}
                        className="karli-switch"
                      >
                        <SwitchThumb className="karli-switch-thumb" />
                      </Switch>
                    ) : null}
                  </div>
                </div>

                {composioKeyOpen ? (
                  <form className="karli-composio-key-form" onSubmit={handleSaveComposioKey}>
                    <Input
                      aria-label="Composio API Key"
                      type="password"
                      value={composioKeyInput}
                      onChange={(e) => setComposioKeyInput(e.target.value)}
                      placeholder="Paste your Composio API key (ak_...) — encrypted in Keychain"
                      className="karli-input"
                      autoFocus
                    />
                    <Button
                      type="submit"
                      disabled={submitting || !composioKeyInput.trim()}
                      className="karli-glass-primary-btn karli-glass-pill"
                    >
                      {submitting ? "Saving…" : "Save Key"}
                    </Button>
                  </form>
                ) : null}

                <form className="karli-composio-quick-bar" onSubmit={handleAddAnyComposioApp}>
                  <Input
                    aria-label="Connect any Composio app"
                    value={composioAppInput}
                    onChange={(e) => setComposioAppInput(e.target.value)}
                    placeholder="Add any app via Composio (e.g. Gmail, HubSpot, Jira, Airtable)…"
                    className="karli-input"
                  />
                  <Button
                    type="submit"
                    disabled={!composioAppInput.trim() || Boolean(connectingSlug)}
                    className="karli-glass-primary-btn karli-glass-pill"
                  >
                    <PlusGlassIcon size={14} />
                    <span>Add via Composio</span>
                  </Button>
                </form>

                <div className="karli-composio-quick-chips">
                  {QUICK_COMPOSIO_APPS.map((app) => {
                    const alreadyConnected = Boolean(installedBySlug.get(app.slug)?.enabled);
                    const busy = connectingSlug === app.slug;
                    return (
                      <button
                        key={app.slug}
                        type="button"
                        disabled={alreadyConnected || busy}
                        className="karli-composio-quick-chip"
                        data-connected={alreadyConnected ? "true" : "false"}
                        onClick={() => handleQuickComposioConnect(app).catch(() => undefined)}
                      >
                        {alreadyConnected ? (
                          <CheckGlassIcon size={12} />
                        ) : (
                          <PlusGlassIcon size={12} />
                        )}
                        <span>{busy ? "Adding…" : app.name}</span>
                      </button>
                    );
                  })}
                </div>

                {error ? (
                  <div className="karli-notice" data-level="error">
                    {error}
                  </div>
                ) : null}
              </div>
            ) : error ? (
              <div className="karli-notice" data-level="error">
                {error}
              </div>
            ) : null}

            {/* Search & Custom MCP Bar */}
            <div className="karli-connect-search-row">
              <div className="karli-connect-search-box">
                <SearchGlassIcon size={15} />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search across apps and skills"
                  aria-label="Search across apps and skills"
                  className="karli-connect-search-input"
                />
              </div>
              <Button
                className="karli-glass-btn karli-glass-pill"
                onClick={() => setCustomMode(true)}
              >
                <PlusGlassIcon size={14} />
                <span>Custom MCP</span>
              </Button>
            </div>

            {/* Category Filter Pills */}
            <div className="karli-connect-pills" role="tablist" aria-label="App categories">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={category === cat.id}
                  className="karli-connect-pill"
                  data-active={category === cat.id ? "true" : "false"}
                  onClick={() => setCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Catalog Sections */}
            {filteredCatalog.length === 0 ? (
              <div className="karli-gallery-empty">
                <PluginsGlassIcon size={26} />
                <h3>No matching connectors</h3>
                <p>Try a different search or add any custom MCP server above.</p>
              </div>
            ) : (
              <div className="karli-connect-sections">
                {recommendedItems.length > 0 ? (
                  <section className="karli-connect-section">
                    <div className="karli-connect-section-head">
                      <strong>Recommended for you</strong>
                      <span>Click any connector to inspect its apps &amp; skills</span>
                    </div>
                    <div className="karli-connect-grid">
                      {recommendedItems.map(renderAppRow)}
                    </div>
                  </section>
                ) : null}

                {macItems.length > 0 ? (
                  <section className="karli-connect-section">
                    <div className="karli-connect-section-head">
                      <strong>This Mac</strong>
                      <span>Powered by Vercel agent-desktop</span>
                    </div>
                    <div className="karli-connect-grid">
                      {macItems.map(renderAppRow)}
                    </div>
                  </section>
                ) : null}

                {otherItems.length > 0 ? (
                  <section className="karli-connect-section">
                    <div className="karli-connect-section-head">
                      <strong>More integrations</strong>
                    </div>
                    <div className="karli-connect-grid">
                      {otherItems.map(renderAppRow)}
                    </div>
                  </section>
                ) : null}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

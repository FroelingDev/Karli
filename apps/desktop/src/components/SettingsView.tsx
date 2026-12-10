import * as React from "react";
import {
  DEFAULT_MODEL_ROUTING_SETTINGS,
  type AgentDriverId,
  type DetectedAgent,
  type ModelRoutingSettings,
  type ModelSlot,
  type SandboxTier,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import {
  BackGlassIcon,
  CheckGlassIcon,
  ConsoleGlassIcon,
  DropdownGlassIcon,
  PrimaryTierGlassIcon,
  ResetGlassIcon,
  SaveGlassIcon,
  SecondaryTierGlassIcon,
  ServerGlassIcon,
  SlidersGlassIcon,
  TertiaryTierGlassIcon,
} from "./GlassIcons.js";

export interface SettingsViewProps {
  modelSettings: ModelRoutingSettings;
  detectedAgents: DetectedAgent[];
  hostName: string;
  activeSandboxTier: SandboxTier;
  isConnected: boolean;
  onSaveModelSettings: (settings: ModelRoutingSettings) => Promise<void>;
  onRefreshAgents?: () => Promise<void>;
  onBack: () => void;
}

interface ProviderCatalogEntry {
  driver: AgentDriverId;
  label: string;
  tagline: string;
  models: Array<{ value: string; label: string }>;
}

const KNOWN_MODEL_LABELS: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5 (Latest)",
  "claude-fable-5-2": "Claude Fable 5.2 (Latest)",
  "claude-sonnet-5-5": "Claude Sonnet 5.5 (Latest)",
  "claude-haiku-5-5": "Claude Haiku 5.5 (Latest)",
  "claude-fable-5-1": "Claude Fable 5.1",
  "claude-fable-5": "Claude Fable 5",
  "claude-opus-5": "Claude Opus 5",
  "claude-sonnet-5": "Claude Sonnet 5",
  "claude-opus-4-8": "Claude Opus 4.8",
  "claude-opus-4-7": "Claude Opus 4.7",
  "claude-opus-4-6": "Claude Opus 4.6",
  "claude-sonnet-4-6": "Claude Sonnet 4.6",
  "claude-haiku-4-5-20251001": "Claude Haiku 4.5",
  "claude-haiku-4-5": "Claude Haiku 4.5",
  "gpt-6-luna": "GPT-6 Luna (Latest)",
  "gpt-5.6-luna": "GPT-5.6 Luna",
  "gpt-5-codex": "GPT-5 Codex",
  "gpt-5": "GPT-5",
  "o4-mini": "o4-mini",
  "gemini-4-neon": "Gemini 4 Neon",
  "gemini-3-pro": "Gemini 3 Pro",
  "gemini-2.5-pro": "Gemini 2.5 Pro",
  "gemini-2.5-flash": "Gemini 2.5 Flash",
  "local-karli-preview": "Karli Local Preview",
};

function formatModelLabel(modelId: string): string {
  if (KNOWN_MODEL_LABELS[modelId]) return KNOWN_MODEL_LABELS[modelId]!;
  // Format e.g. claude-opus-5-5 -> Claude Opus 5.5
  const claudeMatch = modelId.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?$/i);
  if (claudeMatch) {
    const family =
      claudeMatch[1]!.charAt(0).toUpperCase() + claudeMatch[1]!.slice(1).toLowerCase();
    const ver = claudeMatch[3] ? `${claudeMatch[2]}.${claudeMatch[3]}` : claudeMatch[2];
    return `Claude ${family} ${ver}`;
  }
  return modelId;
}

const PROVIDER_CATALOG: ProviderCatalogEntry[] = [
  {
    driver: "claude-code",
    label: "Claude Code",
    tagline: "Anthropic CLI subscription",
    models: [
      { value: "claude-opus-5-5", label: "Claude Opus 5.5 (Latest)" },
      { value: "claude-fable-5-2", label: "Claude Fable 5.2 (Latest)" },
      { value: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (Latest)" },
      { value: "claude-haiku-5-5", label: "Claude Haiku 5.5 (Latest)" },
      { value: "claude-fable-5-1", label: "Claude Fable 5.1" },
      { value: "claude-opus-5", label: "Claude Opus 5" },
      { value: "claude-sonnet-5", label: "Claude Sonnet 5" },
      { value: "claude-opus-4-8", label: "Claude Opus 4.8" },
      { value: "claude-opus-4-6", label: "Claude Opus 4.6" },
      { value: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
    ],
  },
  {
    driver: "gemini-cli",
    label: "Antigravity CLI (ACP)",
    tagline: "Google Antigravity CLI over ACP",
    models: [
      { value: "gemini-4-neon", label: "Gemini 4 Neon" },
      { value: "gemini-3-pro", label: "Gemini 3 Pro" },
      { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
      { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    ],
  },
  {
    driver: "codex-cli",
    label: "Codex CLI",
    tagline: "OpenAI Codex subscription",
    models: [
      { value: "gpt-6-luna", label: "GPT-6 Luna (Latest)" },
      { value: "gpt-5.6-luna", label: "GPT-5.6 Luna" },
      { value: "gpt-5-codex", label: "GPT-5 Codex" },
      { value: "o4-mini", label: "o4-mini" },
    ],
  },
  {
    driver: "opencode",
    label: "OpenCode",
    tagline: "Local OpenCode V2 server & multi-provider subscriptions",
    models: [
      { value: "openrouter/google/gemini-4-neon", label: "OpenRouter · google/gemini-4-neon" },
      { value: "anthropic/claude-opus-5-5", label: "Anthropic · claude-opus-5-5" },
      { value: "anthropic/claude-sonnet-5-5", label: "Anthropic · claude-sonnet-5-5" },
      { value: "openai/gpt-6-luna", label: "OpenAI · gpt-6-luna" },
      { value: "google/gemini-4-neon", label: "Google · gemini-4-neon" },
      { value: "openrouter/nvidia/nemotron-3.5-super-vl:free", label: "OpenRouter Free · Nemotron 3.5 Super VL" },
      { value: "openrouter/recursive/flint-v1.1:free", label: "OpenRouter Free · Flint 1.1 (coding agent)" },
      { value: "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free", label: "OpenRouter Free · Nemotron 3 Ultra" },
      { value: "openrouter/particle-ai/particle-1:free", label: "OpenRouter Free · Particle-1 (1M ctx)" },
      { value: "opencode/flint-40b-free", label: "OpenCode Free · Flint 40B" },
    ],
  },
  {
    driver: "direct-api",
    label: "Direct API / Local",
    tagline: "OpenAI-compatible or local preview",
    models: [
      { value: "local-karli-preview", label: "Karli Local Preview" },
      { value: "qwen3-coder:30b", label: "Local ThinkPad · Qwen3-Coder 30B (Ollama)" },
      { value: "devstral-small-2:24b", label: "Local ThinkPad · Devstral Small 2 24B (Ollama)" },
      { value: "gpt-oss:20b", label: "Local ThinkPad · GPT-OSS 20B (Ollama)" },
      { value: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5 (OpenRouter)" },
      { value: "anthropic/claude-fable-5.2", label: "Claude Fable 5.2 (OpenRouter)" },
      { value: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5 (OpenRouter)" },
      { value: "google/gemini-4-neon", label: "Gemini 4 Neon (OpenRouter)" },
    ],
  },
];

const DISABLED_DRIVER_VALUE = "__none__";

function getModelsForDriver(
  driver: AgentDriverId,
  detectedAgents: DetectedAgent[],
  currentModel?: string,
): Array<{ value: string; label: string }> {
  const detected = detectedAgents.find((a) => a.driver === driver);
  const catalog = PROVIDER_CATALOG.find((p) => p.driver === driver);

  // When the user's CLI is authenticated and reports live entitled models, show those first
  const ordered: Array<{ value: string; label: string }> = [];
  const seen = new Set<string>();

  if (detected?.authenticated && detected.models.length > 0) {
    for (const modelId of detected.models) {
      if (seen.has(modelId)) continue;
      seen.add(modelId);
      ordered.push({ value: modelId, label: formatModelLabel(modelId) });
    }
  } else if (catalog) {
    for (const entry of catalog.models) {
      if (seen.has(entry.value)) continue;
      seen.add(entry.value);
      ordered.push(entry);
    }
  }

  if (currentModel && !seen.has(currentModel)) {
    ordered.push({ value: currentModel, label: formatModelLabel(currentModel) });
  }

  return ordered.length > 0 ? ordered : [{ value: "default", label: "Default" }];
}

function getProviderLabel(driver: AgentDriverId): string {
  return PROVIDER_CATALOG.find((p) => p.driver === driver)?.label ?? driver;
}

function getModelLabel(
  slot: ModelSlot | null,
  detectedAgents: DetectedAgent[],
): string {
  if (!slot) return "Not configured";
  const models = getModelsForDriver(slot.driver, detectedAgents);
  return models.find((m) => m.value === slot.model)?.label ?? slot.model;
}

interface ModelTierCardProps {
  tier: "primary" | "secondary" | "tertiary";
  title: string;
  badge: string;
  description: string;
  icon: React.ReactNode;
  slot: ModelSlot | null;
  allowNone?: boolean;
  detectedAgents: DetectedAgent[];
  onChange: (next: ModelSlot | null) => void;
}

function ModelTierCard({
  tier,
  title,
  badge,
  description,
  icon,
  slot,
  allowNone = false,
  detectedAgents,
  onChange,
}: ModelTierCardProps): React.ReactElement {
  const driverItems = React.useMemo(() => {
    const base = PROVIDER_CATALOG.map((p) => ({
      value: p.driver as string,
      label: p.label,
    }));
    if (allowNone) {
      return [{ value: DISABLED_DRIVER_VALUE, label: "None (disabled)" }, ...base];
    }
    return base;
  }, [allowNone]);

  const modelItems = React.useMemo(
    () => (slot ? getModelsForDriver(slot.driver, detectedAgents, slot.model) : []),
    [slot, detectedAgents],
  );

  const selectedDriverValue = slot ? slot.driver : DISABLED_DRIVER_VALUE;
  const detectedEntry = slot
    ? detectedAgents.find((a) => a.driver === slot.driver)
    : undefined;

  return (
    <div className="karli-settings-tier-card" data-tier={tier}>
      <div className="karli-settings-tier-head">
        <div className="karli-settings-tier-icon-wrap">{icon}</div>
        <div className="karli-settings-tier-copy">
          <div className="karli-settings-tier-title-row">
            <h3>{title}</h3>
            <span className="karli-tier-badge" data-tier={tier}>
              {badge}
            </span>
          </div>
          <p>{description}</p>
        </div>
        {slot && detectedEntry ? (
          <span
            className="karli-provider-status-pill"
            data-ready={detectedEntry.authenticated ? "true" : "false"}
          >
            <span
              className="karli-dot"
              data-online={detectedEntry.authenticated ? "true" : "false"}
            />
            <span>{detectedEntry.authenticated ? "Ready" : "CLI not found"}</span>
          </span>
        ) : null}
      </div>

      <div className="karli-settings-tier-controls">
        <div className="karli-settings-field">
          <span className="karli-settings-field-label">Provider</span>
          <Select
            items={driverItems}
            value={selectedDriverValue}
            onValueChange={(val) => {
              if (typeof val !== "string") return;
              if (val === DISABLED_DRIVER_VALUE) {
                onChange(null);
                return;
              }
              const nextDriver = val as AgentDriverId;
              const nextModels = getModelsForDriver(nextDriver, detectedAgents);
              onChange({
                driver: nextDriver,
                model: nextModels[0]?.value ?? "default",
              });
            }}
          >
            <SelectTrigger
              aria-label={`${title} provider`}
              className="karli-glass-btn karli-settings-select-trigger"
            >
              <SelectValue />
              <DropdownGlassIcon size={13} />
            </SelectTrigger>
            <SelectContent className="karli-select-content">
              {driverItems.map((item) => (
                <SelectItem
                  key={item.value}
                  value={item.value}
                  className="karli-select-item"
                >
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="karli-settings-field">
          <span className="karli-settings-field-label">AI Model</span>
          {slot ? (
            <Select
              items={modelItems}
              value={slot.model}
              onValueChange={(val) => {
                if (typeof val === "string") {
                  onChange({ driver: slot.driver, model: val });
                }
              }}
            >
              <SelectTrigger
                aria-label={`${title} AI model`}
                className="karli-glass-btn karli-settings-select-trigger"
              >
                <SelectValue />
                <DropdownGlassIcon size={13} />
              </SelectTrigger>
              <SelectContent className="karli-select-content">
                {modelItems.map((item) => (
                  <SelectItem
                    key={item.value}
                    value={item.value}
                    className="karli-select-item"
                  >
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <div className="karli-settings-disabled-box">
              Select a provider to choose a model
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SettingsView({
  modelSettings,
  detectedAgents,
  hostName,
  activeSandboxTier,
  isConnected,
  onSaveModelSettings,
  onRefreshAgents,
  onBack,
}: SettingsViewProps): React.ReactElement {
  const [draft, setDraft] = React.useState<ModelRoutingSettings>(modelSettings);
  const [saving, setSaving] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setDraft(modelSettings);
  }, [modelSettings]);

  const isDirty = React.useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(modelSettings),
    [draft, modelSettings],
  );

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSaveModelSettings(draft);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(DEFAULT_MODEL_ROUTING_SETTINGS);
    setSavedAt(null);
  };

  return (
    <div className="karli-settings-page">
      <header className="karli-topbar">
        <div className="karli-topbar-left">
          <Button
            aria-label="Back to chat"
            className="karli-glass-btn karli-glass-pill"
            onClick={onBack}
          >
            <BackGlassIcon size={15} />
            <span>Back</span>
          </Button>
          <div className="karli-topbar-title">Settings</div>
        </div>

        <div className="karli-topbar-controls">
          {savedAt && !isDirty ? (
            <span className="karli-saved-badge">
              <CheckGlassIcon size={15} />
              <span>Saved</span>
            </span>
          ) : null}
          {onRefreshAgents ? (
            <Button
              aria-label="Refresh available models"
              className="karli-glass-btn karli-glass-pill"
              disabled={refreshing}
              onClick={() => {
                setRefreshing(true);
                onRefreshAgents()
                  .catch(() => undefined)
                  .finally(() => setRefreshing(false));
              }}
            >
              <ResetGlassIcon size={15} />
              <span>{refreshing ? "Refreshing…" : "Refresh Models"}</span>
            </Button>
          ) : null}
          <Button
            aria-label="Reset model defaults"
            className="karli-glass-btn karli-glass-pill"
            onClick={handleReset}
          >
            <span>Reset</span>
          </Button>
          <Button
            aria-label="Save model settings"
            className="karli-glass-primary-btn karli-glass-pill"
            disabled={saving || !isDirty}
            onClick={() => handleSave().catch(() => undefined)}
          >
            <SaveGlassIcon size={15} />
            <span>{saving ? "Saving…" : "Save Changes"}</span>
          </Button>
        </div>
      </header>

      <div className="karli-settings-scroll">
        <div className="karli-settings-inner">
          <section className="karli-settings-section">
            <div className="karli-settings-section-head">
              <div className="karli-settings-section-title">
                <SlidersGlassIcon size={20} />
                <div>
                  <h2>AI Model Routing</h2>
                  <p>
                    Choose your default AI model and configure secondary and tertiary
                    models for automatic fallback or quick switching.
                  </p>
                </div>
              </div>
            </div>

            <div className="karli-routing-chain" aria-label="Configured fallback order">
              <div className="karli-routing-node" data-active="true">
                <span className="karli-routing-step">1</span>
                <div className="karli-routing-node-copy">
                  <span className="karli-routing-node-label">Default</span>
                  <strong>{getModelLabel(draft.primary, detectedAgents)}</strong>
                  <span className="karli-routing-node-sub">
                    {getProviderLabel(draft.primary.driver)}
                  </span>
                </div>
              </div>

              <span className="karli-routing-arrow" aria-hidden="true">
                →
              </span>

              <div
                className="karli-routing-node"
                data-active={draft.secondary ? "true" : "false"}
              >
                <span className="karli-routing-step">2</span>
                <div className="karli-routing-node-copy">
                  <span className="karli-routing-node-label">Secondary</span>
                  <strong>{getModelLabel(draft.secondary, detectedAgents)}</strong>
                  <span className="karli-routing-node-sub">
                    {draft.secondary ? getProviderLabel(draft.secondary.driver) : "Off"}
                  </span>
                </div>
              </div>

              <span className="karli-routing-arrow" aria-hidden="true">
                →
              </span>

              <div
                className="karli-routing-node"
                data-active={draft.tertiary ? "true" : "false"}
              >
                <span className="karli-routing-step">3</span>
                <div className="karli-routing-node-copy">
                  <span className="karli-routing-node-label">Tertiary</span>
                  <strong>{getModelLabel(draft.tertiary, detectedAgents)}</strong>
                  <span className="karli-routing-node-sub">
                    {draft.tertiary ? getProviderLabel(draft.tertiary.driver) : "Off"}
                  </span>
                </div>
              </div>
            </div>

            <div className="karli-settings-tier-stack">
              <ModelTierCard
                tier="primary"
                title="Default Model"
                badge="Primary"
                description="Used by default for new conversations, scheduled tasks, and everyday reasoning."
                icon={<PrimaryTierGlassIcon size={20} />}
                slot={draft.primary}
                detectedAgents={detectedAgents}
                onChange={(next) => {
                  if (next) {
                    setDraft((prev) => ({ ...prev, primary: next }));
                  }
                }}
              />

              <ModelTierCard
                tier="secondary"
                title="Secondary Model"
                badge="Fallback 1"
                description="Automatically takes over when your default provider is unavailable, rate-limited, or offline."
                icon={<SecondaryTierGlassIcon size={20} />}
                slot={draft.secondary}
                allowNone
                detectedAgents={detectedAgents}
                onChange={(next) =>
                  setDraft((prev) => ({ ...prev, secondary: next }))
                }
              />

              <ModelTierCard
                tier="tertiary"
                title="Tertiary Model"
                badge="Fallback 2"
                description="Final safety net when both primary and secondary models cannot complete a turn."
                icon={<TertiaryTierGlassIcon size={20} />}
                slot={draft.tertiary}
                allowNone
                detectedAgents={detectedAgents}
                onChange={(next) =>
                  setDraft((prev) => ({ ...prev, tertiary: next }))
                }
              />
            </div>

            <div className="karli-settings-toggle-row">
              <div>
                <div className="karli-settings-toggle-title">
                  Automatic Failover
                </div>
                <div className="karli-settings-toggle-desc">
                  Seamlessly step down from Default to Secondary and Tertiary when a turn fails.
                </div>
              </div>
              <Switch
                aria-label="Automatic model failover"
                checked={draft.autoFallback}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, autoFallback: checked }))
                }
                className="karli-switch"
              >
                <SwitchThumb className="karli-switch-thumb" />
              </Switch>
            </div>

            {error ? (
              <div className="karli-notice" data-level="error">
                {error}
              </div>
            ) : null}
          </section>

          <section className="karli-settings-section">
            <div className="karli-settings-section-head">
              <div className="karli-settings-section-title">
                <ServerGlassIcon size={20} />
                <div>
                  <h2>Host Runtime &amp; Detected Providers</h2>
                  <p>
                    Local execution status on <strong>{hostName}</strong>.
                  </p>
                </div>
              </div>
              <span className="karli-provider-status-pill" data-ready={isConnected ? "true" : "false"}>
                <span className="karli-dot" data-online={isConnected ? "true" : "false"} />
                <span>{isConnected ? "Daemon Connected" : "Reconnecting"}</span>
              </span>
            </div>

            <div className="karli-host-meta-strip">
              <div className="karli-host-meta-item">
                <ConsoleGlassIcon size={15} />
                <span>Sandbox Tier:</span>
                <strong>{activeSandboxTier}</strong>
              </div>
            </div>

            <div className="karli-provider-grid">
              {detectedAgents.map((agent) => (
                <div
                  key={agent.driver}
                  className="karli-provider-card"
                  data-ready={agent.authenticated ? "true" : "false"}
                >
                  <div className="karli-provider-card-head">
                    <strong>{agent.label}</strong>
                    <span
                      className="karli-dot"
                      data-online={agent.authenticated ? "true" : "false"}
                    />
                  </div>
                  <div className="karli-provider-card-meta">
                    {agent.authenticated
                      ? `${agent.models.length} model${agent.models.length === 1 ? "" : "s"} available${agent.version ? ` · ${agent.version}` : ""}`
                      : "CLI not detected or not signed in"}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

import * as React from "react";
import {
  DEFAULT_MODEL_ROUTING_SETTINGS,
  type AgentDriverId,
  type DetectedAgent,
  type ModelRoutingSettings,
  type Avatar,
  type ModelSlot,
  type SandboxTier,
  type SecretCategory,
  type SecretMetadata,
  type VirtualComputerMode,
  type VirtualComputerStatus,
} from "@karli/protocol";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import type {
  AccentColor,
  AppearanceSettings,
  SurfaceTheme,
  ThemeMode,
} from "../hooks/useAppearanceSettings.js";
import type {
  DaemonEndpointConfig,
  DaemonEndpointTestResult,
} from "../hooks/useDaemonConnection.js";
import { AvatarStudio } from "./AvatarStudio.js";
import type { ChannelTunnelStatus } from "./ChannelsDialog.js";
import {
  BrandGlassIcon,
  ChangelogGlassIcon,
  CharacterGlassIcon,
  CheckGlassIcon,
  CloseGlassIcon,
  ConsoleGlassIcon,
  CopyGlassIcon,
  DropdownGlassIcon,
  IosAppGlassIcon,
  PluginsGlassIcon,
  PlusGlassIcon,
  PrimaryTierGlassIcon,
  ResetGlassIcon,
  SaveGlassIcon,
  ScheduleGlassIcon,
  SearchGlassIcon,
  SecondaryTierGlassIcon,
  ServerGlassIcon,
  SettingsGlassIcon,
  ShieldCheckGlassIcon,
  SlidersGlassIcon,
  TertiaryTierGlassIcon,
  TrashGlassIcon,
} from "./GlassIcons.js";

export type SettingsSectionId =
  | "general"
  | "appearance"
  | "character"
  | "models"
  | "computer"
  | "providers"
  | "secrets"
  | "plugins"
  | "schedules"
  | "mobile"
  | "about";

export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSection?: SettingsSectionId;
  userName?: string;
  userInitials?: string;
  appearance: AppearanceSettings;
  onUpdateAppearance: (patch: Partial<AppearanceSettings>) => void;
  onResetAppearance: () => void;
  modelSettings: ModelRoutingSettings;
  detectedAgents: DetectedAgent[];
  hostName: string;
  activeSandboxTier: SandboxTier;
  isConnected: boolean;
  schedulesCount: number;
  pluginsCount: number;
  computerStatus: VirtualComputerStatus | null;
  secrets: SecretMetadata[];
  secretStorageBackend: "macos-keychain" | "encrypted-file";
  channelStatus: ChannelTunnelStatus | null;
  onSaveModelSettings: (settings: ModelRoutingSettings) => Promise<void>;
  onRefreshAgents: () => Promise<void>;
  onSetComputerMode: (mode: VirtualComputerMode) => Promise<void>;
  onOpenComputerModal: () => void;
  onSaveSecret: (input: {
    name: string;
    value: string;
    category?: SecretCategory;
    service?: string;
    username?: string;
  }) => Promise<void>;
  onRevealSecret: (idOrName: string) => Promise<string | null>;
  onDeleteSecret: (idOrName: string) => Promise<void>;
  onOpenPluginsPage: () => void;
  onOpenSchedulesPage: () => void;
  onOpenChannelsDialog: () => void;
  daemonUrl: string;
  daemonEndpointConfig?: DaemonEndpointConfig;
  onSaveDaemonEndpointConfig?: (next: DaemonEndpointConfig) => void;
  onTestDaemonEndpoint?: (
    url: string,
    authToken: string,
  ) => Promise<DaemonEndpointTestResult>;
  avatars: Avatar[];
}

const ACCENT_SWATCHES: Array<{
  id: AccentColor;
  label: string;
  swatch: string;
  description: string;
}> = [
  { id: "emerald", label: "Emerald", swatch: "#14ab8f", description: "Calm teal-green" },
  { id: "blue", label: "Electric Blue", swatch: "#1793ff", description: "Crisp Muse blue" },
  { id: "cocoa", label: "Warm Cocoa", swatch: "#684730", description: "Muse earthy clay bubbles" },
  { id: "violet", label: "Violet", swatch: "#8b5cf6", description: "Rich indigo-purple" },
  { id: "rose", label: "Rose", swatch: "#f43f5e", description: "Warm crimson-rose" },
  { id: "amber", label: "Amber", swatch: "#f59e0b", description: "Golden amber" },
  { id: "graphite", label: "Graphite", swatch: "#64748b", description: "Monochrome neutral" },
];

const SURFACE_PRESETS: Array<{
  id: SurfaceTheme;
  label: string;
  description: string;
  previewBg: string;
  previewCard: string;
}> = [
  {
    id: "obsidian",
    label: "Obsidian",
    description: "Crisp neutral graphite & porcelain",
    previewBg: "#111215",
    previewCard: "#1f2127",
  },
  {
    id: "midnight",
    label: "Midnight Slate",
    description: "Deep cool midnight blue-slate",
    previewBg: "#0c111b",
    previewCard: "#182235",
  },
  {
    id: "warm",
    label: "Warm Stone",
    description: "Calm Muse-inspired warm stone",
    previewBg: "#161513",
    previewCard: "#25231f",
  },
];

const THEME_MODES: Array<{ value: ThemeMode; label: string }> = [
  { value: "system", label: "System" },
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

interface ProviderCatalogEntry {
  driver: AgentDriverId;
  label: string;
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
  "gpt-6-luna": "GPT-6 Luna (Latest)",
  "gpt-5.6-luna": "GPT-5.6 Luna",
  "gpt-5-codex": "GPT-5 Codex",
  "o4-mini": "o4-mini",
  "gemini-4-neon": "Gemini 4 Neon",
  "gemini-3-pro": "Gemini 3 Pro",
  "gemini-2.5-pro": "Gemini 2.5 Pro",
  "gemini-2.5-flash": "Gemini 2.5 Flash",
  "local-karli-preview": "Karli Local Preview",
};

function formatModelLabel(modelId: string): string {
  if (KNOWN_MODEL_LABELS[modelId]) return KNOWN_MODEL_LABELS[modelId]!;
  const claudeMatch = modelId.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?$/i);
  if (claudeMatch) {
    const family =
      claudeMatch[1]!.charAt(0).toUpperCase() + claudeMatch[1]!.slice(1).toLowerCase();
    const ver = claudeMatch[3] ? `${claudeMatch[2]}.${claudeMatch[3]}` : claudeMatch[2];
    return `Claude ${family} ${ver}`;
  }
  const slashIdx = modelId.indexOf("/");
  if (slashIdx > 0 && slashIdx < modelId.length - 1) {
    const provider = modelId.slice(0, slashIdx);
    const rest = modelId.slice(slashIdx + 1);
    const providerLabel =
      provider === "openrouter"
        ? "OpenRouter"
        : provider === "openai"
          ? "OpenAI"
          : provider === "opencode"
            ? "OpenCode"
            : provider[0]!.toUpperCase() + provider.slice(1);
    return `${providerLabel} · ${rest}`;
  }
  return modelId;
}

const PROVIDER_CATALOG: ProviderCatalogEntry[] = [
  {
    driver: "claude-code",
    label: "Claude Code",
    models: [
      { value: "claude-opus-5-5", label: "Claude Opus 5.5 (Latest)" },
      { value: "claude-fable-5-2", label: "Claude Fable 5.2 (Latest)" },
      { value: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (Latest)" },
      { value: "claude-haiku-5-5", label: "Claude Haiku 5.5 (Latest)" },
      { value: "claude-opus-5", label: "Claude Opus 5" },
      { value: "claude-sonnet-5", label: "Claude Sonnet 5" },
    ],
  },
  {
    driver: "gemini-cli",
    label: "Antigravity CLI (ACP)",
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
    models: [
      { value: "local-karli-preview", label: "Karli Local Preview" },
      { value: "qwen3-coder:30b", label: "Local ThinkPad · Qwen3-Coder 30B (Ollama)" },
      { value: "devstral-small-2:24b", label: "Local ThinkPad · Devstral Small 2 24B (Ollama)" },
      { value: "gpt-oss:20b", label: "Local ThinkPad · GPT-OSS 20B (Ollama)" },
      { value: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5 (OpenRouter)" },
      { value: "anthropic/claude-fable-5.2", label: "Claude Fable 5.2 (OpenRouter)" },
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

const NAV_GROUPS: Array<{
  group?: string;
  items: Array<{
    id: SettingsSectionId;
    label: string;
    keywords: string;
    icon: React.ReactNode;
  }>;
}> = [
  {
    items: [
      {
        id: "general",
        label: "General",
        keywords: "general notifications chat enter send defaults",
        icon: <SettingsGlassIcon size={15} />,
      },
      {
        id: "appearance",
        label: "Appearance",
        keywords: "appearance theme dark light color accent emerald electric blue violet rose amber surface obsidian",
        icon: <BrandGlassIcon size={15} />,
      },
      {
        id: "character",
        label: "Character",
        keywords: "character avatar mascot hedgehog generate animate rename karli",
        icon: <CharacterGlassIcon size={15} />,
      },
    ],
  },
  {
    group: "Agents",
    items: [
      {
        id: "models",
        label: "AI Models",
        keywords: "models primary default secondary tertiary fallback claude opus fable sonnet gemini codex",
        icon: <SlidersGlassIcon size={15} />,
      },
      {
        id: "computer",
        label: "Virtual Computer",
        keywords: "computer linux vm docker ubuntu agent-desktop agent-browser vnc sandbox",
        icon: <ConsoleGlassIcon size={15} />,
      },
      {
        id: "providers",
        label: "Providers",
        keywords: "providers claude code antigravity acp codex cli sandbox host computer",
        icon: <ServerGlassIcon size={15} />,
      },
      {
        id: "schedules",
        label: "Scheduled tasks",
        keywords: "scheduled tasks routines cron reminders",
        icon: <ScheduleGlassIcon size={15} />,
      },
    ],
  },
  {
    group: "Connections & Security",
    items: [
      {
        id: "plugins",
        label: "Plugins & MCP",
        keywords: "plugins composio mcp connectors github notion linear slack agent-desktop",
        icon: <PluginsGlassIcon size={15} />,
      },
      {
        id: "secrets",
        label: "Passwords & Secrets",
        keywords: "passwords secrets keychain vault api key tokens credentials",
        icon: <ShieldCheckGlassIcon size={15} />,
      },
      {
        id: "mobile",
        label: "Mobile & iOS",
        keywords: "mobile ios supabase channel sync pairing remote",
        icon: <IosAppGlassIcon size={15} />,
      },
      {
        id: "about",
        label: "About",
        keywords: "about version shortcuts changelog",
        icon: <ChangelogGlassIcon size={15} />,
      },
    ],
  },
];

function getSectionLabel(id: SettingsSectionId): string {
  for (const g of NAV_GROUPS) {
    const found = g.items.find((i) => i.id === id);
    if (found) return found.label;
  }
  return "General";
}

interface TierSelectorRowProps {
  tier: "primary" | "secondary" | "tertiary";
  title: string;
  description: string;
  icon: React.ReactNode;
  slot: ModelSlot | null;
  allowNone?: boolean;
  detectedAgents: DetectedAgent[];
  onChange: (next: ModelSlot | null) => void;
}

function TierSelectorRow({
  tier,
  title,
  description,
  icon,
  slot,
  allowNone = false,
  detectedAgents,
  onChange,
}: TierSelectorRowProps): React.ReactElement {
  const driverItems = React.useMemo(() => {
    const base = PROVIDER_CATALOG.map((p) => ({
      value: p.driver as string,
      label: p.label,
    }));
    return allowNone
      ? [{ value: DISABLED_DRIVER_VALUE, label: "None (disabled)" }, ...base]
      : base;
  }, [allowNone]);

  const modelItems = React.useMemo(
    () => (slot ? getModelsForDriver(slot.driver, detectedAgents, slot.model) : []),
    [slot, detectedAgents],
  );

  return (
    <div className="karli-t3-row karli-t3-model-row" data-tier={tier}>
      <div className="karli-t3-row-copy">
        <div className="karli-t3-row-title-with-icon">
          {icon}
          <strong>{title}</strong>
        </div>
        <span>{description}</span>
      </div>

      <div className="karli-t3-model-pickers">
        <Select
          items={driverItems}
          value={slot ? slot.driver : DISABLED_DRIVER_VALUE}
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
            className="karli-t3-select-trigger"
          >
            <SelectValue />
            <DropdownGlassIcon size={12} />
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
              className="karli-t3-select-trigger karli-t3-select-model"
            >
              <SelectValue />
              <DropdownGlassIcon size={12} />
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
          <div className="karli-t3-select-disabled">Disabled</div>
        )}
      </div>
    </div>
  );
}

/**
 * T3-Code-inspired Settings Modal with left sidebar navigation, search,
 * live Appearance theming (Mode, Surface, Selectable Accent Color including Electric Blue),
 * and Default / Secondary / Tertiary AI Model routing.
 */
export function SettingsModal({
  open,
  onOpenChange,
  initialSection = "appearance",
  userName = "Karli User",
  userInitials = "KU",
  appearance,
  onUpdateAppearance,
  onResetAppearance,
  modelSettings,
  detectedAgents,
  hostName,
  activeSandboxTier,
  isConnected,
  schedulesCount,
  pluginsCount,
  computerStatus,
  secrets,
  secretStorageBackend,
  channelStatus,
  onSaveModelSettings,
  onRefreshAgents,
  onSetComputerMode,
  onOpenComputerModal,
  onSaveSecret,
  onRevealSecret,
  onDeleteSecret,
  onOpenPluginsPage,
  onOpenSchedulesPage,
  onOpenChannelsDialog,
  daemonUrl,
  daemonEndpointConfig,
  onSaveDaemonEndpointConfig,
  onTestDaemonEndpoint,
  avatars,
}: SettingsModalProps): React.ReactElement {
  const [section, setSection] = React.useState<SettingsSectionId>(initialSection);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [modelDraft, setModelDraft] = React.useState<ModelRoutingSettings>(modelSettings);
  const [savingModels, setSavingModels] = React.useState(false);
  const [refreshingModels, setRefreshingModels] = React.useState(false);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [newSecretName, setNewSecretName] = React.useState("");
  const [newSecretService, setNewSecretService] = React.useState("");
  const [newSecretUsername, setNewSecretUsername] = React.useState("");
  const [newSecretValue, setNewSecretValue] = React.useState("");
  const [newSecretCategory, setNewSecretCategory] =
    React.useState<SecretCategory>("password");
  const [savingSecret, setSavingSecret] = React.useState(false);
  const [copiedSecretId, setCopiedSecretId] = React.useState<string | null>(null);
  const [bgService, setBgService] = React.useState<{
    launchAgentSupported: boolean;
    launchAgentInstalled: boolean;
    keepRunningInBackground: boolean;
    daemonRunning: boolean;
    daemonPid: number | null;
  } | null>(null);
  const [bgBusy, setBgBusy] = React.useState(false);
  const [endpointMode, setEndpointMode] = React.useState<"local" | "remote">(
    daemonEndpointConfig?.mode ?? "local",
  );
  const [remoteUrlDraft, setRemoteUrlDraft] = React.useState(
    daemonEndpointConfig?.remoteUrl ?? "",
  );
  const [remoteTokenDraft, setRemoteTokenDraft] = React.useState(
    daemonEndpointConfig?.authToken ?? "",
  );
  const [endpointTesting, setEndpointTesting] = React.useState(false);
  const [endpointTestResult, setEndpointTestResult] =
    React.useState<DaemonEndpointTestResult | null>(null);
  const [notifTestSent, setNotifTestSent] = React.useState(false);
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setSection(initialSection);
      setSearchQuery("");
      setSavedNotice(false);
      setEndpointMode(daemonEndpointConfig?.mode ?? "local");
      setRemoteUrlDraft(daemonEndpointConfig?.remoteUrl ?? "");
      setRemoteTokenDraft(daemonEndpointConfig?.authToken ?? "");
      setEndpointTestResult(null);
      setNotifTestSent(false);
      window.karliDesktop
        ?.getBackgroundServiceStatus?.()
        .then((status) => setBgService(status))
        .catch(() => undefined);
    }
  }, [open, initialSection, daemonEndpointConfig]);

  React.useEffect(() => {
    setModelDraft(modelSettings);
  }, [modelSettings]);

  const modelsDirty = React.useMemo(
    () => JSON.stringify(modelDraft) !== JSON.stringify(modelSettings),
    [modelDraft, modelSettings],
  );

  const filteredGroups = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return NAV_GROUPS;
    return NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q),
      ),
    })).filter((g) => g.items.length > 0);
  }, [searchQuery]);

  const handleSaveModels = async () => {
    setSavingModels(true);
    try {
      await onSaveModelSettings(modelDraft);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSavingModels(false);
    }
  };

  const handleRestoreDefaults = () => {
    if (section === "models") {
      setModelDraft(DEFAULT_MODEL_ROUTING_SETTINGS);
      onSaveModelSettings(DEFAULT_MODEL_ROUTING_SETTINGS).catch(() => undefined);
    } else {
      onResetAppearance();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="karli-t3-settings-backdrop" />
      <DialogContent
        className="karli-t3-settings-modal"
        onKeyDown={(e) => {
          if (
            e.key === "/" &&
            document.activeElement?.tagName !== "INPUT" &&
            document.activeElement?.tagName !== "TEXTAREA"
          ) {
            e.preventDefault();
            searchInputRef.current?.focus();
          }
        }}
      >
        <DialogTitle className="karli-sr-only">Karli Settings</DialogTitle>

        {/* Left Sidebar Navigation */}
        <aside className="karli-t3-sidebar">
          <div className="karli-t3-search-box">
            <SearchGlassIcon size={14} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search settings"
              className="karli-t3-search-input"
            />
            <kbd className="karli-palette-kbd">/</kbd>
          </div>

          <nav className="karli-t3-nav" aria-label="Settings sections">
            {filteredGroups.map((group, gIdx) => (
              <div key={group.group ?? gIdx} className="karli-t3-nav-group">
                {group.group ? (
                  <div className="karli-t3-nav-group-label">{group.group}</div>
                ) : null}
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="karli-t3-nav-item"
                    data-active={section === item.id ? "true" : "false"}
                    onClick={() => setSection(item.id)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="karli-t3-sidebar-footer">
            <span className="karli-user-avatar" aria-hidden="true">
              {userInitials}
            </span>
            <span className="karli-t3-footer-name">{userName}</span>
          </div>
        </aside>

        {/* Right Content Pane */}
        <div className="karli-t3-content">
          <header className="karli-t3-header">
            <div className="karli-t3-breadcrumb">
              <span>Settings</span>
              <span className="karli-t3-slash">/</span>
              <strong>{getSectionLabel(section)}</strong>
            </div>

            <div className="karli-t3-header-actions">
              <button
                type="button"
                className="karli-t3-restore-btn"
                onClick={handleRestoreDefaults}
              >
                <ResetGlassIcon size={14} />
                <span>Restore defaults</span>
              </button>
              <DialogClose
                aria-label="Close settings"
                className="karli-glass-icon-btn"
                onClick={() => onOpenChange(false)}
              >
                <CloseGlassIcon size={15} />
              </DialogClose>
            </div>
          </header>

          <div className="karli-t3-body">
            {section === "appearance" ? (
              <>
                <div className="karli-t3-section">
                  <h3 className="karli-t3-section-heading">Theme</h3>
                  <div className="karli-t3-card">
                    <div className="karli-t3-row">
                      <div className="karli-t3-row-copy">
                        <strong>Color mode</strong>
                        <span>Choose Light, Dark, or follow your macOS appearance.</span>
                      </div>
                      <Select
                        items={THEME_MODES}
                        value={appearance.theme}
                        onValueChange={(val) => {
                          if (typeof val === "string") {
                            onUpdateAppearance({ theme: val as ThemeMode });
                          }
                        }}
                      >
                        <SelectTrigger
                          aria-label="Color mode"
                          className="karli-t3-select-trigger"
                        >
                          <SelectValue />
                          <DropdownGlassIcon size={12} />
                        </SelectTrigger>
                        <SelectContent className="karli-select-content">
                          {THEME_MODES.map((m) => (
                            <SelectItem
                              key={m.value}
                              value={m.value}
                              className="karli-select-item"
                            >
                              {m.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="karli-t3-row karli-t3-row-stacked">
                      <div className="karli-t3-row-copy">
                        <strong>Accent color</strong>
                        <span>
                          Applies across message bubbles, primary buttons, active toggles,
                          and live agent status.
                        </span>
                      </div>
                      <div className="karli-accent-grid" role="radiogroup" aria-label="Accent color">
                        {ACCENT_SWATCHES.map((item) => {
                          const selected = appearance.accent === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className="karli-accent-option"
                              data-selected={selected ? "true" : "false"}
                              onClick={() => onUpdateAppearance({ accent: item.id })}
                            >
                              <span
                                className="karli-accent-dot"
                                style={{ background: item.swatch }}
                              />
                              <span className="karli-accent-label">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="karli-t3-row karli-t3-row-stacked">
                      <div className="karli-t3-row-copy">
                        <strong>Surface palette</strong>
                        <span>Adjust the base background &amp; sidebar neutrality.</span>
                      </div>
                      <div className="karli-surface-grid" role="radiogroup" aria-label="Surface palette">
                        {SURFACE_PRESETS.map((preset) => {
                          const selected = appearance.surface === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className="karli-surface-card"
                              data-selected={selected ? "true" : "false"}
                              onClick={() => onUpdateAppearance({ surface: preset.id })}
                            >
                              <div
                                className="karli-surface-preview"
                                style={{ background: preset.previewBg }}
                              >
                                <span
                                  className="karli-surface-preview-bar"
                                  style={{ background: preset.previewCard }}
                                />
                              </div>
                              <strong>{preset.label}</strong>
                              <span>{preset.description}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {section === "character" ? (
              <AvatarStudio
                daemonUrl={daemonUrl}
                avatars={avatars}
                onOpenSecrets={() => setSection("secrets")}
              />
            ) : null}

            {section === "general" ? (
              <>
                {bgService ? (
                  <div className="karli-t3-section">
                    <h3 className="karli-t3-section-heading">Background &amp; Persistence</h3>
                    <div className="karli-t3-card">
                      <div className="karli-t3-row">
                        <div className="karli-t3-row-copy">
                          <strong>Keep running when app quits</strong>
                          <span>
                            Leave Karli&apos;s background daemon active so scheduled routines
                            keep executing even after quitting the window
                            {bgService.daemonRunning && bgService.daemonPid
                              ? ` (running · PID ${bgService.daemonPid})`
                              : ""}
                            .
                          </span>
                        </div>
                        <Switch
                          aria-label="Keep running when app quits"
                          disabled={bgBusy}
                          checked={bgService.keepRunningInBackground}
                          onCheckedChange={(checked) => {
                            setBgBusy(true);
                            window.karliDesktop
                              ?.setKeepRunningInBackground?.(checked)
                              .then((next) => setBgService(next))
                              .finally(() => setBgBusy(false));
                          }}
                          className="karli-switch"
                        >
                          <SwitchThumb className="karli-switch-thumb" />
                        </Switch>
                      </div>

                      {bgService.launchAgentSupported ? (
                        <div className="karli-t3-row">
                          <div className="karli-t3-row-copy">
                            <strong>Start daemon at login (macOS LaunchAgent)</strong>
                            <span>
                              Install <code>com.karli.daemon</code> so Karli starts
                              automatically after reboot and keeps schedules alive continuously.
                            </span>
                          </div>
                          <Switch
                            aria-label="Start daemon at login"
                            disabled={bgBusy}
                            checked={bgService.launchAgentInstalled}
                            onCheckedChange={(checked) => {
                              setBgBusy(true);
                              window.karliDesktop
                                ?.setLaunchAgentEnabled?.(checked)
                                .then((next) => setBgService(next))
                                .finally(() => setBgBusy(false));
                            }}
                            className="karli-switch"
                          >
                            <SwitchThumb className="karli-switch-thumb" />
                          </Switch>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <div className="karli-t3-section">
                  <h3 className="karli-t3-section-heading">
                    24/7 Always-On Server (VPS or Mac mini)
                  </h3>
                  <div className="karli-t3-card">
                    <div className="karli-t3-row karli-t3-row-stacked">
                      <div className="karli-t3-row-copy">
                        <strong>Daemon host mode</strong>
                        <span>
                          Run Karli locally on this Mac, or connect this Desktop app to an
                          always-on 24/7 Karli daemon running on a Linux VPS or Mac mini so
                          routines keep firing even when your MacBook lid is closed.
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                        <Button
                          type="button"
                          className={
                            endpointMode === "local"
                              ? "karli-glass-primary-btn karli-glass-pill"
                              : "karli-glass-btn karli-glass-pill"
                          }
                          onClick={() => {
                            setEndpointMode("local");
                            setEndpointTestResult(null);
                            onSaveDaemonEndpointConfig?.({
                              mode: "local",
                              remoteUrl: remoteUrlDraft,
                              authToken: remoteTokenDraft,
                            });
                          }}
                        >
                          This Mac (Local)
                        </Button>
                        <Button
                          type="button"
                          className={
                            endpointMode === "remote"
                              ? "karli-glass-primary-btn karli-glass-pill"
                              : "karli-glass-btn karli-glass-pill"
                          }
                          onClick={() => setEndpointMode("remote")}
                        >
                          Remote 24/7 Server
                        </Button>
                      </div>
                    </div>

                    {endpointMode === "remote" ? (
                      <div className="karli-t3-row karli-t3-row-stacked">
                        <div className="karli-t3-row-copy">
                          <strong>Remote daemon URL &amp; Bearer token</strong>
                          <p className="karli-t3-row-hint">
                            Deploy with <code>infra/daemon/docker-compose.yml</code> or set{" "}
                            <code>KARLI_HOST=0.0.0.0</code> + <code>KARLI_DAEMON_TOKEN</code>{" "}
                            on your server (guide: <code>docs/self-host-24-7.md</code>).
                          </p>
                        </div>
                        <div style={{ display: "grid", gap: 8, width: "100%", marginTop: 4 }}>
                          <Input
                            className="karli-input"
                            aria-label="Remote daemon URL"
                            placeholder="https://karli.yourdomain.com or http://mac-mini.tailnet:4821"
                            value={remoteUrlDraft}
                            onChange={(e) => setRemoteUrlDraft(e.target.value)}
                          />
                          <Input
                            className="karli-input"
                            aria-label="Remote daemon Bearer token"
                            type="password"
                            placeholder="KARLI_DAEMON_TOKEN (Bearer token)"
                            value={remoteTokenDraft}
                            onChange={(e) => setRemoteTokenDraft(e.target.value)}
                          />
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <Button
                              type="button"
                              disabled={endpointTesting || !remoteUrlDraft.trim()}
                              className="karli-glass-btn karli-glass-pill"
                              onClick={() => {
                                if (!onTestDaemonEndpoint) return;
                                setEndpointTesting(true);
                                setEndpointTestResult(null);
                                onTestDaemonEndpoint(remoteUrlDraft, remoteTokenDraft)
                                  .then((res) => setEndpointTestResult(res))
                                  .finally(() => setEndpointTesting(false));
                              }}
                            >
                              {endpointTesting ? "Testing…" : "Test connection"}
                            </Button>
                            <Button
                              type="button"
                              disabled={!remoteUrlDraft.trim()}
                              className="karli-glass-primary-btn karli-glass-pill"
                              onClick={() => {
                                onSaveDaemonEndpointConfig?.({
                                  mode: "remote",
                                  remoteUrl: remoteUrlDraft,
                                  authToken: remoteTokenDraft,
                                });
                              }}
                            >
                              Save &amp; Connect
                            </Button>
                            {endpointTestResult ? (
                              <span
                                style={{
                                  fontSize: 12,
                                  color: endpointTestResult.ok ? "#4ade80" : "#f87171",
                                }}
                              >
                                {endpointTestResult.ok
                                  ? `Connected to ${endpointTestResult.hostName ?? "remote host"} (${endpointTestResult.os ?? "linux"})`
                                  : endpointTestResult.error}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="karli-t3-section">
                  <h3 className="karli-t3-section-heading">Notifications</h3>
                  <div className="karli-t3-card">
                    <div className="karli-t3-row">
                      <div className="karli-t3-row-copy">
                        <strong>Desktop notifications &amp; Dock badge</strong>
                        <span>
                          Show macOS alerts and badge the Dock when Karli sends a proactive
                          routine update, finishes a long task, or asks you to Take Control to
                          sign in while the window is hidden or unfocused.
                        </span>
                      </div>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                        <Button
                          type="button"
                          className="karli-glass-btn karli-glass-pill"
                          style={{ whiteSpace: "nowrap", flexShrink: 0 }}
                          onClick={() => {
                            window.karliDesktop
                              ?.notify?.({
                                title: "Karli",
                                body: "Desktop notifications are active — you'll be alerted when routines check in.",
                              })
                              .then(() => setNotifTestSent(true))
                              .catch(() => undefined);
                          }}
                        >
                          {notifTestSent ? "Sent" : "Send test"}
                        </Button>
                        <Switch
                          aria-label="Desktop notifications"
                          checked={appearance.notificationsEnabled}
                          onCheckedChange={(checked) =>
                            onUpdateAppearance({ notificationsEnabled: checked })
                          }
                          className="karli-switch"
                        >
                          <SwitchThumb className="karli-switch-thumb" />
                        </Switch>
                      </div>
                    </div>

                    <div className="karli-t3-row">
                      <div className="karli-t3-row-copy">
                        <strong>In-app status updates</strong>
                        <span>
                          Display live step indicators in the centered Karli bubble while
                          working.
                        </span>
                      </div>
                      <Switch
                        aria-label="In-app status updates"
                        checked={appearance.inAppToasts}
                        onCheckedChange={(checked) =>
                          onUpdateAppearance({ inAppToasts: checked })
                        }
                        className="karli-switch"
                      >
                        <SwitchThumb className="karli-switch-thumb" />
                      </Switch>
                    </div>
                  </div>
                </div>

                <div className="karli-t3-section">
                  <h3 className="karli-t3-section-heading">Chat</h3>
                  <div className="karli-t3-card">
                    <div className="karli-t3-row">
                      <div className="karli-t3-row-copy">
                        <strong>Press Enter to send</strong>
                        <span>
                          Send messages with Enter and insert new lines with Shift+Enter.
                        </span>
                      </div>
                      <Switch
                        aria-label="Press Enter to send"
                        checked={appearance.enterToSend}
                        onCheckedChange={(checked) =>
                          onUpdateAppearance({ enterToSend: checked })
                        }
                        className="karli-switch"
                      >
                        <SwitchThumb className="karli-switch-thumb" />
                      </Switch>
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {section === "models" ? (
              <div className="karli-t3-section">
                <div className="karli-t3-section-row">
                  <h3 className="karli-t3-section-heading">AI Model Routing</h3>
                  <div className="karli-t3-model-actions">
                    {savedNotice && !modelsDirty ? (
                      <span className="karli-saved-badge">
                        <CheckGlassIcon size={14} />
                        <span>Saved</span>
                      </span>
                    ) : null}
                    <Button
                      className="karli-glass-btn karli-glass-pill"
                      disabled={refreshingModels}
                      onClick={() => {
                        setRefreshingModels(true);
                        onRefreshAgents()
                          .catch(() => undefined)
                          .finally(() => setRefreshingModels(false));
                      }}
                    >
                      <ResetGlassIcon size={14} />
                      <span>{refreshingModels ? "Refreshing…" : "Refresh"}</span>
                    </Button>
                    <Button
                      className="karli-glass-primary-btn karli-glass-pill"
                      disabled={savingModels || !modelsDirty}
                      onClick={() => handleSaveModels().catch(() => undefined)}
                    >
                      <SaveGlassIcon size={14} />
                      <span>{savingModels ? "Saving…" : "Save"}</span>
                    </Button>
                  </div>
                </div>

                <div className="karli-t3-card">
                  <TierSelectorRow
                    tier="primary"
                    title="Default model"
                    description="Primary model used for Main Chat, new sessions, and scheduled runs."
                    icon={<PrimaryTierGlassIcon size={16} />}
                    slot={modelDraft.primary}
                    detectedAgents={detectedAgents}
                    onChange={(next) => {
                      if (next) setModelDraft((prev) => ({ ...prev, primary: next }));
                    }}
                  />

                  <TierSelectorRow
                    tier="secondary"
                    title="Secondary model"
                    description="Automatic fallback when your primary provider is rate-limited or offline."
                    icon={<SecondaryTierGlassIcon size={16} />}
                    slot={modelDraft.secondary}
                    allowNone
                    detectedAgents={detectedAgents}
                    onChange={(next) =>
                      setModelDraft((prev) => ({ ...prev, secondary: next }))
                    }
                  />

                  <TierSelectorRow
                    tier="tertiary"
                    title="Tertiary model"
                    description="Final safety fallback if both primary and secondary providers fail."
                    icon={<TertiaryTierGlassIcon size={16} />}
                    slot={modelDraft.tertiary}
                    allowNone
                    detectedAgents={detectedAgents}
                    onChange={(next) =>
                      setModelDraft((prev) => ({ ...prev, tertiary: next }))
                    }
                  />

                  <TierSelectorRow
                    tier="secondary"
                    title="Computer-use model"
                    description="Optional dedicated model for operating Karli's Linux screen & desktop apps (defaults to Primary if disabled)."
                    icon={<ConsoleGlassIcon size={16} />}
                    slot={modelDraft.computerUse ?? null}
                    allowNone
                    detectedAgents={detectedAgents}
                    onChange={(next) =>
                      setModelDraft((prev) => ({ ...prev, computerUse: next }))
                    }
                  />

                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Automatic failover</strong>
                      <span>
                        Step down from Default → Secondary → Tertiary automatically on errors.
                      </span>
                    </div>
                    <Switch
                      aria-label="Automatic model failover"
                      checked={modelDraft.autoFallback}
                      onCheckedChange={(checked) =>
                        setModelDraft((prev) => ({ ...prev, autoFallback: checked }))
                      }
                      className="karli-switch"
                    >
                      <SwitchThumb className="karli-switch-thumb" />
                    </Switch>
                  </div>
                </div>
              </div>
            ) : null}

            {section === "computer" ? (
              <div className="karli-t3-section">
                <h3 className="karli-t3-section-heading">Virtual Computer Environment</h3>
                <div className="karli-t3-card">
                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Computer mode</strong>
                      <span>
                        Choose whether Karli runs inside an isolated Ubuntu 24.04 Linux
                        desktop VM, uses Vercel agent-desktop on your Mac, or a scoped folder.
                      </span>
                    </div>
                    <Select
                      items={[
                        { value: "linux-vm", label: "Linux Desktop VM" },
                        { value: "host-desktop", label: "Host Mac (agent-desktop)" },
                        { value: "local-workspace", label: "Local Workspace" },
                      ]}
                      value={computerStatus?.mode ?? "linux-vm"}
                      onValueChange={(val) => {
                        if (typeof val === "string") {
                          onSetComputerMode(val as VirtualComputerMode).catch(() => undefined);
                        }
                      }}
                    >
                      <SelectTrigger
                        aria-label="Computer mode"
                        className="karli-t3-select-trigger"
                      >
                        <SelectValue />
                        <DropdownGlassIcon size={12} />
                      </SelectTrigger>
                      <SelectContent className="karli-select-content">
                        <SelectItem value="linux-vm" className="karli-select-item">
                          Linux Desktop VM
                        </SelectItem>
                        <SelectItem value="host-desktop" className="karli-select-item">
                          Host Mac (agent-desktop)
                        </SelectItem>
                        <SelectItem value="local-workspace" className="karli-select-item">
                          Local Workspace
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Live Linux Desktop &amp; Controls</strong>
                      <span>
                        Status:{" "}
                        {computerStatus?.state === "running"
                          ? "Awake & ready"
                          : computerStatus?.state ?? "Stopped"}{" "}
                        · Image: {computerStatus?.image ?? "karli-linux-desktop:shared-v1"}
                      </span>
                    </div>
                    <Button
                      className="karli-glass-primary-btn karli-glass-pill"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenComputerModal();
                      }}
                    >
                      <ConsoleGlassIcon size={14} />
                      <span>Open Computer</span>
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            {section === "plugins" ? (
              <div className="karli-t3-section">
                <h3 className="karli-t3-section-heading">Plugins &amp; MCP Connectors</h3>
                <div className="karli-t3-card">
                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Connected MCP servers</strong>
                      <span>
                        {pluginsCount} connector{pluginsCount === 1 ? "" : "s"} active
                        (Notion, Linear, GitHub, Slack, Google Workspace &amp; custom MCPs).
                      </span>
                    </div>
                    <Button
                      className="karli-glass-primary-btn karli-glass-pill"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenPluginsPage();
                      }}
                    >
                      Open Plugins Hub
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            {section === "secrets" ? (
              <div className="karli-t3-section">
                <div className="karli-t3-section-row">
                  <h3 className="karli-t3-section-heading">Passwords &amp; Secrets Vault</h3>
                  <span className="karli-provider-status-pill" data-ready="true">
                    <ShieldCheckGlassIcon size={13} />
                    <span>
                      {secretStorageBackend === "macos-keychain"
                        ? "macOS Keychain (AES-256-GCM)"
                        : "Encrypted Local Vault"}
                    </span>
                  </span>
                </div>

                <div className="karli-t3-card">
                  <form
                    className="karli-t3-row karli-t3-row-stacked"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newSecretName.trim() || !newSecretValue) return;
                      setSavingSecret(true);
                      try {
                        await onSaveSecret({
                          name: newSecretName.trim(),
                          value: newSecretValue,
                          category: newSecretCategory,
                          service: newSecretService.trim(),
                          username: newSecretUsername.trim() || undefined,
                        });
                        setNewSecretName("");
                        setNewSecretService("");
                        setNewSecretUsername("");
                        setNewSecretValue("");
                      } finally {
                        setSavingSecret(false);
                      }
                    }}
                  >
                    <div className="karli-t3-row-copy">
                      <strong>Store new password or API key</strong>
                      <span>
                        Reference secrets inside MCP plugins as{" "}
                        <code>{"{{SECRET:NAME}}"}</code> — values never leave the encrypted
                        vault into chat logs.
                      </span>
                    </div>

                    <div className="karli-schedule-form-row">
                      <Input
                        aria-label="Secret name"
                        placeholder="Name (e.g. COMPOSIO_API_KEY)"
                        value={newSecretName}
                        onChange={(e) => setNewSecretName(e.target.value)}
                        className="karli-input"
                        required
                      />
                      <Select
                        items={[
                          { value: "password", label: "Password" },
                          { value: "api-key", label: "API Key" },
                          { value: "mcp-token", label: "MCP Token" },
                          { value: "oauth", label: "OAuth Token" },
                        ]}
                        value={newSecretCategory}
                        onValueChange={(val) => {
                          if (typeof val === "string") {
                            setNewSecretCategory(val as SecretCategory);
                          }
                        }}
                      >
                        <SelectTrigger
                          aria-label="Secret category"
                          className="karli-t3-select-trigger"
                        >
                          <SelectValue />
                          <DropdownGlassIcon size={12} />
                        </SelectTrigger>
                        <SelectContent className="karli-select-content">
                          <SelectItem value="password" className="karli-select-item">
                            Password
                          </SelectItem>
                          <SelectItem value="api-key" className="karli-select-item">
                            API Key
                          </SelectItem>
                          <SelectItem value="mcp-token" className="karli-select-item">
                            MCP Token
                          </SelectItem>
                          <SelectItem value="oauth" className="karli-select-item">
                            OAuth Token
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="karli-schedule-form-row">
                      <Input
                        aria-label="Service or website"
                        placeholder="Service (e.g. Composio, GitHub)"
                        value={newSecretService}
                        onChange={(e) => setNewSecretService(e.target.value)}
                        className="karli-input"
                      />
                      <Input
                        aria-label="Username"
                        placeholder="Username / email (optional)"
                        value={newSecretUsername}
                        onChange={(e) => setNewSecretUsername(e.target.value)}
                        className="karli-input"
                      />
                    </div>

                    <div className="karli-schedule-form-row">
                      <Input
                        aria-label="Secret value"
                        type="password"
                        placeholder="Password or secret key…"
                        value={newSecretValue}
                        onChange={(e) => setNewSecretValue(e.target.value)}
                        className="karli-input"
                        required
                      />
                      <Button
                        type="submit"
                        disabled={savingSecret || !newSecretName.trim() || !newSecretValue}
                        className="karli-glass-primary-btn karli-glass-pill"
                      >
                        <PlusGlassIcon size={14} />
                        <span>{savingSecret ? "Encrypting…" : "Save"}</span>
                      </Button>
                    </div>
                  </form>

                  {secrets.length === 0 ? (
                    <div className="karli-t3-row">
                      <div className="karli-t3-row-copy">
                        <span>No saved passwords or API keys yet.</span>
                      </div>
                    </div>
                  ) : (
                    secrets.map((sec) => (
                      <div key={sec.id} className="karli-t3-row">
                        <div className="karli-t3-row-copy">
                          <strong>{sec.name}</strong>
                          <span>
                            {sec.category}
                            {sec.service ? ` · ${sec.service}` : ""}
                            {sec.username ? ` · ${sec.username}` : ""} · {sec.lastFour}
                          </span>
                        </div>
                        <div className="karli-schedule-grid-actions">
                          <Button
                            aria-label={`Copy ${sec.name}`}
                            className="karli-glass-btn karli-glass-pill"
                            onClick={async () => {
                              const val = await onRevealSecret(sec.id);
                              if (val) {
                                await navigator.clipboard.writeText(val);
                                setCopiedSecretId(sec.id);
                                setTimeout(() => setCopiedSecretId(null), 1600);
                              }
                            }}
                          >
                            {copiedSecretId === sec.id ? (
                              <>
                                <CheckGlassIcon size={13} />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <CopyGlassIcon size={13} />
                                <span>Copy</span>
                              </>
                            )}
                          </Button>
                          <Button
                            aria-label={`Delete ${sec.name}`}
                            className="karli-glass-icon-btn"
                            onClick={() => onDeleteSecret(sec.id).catch(() => undefined)}
                          >
                            <TrashGlassIcon size={14} />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}

            {section === "providers" ? (
              <div className="karli-t3-section">
                <h3 className="karli-t3-section-heading">BYO Subscriptions &amp; Host</h3>
                <div className="karli-t3-card">
                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>{hostName}</strong>
                      <span>
                        <ConsoleGlassIcon size={13} /> Sandbox tier: {activeSandboxTier}
                      </span>
                    </div>
                    <span
                      className="karli-provider-status-pill"
                      data-ready={isConnected ? "true" : "false"}
                    >
                      <span
                        className="karli-dot"
                        data-online={isConnected ? "true" : "false"}
                      />
                      <span>{isConnected ? "Connected" : "Reconnecting"}</span>
                    </span>
                  </div>

                  {detectedAgents.map((agent) => (
                    <div key={agent.driver} className="karli-t3-row">
                      <div className="karli-t3-row-copy">
                        <strong>{agent.label}</strong>
                        <span>
                          {agent.authenticated
                            ? `${agent.models.length} models entitled${agent.version ? ` · ${agent.version}` : ""}`
                            : "CLI not detected or not signed in on this Mac"}
                        </span>
                      </div>
                      <span
                        className="karli-dot"
                        data-online={agent.authenticated ? "true" : "false"}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {section === "schedules" ? (
              <div className="karli-t3-section">
                <h3 className="karli-t3-section-heading">Scheduled tasks</h3>
                <div className="karli-t3-card">
                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Active routines</strong>
                      <span>
                        {schedulesCount} scheduled task{schedulesCount === 1 ? "" : "s"}{" "}
                        configured on this host.
                      </span>
                    </div>
                    <Button
                      className="karli-glass-btn karli-glass-pill"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenSchedulesPage();
                      }}
                    >
                      Open Scheduled Tasks
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            {section === "mobile" ? (
              <div className="karli-t3-section">
                <h3 className="karli-t3-section-heading">Mobile &amp; Encrypted Sync</h3>
                <div className="karli-t3-card">
                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Karli Mobile Channel</strong>
                      <span>
                        {channelStatus?.connected
                          ? `Live on ${channelStatus.hostName} (${channelStatus.connectedClients} E2EE clients)`
                          : "Connect Supabase to reach your Mac's subscriptions from Karli iOS."}
                      </span>
                    </div>
                    <Button
                      className="karli-glass-btn karli-glass-pill"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenChannelsDialog();
                      }}
                    >
                      {channelStatus?.connected ? "Manage Channel" : "Connect iOS"}
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            {section === "about" ? (
              <div className="karli-t3-section">
                <h3 className="karli-t3-section-heading">About Karli</h3>
                <div className="karli-t3-card">
                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Karli Desktop</strong>
                      <span>Version 0.4.0 · Local BYO-subscription workspace</span>
                    </div>
                  </div>
                  <div className="karli-t3-row">
                    <div className="karli-t3-row-copy">
                      <strong>Keyboard shortcuts</strong>
                      <span>⌘K Search palette · ⌘L Quote selected text into chat</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

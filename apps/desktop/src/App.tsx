import * as React from "react";
import {
  ARTIFACT_TEMPLATE_CATALOG,
  getArtifactTemplateDefinition,
  inferArtifactCategory,
} from "@karli/artifacts";
import {
  deriveAvatarState,
  getActiveAvatar,
  type ThreadActivityStatus,
} from "@karli/client-runtime";
import type {
  Artifact,
  ArtifactCategory,
  AttachmentRef,
  KarliEvent,
  Thread,
} from "@karli/protocol";
import { KarliMessageStream } from "@karli/ui-desktop";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import { AccountModal } from "./components/AccountModal.js";
import { ArtifactFullPageView } from "./components/ArtifactFullPageView.js";
import { ArtifactsPage, renderCategoryIcon } from "./components/ArtifactsPage.js";
import {
  AuthLoadingScreen,
  AuthScreen,
  CloudProvisioningScreen,
} from "./components/AuthScreen.js";
import { ChannelsDialog } from "./components/ChannelsDialog.js";
import { ChatDropOverlay } from "./components/ChatDropOverlay.js";
import { ComposerActionButton } from "./components/ComposerActionButton.js";
import { ComputerModal } from "./components/ComputerModal.js";
import { BUILT_IN_PLUGIN_SLUGS, ConnectAppsModal } from "./components/ConnectAppsModal.js";
import { InlineApprovalCard } from "./components/InlineApprovalCard.js";
import { InlineMediaAttachments } from "./components/InlineMediaAttachments.js";
import { InlineSignInCard } from "./components/InlineSignInCard.js";
import {
  ArchiveGlassIcon,
  BrandGlassIcon,
  CloseGlassIcon,
  DataGlassIcon,
  DesignGlassIcon,
  DesktopGlassIcon,
  DropdownGlassIcon,
  FileAttachGlassIcon,
  ImageGlassIcon,
  IosAppGlassIcon,
  LibraryGridGlassIcon,
  MoreDotsGlassIcon,
  PinGlassIcon,
  PluginsGlassIcon,
  PlusGlassIcon,
  PlusSquareGlassIcon,
  QuoteBubbleGlassIcon,
  RenameGlassIcon,
  SearchGlassIcon,
  SidebarToggleGlassIcon,
  SwatchesGlassIcon,
  TasksCheckGlassIcon,
  ThreadGlassIcon,
  TrashGlassIcon,
  UploadGlassIcon,
  VideoGlassIcon,
} from "./components/GlassIcons.js";
import { KeyboardShortcutsModal } from "./components/KeyboardShortcutsModal.js";
import {
  InlineQuoteInput,
  type ComposerQuoteRef,
  type InlineQuoteInputHandle,
} from "./components/InlineQuoteInput.js";
import { KarliInspectorPanel } from "./components/KarliInspectorPanel.js";
import { KarliAvatar } from "./components/KarliAvatar.js";
import { DEFAULT_KARLI_AVATAR } from "./components/defaultAvatar.js";
import { KarliStatusBubble } from "./components/KarliStatusBubble.js";
import { MarkdownMessage } from "./components/MarkdownMessage.js";
import { ArtifactChatCard } from "./components/ArtifactChatCard.js";
import {
  MessageHoverActions,
  MessageReactionsBar,
} from "./components/MessageActions.js";
import { SchedulesPage } from "./components/SchedulesPage.js";
import { SearchPaletteModal } from "./components/SearchPaletteModal.js";
import { SecretRequestModal } from "./components/SecretRequestModal.js";
import {
  SettingsModal,
  type SettingsSectionId,
} from "./components/SettingsModal.js";
import { ShareFlowDialog } from "./components/ShareFlowDialog.js";
import {
  VoiceDictationButton,
  VoiceInterimPill,
} from "./components/VoiceDictationButton.js";
import {
  useAppearanceSettings,
  type AppearanceSettings,
} from "./hooks/useAppearanceSettings.js";
import { useChatFileDrop } from "./hooks/useChatFileDrop.js";
import { useCloudInstance } from "./hooks/useCloudInstance.js";
import {
  saveDaemonEndpointConfig,
  useDaemonConnection,
} from "./hooks/useDaemonConnection.js";
import { useDesktopNotifications } from "./hooks/useDesktopNotifications.js";
import { useVoiceDictation } from "./hooks/useVoiceDictation.js";
import {
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  useSidebarLayout,
} from "./hooks/useSidebarLayout.js";
import {
  useSupabaseAuth,
  type SupabaseAuthState,
} from "./hooks/useSupabaseAuth.js";

type ActivePage = "chat" | "library" | "schedules" | "apps";

type ActiveModal = "none" | "settings";

function formatChatTimeDivider(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  const timeStr = date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (diffDays <= 0) return timeStr;
  if (diffDays === 1) return `Yesterday, ${timeStr}`;
  const dateStr = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return `${dateStr}, ${timeStr}`;
}

function shouldShowTimestampDivider(prevIso: string | null, currIso: string): boolean {
  const curr = new Date(currIso).getTime();
  if (Number.isNaN(curr)) return false;
  if (!prevIso) return true;
  const prev = new Date(prevIso).getTime();
  if (Number.isNaN(prev)) return true;
  // Show a divider if > 25 minutes elapsed or the calendar day changed
  const prevDate = new Date(prev);
  const currDate = new Date(curr);
  if (
    prevDate.getFullYear() !== currDate.getFullYear() ||
    prevDate.getMonth() !== currDate.getMonth() ||
    prevDate.getDate() !== currDate.getDate()
  ) {
    return true;
  }
  return curr - prev >= 25 * 60 * 1000;
}

const REACTIONS_STORAGE_KEY = "karli_message_reactions_v1";

function loadSavedReactions(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(REACTIONS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, string[]>;
  } catch {
    return {};
  }
}

function parseUserMessageQuotes(text: string): {
  quotes: string[];
  body: string;
} {
  const lines = text.split("\n");
  const quotes: string[] = [];
  let idx = 0;
  while (idx < lines.length) {
    const match = lines[idx]!.match(/^>\s*"(.+)"\s*$/);
    if (!match) break;
    quotes.push(match[1]!);
    idx += 1;
  }
  while (idx < lines.length && lines[idx]!.trim() === "") {
    idx += 1;
  }
  if (quotes.length === 0) return { quotes: [], body: text };
  return { quotes, body: lines.slice(idx).join("\n") };
}

const IDLE_ACTIVITY: ThreadActivityStatus = {
  label: "Ready",
  state: "idle",
};

const AVATAR_TINTS = [
  "rgba(45, 200, 175, 0.22)",
  "rgba(255, 130, 67, 0.22)",
  "rgba(168, 120, 255, 0.22)",
  "rgba(244, 96, 165, 0.22)",
  "rgba(64, 156, 255, 0.22)",
  "rgba(72, 199, 116, 0.22)",
];

function getThreadTint(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return AVATAR_TINTS[Math.abs(hash) % AVATAR_TINTS.length]!;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes < 1024) return `${bytes ?? 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isVisibleChatEvent(ev: KarliEvent): boolean {
  if (ev.kind === "user_message" || ev.kind === "karli_message") return true;
  if (ev.kind === "artifact_updated") return true;
  if (ev.kind === "system_notice" && ev.payload.level === "error") return true;
  return false;
}

function getEventSender(ev: KarliEvent): "user" | "karli" | "other" {
  if (ev.kind === "user_message") return "user";
  if (ev.kind === "karli_message" || ev.kind === "artifact_updated") return "karli";
  return "other";
}

const WORKSPACE_BYPASS_MODE_KEY = "karli_workspace_bypass_mode_v1";

type WorkspaceBypassMode = "local" | "self-hosted" | null;

function loadWorkspaceBypassMode(): WorkspaceBypassMode {
  try {
    const raw = localStorage.getItem(WORKSPACE_BYPASS_MODE_KEY);
    return raw === "local" || raw === "self-hosted" ? raw : null;
  } catch {
    return null;
  }
}

function saveWorkspaceBypassMode(mode: WorkspaceBypassMode): void {
  try {
    if (mode) {
      localStorage.setItem(WORKSPACE_BYPASS_MODE_KEY, mode);
    } else {
      localStorage.removeItem(WORKSPACE_BYPASS_MODE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function App(): React.ReactElement {
  const { appearance, updateAppearance, resetAppearance } = useAppearanceSettings();
  const auth = useSupabaseAuth();
  const [bypassMode, setBypassMode] = React.useState<WorkspaceBypassMode>(() =>
    loadWorkspaceBypassMode(),
  );

  const handleContinueLocal = React.useCallback(() => {
    saveDaemonEndpointConfig({ mode: "local", remoteUrl: "", authToken: "" });
    saveWorkspaceBypassMode("local");
    setBypassMode("local");
  }, []);

  const handleConnectSelfHosted = React.useCallback(
    (input: { url: string; authToken: string }) => {
      saveDaemonEndpointConfig({
        mode: "remote",
        remoteUrl: input.url,
        authToken: input.authToken,
      });
      saveWorkspaceBypassMode("self-hosted");
      setBypassMode("self-hosted");
    },
    [],
  );

  const handleExitBypassMode = React.useCallback(() => {
    saveWorkspaceBypassMode(null);
    setBypassMode(null);
  }, []);

  if (auth.loading && !bypassMode) {
    return <AuthLoadingScreen />;
  }

  if (!auth.session && !bypassMode) {
    return (
      <AuthScreen
        auth={auth}
        onContinueLocal={handleContinueLocal}
        onConnectSelfHosted={handleConnectSelfHosted}
      />
    );
  }

  return (
    <KarliWorkspace
      auth={auth}
      bypassMode={bypassMode}
      onExitBypassMode={handleExitBypassMode}
      appearance={appearance}
      updateAppearance={updateAppearance}
      resetAppearance={resetAppearance}
    />
  );
}

interface KarliWorkspaceProps {
  auth: SupabaseAuthState;
  bypassMode: WorkspaceBypassMode;
  onExitBypassMode: () => void;
  appearance: AppearanceSettings;
  updateAppearance: (patch: Partial<AppearanceSettings>) => void;
  resetAppearance: () => void;
}

function KarliWorkspace({
  auth,
  bypassMode,
  onExitBypassMode,
  appearance,
  updateAppearance,
  resetAppearance,
}: KarliWorkspaceProps): React.ReactElement {
  const [skipCloudForSession, setSkipCloudForSession] = React.useState(false);
  const [activePage, setActivePage] = React.useState<ActivePage>("chat");
  const [activeModal, setActiveModal] = React.useState<ActiveModal>("none");
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [sidebarSearch, setSidebarSearch] = React.useState("");
  const [channelsSectionOpen, setChannelsSectionOpen] = React.useState(true);
  const [sideChatsOpen, setSideChatsOpen] = React.useState(true);
  const [sideChatOptionsOpen, setSideChatOptionsOpen] = React.useState(false);
  const [libraryCategory, setLibraryCategory] = React.useState<ArtifactCategory | "all">("all");
  const [libraryTab, setLibraryTab] = React.useState<"all" | "yours" | "shared">("all");
  const [librarySearch, setLibrarySearch] = React.useState("");
  const [libraryOpenCreator, setLibraryOpenCreator] = React.useState(false);
  const [schedulesFilter, setSchedulesFilter] = React.useState<
    "all" | "active" | "paused" | "templates"
  >("all");
  const [appsCategory, setAppsCategory] = React.useState<string>("all");
  const [appsOnlyConnected, setAppsOnlyConnected] = React.useState(false);
  const [settingsSection, setSettingsSection] =
    React.useState<SettingsSectionId>("appearance");
  const [computerModalOpen, setComputerModalOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [channelsOpen, setChannelsOpen] = React.useState(false);
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [openArtifactIds, setOpenArtifactIds] = React.useState<string[]>([]);
  const [openArtifactId, setOpenArtifactId] = React.useState<string | null>(null);
  const [artifactLayout, setArtifactLayout] = React.useState<"split" | "full">("split");
  const [splitPercent, setSplitPercent] = React.useState<number>(38);
  const [isSplitResizing, setIsSplitResizing] = React.useState(false);
  const [desktopParticipantId] = React.useState(() => `desktop-${crypto.randomUUID().slice(0, 8)}`);
  const currentUserName = auth.displayName;
  const lastTunnelTokenRef = React.useRef<string | null>(null);
  const {
    collapsed: sidebarCollapsed,
    effectiveWidth: sidebarWidth,
    isResizing: isSidebarResizing,
    toggleCollapsed: toggleSidebarCollapsed,
    resetWidth: resetSidebarWidth,
    handleResizePointerDown: handleSidebarResizePointerDown,
  } = useSidebarLayout(76);

  const openSettingsModal = React.useCallback((section: SettingsSectionId = "appearance") => {
    setSettingsSection(section);
    setActiveModal("settings");
  }, []);
  const [pendingAttachments, setPendingAttachments] = React.useState<AttachmentRef[]>([]);
  const [uploadingFiles, setUploadingFiles] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [chatReferences, setChatReferences] = React.useState<ComposerQuoteRef[]>([]);
  const [reactionsByMsgId, setReactionsByMsgId] = React.useState<Record<string, string[]>>(
    () => loadSavedReactions(),
  );
  const [selectionPopup, setSelectionPopup] = React.useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);
  const [chatContextMenu, setChatContextMenu] = React.useState<{
    threadId: string;
    x: number;
    y: number;
  } | null>(null);
  const [renamingThreadId, setRenamingThreadId] = React.useState<string | null>(null);
  const [renameDraft, setRenameDraft] = React.useState("");
  const [renameModalThread, setRenameModalThread] = React.useState<Thread | null>(null);
  const [archivedExpanded, setArchivedExpanded] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const dataImportInputRef = React.useRef<HTMLInputElement>(null);
  const renameInputRef = React.useRef<HTMLInputElement>(null);
  const [designSystemMenuOpen, setDesignSystemMenuOpen] = React.useState(false);
  const composerInputRef = React.useRef<InlineQuoteInputHandle>(null);
  const chatStageRef = React.useRef<HTMLDivElement>(null);
  const messageListRef = React.useRef<HTMLDivElement>(null);
  const splitContainerRef = React.useRef<HTMLDivElement>(null);
  const seenArtifactIdsRef = React.useRef<Set<string> | null>(null);

  const {
    snapshot,
    daemonUrl,
    daemonEndpointConfig,
    updateDaemonEndpointConfig,
    testDaemonEndpoint,
    testMacConnector,
    hostName,
    activeSandboxTier,
    detectedAgents,
    schedules,
    skills,
    memoryFiles,
    channelStatus,
    modelSettings,
    computerStatus,
    plugins,
    pluginCatalog,
    composioReady,
    composioManagedByEnv,
    secrets,
    secretStorageBackend,
    pendingSecretRequest,
    pendingSignInRequest,
    approvals,
    resolveApproval,
    activeThreadId,
    setActiveThreadId,
    createThread,
    updateThread,
    deleteThread,
    sendPrompt,
    uploadAttachment,
    saveModelSettings,
    refreshAgents,
    setComputerMode,
    setComputerHumanControl,
    completeComputerSignIn,
    cancelComputerSignIn,
    startComputer,
    stopComputer,
    restartComputer,
    savePlugin,
    connectViaComposio,
    togglePlugin,
    deletePlugin,
    saveSecret,
    revealSecret,
    deleteSecret,
    cancelSecretRequest,
    updateArtifactState,
    createArtifact,
    updateArtifactMeta,
    updateArtifactSource,
    deleteArtifact,
    duplicateArtifact,
    restoreArtifactVersion,
    fetchArtifactVersions,
    fetchArtifactComments,
    addArtifactComment,
    updateArtifactComment,
    toggleResolveArtifactComment,
    deleteArtifactComment,
    createTeam,
    joinTeam,
    addTeamMember,
    removeTeamMember,
    deleteTeam,
    joinArtifactRoom,
    leaveArtifactRoom,
    sendArtifactPresence,
    createSchedule,
    toggleSchedule,
    runScheduleNow,
    deleteSchedule,
    refreshMemory,
    saveMemoryFile,
    refreshSkills,
    saveSkill,
    deleteSkill,
    compactThread,
    connectChannel,
    disconnectChannel,
    cancelRun,
  } = useDaemonConnection({
    onNavigatePage: (page) => {
      if (page === "settings") {
        openSettingsModal("models");
        return;
      }
      if (page === "spaces" || page === "artifacts") {
        setActiveModal("none");
        setOpenArtifactId(null);
        setActivePage("library");
        return;
      }
      if (page === "plugins") {
        setActiveModal("none");
        setOpenArtifactId(null);
        setActivePage("apps");
        return;
      }
      if (page === "schedules") {
        setActiveModal("none");
        setOpenArtifactId(null);
        setActivePage("schedules");
        return;
      }
      setActiveModal("none");
      setActivePage("chat");
      setOpenArtifactId(null);
    },
    onOpenArtifact: (artifactId) => {
      if (artifactId) {
        setOpenArtifactIds((prev) =>
          prev.includes(artifactId) ? prev : [...prev, artifactId],
        );
        setOpenArtifactId(artifactId);
        setActivePage("chat");
        setActiveModal("none");
      } else {
        setOpenArtifactId(null);
      }
    },
  });

  const cloud = useCloudInstance({
    enabled: Boolean(auth.session?.access_token) && !bypassMode && !skipCloudForSession,
    accessToken: auth.session?.access_token ?? null,
    onInstanceReady: (inst) => {
      if (
        daemonEndpointConfig.mode !== "remote" ||
        daemonEndpointConfig.remoteUrl !== inst.daemonUrl ||
        daemonEndpointConfig.authToken !== inst.daemonToken
      ) {
        updateDaemonEndpointConfig({
          mode: "remote",
          remoteUrl: inst.daemonUrl,
          authToken: inst.daemonToken,
        });
      }
    },
  });

  useDesktopNotifications({
    enabled: appearance.notificationsEnabled,
    threads: snapshot.threads,
    eventsByThread: snapshot.eventsByThread,
    pendingSignInRequest,
    onFocusThread: (threadId) => {
      setActiveThreadId(threadId);
      setActivePage("chat");
      setActiveModal("none");
    },
  });

  // Automatically connect the host daemon's encrypted Supabase Realtime channel
  // as soon as both the daemon and Supabase Auth session are ready.
  React.useEffect(() => {
    const isDaemonReady = snapshot.connectionState === "connected";
    if (
      !isDaemonReady ||
      !auth.session ||
      !auth.user ||
      !auth.supabaseUrl ||
      !auth.supabaseAnonKey
    ) {
      return;
    }
    const token = auth.session.access_token;
    if (lastTunnelTokenRef.current === token && channelStatus?.connected) {
      return;
    }
    lastTunnelTokenRef.current = token;
    connectChannel({
      supabaseUrl: auth.supabaseUrl,
      supabaseAnonKey: auth.supabaseAnonKey,
      accessToken: token,
      refreshToken: auth.session.refresh_token,
      userId: auth.user.id,
    }).catch(() => {
      // Allow retry on next reconnect or manual trigger from ChannelsDialog
      lastTunnelTokenRef.current = null;
    });
  }, [
    snapshot.connectionState,
    auth.session,
    auth.user,
    auth.supabaseUrl,
    auth.supabaseAnonKey,
    channelStatus?.connected,
    connectChannel,
  ]);

  const handleToggleReaction = React.useCallback((messageId: string, emoji: string) => {
    setReactionsByMsgId((prev) => {
      const current = prev[messageId] ?? [];
      const exists = current.includes(emoji);
      const nextList = exists
        ? current.filter((e) => e !== emoji)
        : [...current, emoji];
      const next = { ...prev };
      if (nextList.length === 0) {
        delete next[messageId];
      } else {
        next[messageId] = nextList;
      }
      try {
        localStorage.setItem(REACTIONS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  const handleAddChatReference = React.useCallback(
    (text: string, kind: "reply" | "selection") => {
      const cleaned = text.replace(/\s+/g, " ").trim();
      if (!cleaned) return;
      setChatReferences((prev) => [
        ...prev,
        { id: crypto.randomUUID(), text: cleaned, kind },
      ]);
      setSelectionPopup(null);
      window.getSelection()?.removeAllRanges();
      setTimeout(() => composerInputRef.current?.focus(), 10);
    },
    [],
  );

  const handleRemoveChatReference = React.useCallback((id: string) => {
    setChatReferences((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleSyncChatReferences = React.useCallback((survivingIds: string[]) => {
    setChatReferences((prev) => {
      const byId = new Map(prev.map((item) => [item.id, item]));
      const next: ComposerQuoteRef[] = [];
      for (const id of survivingIds) {
        const ref = byId.get(id);
        if (ref) next.push(ref);
      }
      return next;
    });
  }, []);

  // Global ⌘K (Search), ⌘B (Toggle sidebar), ⌘, (Settings), ⌘/ (Shortcuts), ⌘N (New side chat), ⌘L (Quote)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebarCollapsed();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        openSettingsModal("general");
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "/") {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n" && !e.shiftKey) {
        e.preventDefault();
        setActiveModal("none");
        setActivePage("chat");
        setOpenArtifactId(null);
        createThread(modelSettings.primary.driver);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "l") {
        const sel = window.getSelection();
        const isInMessages = Boolean(
          sel &&
            sel.anchorNode &&
            messageListRef.current?.contains(sel.anchorNode),
        );
        const selected =
          (isInMessages ? sel?.toString().trim() : "") ||
          selectionPopup?.text ||
          "";
        if (selected && activeModal === "none" && activePage === "chat" && !openArtifactId) {
          e.preventDefault();
          handleAddChatReference(selected, "selection");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectionPopup,
    activeModal,
    activePage,
    openArtifactId,
    handleAddChatReference,
    toggleSidebarCollapsed,
    openSettingsModal,
    createThread,
    modelSettings.primary.driver,
  ]);

  // Dismiss floating selection bubble when selection is cleared
  React.useEffect(() => {
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionPopup(null);
      }
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, []);

  // Track highlighted text inside chat bubbles to display floating "Add to chat ⌘L" bubble
  const handleChatStreamMouseUp = React.useCallback(() => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? "";
    if (!text || !sel || sel.rangeCount === 0 || !chatStageRef.current) {
      setSelectionPopup(null);
      return;
    }

    const range = sel.getRangeAt(0);
    if (
      messageListRef.current &&
      !messageListRef.current.contains(range.commonAncestorContainer)
    ) {
      setSelectionPopup(null);
      return;
    }

    const stageRect = chatStageRef.current.getBoundingClientRect();
    const rangeRect = range.getBoundingClientRect();

    if (rangeRect.width === 0 && rangeRect.height === 0) {
      setSelectionPopup(null);
      return;
    }

    const top = Math.max(66, rangeRect.top - stageRect.top - 46);
    const left = Math.min(
      Math.max(120, rangeRect.left - stageRect.left + rangeRect.width / 2),
      stageRect.width - 120,
    );
    setSelectionPopup({ text: text.slice(0, 800), top, left });
  }, []);

  // Designate persistent Main Chat ("Karli") + active (pinned first) + archived chat sessions
  const { mainThread, pinnedThreads, unpinnedThreads, sessionThreads, archivedThreads } =
    React.useMemo(() => {
      const all = Object.values(snapshot.threads);
      if (all.length === 0) {
        return {
          mainThread: undefined,
          pinnedThreads: [],
          unpinnedThreads: [],
          sessionThreads: [],
          archivedThreads: [],
        };
      }
      const sortedOldest = [...all].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );
      const primary =
        all.find((t) => t.title === "Main Chat" || t.title === "Welcome to Karli") ??
        sortedOldest[0]!;
      const others = all.filter((t) => t.id !== primary.id);
      const sessions = others
        .filter((t) => !t.archived)
        .sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) {
            return a.pinned ? -1 : 1;
          }
          return b.updatedAt.localeCompare(a.updatedAt);
        });
      const pinned = sessions.filter((t) => Boolean(t.pinned));
      const unpinned = sessions.filter((t) => !t.pinned);
      const archived = others
        .filter((t) => Boolean(t.archived))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        mainThread: primary,
        pinnedThreads: pinned,
        unpinnedThreads: unpinned,
        sessionThreads: sessions,
        archivedThreads: archived,
      };
    }, [snapshot.threads]);

  // Close side-chat options popover on outside click or Escape
  React.useEffect(() => {
    if (!sideChatOptionsOpen) return;
    const close = () => setSideChatOptionsOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [sideChatOptionsOpen]);

  // Close chat right-click context menu on outside click, Escape, scroll, or blur
  React.useEffect(() => {
    if (!chatContextMenu) return;
    const close = () => setChatContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [chatContextMenu]);

  React.useEffect(() => {
    if (renamingThreadId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingThreadId]);

  const handleOpenChatContextMenu = React.useCallback(
    (e: React.MouseEvent, thread: Thread) => {
      e.preventDefault();
      e.stopPropagation();
      const menuW = 196;
      const menuH = 186;
      const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
      const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
      setChatContextMenu({
        threadId: thread.id,
        x: Math.max(10, x),
        y: Math.max(10, y),
      });
    },
    [],
  );

  const handleStartRename = React.useCallback(
    (thread: Thread) => {
      setChatContextMenu(null);
      setRenameDraft(thread.title);
      if (sidebarCollapsed) {
        setRenameModalThread(thread);
      } else {
        setRenamingThreadId(thread.id);
      }
    },
    [sidebarCollapsed],
  );

  const handleCommitRename = React.useCallback(
    async (threadId: string, rawTitle: string) => {
      const trimmed = rawTitle.trim();
      setRenamingThreadId(null);
      setRenameModalThread(null);
      if (!trimmed) return;
      const existing = snapshot.threads[threadId];
      if (existing && existing.title === trimmed) return;
      await updateThread(threadId, { title: trimmed });
    },
    [snapshot.threads, updateThread],
  );

  const handleTogglePinChat = React.useCallback(
    async (thread: Thread) => {
      setChatContextMenu(null);
      await updateThread(thread.id, {
        pinned: !thread.pinned,
        archived: thread.archived && !thread.pinned ? false : thread.archived,
      });
    },
    [updateThread],
  );

  const handleToggleArchiveChat = React.useCallback(
    async (thread: Thread) => {
      setChatContextMenu(null);
      const nextArchived = !thread.archived;
      await updateThread(thread.id, {
        archived: nextArchived,
        pinned: nextArchived ? false : thread.pinned,
      });
      if (nextArchived && activeThreadId === thread.id && mainThread) {
        setActiveThreadId(mainThread.id);
      }
    },
    [updateThread, activeThreadId, mainThread, setActiveThreadId],
  );

  const handleDeleteChat = React.useCallback(
    async (thread: Thread) => {
      setChatContextMenu(null);
      if (renamingThreadId === thread.id) setRenamingThreadId(null);
      await deleteThread(thread.id);
      if (activeThreadId === thread.id && mainThread) {
        setActiveThreadId(mainThread.id);
      }
    },
    [deleteThread, renamingThreadId, activeThreadId, mainThread, setActiveThreadId],
  );

  const contextMenuThread = chatContextMenu
    ? snapshot.threads[chatContextMenu.threadId]
    : undefined;

  // Default to Main Chat when threads first load
  React.useEffect(() => {
    if (!activeThreadId && mainThread) {
      setActiveThreadId(mainThread.id);
    }
  }, [activeThreadId, mainThread, setActiveThreadId]);

  const activeThread = activeThreadId ? snapshot.threads[activeThreadId] : undefined;
  const isMainChatActive = Boolean(mainThread && activeThread?.id === mainThread.id);
  const rawEvents = activeThreadId
    ? (snapshot.eventsByThread[activeThreadId] ?? [])
    : [];
  const visibleEvents = React.useMemo(() => {
    const shown = rawEvents.filter(
      (ev) =>
        isVisibleChatEvent(ev) &&
        // A person's own studio edits sync silently, like Claude's artifacts.
        !(ev.kind === "artifact_updated" && ev.payload.origin === "user"),
    );
    // Back-to-back updates of the same artifact collapse into one card (the latest).
    return shown.filter((ev, i) => {
      if (ev.kind !== "artifact_updated") return true;
      const next = shown[i + 1];
      return !(
        next?.kind === "artifact_updated" && next.payload.artifact.id === ev.payload.artifact.id
      );
    });
  }, [rawEvents]);
  const streamingText = activeThreadId
    ? (snapshot.streamingByThread[activeThreadId] ?? "")
    : "";
  const activeActivity: ThreadActivityStatus = activeThreadId
    ? (snapshot.activityByThread[activeThreadId] ?? IDLE_ACTIVITY)
    : IDLE_ACTIVITY;

  // The user's own character (or the built-in animated Karli hedgehog) and what it should be doing.
  const avatars = React.useMemo(() => Object.values(snapshot.avatarsById), [snapshot.avatarsById]);
  const activeAvatar = React.useMemo(() => getActiveAvatar(snapshot), [snapshot]);
  const displayAvatar = activeAvatar ?? DEFAULT_KARLI_AVATAR;
  const characterName = displayAvatar.spec.name;
  const [celebrate, setCelebrate] = React.useState(false);
  const celebrateTimerRef = React.useRef<number | null>(null);
  const triggerCelebrate = React.useCallback((durationMs = 2600) => {
    setCelebrate(true);
    if (celebrateTimerRef.current !== null) {
      window.clearTimeout(celebrateTimerRef.current);
    }
    celebrateTimerRef.current = window.setTimeout(() => {
      setCelebrate(false);
      celebrateTimerRef.current = null;
    }, durationMs);
  }, []);
  React.useEffect(
    () => () => {
      if (celebrateTimerRef.current !== null) {
        window.clearTimeout(celebrateTimerRef.current);
      }
    },
    [],
  );
  const previousActivityState = React.useRef(activeActivity.state);
  React.useEffect(() => {
    const finished = previousActivityState.current === "running" && activeActivity.state === "idle";
    previousActivityState.current = activeActivity.state;
    if (!finished) return;
    triggerCelebrate(2500);
  }, [activeActivity.state, triggerCelebrate]);
  const avatarState = deriveAvatarState({
    snapshot,
    threadId: activeThreadId ?? null,
    celebrate,
  });

  const allArtifacts = React.useMemo(
    () =>
      Object.values(snapshot.artifactsById).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
    [snapshot.artifactsById],
  );

  const allTeams = React.useMemo(
    () =>
      Object.values(snapshot.teams).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
    [snapshot.teams],
  );

  const activeScheduleCount = React.useMemo(
    () => schedules.filter((s) => s.enabled).length,
    [schedules],
  );

  // Automatically open newly created artifacts in Claude Desktop split-pane tabs when Karli creates them
  React.useEffect(() => {
    const currentIds = new Set(allArtifacts.map((a) => a.id));
    if (seenArtifactIdsRef.current === null) {
      seenArtifactIdsRef.current = currentIds;
      return;
    }
    const newlyCreated = allArtifacts.filter(
      (a) => !seenArtifactIdsRef.current!.has(a.id) && a.threadId === activeThreadId,
    );
    seenArtifactIdsRef.current = currentIds;
    if (newlyCreated.length > 0 && activePage !== "library") {
      setOpenArtifactIds((prev) => {
        const merged = [...prev];
        for (const art of newlyCreated) {
          if (!merged.includes(art.id)) merged.push(art.id);
        }
        return merged;
      });
      const lead = newlyCreated[0]!;
      const leadCat = inferArtifactCategory(lead);
      const leadDef = getArtifactTemplateDefinition(leadCat);
      setOpenArtifactId(lead.id);
      setArtifactLayout(leadDef.defaultLayout);
      setInspectorOpen(false);
    }
  }, [allArtifacts, activeThreadId, activePage]);

  const openArtifactsList = React.useMemo(
    () =>
      openArtifactIds
        .map((id) => snapshot.artifactsById[id])
        .filter((a): a is Artifact => Boolean(a)),
    [openArtifactIds, snapshot.artifactsById],
  );

  const openArtifact = openArtifactId
    ? snapshot.artifactsById[openArtifactId]
    : undefined;

  const savedDesignSystems = React.useMemo(
    () =>
      allArtifacts.filter(
        (a) => inferArtifactCategory(a) === "design-system",
      ),
    [allArtifacts],
  );

  const activeThreadArtifacts = React.useMemo(
    () => allArtifacts.filter((a) => a.threadId === activeThreadId),
    [allArtifacts, activeThreadId],
  );

  const primaryThreadArtifact = openArtifact ?? activeThreadArtifacts[0];
  const primaryThreadCategory = primaryThreadArtifact
    ? inferArtifactCategory(primaryThreadArtifact)
    : null;
  const activeDesignSystem = primaryThreadArtifact?.designSystemId
    ? snapshot.artifactsById[primaryThreadArtifact.designSystemId]
    : undefined;

  const handleSplitResizePointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsSplitResizing(true);
      const onMove = (ev: PointerEvent) => {
        const rect = splitContainerRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) return;
        const pct = ((ev.clientX - rect.left) / rect.width) * 100;
        setSplitPercent(Math.max(28, Math.min(68, pct)));
      };
      const onUp = () => {
        setIsSplitResizing(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [],
  );

  const isConnected = snapshot.connectionState === "connected";
  const isMultilineDraft = draft.includes("\n") || draft.length > 72;
  const isKarliWorking = activeActivity.state === "running";
  const [isStopping, setIsStopping] = React.useState(false);

  React.useEffect(() => {
    if (!isKarliWorking) {
      setIsStopping(false);
    }
  }, [isKarliWorking, activeThreadId]);

  const handleStopRun = React.useCallback(() => {
    if (!activeThreadId || !isKarliWorking || isStopping) return;
    setIsStopping(true);
    cancelRun(activeThreadId);
  }, [activeThreadId, isKarliWorking, isStopping, cancelRun]);

  // Escape stops an active Karli run when no modal or menu is open
  React.useEffect(() => {
    if (!isKarliWorking) return;
    const onEsc = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        activeModal === "none" &&
        !computerModalOpen &&
        !searchOpen &&
        !channelsOpen &&
        !shortcutsOpen &&
        !chatContextMenu &&
        !sideChatOptionsOpen &&
        !renamingThreadId
      ) {
        e.preventDefault();
        handleStopRun();
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [
    isKarliWorking,
    activeModal,
    computerModalOpen,
    searchOpen,
    channelsOpen,
    shortcutsOpen,
    chatContextMenu,
    sideChatOptionsOpen,
    renamingThreadId,
    handleStopRun,
  ]);

  const uploadFilesList = React.useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setUploadError(null);
      setUploadingFiles(true);
      try {
        const uploaded: AttachmentRef[] = [];
        for (const file of files) {
          const ref = await uploadAttachment(file);
          uploaded.push(ref);
        }
        setPendingAttachments((prev) => [...prev, ...uploaded]);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : "Failed to attach file");
      } finally {
        setUploadingFiles(false);
      }
    },
    [uploadAttachment],
  );

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    await uploadFilesList(files);
  };

  const {
    isDraggingFiles,
    dropHandlers: chatDropHandlers,
    handlePaste: handleChatPaste,
  } = useChatFileDrop({
    disabled: uploadingFiles || !isConnected || !activeThreadId,
    onFiles: (files) => {
      uploadFilesList(files).catch(() => undefined);
    },
  });

  const voice = useVoiceDictation({
    onTranscript: (text) => {
      const clean = text.trim();
      if (!clean) return;
      setDraft((prev) => (prev.trim() ? `${prev.trimEnd()} ${clean}` : clean));
      setTimeout(() => composerInputRef.current?.focus(), 10);
    },
  });

  const pendingThreadApprovals = React.useMemo(
    () =>
      approvals.filter(
        (item) =>
          item.status === "pending" &&
          (!activeThreadId || item.threadId === activeThreadId),
      ),
    [approvals, activeThreadId],
  );

  const canSendMessage =
    (Boolean(draft.trim()) ||
      pendingAttachments.length > 0 ||
      chatReferences.length > 0) &&
    isConnected &&
    Boolean(activeThreadId) &&
    !uploadingFiles;

  const handleSend = React.useCallback(() => {
    const trimmed = draft.trim();
    if (
      (!trimmed && pendingAttachments.length === 0 && chatReferences.length === 0) ||
      !activeThreadId
    ) {
      return;
    }

    const quotePrefix = chatReferences
      .map((ref) => `> "${ref.text.replace(/"/g, "'")}"`)
      .join("\n");
    const bodyText =
      trimmed ||
      (pendingAttachments.length > 0
        ? `Attached ${pendingAttachments.map((a) => a.name).join(", ")}`
        : "Thoughts on this?");
    const messageText = quotePrefix ? `${quotePrefix}\n\n${bodyText}` : bodyText;

    sendPrompt(activeThreadId, messageText, activeThread?.activeDriver, pendingAttachments);
    setDraft("");
    setPendingAttachments([]);
    setChatReferences([]);
    setUploadError(null);
  }, [
    draft,
    pendingAttachments,
    chatReferences,
    activeThreadId,
    activeThread?.activeDriver,
    sendPrompt,
  ]);

  // Artifacts open as panes/tabs over the current chat — never spawn or jump to a new chat.
  const handleOpenArtifactFullScreen = React.useCallback(
    (artifact: { id: string; threadId: string }, layout?: "split" | "full") => {
      const fullArt = snapshot.artifactsById[artifact.id];
      const preferredLayout =
        layout ??
        (fullArt
          ? getArtifactTemplateDefinition(inferArtifactCategory(fullArt)).defaultLayout
          : "split");
      if (mainThread) {
        setActiveThreadId(mainThread.id);
      }
      setOpenArtifactIds((prev) =>
        prev.includes(artifact.id) ? prev : [...prev, artifact.id],
      );
      setOpenArtifactId(artifact.id);
      setArtifactLayout(preferredLayout);
      setActivePage("chat");
      setActiveModal("none");
      setInspectorOpen(false);
    },
    [mainThread, setActiveThreadId, snapshot.artifactsById],
  );

  const handleOpenMultipleArtifacts = React.useCallback(
    (artifactsToOpen: Artifact[], layout: "split" | "full" = "full") => {
      if (artifactsToOpen.length === 0) return;
      const first = artifactsToOpen[0]!;
      if (mainThread) {
        setActiveThreadId(mainThread.id);
      }
      setOpenArtifactIds((prev) => {
        const merged = [...prev];
        for (const a of artifactsToOpen) {
          if (!merged.includes(a.id)) merged.push(a.id);
        }
        return merged;
      });
      setOpenArtifactId(first.id);
      setArtifactLayout(layout);
      setActivePage("chat");
      setActiveModal("none");
      setInspectorOpen(false);
    },
    [mainThread, setActiveThreadId],
  );

  const handleCloseArtifactTab = React.useCallback(
    (artifactId: string) => {
      setOpenArtifactIds((prev) => {
        const next = prev.filter((id) => id !== artifactId);
        if (openArtifactId === artifactId) {
          setOpenArtifactId(next[next.length - 1] ?? null);
        }
        return next;
      });
    },
    [openArtifactId],
  );

  const handleDuplicateArtifact = async (artifactId: string) => {
    const copy = await duplicateArtifact(artifactId);
    if (!copy) throw new Error("Artifact was not duplicated");
    handleOpenArtifactFullScreen(copy, "split");
  };

  const handleDeleteArtifact = async (artifactId: string) => {
    await deleteArtifact(artifactId);
    handleCloseArtifactTab(artifactId);
  };

  const handleLaunchNewArtifactChat = React.useCallback(
    async (category: ArtifactCategory, teamId?: string | null) => {
      const def = getArtifactTemplateDefinition(category);
      const targetThreadId = mainThread?.id ?? activeThreadId;
      if (!targetThreadId) return;

      if (mainThread) {
        setActiveThreadId(mainThread.id);
      }

      const art = await createArtifact({
        threadId: targetThreadId,
        category,
        title: def.defaultTitle,
        teamId: teamId ?? null,
        sharedWithTeam: Boolean(teamId),
        accessLevel: teamId ? "team" : "only-you",
        createdByName: currentUserName,
      });

      setActivePage("chat");
      setActiveModal("none");
      setInspectorOpen(false);
      if (art) {
        seenArtifactIdsRef.current?.add(art.id);
        setOpenArtifactIds([art.id]);
        setOpenArtifactId(art.id);
        setArtifactLayout(def.defaultLayout);
      }
    },
    [
      activeThreadId,
      mainThread,
      setActiveThreadId,
      createArtifact,
      currentUserName,
    ],
  );

  const handleApplyDesignSystem = React.useCallback(
    async (designSystem: Artifact) => {
      setDesignSystemMenuOpen(false);
      if (!primaryThreadArtifact || !activeThreadId) return;
      const tokens =
        typeof designSystem.uiState.tokens === "object" &&
        designSystem.uiState.tokens !== null
          ? (designSystem.uiState.tokens as Record<string, unknown>)
          : { accent: "#0e9f84", radius: 12, mode: "dark" };
      await updateArtifactMeta(primaryThreadArtifact.id, {
        designSystemId: designSystem.id,
      });
      updateArtifactState(activeThreadId, primaryThreadArtifact.id, {
        ...primaryThreadArtifact.uiState,
        designSystemTokens: tokens,
      });
    },
    [primaryThreadArtifact, activeThreadId, updateArtifactMeta, updateArtifactState],
  );

  const handleCreateDesignSystemInChat = React.useCallback(async () => {
    setDesignSystemMenuOpen(false);
    const targetThreadId = activeThreadId ?? mainThread?.id;
    if (!targetThreadId) return;
    const dsArtifact = await createArtifact({
      threadId: targetThreadId,
      category: "design-system",
      title: `${activeThread?.title && activeThread.title !== "Untitled design" ? activeThread.title : "Workspace"} Design System`,
      accessLevel: "only-you",
      createdByName: currentUserName,
    });
    if (!dsArtifact) return;
    seenArtifactIdsRef.current?.add(dsArtifact.id);
    if (primaryThreadArtifact) {
      await updateArtifactMeta(primaryThreadArtifact.id, {
        designSystemId: dsArtifact.id,
      });
    }
    setOpenArtifactIds((prev) =>
      prev.includes(dsArtifact.id) ? prev : [...prev, dsArtifact.id],
    );
    setOpenArtifactId(dsArtifact.id);
    setArtifactLayout("split");
  }, [
    activeThreadId,
    mainThread?.id,
    createArtifact,
    activeThread?.title,
    currentUserName,
    primaryThreadArtifact,
    updateArtifactMeta,
  ]);

  const handleImportDataFile = React.useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file || !activeThreadId) return;
      const text = await file.text();
      const points: Array<{ label: string; actual: number; target: number }> = [];
      if (file.name.toLowerCase().endsWith(".json")) {
        try {
          const parsed = JSON.parse(text) as unknown;
          if (Array.isArray(parsed)) {
            for (const row of parsed.slice(0, 24)) {
              if (typeof row === "object" && row !== null) {
                const rec = row as Record<string, unknown>;
                const keys = Object.keys(rec);
                const label = String(rec.label ?? rec.name ?? rec.month ?? rec[keys[0] ?? ""] ?? "Item");
                const nums = Object.values(rec)
                  .map((v) => Number(v))
                  .filter((n) => Number.isFinite(n));
                points.push({
                  label,
                  actual: nums[0] ?? 0,
                  target: nums[1] ?? Math.round((nums[0] ?? 0) * 0.9),
                });
              }
            }
          }
        } catch {
          // Fall through to attach
        }
      } else {
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
        for (const line of lines.slice(1, 25)) {
          const cols = line.split(/[,\t]/).map((c) => c.replace(/^"|"$/g, "").trim());
          const actual = Number(cols[1]);
          const target = Number(cols[2]);
          if (cols[0] && Number.isFinite(actual)) {
            points.push({
              label: cols[0],
              actual,
              target: Number.isFinite(target) ? target : Math.round(actual * 0.9),
            });
          }
        }
      }
      if (primaryThreadArtifact && points.length > 0) {
        updateArtifactState(activeThreadId, primaryThreadArtifact.id, {
          ...primaryThreadArtifact.uiState,
          format: "dashboard",
          points,
        });
      }
      try {
        const uploaded = await uploadAttachment(file);
        setPendingAttachments((prev) => [...prev, uploaded]);
      } catch {
        // Ignore upload failure if parsed inline
      }
    },
    [activeThreadId, primaryThreadArtifact, updateArtifactState, uploadAttachment],
  );

  const handleCreateInstantArtifacts = React.useCallback(
    async (input: {
      categories: ArtifactCategory[];
      title?: string;
      teamId?: string | null;
    }): Promise<Artifact[]> => {
      const targetThreadId = mainThread?.id ?? activeThreadId;
      if (!targetThreadId) return [];
      if (mainThread) {
        setActiveThreadId(mainThread.id);
      }
      const created: Artifact[] = [];
      for (const cat of input.categories) {
        const label = cat.charAt(0).toUpperCase() + cat.slice(1);
        const title =
          input.categories.length > 1 && input.title
            ? `${input.title} — ${label}`
            : input.title;
        const art = await createArtifact({
          threadId: targetThreadId,
          category: cat,
          title,
          teamId: input.teamId ?? null,
          sharedWithTeam: Boolean(input.teamId),
          accessLevel: input.teamId ? "team" : "only-you",
          createdByName: currentUserName,
        });
        if (art) {
          seenArtifactIdsRef.current?.add(art.id);
          created.push(art);
        }
      }
      return created;
    },
    [
      activeThreadId,
      mainThread,
      setActiveThreadId,
      createArtifact,
      currentUserName,
    ],
  );

  const handleCreateWithKarli = React.useCallback(
    (input: {
      categories: ArtifactCategory[];
      title?: string;
      prompt: string;
      teamId?: string | null;
    }) => {
      const targetThreadId = mainThread?.id ?? activeThreadId;
      if (!targetThreadId) return;
      const catList = input.categories.join(", ");
      const titleHint = input.title ? ` titled "${input.title}"` : "";
      const teamTag = input.teamId ? ` [team:${input.teamId}]` : "";
      const structuredPrompt =
        input.categories.length > 1
          ? `Create ${input.categories.length} collaborative artifacts (${catList})${titleHint}: ${input.prompt}${teamTag}`
          : `Create a ${catList} artifact${titleHint}: ${input.prompt}${teamTag}`;

      setActivePage("chat");
      setActiveModal("none");
      setActiveThreadId(targetThreadId);
      setArtifactLayout("split");
      sendPrompt(targetThreadId, structuredPrompt, modelSettings.primary.driver);
    },
    [
      modelSettings.primary.driver,
      activeThreadId,
      mainThread?.id,
      sendPrompt,
      setActiveThreadId,
    ],
  );

  const handleQuickCreateArtifactTab = React.useCallback(
    (category: ArtifactCategory, teamId?: string | null) => {
      handleCreateInstantArtifacts({ categories: [category], teamId })
        .then((created) => {
          if (created[0]) {
            handleOpenArtifactFullScreen(created[0], artifactLayout);
          }
        })
        .catch(() => undefined);
    },
    [handleCreateInstantArtifacts, handleOpenArtifactFullScreen, artifactLayout],
  );

  const chatPane = (
    <div
      ref={chatStageRef}
      className="karli-chat-column karli-chat-stage"
      onMouseUp={handleChatStreamMouseUp}
      {...chatDropHandlers}
    >
      <ChatDropOverlay visible={isDraggingFiles} />
      {/* Floating overlay header — NO solid top bar, NO terminal icon */}
      <div className="karli-floating-header">
        <div className="karli-floating-left-controls">
          {sidebarCollapsed ? (
            <Button
              aria-label="Open chat and side chats (⌘B)"
              title="Open side chats (⌘B)"
              className="karli-glass-btn karli-glass-pill karli-chats-pill"
              onClick={toggleSidebarCollapsed}
            >
              <SidebarToggleGlassIcon size={15} />
              <span>Chats</span>
            </Button>
          ) : (
            <div className="karli-floating-drag-spacer" />
          )}
        </div>

        <div className="karli-floating-center-wrap">
          {!inspectorOpen ? (
            <KarliStatusBubble
              activity={activeActivity}
              isConnected={isConnected}
              inspectorOpen={inspectorOpen}
              onClick={() => setInspectorOpen((prev) => !prev)}
              name={characterName}
              mascot={
                <KarliAvatar
                  avatar={displayAvatar}
                  state={avatarState}
                  daemonUrl={daemonUrl}
                  size={52}
                  fallback={<BrandGlassIcon size={24} />}
                />
              }
            />
          ) : null}
        </div>

        <div className="karli-floating-right-controls">
          <ShareFlowDialog thread={activeThread} events={rawEvents} />
        </div>
      </div>

      <KarliMessageStream className="karli-message-scroller">
        <div
          ref={messageListRef}
          className="karli-messages-inner karli-imessage-list"
        >
          {visibleEvents.filter((e) => e.kind === "user_message" || e.kind === "karli_message")
            .length === 0 &&
          !streamingText &&
          !isKarliWorking ? (
            primaryThreadCategory === "design" ? (
              <div className="karli-empty karli-contextual-empty">
                <div className="karli-contextual-icon karli-ctx-design">
                  <DesignGlassIcon size={28} />
                </div>
                <h2>Describe an idea and turn it into a design</h2>
                <button
                  type="button"
                  className="karli-ctx-action-card"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageGlassIcon size={17} />
                  <span>
                    <strong>Start from a screenshot or sketch</strong>
                    <small>For Karli to work from</small>
                  </span>
                </button>
                <div className="karli-ds-picker-wrap">
                  <button
                    type="button"
                    className="karli-ds-trigger"
                    onClick={() => setDesignSystemMenuOpen((prev) => !prev)}
                  >
                    <SwatchesGlassIcon size={14} />
                    <span>
                      {activeDesignSystem
                        ? `Design system: ${activeDesignSystem.title}`
                        : "Choose design system…"}
                    </span>
                    <DropdownGlassIcon size={12} />
                  </button>
                  {designSystemMenuOpen ? (
                    <div className="karli-ds-popover">
                      <button
                        type="button"
                        className="karli-ds-option karli-ds-option-create"
                        onClick={() => {
                          handleCreateDesignSystemInChat().catch(() => undefined);
                        }}
                      >
                        <PlusGlassIcon size={13} />
                        <span>Create a design system in this chat</span>
                      </button>
                      {savedDesignSystems.length > 0 ? (
                        <div className="karli-ds-divider" />
                      ) : null}
                      {savedDesignSystems.map((ds) => (
                        <button
                          key={ds.id}
                          type="button"
                          className="karli-ds-option"
                          onClick={() => {
                            handleApplyDesignSystem(ds).catch(() => undefined);
                          }}
                        >
                          <SwatchesGlassIcon size={13} />
                          <span>{ds.title}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : primaryThreadCategory === "data" ? (
              <div className="karli-empty karli-contextual-empty">
                <input
                  ref={dataImportInputRef}
                  type="file"
                  accept=".csv,.tsv,.json,.xlsx"
                  className="karli-hidden-file-input"
                  onChange={(e) => {
                    handleImportDataFile(e).catch(() => undefined);
                  }}
                />
                <div className="karli-contextual-icon karli-ctx-data">
                  <DataGlassIcon size={28} />
                </div>
                <h2>Where do your numbers come from?</h2>
                <button
                  type="button"
                  className="karli-ctx-action-card"
                  onClick={() => {
                    setOpenArtifactId(null);
                    setActivePage("apps");
                  }}
                >
                  <PluginsGlassIcon size={17} />
                  <span>
                    <strong>Use a connector</strong>
                    <small>Numbers stay up to date</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="karli-ctx-action-card"
                  onClick={() => dataImportInputRef.current?.click()}
                >
                  <UploadGlassIcon size={17} />
                  <span>
                    <strong>Import a file</strong>
                    <small>CSV, Excel, or JSON</small>
                  </span>
                </button>
                <div className="karli-ds-picker-wrap">
                  <button
                    type="button"
                    className="karli-ds-trigger"
                    onClick={() => setDesignSystemMenuOpen((prev) => !prev)}
                  >
                    <SwatchesGlassIcon size={14} />
                    <span>
                      {activeDesignSystem
                        ? `Design system: ${activeDesignSystem.title}`
                        : "Choose design system…"}
                    </span>
                    <DropdownGlassIcon size={12} />
                  </button>
                  {designSystemMenuOpen ? (
                    <div className="karli-ds-popover">
                      <button
                        type="button"
                        className="karli-ds-option karli-ds-option-create"
                        onClick={() => {
                          handleCreateDesignSystemInChat().catch(() => undefined);
                        }}
                      >
                        <PlusGlassIcon size={13} />
                        <span>Create a design system in this chat</span>
                      </button>
                      {savedDesignSystems.map((ds) => (
                        <button
                          key={ds.id}
                          type="button"
                          className="karli-ds-option"
                          onClick={() => {
                            handleApplyDesignSystem(ds).catch(() => undefined);
                          }}
                        >
                          <SwatchesGlassIcon size={13} />
                          <span>{ds.title}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : primaryThreadCategory === "video-editing" ? (
              <div className="karli-empty karli-contextual-empty">
                <div className="karli-contextual-icon karli-ctx-video">
                  <VideoGlassIcon size={28} />
                </div>
                <h2>Describe your video or motion clip</h2>
                <p>Tell Karli the story, pacing, and scenes you want to animate.</p>
                {activeThreadId ? (
                  <div className="karli-empty-actions">
                    <Button
                      className="karli-glass-btn karli-glass-pill karli-pill-btn"
                      onClick={() =>
                        sendPrompt(
                          activeThreadId,
                          "A 20-second launch clip for LinkedIn",
                          activeThread?.activeDriver,
                        )
                      }
                    >
                      <VideoGlassIcon size={15} />
                      <span>20s LinkedIn launch clip</span>
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : visibleEvents.length === 0 ? (
              <div className="karli-empty karli-empty-hero">
                <button
                  type="button"
                  className="karli-empty-hero-avatar-btn"
                  data-state={avatarState}
                  aria-label={`Say hello to ${characterName}`}
                  title={`Say hello to ${characterName}`}
                  onClick={() => triggerCelebrate(2600)}
                >
                  <span className="karli-empty-hero-ring" aria-hidden="true" />
                  <span className="karli-empty-hero-avatar" data-slot="karli-mascot">
                    <KarliAvatar
                      avatar={displayAvatar}
                      state={avatarState}
                      daemonUrl={daemonUrl}
                      size={152}
                      fallback={<BrandGlassIcon size={54} />}
                    />
                  </span>
                  <span
                    className="karli-empty-hero-pill"
                    data-state={
                      !isConnected
                        ? "connecting"
                        : activeActivity.state === "running"
                          ? "running"
                          : activeActivity.state === "failed"
                            ? "failed"
                            : celebrate
                              ? "happy"
                              : "idle"
                    }
                  >
                    <span className="karli-presence-dot" aria-hidden="true" />
                    <span>
                      {!isConnected
                        ? "Connecting…"
                        : activeActivity.state === "running"
                          ? activeActivity.label
                          : activeActivity.state === "failed"
                            ? "Needs a hand"
                            : celebrate
                              ? "Happy to help!"
                              : characterName}
                    </span>
                  </span>
                </button>
                <h2>Hi, I&apos;m {characterName}.</h2>
                <p>What would you like to work on today?</p>
                {activeThreadId ? (
                  <div className="karli-empty-prompts" role="group" aria-label="Quick start suggestions">
                    <button
                      type="button"
                      className="karli-empty-prompt-card"
                      onClick={() =>
                        sendPrompt(
                          activeThreadId,
                          "Help me plan my top priorities for today and organize what matters most.",
                          activeThread?.activeDriver,
                        )
                      }
                    >
                      Help me plan my top priorities for today
                    </button>
                    <button
                      type="button"
                      className="karli-empty-prompt-card"
                      onClick={() =>
                        sendPrompt(
                          activeThreadId,
                          "Let's draft a crisp document, deck, or spreadsheet together — ask me what I'm building.",
                          activeThread?.activeDriver,
                        )
                      }
                    >
                      Draft a document, presentation, or spreadsheet together
                    </button>
                    <button
                      type="button"
                      className="karli-empty-prompt-card"
                      onClick={() => setActivePage("library")}
                    >
                      Open Spaces &amp; Artifacts Library
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null
          ) : null}

          {visibleEvents.length > 0 && isMainChatActive ? (
            <div className="karli-chat-origin-hero">
              <button
                type="button"
                className="karli-chat-origin-avatar-btn"
                aria-label={`Say hello to ${characterName}`}
                title={`Say hello to ${characterName}`}
                onClick={() => triggerCelebrate(2400)}
              >
                <span className="karli-chat-origin-avatar">
                  <KarliAvatar
                    avatar={displayAvatar}
                    state={avatarState}
                    daemonUrl={daemonUrl}
                    size={84}
                    fallback={<BrandGlassIcon size={32} />}
                  />
                </span>
                <span className="karli-chat-origin-name">{characterName}</span>
              </button>
              <span className="karli-chat-origin-sub">
                Main chat · Always here when you need a hand
              </span>
            </div>
          ) : null}

          {visibleEvents.map((ev, index) => {
            const prevEv = index > 0 ? visibleEvents[index - 1]! : null;
            const nextEv =
              index < visibleEvents.length - 1 ? visibleEvents[index + 1]! : null;
            const showTimeDivider = shouldShowTimestampDivider(
              prevEv?.createdAt ?? null,
              ev.createdAt,
            );
            const timeLabel = showTimeDivider
              ? formatChatTimeDivider(ev.createdAt)
              : "";
            const sender = getEventSender(ev);
            const prevSender =
              prevEv && !showTimeDivider ? getEventSender(prevEv) : null;
            const nextShowsTime = nextEv
              ? shouldShowTimestampDivider(ev.createdAt, nextEv.createdAt)
              : false;
            const nextSender =
              nextEv && !nextShowsTime ? getEventSender(nextEv) : null;
            const sameAsPrev = prevSender === sender;
            const sameAsNext = nextSender === sender;
            const isGroupEnd = !sameAsNext;
            const groupPos: "single" | "first" | "middle" | "last" =
              !sameAsPrev && !sameAsNext
                ? "single"
                : !sameAsPrev && sameAsNext
                  ? "first"
                  : sameAsPrev && sameAsNext
                    ? "middle"
                    : "last";

            if (ev.kind === "user_message") {
              const attachments = ev.payload.attachments ?? [];
              const parsed = parseUserMessageQuotes(ev.payload.text);
              const reactions = reactionsByMsgId[ev.id] ?? [];
              return (
                <React.Fragment key={ev.id}>
                  {timeLabel ? (
                    <div className="karli-chat-timestamp" role="separator">
                      {timeLabel}
                    </div>
                  ) : null}
                  <div
                    className="karli-imessage-row karli-imessage-row-user"
                    data-grouped={sameAsPrev ? "true" : "false"}
                  >
                    {parsed.quotes.length > 0 ? (
                      <div className="karli-sent-quote-stack">
                        {parsed.quotes.map((q, qi) => (
                          <div key={qi} className="karli-sent-quote-pill" title={q}>
                            <QuoteBubbleGlassIcon size={13} />
                            <span className="karli-sent-quote-pill-text">
                              &ldquo;{q.length > 48 ? `${q.slice(0, 48)}…` : q}&rdquo;
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <div className="karli-msg-hover-wrap karli-msg-hover-wrap-user">
                      <MessageHoverActions
                        messageId={ev.id}
                        messageText={parsed.body}
                        align="right"
                        reactions={reactions}
                        onToggleReaction={handleToggleReaction}
                        onReply={(_id, txt) => handleAddChatReference(txt, "reply")}
                      />
                      <div
                        className="karli-imessage-bubble karli-imessage-user"
                        data-tail={isGroupEnd ? "true" : "false"}
                        data-pos={groupPos}
                      >
                        {attachments.length > 0 ? (
                          <InlineMediaAttachments
                            attachments={attachments}
                            daemonUrl={daemonUrl}
                            variant="user"
                          />
                        ) : null}
                        <div>{parsed.body}</div>
                      </div>
                    </div>
                    <MessageReactionsBar
                      messageId={ev.id}
                      reactions={reactions}
                      align="right"
                      onToggleReaction={handleToggleReaction}
                    />
                  </div>
                </React.Fragment>
              );
            }

            if (ev.kind === "karli_message") {
              const linkedArtifact = ev.payload.artifactId
                ? snapshot.artifactsById[ev.payload.artifactId]
                : undefined;
              const reactions = reactionsByMsgId[ev.id] ?? [];

              return (
                <React.Fragment key={ev.id}>
                  {timeLabel ? (
                    <div className="karli-chat-timestamp" role="separator">
                      {timeLabel}
                    </div>
                  ) : null}
                  <div
                    className="karli-imessage-row karli-imessage-row-karli"
                    data-grouped={sameAsPrev ? "true" : "false"}
                  >
                    <div className="karli-msg-hover-wrap karli-msg-hover-wrap-karli">
                      <div
                        className="karli-imessage-bubble karli-imessage-karli"
                        data-tail={isGroupEnd && !linkedArtifact ? "true" : "false"}
                        data-pos={linkedArtifact ? (sameAsPrev ? "middle" : "first") : groupPos}
                      >
                        <MarkdownMessage text={ev.payload.text} />
                      </div>
                      <MessageHoverActions
                        messageId={ev.id}
                        messageText={ev.payload.text}
                        align="left"
                        reactions={reactions}
                        onToggleReaction={handleToggleReaction}
                        onReply={(_id, txt) => handleAddChatReference(txt, "reply")}
                      />
                    </div>
                    <MessageReactionsBar
                      messageId={ev.id}
                      reactions={reactions}
                      align="left"
                      onToggleReaction={handleToggleReaction}
                    />
                    {linkedArtifact ? (
                      <ArtifactChatCard
                        artifact={linkedArtifact}
                        onOpen={handleOpenArtifactFullScreen}
                      />
                    ) : null}
                  </div>
                </React.Fragment>
              );
            }

            if (ev.kind === "artifact_updated") {
              const stored = snapshot.artifactsById[ev.payload.artifact.id];
              const art =
                stored && stored.version === ev.payload.artifact.version
                  ? stored
                  : ev.payload.artifact;
              return (
                <React.Fragment key={ev.id}>
                  {timeLabel ? (
                    <div className="karli-chat-timestamp" role="separator">
                      {timeLabel}
                    </div>
                  ) : null}
                  <div
                    className="karli-imessage-row karli-imessage-row-karli"
                    data-grouped={sameAsPrev ? "true" : "false"}
                  >
                    <ArtifactChatCard
                      artifact={art}
                      meta={art.version > 1 ? `Updated to v${art.version}` : undefined}
                      onOpen={handleOpenArtifactFullScreen}
                    />
                  </div>
                </React.Fragment>
              );
            }

            if (ev.kind === "system_notice" && ev.payload.level === "error") {
              return (
                <div key={ev.id} className="karli-notice" data-level="error">
                  {ev.payload.message}
                </div>
              );
            }

            return null;
          })}

          {streamingText ? (
            <div className="karli-imessage-row karli-imessage-row-karli">
              <div
                className="karli-imessage-bubble karli-imessage-karli"
                data-tail="true"
              >
                <MarkdownMessage text={streamingText} />
              </div>
            </div>
          ) : isKarliWorking ? (
            <div className="karli-imessage-row karli-imessage-row-karli">
              <div
                className="karli-imessage-bubble karli-imessage-karli karli-typing-bubble"
                aria-label="Karli is working"
                data-tail="true"
              >
                <span className="karli-typing-dot" />
                <span className="karli-typing-dot" />
                <span className="karli-typing-dot" />
              </div>
            </div>
          ) : null}

          {pendingSignInRequest &&
          (!activeThreadId || pendingSignInRequest.threadId === activeThreadId) ? (
            <div className="karli-imessage-row karli-imessage-row-karli">
              <InlineSignInCard
                request={pendingSignInRequest}
                computerStatus={computerStatus}
                onComplete={completeComputerSignIn}
                onCancel={cancelComputerSignIn}
                onExpandComputer={() => setComputerModalOpen(true)}
              />
            </div>
          ) : null}

          {pendingThreadApprovals.map((req) => (
            <div key={req.id} className="karli-imessage-row karli-imessage-row-karli">
              <InlineApprovalCard request={req} onResolve={resolveApproval} />
            </div>
          ))}
        </div>
      </KarliMessageStream>

      {/* Floating "Add to chat ⌘L" selection bubble */}
      {selectionPopup ? (
        <button
          type="button"
          className="karli-glass-btn karli-glass-pill karli-add-to-chat-float"
          style={{ top: selectionPopup.top, left: selectionPopup.left }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleAddChatReference(selectionPopup.text, "selection")}
        >
          <QuoteBubbleGlassIcon size={14} />
          <span>Add to chat</span>
          <kbd className="karli-palette-kbd">⌘L</kbd>
        </button>
      ) : null}

      <div className="karli-composer-wrap">
        <VoiceInterimPill
          listening={voice.listening}
          interimText={voice.interimText}
          error={voice.error}
          onStop={voice.stop}
        />

        {pendingAttachments.length > 0 || uploadError ? (
          <div className="karli-pending-attachments">
            {pendingAttachments.map((att) => (
              <span key={att.id} className="karli-attachment-chip">
                <FileAttachGlassIcon size={14} />
                <span className="karli-attachment-chip-name">{att.name}</span>
                <span className="karli-attachment-chip-size">
                  {formatBytes(att.sizeBytes)}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${att.name}`}
                  className="karli-attachment-remove"
                  onClick={() =>
                    setPendingAttachments((prev) =>
                      prev.filter((item) => item.id !== att.id),
                    )
                  }
                >
                  <CloseGlassIcon size={13} />
                </button>
              </span>
            ))}
            {uploadError ? (
              <span className="karli-notice" data-level="error">
                {uploadError}
              </span>
            ) : null}
          </div>
        ) : null}

        <div
          className="karli-composer"
          data-multiline={
            isMultilineDraft || chatReferences.length > 0 ? "true" : "false"
          }
          data-has-refs={chatReferences.length > 0 ? "true" : "false"}
          onPasteCapture={(e) => {
            if (handleChatPaste(e)) {
              e.stopPropagation();
            }
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="karli-hidden-file-input"
            onChange={(e) => handleAttachFiles(e).catch(() => undefined)}
          />

          <Button
            aria-label="Attach any file"
            title="Attach any file"
            className="karli-glass-icon-btn karli-attach-btn karli-composer-attach-slot"
            disabled={uploadingFiles}
            onClick={() => fileInputRef.current?.click()}
          >
            <PlusGlassIcon size={14} />
          </Button>

          <InlineQuoteInput
            ref={composerInputRef}
            ariaLabel="Message Karli"
            value={draft}
            references={chatReferences}
            enterToSend={appearance.enterToSend}
            placeholder={
              uploadingFiles
                ? "Attaching file…"
                : voice.listening
                  ? "Listening…"
                  : "Message Karli"
            }
            className="karli-composer-input karli-composer-editor-slot"
            onChangeValue={setDraft}
            onRemoveReference={handleRemoveChatReference}
            onSyncReferences={handleSyncChatReferences}
            onSubmit={handleSend}
          />

          <div className="karli-composer-right-slot karli-composer-send-slot">
            <VoiceDictationButton
              supported={voice.supported}
              listening={voice.listening}
              error={voice.error}
              disabled={!isConnected || !activeThreadId || uploadingFiles}
              onToggle={voice.toggle}
            />
            <ComposerActionButton
              isWorking={isKarliWorking}
              canSend={canSendMessage}
              isStopping={isStopping}
              onSend={handleSend}
              onStop={handleStopRun}
            />
          </div>
        </div>
      </div>
    </div>
  );

  React.useEffect(() => {
    if (pendingSignInRequest) {
      setActiveModal("none");
      if (pendingSignInRequest.threadId) {
        setActiveThreadId(pendingSignInRequest.threadId);
      }
    }
  }, [pendingSignInRequest, setActiveThreadId]);

  const anyModalOpen =
    activeModal !== "none" ||
    computerModalOpen ||
    searchOpen ||
    channelsOpen ||
    shortcutsOpen ||
    Boolean(pendingSecretRequest) ||
    Boolean(renameModalThread);

  const filteredSideThreads = React.useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    const list = [...pinnedThreads, ...unpinnedThreads];
    if (!q) return list;
    return list.filter((t) => t.title.toLowerCase().includes(q));
  }, [pinnedThreads, unpinnedThreads, sidebarSearch]);

  const recentRailArtifacts = React.useMemo(
    () => allArtifacts.slice(0, 3),
    [allArtifacts],
  );

  const connectedAppsCount = React.useMemo(
    () =>
      plugins.filter((p) => p.enabled && !BUILT_IN_PLUGIN_SLUGS.has(p.slug)).length,
    [plugins],
  );

  const renderSidebarThreadRow = (thread: Thread) => {
    const isRenaming = renamingThreadId === thread.id;
    const isActive =
      activePage === "chat" && activeModal === "none" && thread.id === activeThreadId;
    const threadArts = allArtifacts.filter((a) => a.threadId === thread.id);
    const leadArt = threadArts[0];
    const leadArtCategory = leadArt ? inferArtifactCategory(leadArt) : null;

    if (isRenaming) {
      return (
        <div
          key={thread.id}
          className="karli-muse-chat-row karli-thread-item-renaming"
          data-active={isActive ? "true" : "false"}
        >
          <input
            ref={renameInputRef}
            type="text"
            aria-label="Rename chat"
            className="karli-thread-rename-input"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => {
              handleCommitRename(thread.id, renameDraft).catch(() => undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCommitRename(thread.id, renameDraft).catch(() => undefined);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setRenamingThreadId(null);
              }
            }}
          />
        </div>
      );
    }

    return (
      <button
        key={thread.id}
        type="button"
        title={thread.pinned ? `${thread.title} (Pinned)` : thread.title}
        aria-label={thread.title}
        className="karli-muse-chat-row"
        data-active={isActive ? "true" : "false"}
        data-pinned={thread.pinned ? "true" : "false"}
        data-archived={thread.archived ? "true" : "false"}
        data-context-open={chatContextMenu?.threadId === thread.id ? "true" : "false"}
        onContextMenu={(e) => handleOpenChatContextMenu(e, thread)}
        onClick={() => {
          setActivePage("chat");
          setActiveModal("none");
          setActiveThreadId(thread.id);
          if (leadArt && leadArtCategory) {
            const def = getArtifactTemplateDefinition(leadArtCategory);
            setOpenArtifactIds(threadArts.map((a) => a.id));
            setOpenArtifactId(leadArt.id);
            setArtifactLayout(def.defaultLayout);
          } else {
            setOpenArtifactId(null);
          }
        }}
      >
        <span className="karli-muse-chat-row-label">{thread.title}</span>
        {thread.pinned ? (
          <span className="karli-thread-pin-badge" title="Pinned chat">
            <PinGlassIcon size={11} filled />
          </span>
        ) : null}
      </button>
    );
  };

  const panelEffectiveWidth = sidebarCollapsed ? 0 : Math.min(320, Math.max(216, sidebarWidth));

  if (
    cloud.cloudBaseUrl &&
    !bypassMode &&
    !skipCloudForSession &&
    (cloud.status === "checking" ||
      cloud.status === "provisioning" ||
      cloud.status === "error")
  ) {
    return (
      <CloudProvisioningScreen
        status={cloud.status}
        daemonUrl={cloud.instance?.daemonUrl}
        error={cloud.error}
        onRetry={cloud.retry}
        onUseLocal={() => {
          setSkipCloudForSession(true);
          updateDaemonEndpointConfig({ mode: "local", remoteUrl: "", authToken: "" });
        }}
        onSignOut={() => {
          onExitBypassMode();
          auth.signOut().catch(() => undefined);
        }}
      />
    );
  }

  return (
    <div
      className="karli-shell karli-muse-shell"
      data-modal-open={anyModalOpen ? "true" : "false"}
      data-resizing={isSidebarResizing ? "true" : "false"}
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      style={
        {
          "--karli-panel-width": `${panelEffectiveWidth}px`,
        } as React.CSSProperties
      }
    >
      {/* Layer 1: Permanent Muse Left Icon Rail (72px) */}
      <nav className="karli-icon-rail" aria-label="Workspace navigation">
        <div className="karli-rail-top-drag">
          {activePage !== "chat" || openArtifact ? (
            <button
              type="button"
              className="karli-rail-avatar-btn"
              title={`Open full chat with ${characterName}`}
              aria-label={`Open full chat with ${characterName}`}
              onClick={() => {
                setActivePage("chat");
                setOpenArtifactId(null);
                if (mainThread) setActiveThreadId(mainThread.id);
              }}
            >
              <KarliAvatar
                avatar={displayAvatar}
                state={avatarState}
                daemonUrl={daemonUrl}
                size={38}
                fallback={<BrandGlassIcon size={18} />}
              />
            </button>
          ) : null}
        </div>

        <div className="karli-rail-primary">
          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Chat"
            title={
              activePage === "chat"
                ? sidebarCollapsed
                  ? "Show chats (⌘B)"
                  : "Hide chats (⌘B)"
                : "Chat"
            }
            data-active={activePage === "chat" && !openArtifact ? "true" : "false"}
            onClick={() => {
              if (activePage === "chat" && !openArtifact) {
                toggleSidebarCollapsed();
              } else {
                setActivePage("chat");
                setOpenArtifactId(null);
              }
            }}
          >
            <ThreadGlassIcon size={21} />
          </button>

          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Search (⌘K)"
            title="Search (⌘K)"
            data-active={searchOpen ? "true" : "false"}
            onClick={() => setSearchOpen(true)}
          >
            <SearchGlassIcon size={20} />
          </button>

          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Scheduled tasks"
            title="Scheduled tasks"
            data-active={activePage === "schedules" ? "true" : "false"}
            onClick={() => {
              setInspectorOpen(false);
              setOpenArtifactId(null);
              setActivePage("schedules");
            }}
          >
            <TasksCheckGlassIcon size={20} />
            {activeScheduleCount > 0 ? (
              <span className="karli-rail-dot" aria-hidden="true" />
            ) : null}
          </button>

          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Spaces & Library"
            title="Spaces & Library"
            data-active={activePage === "library" ? "true" : "false"}
            onClick={() => {
              setInspectorOpen(false);
              setOpenArtifactId(null);
              setLibraryOpenCreator(false);
              setActivePage("library");
            }}
          >
            <LibraryGridGlassIcon size={20} />
          </button>

          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Connect apps"
            title={
              connectedAppsCount > 0
                ? `Connect apps (${connectedAppsCount} connected)`
                : "Connect apps"
            }
            data-active={activePage === "apps" ? "true" : "false"}
            onClick={() => {
              setInspectorOpen(false);
              setOpenArtifactId(null);
              setActivePage("apps");
            }}
          >
            <PluginsGlassIcon size={20} />
          </button>

          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Karli's Computer"
            title="Karli's Computer"
            data-active={computerModalOpen ? "true" : "false"}
            onClick={() => setComputerModalOpen(true)}
          >
            <DesktopGlassIcon size={20} />
          </button>

          <div className="karli-rail-divider" role="separator" />

          {recentRailArtifacts.map((art) => {
            const cat = inferArtifactCategory(art);
            const isOpenNow = openArtifact?.id === art.id;
            return (
              <button
                key={art.id}
                type="button"
                className="karli-rail-space-btn"
                title={art.title}
                aria-label={`Open ${art.title}`}
                data-active={isOpenNow ? "true" : "false"}
                onClick={() => handleOpenArtifactFullScreen(art, "split")}
              >
                {renderCategoryIcon(cat, 17)}
              </button>
            );
          })}

          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Create a space"
            title="Create a space or artifact"
            onClick={() => {
              setInspectorOpen(false);
              setOpenArtifactId(null);
              setLibraryCategory("all");
              setLibraryTab("all");
              setLibraryOpenCreator(true);
              setActivePage("library");
            }}
          >
            <PlusSquareGlassIcon size={20} />
          </button>
        </div>

        <div className="karli-rail-footer">
          <button
            type="button"
            className="karli-rail-btn"
            aria-label="Get the iOS App"
            title="Get the iOS App"
            data-active={channelsOpen ? "true" : "false"}
            onClick={() => setChannelsOpen(true)}
          >
            <IosAppGlassIcon size={20} />
          </button>

          <AccountModal
            variant="rail-menu"
            userName={auth.displayName}
            userEmail={auth.email}
            userInitials={auth.initials}
            hostName={hostName}
            isConnected={isConnected}
            onOpenSettings={() => openSettingsModal("general")}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onOpenIosApp={() => setChannelsOpen(true)}
            onSignOut={() => {
              lastTunnelTokenRef.current = null;
              onExitBypassMode();
              disconnectChannel()
                .catch(() => undefined)
                .finally(() => {
                  auth.signOut().catch(() => undefined);
                });
            }}
          />
        </div>
      </nav>

      {/* Layer 2: Collapsible Secondary Context Sidebar (adapts per active page, exact Muse pattern) */}
      <aside
        className="karli-context-sidebar"
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        aria-hidden={sidebarCollapsed}
      >
        {activePage === "chat" ? (
          <>
            <div className="karli-context-top">
              <div className="karli-muse-search-pill">
                <SearchGlassIcon size={14} />
                <input
                  type="search"
                  value={sidebarSearch}
                  onChange={(e) => setSidebarSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !sidebarSearch.trim()) {
                      setSearchOpen(true);
                    }
                  }}
                  placeholder="Search"
                  aria-label="Search chats"
                />
              </div>

              <div
                className="karli-side-options-wrap"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  aria-label="Side chat options"
                  title="Options"
                  className="karli-glass-icon-btn"
                  onClick={() => setSideChatOptionsOpen((prev) => !prev)}
                >
                  <MoreDotsGlassIcon size={16} />
                </button>
                {sideChatOptionsOpen ? (
                  <div className="karli-side-options-popover" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="karli-chat-context-item"
                      onClick={() => {
                        setSideChatOptionsOpen(false);
                        setActivePage("chat");
                        setOpenArtifactId(null);
                        createThread(modelSettings.primary.driver);
                      }}
                    >
                      <PlusGlassIcon size={14} />
                      <span>New side chat</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="karli-chat-context-item"
                      onClick={() => {
                        setSideChatOptionsOpen(false);
                        setArchivedExpanded((prev) => !prev);
                      }}
                    >
                      <ArchiveGlassIcon size={14} />
                      <span>
                        {archivedExpanded
                          ? "Hide archived chats"
                          : `Show archived (${archivedThreads.length})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="karli-chat-context-item"
                      onClick={() => {
                        setSideChatOptionsOpen(false);
                        toggleSidebarCollapsed();
                      }}
                    >
                      <SidebarToggleGlassIcon size={14} />
                      <span>Hide panel</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="karli-context-scroll">
              {mainThread ? (
                <button
                  type="button"
                  className="karli-muse-chat-row karli-muse-main-chat-row"
                  data-active={
                    activePage === "chat" && !openArtifact && isMainChatActive
                      ? "true"
                      : "false"
                  }
                  onClick={() => {
                    setActivePage("chat");
                    setActiveModal("none");
                    setActiveThreadId(mainThread.id);
                    setOpenArtifactId(null);
                  }}
                >
                  <span className="karli-muse-chat-row-label">Main chat</span>
                </button>
              ) : null}

              {/* Channels Section */}
              <div className="karli-context-section">
                <button
                  type="button"
                  className="karli-context-section-toggle"
                  aria-expanded={channelsSectionOpen}
                  onClick={() => setChannelsSectionOpen((prev) => !prev)}
                >
                  <span>Channels</span>
                </button>
                {channelsSectionOpen ? (
                  <div className="karli-context-section-list">
                    <button
                      type="button"
                      className="karli-muse-channel-row"
                      onClick={() => setChannelsOpen(true)}
                    >
                      <span className="karli-muse-channel-icon">
                        <IosAppGlassIcon size={15} />
                      </span>
                      <span className="karli-muse-chat-row-label">iOS Companion</span>
                      <span
                        className="karli-dot"
                        data-online={channelStatus?.connected ? "true" : "false"}
                        title={channelStatus?.connected ? "Connected" : "Not paired"}
                      />
                    </button>
                    <button
                      type="button"
                      className="karli-muse-channel-row"
                      onClick={() => setComputerModalOpen(true)}
                    >
                      <span className="karli-muse-channel-icon">
                        <DesktopGlassIcon size={15} />
                      </span>
                      <span className="karli-muse-chat-row-label">
                        {characterName}&apos;s Computer
                      </span>
                      <span
                        className="karli-dot"
                        data-online={
                          computerStatus?.state === "running" ||
                          computerStatus?.mode === "host-desktop"
                            ? "true"
                            : "false"
                        }
                      />
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Side Chats Section */}
              <div className="karli-context-section">
                <div className="karli-context-section-head">
                  <button
                    type="button"
                    className="karli-context-section-toggle"
                    aria-expanded={sideChatsOpen}
                    onClick={() => setSideChatsOpen((prev) => !prev)}
                  >
                    <span>Side chats</span>
                  </button>
                  <button
                    type="button"
                    aria-label="New side chat"
                    title="New side chat (⌘N)"
                    className="karli-context-inline-add"
                    onClick={() => {
                      setActivePage("chat");
                      setActiveModal("none");
                      setOpenArtifactId(null);
                      setSideChatsOpen(true);
                      createThread(modelSettings.primary.driver);
                    }}
                  >
                    <PlusGlassIcon size={14} />
                  </button>
                </div>

                {sideChatsOpen ? (
                  <div className="karli-context-section-list">
                    {filteredSideThreads.length === 0 ? (
                      <div className="karli-context-empty-hint">
                        {sidebarSearch.trim()
                          ? "No matching chats"
                          : "Separate topics when you want a focused thread."}
                      </div>
                    ) : (
                      filteredSideThreads.map(renderSidebarThreadRow)
                    )}
                    {archivedExpanded && archivedThreads.length > 0 ? (
                      <>
                        <div className="karli-context-sublabel">Archived</div>
                        {archivedThreads.map(renderSidebarThreadRow)}
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </>
        ) : activePage === "library" ? (
          <>
            <div className="karli-context-top">
              <div className="karli-muse-search-pill">
                <SearchGlassIcon size={14} />
                <input
                  type="search"
                  value={librarySearch}
                  onChange={(e) => setLibrarySearch(e.target.value)}
                  placeholder="Search"
                  aria-label="Search spaces and artifacts"
                />
              </div>
            </div>
            <div className="karli-context-scroll">
              <div className="karli-context-section">
                <div className="karli-context-static-label">Files</div>
                <div className="karli-context-section-list">
                  <button
                    type="button"
                    className="karli-muse-nav-row"
                    data-active={libraryCategory === "all" && libraryTab === "all" ? "true" : "false"}
                    onClick={() => {
                      setLibraryCategory("all");
                      setLibraryTab("all");
                    }}
                  >
                    <LibraryGridGlassIcon size={16} />
                    <span>All spaces</span>
                    <span className="karli-context-row-count">{allArtifacts.length}</span>
                  </button>
                  {ARTIFACT_TEMPLATE_CATALOG.filter((t) => t.category !== "design-system").map(
                    (tpl) => {
                      const count = allArtifacts.filter(
                        (a) => inferArtifactCategory(a) === tpl.category,
                      ).length;
                      return (
                        <button
                          key={tpl.category}
                          type="button"
                          className="karli-muse-nav-row"
                          data-active={libraryCategory === tpl.category ? "true" : "false"}
                          onClick={() => {
                            setLibraryCategory(tpl.category);
                            setLibraryTab("all");
                          }}
                        >
                          {renderCategoryIcon(tpl.category, 16)}
                          <span>{tpl.label}</span>
                          {count > 0 ? (
                            <span className="karli-context-row-count">{count}</span>
                          ) : null}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>

              <div className="karli-context-section">
                <div className="karli-context-static-label">Access</div>
                <div className="karli-context-section-list">
                  <button
                    type="button"
                    className="karli-muse-nav-row"
                    data-active={libraryTab === "yours" ? "true" : "false"}
                    onClick={() => {
                      setLibraryCategory("all");
                      setLibraryTab("yours");
                    }}
                  >
                    <span>Personal only</span>
                  </button>
                  <button
                    type="button"
                    className="karli-muse-nav-row"
                    data-active={libraryTab === "shared" ? "true" : "false"}
                    onClick={() => {
                      setLibraryCategory("all");
                      setLibraryTab("shared");
                    }}
                  >
                    <span>Team &amp; Shared</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : activePage === "schedules" ? (
          <>
            <div className="karli-context-top">
              <div className="karli-context-page-heading">Scheduled tasks</div>
            </div>
            <div className="karli-context-scroll">
              <div className="karli-context-section-list">
                {(
                  [
                    { id: "all", label: "All tasks", count: schedules.length },
                    { id: "active", label: "Active", count: activeScheduleCount },
                    {
                      id: "paused",
                      label: "Paused",
                      count: schedules.length - activeScheduleCount,
                    },
                    { id: "templates", label: "Templates", count: 4 },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="karli-muse-nav-row"
                    data-active={schedulesFilter === item.id ? "true" : "false"}
                    onClick={() => setSchedulesFilter(item.id)}
                  >
                    <span>{item.label}</span>
                    {item.count > 0 ? (
                      <span className="karli-context-row-count">{item.count}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="karli-context-top">
              <div className="karli-context-page-heading">Connect apps</div>
            </div>
            <div className="karli-context-scroll">
              <div className="karli-context-section-list">
                {(
                  [
                    { id: "all", label: "All apps" },
                    { id: "mac", label: "This Mac" },
                    { id: "productivity", label: "Productivity" },
                    { id: "communication", label: "Communication" },
                    { id: "developer-tools", label: "Developer tools" },
                    { id: "design-media", label: "Design & media" },
                    { id: "automation", label: "Automation" },
                    { id: "password-managers", label: "Password managers" },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className="karli-muse-nav-row"
                    data-active={
                      !appsOnlyConnected && appsCategory === cat.id ? "true" : "false"
                    }
                    onClick={() => {
                      setAppsOnlyConnected(false);
                      setAppsCategory(cat.id);
                    }}
                  >
                    <span>{cat.label}</span>
                  </button>
                ))}
                <div className="karli-context-divider" />
                <button
                  type="button"
                  className="karli-muse-nav-row"
                  data-active={appsOnlyConnected ? "true" : "false"}
                  onClick={() => {
                    setAppsCategory("all");
                    setAppsOnlyConnected((prev) => !prev);
                  }}
                >
                  <span>Connected</span>
                  <span className="karli-context-row-count">{connectedAppsCount}</span>
                </button>
              </div>
            </div>
          </>
        )}

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuenow={sidebarWidth}
          title="Drag to resize panel (double-click to reset)"
          className="karli-sidebar-resizer"
          data-resizing={isSidebarResizing ? "true" : "false"}
          onPointerDown={handleSidebarResizePointerDown}
          onDoubleClick={resetSidebarWidth}
        />
      </aside>

      <main className="karli-main">
        {activePage === "library" ? (
          <ArtifactsPage
            artifacts={allArtifacts}
            teams={allTeams}
            collaboratorsByArtifact={snapshot.collaboratorsByArtifact}
            daemonUrl={daemonUrl}
            currentUserName={currentUserName}
            externalCategory={libraryCategory}
            externalTab={libraryTab}
            externalQuery={librarySearch}
            initialCreatorOpen={libraryOpenCreator}
            onOpenArtifact={handleOpenArtifactFullScreen}
            onOpenMultipleArtifacts={handleOpenMultipleArtifacts}
            onLaunchNewArtifactChat={handleLaunchNewArtifactChat}
            onCreateInstantArtifacts={handleCreateInstantArtifacts}
            onCreateWithKarli={handleCreateWithKarli}
            onDuplicateArtifact={async (artifactId) => {
              const copy = await duplicateArtifact(artifactId);
              if (copy) handleOpenArtifactFullScreen(copy, "split");
            }}
            onDeleteArtifact={async (artifactId) => {
              handleCloseArtifactTab(artifactId);
              await deleteArtifact(artifactId);
            }}
            onCreateTeam={createTeam}
            onJoinTeam={joinTeam}
            onAddTeamMember={addTeamMember}
            onRemoveTeamMember={removeTeamMember}
            onDeleteTeam={deleteTeam}
          />
        ) : activePage === "schedules" ? (
          <SchedulesPage
            schedules={schedules}
            activeThreadId={activeThreadId}
            externalFilter={schedulesFilter}
            onCreate={createSchedule}
            onToggle={toggleSchedule}
            onRunNow={runScheduleNow}
            onDelete={deleteSchedule}
          />
        ) : activePage === "apps" ? (
          <ConnectAppsModal
            open
            embedded
            externalCategory={appsCategory}
            externalOnlyConnected={appsOnlyConnected}
            onOpenChange={(open) => {
              if (!open) setActivePage("chat");
            }}
            plugins={plugins}
            catalog={pluginCatalog}
            composioReady={composioReady}
            composioManagedByEnv={composioManagedByEnv}
            onTestMacConnector={testMacConnector}
            onSavePlugin={savePlugin}
            onConnectViaComposio={connectViaComposio}
            onTogglePlugin={togglePlugin}
            onDeletePlugin={deletePlugin}
            onTrySkillInChat={(prompt) => {
              const targetId = activeThreadId ?? mainThread?.id;
              setActivePage("chat");
              if (targetId) {
                sendPrompt(targetId, prompt, activeThread?.activeDriver);
              }
            }}
          />
        ) : openArtifact && activeThreadId && artifactLayout === "full" ? (
          <ArtifactFullPageView
             key={openArtifact.id}
            artifact={openArtifact}
            artifactsById={snapshot.artifactsById}
            openArtifacts={openArtifactsList.length > 0 ? openArtifactsList : [openArtifact]}
            layout="full"
            teams={allTeams}
            collaborators={snapshot.collaboratorsByArtifact[openArtifact.id] ?? []}
            comments={snapshot.commentsByArtifact[openArtifact.id] ?? []}
            daemonUrl={daemonUrl}
            currentUserName={currentUserName}
            participantId={desktopParticipantId}
            threadEvents={rawEvents}
            streamingText={streamingText}
            isKarliWorking={isKarliWorking}
            isConnected={isConnected}
            fetchVersions={fetchArtifactVersions}
            fetchComments={fetchArtifactComments}
            onStateChange={(artifactId, uiState) =>
              updateArtifactState(activeThreadId, artifactId, uiState)
            }
            onSaveSource={(artifactId, sourceCode, title) =>
              updateArtifactSource(activeThreadId, artifactId, { sourceCode, title })
            }
            onRestoreVersion={restoreArtifactVersion}
            onUpdateMeta={updateArtifactMeta}
            onAddComment={addArtifactComment}
            onUpdateComment={updateArtifactComment}
            onToggleResolveComment={toggleResolveArtifactComment}
            onDeleteComment={deleteArtifactComment}
            onCreateTeam={createTeam}
            onJoinRoom={joinArtifactRoom}
            onLeaveRoom={leaveArtifactRoom}
            onPresenceUpdate={sendArtifactPresence}
            onSelectTab={(id) => setOpenArtifactId(id)}
            onCloseTab={handleCloseArtifactTab}
            onDuplicateArtifact={handleDuplicateArtifact}
            onDeleteArtifact={handleDeleteArtifact}
            onQuickCreateArtifact={handleQuickCreateArtifactTab}
            onToggleLayout={() => setArtifactLayout("split")}
            onSendToKarli={(text, attachments) => {
              const homeId = mainThread?.id ?? activeThreadId;
              if (!homeId) return;
              sendPrompt(
                homeId,
                text,
                mainThread?.activeDriver ?? activeThread?.activeDriver,
                attachments,
              );
            }}
            onUploadAttachment={uploadAttachment}
            onClose={() => setOpenArtifactId(null)}
          />
        ) : openArtifact && activeThreadId && artifactLayout === "split" ? (
          <div
            ref={splitContainerRef}
            className="karli-claude-split"
            data-resizing={isSplitResizing ? "true" : "false"}
          >
            <div
              className="karli-claude-split-chat"
              style={{ width: `${splitPercent}%` }}
            >
              {chatPane}
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize artifact pane"
              className="karli-claude-split-resizer"
              onPointerDown={handleSplitResizePointerDown}
              onDoubleClick={() => setSplitPercent(46)}
            />
            <div className="karli-claude-split-artifact">
              <ArtifactFullPageView
                key={openArtifact.id}
                artifact={openArtifact}
                artifactsById={snapshot.artifactsById}
                openArtifacts={
                  openArtifactsList.length > 0 ? openArtifactsList : [openArtifact]
                }
                layout="split"
                teams={allTeams}
                collaborators={snapshot.collaboratorsByArtifact[openArtifact.id] ?? []}
                comments={snapshot.commentsByArtifact[openArtifact.id] ?? []}
                daemonUrl={daemonUrl}
                currentUserName={currentUserName}
                participantId={desktopParticipantId}
                threadEvents={rawEvents}
                streamingText={streamingText}
                isKarliWorking={isKarliWorking}
                isConnected={isConnected}
                fetchVersions={fetchArtifactVersions}
                fetchComments={fetchArtifactComments}
                onStateChange={(artifactId, uiState) =>
                  updateArtifactState(activeThreadId, artifactId, uiState)
                }
                onSaveSource={(artifactId, sourceCode, title) =>
                  updateArtifactSource(activeThreadId, artifactId, { sourceCode, title })
                }
                onRestoreVersion={restoreArtifactVersion}
                onUpdateMeta={updateArtifactMeta}
                onAddComment={addArtifactComment}
            onUpdateComment={updateArtifactComment}
                onToggleResolveComment={toggleResolveArtifactComment}
                onDeleteComment={deleteArtifactComment}
                onCreateTeam={createTeam}
                onJoinRoom={joinArtifactRoom}
                onLeaveRoom={leaveArtifactRoom}
                onPresenceUpdate={sendArtifactPresence}
                onSelectTab={(id) => setOpenArtifactId(id)}
                onCloseTab={handleCloseArtifactTab}
                onDuplicateArtifact={handleDuplicateArtifact}
                onDeleteArtifact={handleDeleteArtifact}
                onQuickCreateArtifact={handleQuickCreateArtifactTab}
                onToggleLayout={() => setArtifactLayout("full")}
                onSendToKarli={(text, attachments) => {
                  const homeId = mainThread?.id ?? activeThreadId;
                  if (!homeId) return;
                  sendPrompt(
                    homeId,
                    text,
                    mainThread?.activeDriver ?? activeThread?.activeDriver,
                    attachments,
                  );
                }}
                onUploadAttachment={uploadAttachment}
                onClose={() => setOpenArtifactId(null)}
              />
            </div>
          </div>
        ) : (
          <div className="karli-chat-with-inspector">
            <div className="karli-chat-primary-col">{chatPane}</div>
            {inspectorOpen ? (
              <KarliInspectorPanel
                hostName={hostName}
                activeSandboxTier={activeSandboxTier}
                computerStatus={computerStatus}
                isConnected={isConnected}
                detectedAgents={detectedAgents}
                modelSettings={modelSettings}
                schedules={schedules}
                artifacts={allArtifacts}
                skills={skills}
                approvals={approvals}
                memoryFiles={memoryFiles}
                recentEvents={rawEvents}
                activeThread={activeThread}
                avatar={displayAvatar}
                avatarState={avatarState}
                activityLabel={activeActivity.state === "running" ? activeActivity.label : undefined}
                daemonUrl={daemonUrl}
                characterName={characterName}
                onPetAvatar={() => triggerCelebrate(2400)}
                onToggleSchedule={toggleSchedule}
                onResolveApproval={resolveApproval}
                onSelectThread={(threadId) => {
                  setActivePage("chat");
                  setActiveModal("none");
                  setOpenArtifactId(null);
                  setActiveThreadId(threadId);
                }}
                onOpenArtifact={(art) => handleOpenArtifactFullScreen(art, "split")}
                onOpenComputerModal={() => setComputerModalOpen(true)}
                onOpenSchedulesPage={() => {
                  setInspectorOpen(false);
                  setActivePage("schedules");
                }}
                onOpenCharacterSettings={() => openSettingsModal("character")}
                onOpenSettings={() => {
                  setInspectorOpen(false);
                  openSettingsModal("models");
                }}
                onRefreshMemory={refreshMemory}
                onSaveMemoryFile={saveMemoryFile}
                onCompactThread={compactThread}
                onRefreshSkills={refreshSkills}
                onSaveSkill={saveSkill}
                onDeleteSkill={deleteSkill}
                onAskCreateSkill={() => {
                  setInspectorOpen(false);
                  if (activeThreadId) {
                    sendPrompt(
                      activeThreadId,
                      "Create a new reusable Karli skill via karli_skill_save for my daily workflow.",
                      activeThread?.activeDriver,
                    );
                  }
                }}
                onClose={() => setInspectorOpen(false)}
              />
            ) : null}
          </div>
        )}
      </main>

      {/* Large Unified Modals (Settings, Connect Apps / Plugins, Artifacts, Scheduled Tasks) */}
      <SettingsModal
        open={activeModal === "settings"}
        onOpenChange={(open) => setActiveModal(open ? "settings" : "none")}
        initialSection={settingsSection}
        userName={auth.displayName}
        userInitials={auth.initials}
        appearance={appearance}
        onUpdateAppearance={updateAppearance}
        onResetAppearance={resetAppearance}
        modelSettings={modelSettings}
        detectedAgents={detectedAgents}
        hostName={hostName}
        activeSandboxTier={activeSandboxTier}
        isConnected={isConnected}
        schedulesCount={schedules.length}
        pluginsCount={plugins.filter((p) => p.enabled && !BUILT_IN_PLUGIN_SLUGS.has(p.slug)).length}
        computerStatus={computerStatus}
        secrets={secrets}
        secretStorageBackend={secretStorageBackend}
        channelStatus={channelStatus}
        onSaveModelSettings={saveModelSettings}
        onRefreshAgents={refreshAgents}
        onSetComputerMode={setComputerMode}
        onOpenComputerModal={() => setComputerModalOpen(true)}
        onSaveSecret={saveSecret}
        onRevealSecret={revealSecret}
        onDeleteSecret={deleteSecret}
        onOpenPluginsPage={() => {
          setActiveModal("none");
          setOpenArtifactId(null);
          setActivePage("apps");
        }}
        onOpenSchedulesPage={() => {
          setActiveModal("none");
          setOpenArtifactId(null);
          setActivePage("schedules");
        }}
        onOpenChannelsDialog={() => setChannelsOpen(true)}
        daemonUrl={daemonUrl}
        daemonEndpointConfig={daemonEndpointConfig}
        onSaveDaemonEndpointConfig={updateDaemonEndpointConfig}
        onTestDaemonEndpoint={testDaemonEndpoint}
        avatars={avatars}
      />

      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
      />

      <ComputerModal
        open={computerModalOpen}
        onOpenChange={(open) => setComputerModalOpen(open)}
        status={computerStatus}
        signInRequest={pendingSignInRequest}
        onCompleteSignIn={completeComputerSignIn}
        onCancelSignIn={cancelComputerSignIn}
        onSetHumanControl={setComputerHumanControl}
        onSetMode={setComputerMode}
        onStart={startComputer}
        onStop={stopComputer}
        onRestart={restartComputer}
      />

      <SecretRequestModal
        request={pendingSecretRequest}
        onSubmit={saveSecret}
        onCancel={cancelSecretRequest}
      />

      {/* Headless Mobile Channel Dialog (opened from Account → Get the iOS App or Settings → Mobile & iOS) */}
      <div style={{ display: "none" }}>
        <ChannelsDialog
          status={channelStatus}
          open={channelsOpen}
          onOpenChange={setChannelsOpen}
          activeSession={
            auth.session && auth.user && auth.supabaseUrl && auth.supabaseAnonKey
              ? {
                  supabaseUrl: auth.supabaseUrl,
                  supabaseAnonKey: auth.supabaseAnonKey,
                  accessToken: auth.session.access_token,
                  refreshToken: auth.session.refresh_token,
                  userId: auth.user.id,
                  email: auth.email,
                }
              : null
          }
          onConnect={connectChannel}
          onDisconnect={disconnectChannel}
        />
      </div>

      <SearchPaletteModal
        open={searchOpen}
        onOpenChange={setSearchOpen}
        mainThread={mainThread}
        sessionThreads={sessionThreads}
        artifacts={allArtifacts}
        schedules={schedules}
        getThreadTint={getThreadTint}
        onSelectThread={(threadId) => {
          setOpenArtifactId(null);
          setActiveModal("none");
          setActivePage("chat");
          setActiveThreadId(threadId);
        }}
        onSelectArtifact={handleOpenArtifactFullScreen}
        onNavigatePage={(page) => {
          if (page === "settings") {
            openSettingsModal("appearance");
            return;
          }
          if (page === "artifacts") {
            setOpenArtifactId(null);
            setActiveModal("none");
            setActivePage("library");
            return;
          }
          if (page === "schedules") {
            setOpenArtifactId(null);
            setActiveModal("none");
            setActivePage("schedules");
            return;
          }
          setActiveModal("none");
          setActivePage("chat");
          setOpenArtifactId(null);
        }}
        onCreateNewChat={() => {
          setOpenArtifactId(null);
          setActiveModal("none");
          setActivePage("chat");
          createThread(modelSettings.primary.driver);
        }}
      />

      {/* Right-click Chat Context Menu (Rename, Pin, Archive, Delete) */}
      {chatContextMenu && contextMenuThread ? (
        <div
          role="menu"
          aria-label={`Actions for ${contextMenuThread.title}`}
          className="karli-chat-context-menu"
          style={{ left: chatContextMenu.x, top: chatContextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            className="karli-chat-context-item"
            onClick={() => handleStartRename(contextMenuThread)}
          >
            <RenameGlassIcon size={14} />
            <span>Rename</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="karli-chat-context-item"
            onClick={() => handleTogglePinChat(contextMenuThread).catch(() => undefined)}
          >
            <PinGlassIcon size={14} filled={Boolean(contextMenuThread.pinned)} />
            <span>{contextMenuThread.pinned ? "Unpin" : "Pin"}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="karli-chat-context-item"
            onClick={() =>
              handleToggleArchiveChat(contextMenuThread).catch(() => undefined)
            }
          >
            <ArchiveGlassIcon size={14} />
            <span>{contextMenuThread.archived ? "Unarchive" : "Archive"}</span>
          </button>

          <div className="karli-chat-context-sep" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="karli-chat-context-item karli-chat-context-item-danger"
            onClick={() => handleDeleteChat(contextMenuThread).catch(() => undefined)}
          >
            <TrashGlassIcon size={14} />
            <span>Delete</span>
          </button>
        </div>
      ) : null}

      {/* Rename Chat Dialog (used when sidebar is collapsed) */}
      <Dialog
        open={Boolean(renameModalThread)}
        onOpenChange={(open) => {
          if (!open) setRenameModalThread(null);
        }}
      >
        <DialogBackdrop className="karli-dialog-backdrop" />
        <DialogContent className="karli-dialog-content karli-rename-dialog">
          <div className="karli-dialog-header">
            <DialogTitle className="karli-dialog-title">Rename chat</DialogTitle>
            <DialogClose
              aria-label="Close rename dialog"
              className="karli-glass-icon-btn"
              onClick={() => setRenameModalThread(null)}
            >
              <CloseGlassIcon size={15} />
            </DialogClose>
          </div>
          <form
            className="karli-schedule-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!renameModalThread) return;
              handleCommitRename(renameModalThread.id, renameDraft).catch(
                () => undefined,
              );
            }}
          >
            <Input
              aria-label="Chat name"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder="Enter chat name…"
              className="karli-input"
              autoFocus
              required
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button
                type="button"
                className="karli-glass-btn karli-glass-pill"
                onClick={() => setRenameModalThread(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!renameDraft.trim()}
                className="karli-glass-primary-btn karli-glass-pill"
              >
                Save name
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

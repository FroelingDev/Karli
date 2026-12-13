import type {
  Artifact,
  ArtifactCollaborator,
  ArtifactComment,
  Avatar,
  KarliEvent,
  ChannelMessage,
  Host,
  Space,
  Team,
  Thread,
} from "@karli/protocol";

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";

export interface PendingApproval {
  requestId: string;
  threadId: string;
  title: string;
  command: string;
  risk: "low" | "medium" | "high";
  createdAt: string;
}

export interface ThreadActivityStatus {
  label: string;
  state: "idle" | "running" | "failed";
  toolName?: string;
}

export interface KarliStateSnapshot {
  connectionState: ConnectionState;
  hosts: Record<string, Host>;
  threads: Record<string, Thread>;
  teams: Record<string, Team>;
  spaces: Record<string, Space>;
  eventsByThread: Record<string, KarliEvent[]>;
  streamingByThread: Record<string, string>;
  activityByThread: Record<string, ThreadActivityStatus>;
  artifactsById: Record<string, Artifact>;
  collaboratorsByArtifact: Record<string, ArtifactCollaborator[]>;
  commentsByArtifact: Record<string, ArtifactComment[]>;
  pendingApprovals: Record<string, PendingApproval>;
  /** Avatar packs pushed by the daemon via avatar_update. */
  avatarsById: Record<string, Avatar>;
}

type Listener = () => void;

function humanizeToolActivity(toolName: string, rawLabel: string): string {
  const lowerTool = toolName.toLowerCase();
  const lowerLabel = rawLabel.toLowerCase();

  if (lowerTool === "turn" && lowerLabel === "ready") return "Ready";
  if (lowerTool.includes("think") || lowerLabel.includes("thinking")) {
    return "Active thinking…";
  }
  if (lowerTool.includes("plan") || lowerLabel.includes("plan") || lowerTool.includes("steps")) {
    return "Writing plan…";
  }
  if (lowerTool.includes("artifact") || lowerLabel.includes("artifact")) {
    return "Creating artifact…";
  }
  if (
    lowerTool.includes("browse") ||
    lowerTool.includes("web") ||
    lowerTool.includes("fetch") ||
    lowerLabel.includes("browsing")
  ) {
    return "Browsing…";
  }
  if (lowerTool.includes("memory") || lowerLabel.includes("memory")) {
    return "Checking memory…";
  }
  if (
    lowerTool.includes("exec") ||
    lowerTool.includes("command") ||
    lowerTool.includes("shell")
  ) {
    return "Running command…";
  }
  if (lowerTool.includes("edit") || lowerTool.includes("write_file")) {
    return "Editing files…";
  }
  if (lowerTool.includes("read") || lowerTool.includes("search") || lowerTool.includes("list")) {
    return "Reading workspace…";
  }
  if (lowerTool.includes("schedule")) {
    return "Updating schedule…";
  }
  if (lowerTool.includes("subagent")) {
    return "Coordinating subagent…";
  }
  return rawLabel || "Working…";
}

/**
 * Framework-agnostic reactive store for Karli clients (Desktop & Mobile).
 * Compatible directly with React's `useSyncExternalStore(store.subscribe, store.getSnapshot)`.
 */
export class KarliStore {
  private state: KarliStateSnapshot = {
    connectionState: "disconnected",
    hosts: {},
    threads: {},
    teams: {},
    spaces: {},
    eventsByThread: {},
    streamingByThread: {},
    activityByThread: {},
    artifactsById: {},
    collaboratorsByArtifact: {},
    commentsByArtifact: {},
    pendingApprovals: {},
    avatarsById: {},
  };

  private readonly listeners = new Set<Listener>();

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): KarliStateSnapshot => this.state;

  private emit(next: KarliStateSnapshot): void {
    this.state = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  setConnectionState(connectionState: ConnectionState): void {
    if (this.state.connectionState === connectionState) return;
    this.emit({ ...this.state, connectionState });
  }

  upsertHost(host: Host): void {
    this.emit({
      ...this.state,
      hosts: {
        ...this.state.hosts,
        [host.id]: host,
      },
    });
  }

  setHostOnline(hostId: string, online: boolean): void {
    const existing = this.state.hosts[hostId];
    if (!existing || existing.online === online) return;
    this.emit({
      ...this.state,
      hosts: {
        ...this.state.hosts,
        [hostId]: { ...existing, online },
      },
    });
  }

  upsertThread(thread: Thread): void {
    this.emit({
      ...this.state,
      threads: {
        ...this.state.threads,
        [thread.id]: thread,
      },
    });
  }

  removeThread(threadId: string): void {
    if (!this.state.threads[threadId]) return;
    const nextThreads = { ...this.state.threads };
    delete nextThreads[threadId];
    const nextEvents = { ...this.state.eventsByThread };
    delete nextEvents[threadId];
    const nextStreaming = { ...this.state.streamingByThread };
    delete nextStreaming[threadId];
    const nextActivity = { ...this.state.activityByThread };
    delete nextActivity[threadId];
    this.emit({
      ...this.state,
      threads: nextThreads,
      eventsByThread: nextEvents,
      streamingByThread: nextStreaming,
      activityByThread: nextActivity,
    });
  }

  upsertArtifact(artifact: Artifact): void {
    this.emit({
      ...this.state,
      artifactsById: {
        ...this.state.artifactsById,
        [artifact.id]: artifact,
      },
    });
  }

  removeArtifact(artifactId: string): void {
    if (!this.state.artifactsById[artifactId]) return;
    const nextArtifacts = { ...this.state.artifactsById };
    delete nextArtifacts[artifactId];
    const nextCollab = { ...this.state.collaboratorsByArtifact };
    delete nextCollab[artifactId];
    const nextComments = { ...this.state.commentsByArtifact };
    delete nextComments[artifactId];
    this.emit({
      ...this.state,
      artifactsById: nextArtifacts,
      collaboratorsByArtifact: nextCollab,
      commentsByArtifact: nextComments,
    });
  }

  setTeams(teams: Team[]): void {
    const nextTeams: Record<string, Team> = {};
    for (const team of teams) {
      nextTeams[team.id] = team;
    }
    this.emit({
      ...this.state,
      teams: nextTeams,
    });
  }

  setSpaces(spaces: Space[]): void {
    const nextSpaces: Record<string, Space> = {};
    for (const space of spaces) {
      nextSpaces[space.id] = space;
    }
    this.emit({
      ...this.state,
      spaces: nextSpaces,
    });
  }

  upsertSpace(space: Space): void {
    this.emit({
      ...this.state,
      spaces: {
        ...this.state.spaces,
        [space.id]: space,
      },
    });
  }

  removeSpace(spaceId: string): void {
    if (!this.state.spaces[spaceId]) return;
    const nextSpaces = { ...this.state.spaces };
    delete nextSpaces[spaceId];
    this.emit({
      ...this.state,
      spaces: nextSpaces,
    });
  }

  setArtifactComments(artifactId: string, comments: ArtifactComment[]): void {
    this.emit({
      ...this.state,
      commentsByArtifact: {
        ...this.state.commentsByArtifact,
        [artifactId]: comments,
      },
    });
  }

  getLastSeq(threadId: string): number {
    const events = this.state.eventsByThread[threadId];
    if (!events || events.length === 0) return 0;
    return events[events.length - 1]!.seq;
  }

  applyEvent(event: KarliEvent, options: { isReplay?: boolean } = {}): void {
    const existing = this.state.eventsByThread[event.threadId] ?? [];
    if (existing.some((e) => e.seq === event.seq || e.id === event.id)) {
      return;
    }

    const updatedEvents = [...existing, event].sort((a, b) => a.seq - b.seq);
    const nextStreaming = { ...this.state.streamingByThread };
    const nextActivity = { ...this.state.activityByThread };
    const nextArtifacts = { ...this.state.artifactsById };
    const nextApprovals = { ...this.state.pendingApprovals };

    if (event.kind === "user_message" && !options.isReplay) {
      nextActivity[event.threadId] = {
        label: "Active thinking…",
        state: "running",
        toolName: "thinking",
      };
    } else if (event.kind === "tool_status" && !options.isReplay) {
      if (event.payload.state === "running") {
        nextActivity[event.threadId] = {
          label: humanizeToolActivity(event.payload.toolName, event.payload.label),
          state: "running",
          toolName: event.payload.toolName,
        };
      } else if (
        event.payload.toolName === "turn" ||
        event.payload.label.toLowerCase() === "ready"
      ) {
        delete nextStreaming[event.threadId];
        nextActivity[event.threadId] = {
          label: "Ready",
          state: "idle",
        };
      } else if (event.payload.state === "failed") {
        nextActivity[event.threadId] = {
          label: event.payload.label,
          state: "failed",
          toolName: event.payload.toolName,
        };
      }
    } else if (event.kind === "karli_message") {
      delete nextStreaming[event.threadId];
      // Keep the typing/working indicator active after interim multi-message updates
      // until the orchestrator emits the turn-completed `Ready` tool_status.
      if (!options.isReplay && nextActivity[event.threadId]?.toolName === "reply") {
        nextActivity[event.threadId] = {
          label: "Active thinking…",
          state: "running",
          toolName: "thinking",
        };
      }
    } else if (event.kind === "artifact_updated") {
      const incoming = event.payload.artifact;
      const current = nextArtifacts[incoming.id];
      if (!current || incoming.version >= current.version) {
        nextArtifacts[incoming.id] = incoming;
      }
      // A person's own actions (create, edit, duplicate, restore, metadata) are never Karli working;
      // only mark running when origin is explicitly "agent" or a Karli run is already active on this thread.
      if (
        !options.isReplay &&
        event.payload.origin !== "user" &&
        (event.payload.origin === "agent" || nextActivity[event.threadId]?.state === "running")
      ) {
        nextActivity[event.threadId] = {
          label: "Creating artifact…",
          state: "running",
          toolName: "artifact",
        };
      }
    } else if (event.kind === "system_notice" && event.payload.level === "error") {
      delete nextStreaming[event.threadId];
      if (!options.isReplay) {
        nextActivity[event.threadId] = {
          label: "Ready",
          state: "idle",
        };
      }
    } else if (event.kind === "approval_request") {
      nextApprovals[event.payload.requestId] = {
        requestId: event.payload.requestId,
        threadId: event.threadId,
        title: event.payload.title,
        command: event.payload.command,
        risk: event.payload.risk,
        createdAt: event.createdAt,
      };
    } else if (event.kind === "approval_response") {
      delete nextApprovals[event.payload.requestId];
    }

    const thread = this.state.threads[event.threadId];
    const nextThreads = thread
      ? {
          ...this.state.threads,
          [thread.id]: {
            ...thread,
            lastSeq: Math.max(thread.lastSeq, event.seq),
            updatedAt: event.createdAt,
          },
        }
      : this.state.threads;

    this.emit({
      ...this.state,
      threads: nextThreads,
      eventsByThread: {
        ...this.state.eventsByThread,
        [event.threadId]: updatedEvents,
      },
      streamingByThread: nextStreaming,
      activityByThread: nextActivity,
      artifactsById: nextArtifacts,
      pendingApprovals: nextApprovals,
    });
  }

  applyChannelMessage(message: ChannelMessage): void {
    switch (message.type) {
      case "event":
        this.applyEvent(message.event);
        return;

      case "stream_delta": {
        const current = this.state.streamingByThread[message.threadId] ?? "";
        this.emit({
          ...this.state,
          streamingByThread: {
            ...this.state.streamingByThread,
            [message.threadId]: current + message.delta,
          },
          activityByThread: {
            ...this.state.activityByThread,
            [message.threadId]: {
              label: "Replying…",
              state: "running",
              toolName: "reply",
            },
          },
        });
        return;
      }

      case "sync_response": {
        for (const event of message.events) {
          this.applyEvent(event, { isReplay: true });
        }
        if (message.artifacts.length > 0) {
          const nextArtifacts = { ...this.state.artifactsById };
          for (const artifact of message.artifacts) {
            const existing = nextArtifacts[artifact.id];
            if (!existing || artifact.version >= existing.version) {
              nextArtifacts[artifact.id] = artifact;
            }
          }
          this.emit({ ...this.state, artifactsById: nextArtifacts });
        }
        return;
      }

      case "host_status": {
        const existing = this.state.hosts[message.hostId];
        if (!existing) return;
        this.upsertHost({
          ...existing,
          detectedAgents: message.detectedAgents,
          capabilities: message.capabilities,
          online: true,
          lastSeenAt: new Date().toISOString(),
        });
        return;
      }

      case "app_state_sync": {
        let nextState = this.state;
        let changed = false;
        if (message.threads !== undefined) {
          const nextThreads: Record<string, Thread> = {};
          for (const thread of message.threads) {
            nextThreads[thread.id] = thread;
          }
          nextState = { ...nextState, threads: nextThreads };
          changed = true;
        }
        if (message.artifacts !== undefined) {
          const nextArtifacts: Record<string, Artifact> = {};
          for (const artifact of message.artifacts) {
            nextArtifacts[artifact.id] = artifact;
          }
          nextState = { ...nextState, artifactsById: nextArtifacts };
          changed = true;
        }
        if (message.teams !== undefined) {
          const nextTeams: Record<string, Team> = {};
          for (const team of message.teams) {
            nextTeams[team.id] = team;
          }
          nextState = { ...nextState, teams: nextTeams };
          changed = true;
        }
        if (message.spaces !== undefined) {
          const nextSpaces: Record<string, Space> = {};
          for (const space of message.spaces) {
            nextSpaces[space.id] = space;
          }
          nextState = { ...nextState, spaces: nextSpaces };
          changed = true;
        }
        if (changed) {
          this.emit(nextState);
        }
        return;
      }

      case "artifact_presence": {
        this.emit({
          ...this.state,
          collaboratorsByArtifact: {
            ...this.state.collaboratorsByArtifact,
            [message.artifactId]: message.collaborators,
          },
        });
        return;
      }

      case "artifact_comments": {
        this.emit({
          ...this.state,
          commentsByArtifact: {
            ...this.state.commentsByArtifact,
            [message.artifactId]: message.comments,
          },
        });
        return;
      }

      case "artifact_deleted": {
        this.removeArtifact(message.artifactId);
        return;
      }

      case "avatar_update": {
        const avatarsById = { ...this.state.avatarsById, [message.avatar.id]: message.avatar };
        if (message.avatar.isActive) {
          for (const [id, avatar] of Object.entries(avatarsById)) {
            if (id !== message.avatar.id && avatar.isActive) {
              avatarsById[id] = { ...avatar, isActive: false };
            }
          }
        }
        this.emit({ ...this.state, avatarsById });
        return;
      }

      case "avatar_deleted": {
        if (!(message.avatarId in this.state.avatarsById)) return;
        const { [message.avatarId]: _removed, ...avatarsById } = this.state.avatarsById;
        this.emit({ ...this.state, avatarsById });
        return;
      }

      case "pong":
      case "error":
        return;
    }
  }
}

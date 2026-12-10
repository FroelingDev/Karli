import type {
  AgentDriverId,
  Artifact,
  KarliEvent,
  DetectedAgent,
} from "@karli/protocol";

export interface AgentTurnCallbacks {
  onDelta: (delta: string) => void;
  onMessage: (text: string, options?: { artifactId?: string; proactive?: boolean }) => void;
  onToolStatus: (status: {
    toolName: string;
    label: string;
    state: "running" | "completed" | "failed";
    detail?: string;
  }) => void;
  onArtifact?: (artifact: Artifact) => void;
  onNoReply?: (reason?: string) => void;
}

export interface AgentTurnContext {
  threadId: string;
  runId: string;
  prompt: string;
  model?: string;
  history: KarliEvent[];
  memoryContext: string;
  skillsContext?: string;
  threadSummary?: string | null;
  resumeSessionId?: string | null;
  onSessionId?: (sessionId: string) => void;
  workspaceDir: string;
  mcpConfigPath?: string;
  proactive?: boolean;
  signal: AbortSignal;
  callbacks: AgentTurnCallbacks;
}

export interface AgentTurnResult {
  finalText?: string;
  silent?: boolean;
  messagesSentViaTool?: boolean;
}

export interface AgentDriver {
  readonly id: AgentDriverId;
  readonly label: string;
  detect(): Promise<DetectedAgent>;
  runTurn(context: AgentTurnContext): Promise<AgentTurnResult>;
}

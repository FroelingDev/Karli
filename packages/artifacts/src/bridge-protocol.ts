import type { ArtifactCollaborator } from "@karli/protocol";

export type ArtifactToHostMessage =
  | {
      type: "karli:artifact:ready";
      artifactId: string;
    }
  | {
      type: "karli:artifact:state-change";
      artifactId: string;
      uiState: Record<string, unknown>;
    }
  | {
      type: "karli:artifact:prompt";
      artifactId: string;
      text: string;
    }
  | {
      type: "karli:artifact:text-select";
      artifactId: string;
      text: string;
    }
  | {
      type: "karli:artifact:cursor";
      artifactId: string;
      x: number;
      y: number;
      section?: string;
    }
  | {
      type: "karli:artifact:agent-response";
      artifactId: string;
      requestId: string;
      ok: boolean;
      result?: unknown;
      error?: string;
    }
  | {
      type: "karli:artifact:runtime-error";
      artifactId: string;
      message: string;
      line?: number;
      col?: number;
      stack?: string;
    }
  | {
      type: "karli:artifact:runtime-log";
      artifactId: string;
      level: "log" | "info" | "warn" | "error";
      text: string;
    };

export type HostToArtifactMessage =
  | {
      type: "karli:host:hydrate";
      artifactId: string;
      uiState: Record<string, unknown>;
    }
  | {
      type: "karli:host:collaborators";
      artifactId: string;
      collaborators: ArtifactCollaborator[];
    }
  | {
      type: "karli:host:agent-call";
      artifactId: string;
      requestId: string;
      method: "snapshot" | "act" | "query";
      args: unknown;
    };

export function isArtifactToHostMessage(data: unknown): data is ArtifactToHostMessage {
  if (typeof data !== "object" || data === null) return false;
  const candidate = data as Record<string, unknown>;
  return (
    typeof candidate.type === "string" &&
    candidate.type.startsWith("karli:artifact:") &&
    typeof candidate.artifactId === "string"
  );
}

import type { KarliEvent } from "@karli/protocol";

export const RECENT_WINDOW_MESSAGES = 14;
export const COMPACT_TRIGGER_UNCOMPACTED = 10;
export const MAX_SUMMARY_CHARS = 4_500;
export const MAX_CLI_SESSION_TURNS = 24;

export interface CompactionResult {
  compacted: boolean;
  summary: string;
  compactedThroughSeq: number;
  absorbedCount: number;
  dailyNote?: string;
}

function condenseLine(text: string, maxLen = 180): string {
  const oneLine = text
    .replace(/```[\s\S]*?```/g, "[code snippet]")
    .replace(/\s+/g, " ")
    .trim();
  if (oneLine.length <= maxLen) return oneLine;
  return `${oneLine.slice(0, maxLen - 1).trimEnd()}…`;
}

function isPreferenceOrDecision(text: string): boolean {
  return /\b(prefer|always|never|remember|from now on|make sure|decided|let's use|switch to|don't|stop using|call me|my name|my timezone|my company|our team)\b/i.test(
    text,
  );
}

/**
 * Deterministic, ultra-fast rolling conversation compactor for Karli's endless Main Chat.
 *
 * Keeps the most recent `RECENT_WINDOW_MESSAGES` verbatim while rolling older uncompacted
 * messages into a bounded structured summary (`threads.summary`). Preserves:
 * - User preferences, corrections, and explicit decisions
 * - Key topics, artifacts, and outcomes from older turns
 * - Chronological continuity without ever overflowing the LLM's context window
 */
export function compactConversationEvents(params: {
  existingSummary: string | null | undefined;
  compactedThroughSeq: number;
  events: KarliEvent[];
  force?: boolean;
  recentWindow?: number;
  triggerThreshold?: number;
}): CompactionResult {
  const recentWindow = params.recentWindow ?? RECENT_WINDOW_MESSAGES;
  const triggerThreshold = params.triggerThreshold ?? COMPACT_TRIGGER_UNCOMPACTED;

  const chatEvents = params.events.filter(
    (e) =>
      e.kind === "user_message" ||
      e.kind === "karli_message" ||
      (e.kind === "artifact_updated" && e.payload.origin !== "user"),
  );

  // Determine the cutoff so the latest `recentWindow` messages stay verbatim
  const conversationMsgs = chatEvents.filter(
    (e) => e.kind === "user_message" || e.kind === "karli_message",
  );

  if (conversationMsgs.length <= recentWindow && !params.force) {
    return {
      compacted: false,
      summary: params.existingSummary ?? "",
      compactedThroughSeq: params.compactedThroughSeq,
      absorbedCount: 0,
    };
  }

  const keepCount = params.force
    ? Math.min(4, Math.floor(conversationMsgs.length / 2))
    : recentWindow;
  const cutoffIndex = Math.max(0, conversationMsgs.length - keepCount);
  const cutoffSeq =
    cutoffIndex > 0 ? conversationMsgs[cutoffIndex - 1]!.seq : params.compactedThroughSeq;

  const toAbsorb = chatEvents.filter(
    (e) => e.seq > params.compactedThroughSeq && e.seq <= cutoffSeq,
  );
  const absorbMsgCount = toAbsorb.filter(
    (e) => e.kind === "user_message" || e.kind === "karli_message",
  ).length;

  if (absorbMsgCount === 0 || (!params.force && absorbMsgCount < triggerThreshold)) {
    return {
      compacted: false,
      summary: params.existingSummary ?? "",
      compactedThroughSeq: params.compactedThroughSeq,
      absorbedCount: 0,
    };
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const userPoints: string[] = [];
  const preferenceHighlights: string[] = [];
  const artifactNotes: string[] = [];
  const assistantOutcomes: string[] = [];

  for (const ev of toAbsorb) {
    if (ev.kind === "user_message") {
      const condensed = condenseLine(ev.payload.text, 170);
      if (!condensed) continue;
      if (isPreferenceOrDecision(condensed)) {
        preferenceHighlights.push(`- [Preference/Decision] ${condensed}`);
      } else {
        userPoints.push(`- User asked: ${condensed}`);
      }
    } else if (ev.kind === "karli_message") {
      const condensed = condenseLine(ev.payload.text, 160);
      if (condensed) {
        assistantOutcomes.push(`- Karli: ${condensed}`);
      }
    } else if (ev.kind === "artifact_updated") {
      artifactNotes.push(
        `- Artifact "${ev.payload.artifact.title}" (${ev.payload.artifact.kind} v${ev.payload.artifact.version})`,
      );
    }
  }

  const blockLines: string[] = [`### Compacted block (${dateStamp}, ${absorbMsgCount} msgs)`];
  if (preferenceHighlights.length > 0) {
    blockLines.push(...preferenceHighlights.slice(-6));
  }
  if (userPoints.length > 0) {
    blockLines.push(...userPoints.slice(-6));
  }
  if (artifactNotes.length > 0) {
    const uniqueArtifacts = Array.from(new Set(artifactNotes)).slice(-4);
    blockLines.push(...uniqueArtifacts);
  }
  if (assistantOutcomes.length > 0) {
    blockLines.push(...assistantOutcomes.slice(-4));
  }

  const newBlock = blockLines.join("\n");
  const prev = (params.existingSummary ?? "").trim();
  let combined = prev ? `${prev}\n\n${newBlock}` : newBlock;

  // Enforce bounded summary length by trimming oldest compacted blocks first
  if (combined.length > MAX_SUMMARY_CHARS) {
    const blocks = combined.split(/\n\n(?=### Compacted block)/);
    while (blocks.length > 1 && blocks.join("\n\n").length > MAX_SUMMARY_CHARS) {
      blocks.shift();
    }
    combined = blocks.join("\n\n");
    if (combined.length > MAX_SUMMARY_CHARS) {
      combined = combined.slice(-MAX_SUMMARY_CHARS).trimStart();
    }
  }

  const dailySummaryParts = [
    ...preferenceHighlights.slice(-2),
    ...userPoints.slice(-2),
  ];
  const dailyNote =
    dailySummaryParts.length > 0
      ? `- Compacted ${absorbMsgCount} chat messages:\n  ${dailySummaryParts.join("\n  ")}`
      : undefined;

  return {
    compacted: true,
    summary: combined,
    compactedThroughSeq: cutoffSeq,
    absorbedCount: absorbMsgCount,
    dailyNote,
  };
}

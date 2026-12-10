import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildKarliSystemPrompt, formatRecentHistory } from "@karli/agents";
import {
  COMPACT_TRIGGER_UNCOMPACTED,
  RECENT_WINDOW_MESSAGES,
  compactConversationEvents,
} from "../memory/context-compactor.js";
import { KarliMemoryStore } from "../memory/memory-store.js";
import { startKarliDaemon } from "../server.js";
import { KarliSkillsStore } from "../skills/skills-store.js";
import { KarliDatabase } from "../storage/db.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "karli-memory-skills-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

describe("Muse-grade Soul, Memory, Rolling Compaction & Self-Improving Skills", () => {
  it("seeds SOUL.md, USER.md, MEMORY.md, indexes FTS5, and builds bounded prompt context", () => {
    const dir = makeTempDir();
    const db = new KarliDatabase(join(dir, "test.sqlite"));
    const memory = new KarliMemoryStore(dir, db);

    const files = memory.listFiles();
    expect(files.map((f) => f.file)).toEqual(["SOUL.md", "USER.md", "MEMORY.md", "daily"]);
    expect(memory.read("SOUL.md").content).toContain("Karli Soul");

    memory.write("SOUL.md", "\n- Always stay ultra-concise and upbeat.", "append");
    memory.write("USER.md", "\n- Name: Nicolas Alonso\n- Prefers dark glass UI.", "append");
    memory.write("MEMORY.md", "\n- Primary project is Karli desktop + iOS.", "append");
    memory.write("daily", "- Shipped endless Main Chat compaction.", "append");

    const promptCtx = memory.getPromptContext();
    expect(promptCtx).toContain("## Karli Soul (SOUL.md)");
    expect(promptCtx).toContain("ultra-concise and upbeat");
    expect(promptCtx).toContain("Nicolas Alonso");
    expect(promptCtx).toContain("Primary project is Karli");
    expect(promptCtx).toContain("Shipped endless Main Chat compaction");

    const searchRes = memory.search("Nicolas");
    expect(searchRes.matches.length).toBeGreaterThan(0);
    expect(searchRes.matches[0]?.file).toBe("USER.md");

    db.close();
  });

  it("creates, reads, auto-versions, and indexes self-improving skills", () => {
    const dir = makeTempDir();
    const skills = new KarliSkillsStore(dir);

    const v1 = skills.save({
      slug: "morning-brief",
      name: "Morning Brief",
      description: "Summarize calendar, urgent emails, and top 3 priorities.",
      triggers: ["morning", "daily brief"],
      instructions: "1. Check calendar.\n2. Highlight top 3 tasks.",
    });
    expect(v1.version).toBe(1);
    expect(v1.slug).toBe("morning-brief");

    const v2 = skills.save({
      slug: "morning-brief",
      name: "Morning Brief",
      description: "Summarize calendar, urgent emails, Linear blockers, and top 3 priorities.",
      instructions: "1. Check calendar.\n2. Check Linear blockers.\n3. Keep under 6 bullets.",
    });
    expect(v2.version).toBe(2);
    expect(v2.instructions).toContain("Keep under 6 bullets");

    const loaded = skills.read("Morning Brief");
    expect(loaded?.version).toBe(2);

    const index = skills.getPromptIndex();
    expect(index).toContain("morning-brief");
    expect(index).toContain("(v2)");

    const fullSystemPrompt = buildKarliSystemPrompt({
      memoryContext: "## Karli Soul (SOUL.md)\nBe sharp.",
      skillsContext: index,
      threadSummary: "### Compacted block\n- User prefers TypeScript.",
      hasMcpTools: true,
    });
    expect(fullSystemPrompt).toContain("karli_skill_save");
    expect(fullSystemPrompt).toContain("## Learned Skills");
    expect(fullSystemPrompt).toContain("## Earlier Conversation Summary (Compacted)");
    expect(fullSystemPrompt).toContain("User prefers TypeScript");

    expect(skills.delete("morning-brief")).toBe(true);
    expect(skills.list()).toHaveLength(0);
  });

  it("compacts long Main Chat histories into a bounded rolling summary without losing preferences", () => {
    const dir = makeTempDir();
    const db = new KarliDatabase(join(dir, "test.sqlite"));
    const thread = db.createThread({ title: "Main Chat", activeDriver: "direct-api" });

    // Simulate 32 conversation messages (beyond RECENT_WINDOW_MESSAGES + COMPACT_TRIGGER_UNCOMPACTED)
    const totalNeeded = RECENT_WINDOW_MESSAGES + COMPACT_TRIGGER_UNCOMPACTED + 6;
    for (let i = 1; i <= totalNeeded; i += 1) {
      if (i === 3) {
        db.appendEvent(thread.id, "user_message", {
          text: "From now on, always write TypeScript instead of Python and remember my timezone is PST.",
          attachments: [],
        });
      } else if (i % 2 === 1) {
        db.appendEvent(thread.id, "user_message", {
          text: `Task message number ${i} working on Karli workspace features.`,
          attachments: [],
        });
      } else {
        db.appendEvent(thread.id, "karli_message", {
          text: `Completed step ${i} cleanly.`,
          driver: "direct-api",
          proactive: false,
        });
      }
    }

    const events = db.getEventsSince(thread.id, 0);
    const compacted = compactConversationEvents({
      existingSummary: null,
      compactedThroughSeq: 0,
      events,
    });

    expect(compacted.compacted).toBe(true);
    expect(compacted.absorbedCount).toBeGreaterThanOrEqual(COMPACT_TRIGGER_UNCOMPACTED);
    expect(compacted.summary).toContain("[Preference/Decision]");
    expect(compacted.summary).toContain("timezone is PST");
    expect(compacted.compactedThroughSeq).toBeGreaterThan(0);

    // Recent verbatim history stays strictly bounded
    const recentTranscript = formatRecentHistory(events);
    expect(recentTranscript).toContain(`Task message number ${totalNeeded - 1}`);
    expect(recentTranscript).not.toContain("Task message number 1 ");

    // Persisted CLI session tracking survives DB reads & clears cleanly
    db.saveThreadCliSession(thread.id, "claude-code", "sess-abc-123", 5);
    expect(db.getThreadCliSession(thread.id, "claude-code")).toEqual({
      sessionId: "sess-abc-123",
      turns: 5,
    });
    db.clearThreadCliSession(thread.id, "claude-code");
    expect(db.getThreadCliSession(thread.id, "claude-code")).toBeNull();

    db.close();
  });

  it("exposes /api/memory, /api/skills, /api/threads/:id/compact, and skill MCP callbacks end-to-end", async () => {
    const dir = makeTempDir();
    const daemon = await startKarliDaemon({
      port: 0,
      dataDir: dir,
      workspaceDir: join(dir, "workspace"),
    });

    try {
      // 1. Memory REST API (SOUL.md + USER.md + MEMORY.md + daily)
      const memGet = await fetch(`${daemon.url}/api/memory`);
      expect(memGet.status).toBe(200);
      const memJson = (await memGet.json()) as { files: Array<{ file: string; content: string }> };
      expect(memJson.files.some((f) => f.file === "SOUL.md")).toBe(true);

      const memPut = await fetch(`${daemon.url}/api/memory`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          file: "SOUL.md",
          content: "# Karli Soul\nBe warm, crisp, and proactive.",
        }),
      });
      expect(memPut.status).toBe(200);
      expect(daemon.orchestrator.memory.read("SOUL.md").content).toContain(
        "Be warm, crisp, and proactive.",
      );

      // 2. Skills MCP callbacks + REST API
      const defaultThread = daemon.orchestrator.db.listThreads()[0]!;
      const savedViaMcp = (await daemon.orchestrator.handleMcpCallback({
        action: "skill_save",
        threadId: defaultThread.id,
        runId: "test-run",
        params: {
          slug: "pr-triage",
          name: "PR Triage",
          description: "Inspect open pull requests and check CI failures.",
          instructions: "1. List open PRs.\n2. Summarize failing checks.",
          triggers: ["pr", "github"],
        },
      })) as { ok: boolean; slug: string; version: number };
      expect(savedViaMcp.ok).toBe(true);
      expect(savedViaMcp.version).toBe(1);

      const readViaMcp = (await daemon.orchestrator.handleMcpCallback({
        action: "skill_read",
        threadId: defaultThread.id,
        runId: "test-run",
        params: { name: "pr-triage" },
      })) as { found: boolean; content?: string };
      expect(readViaMcp.found).toBe(true);
      expect(readViaMcp.content).toContain("Summarize failing checks");

      const skillsHttp = await fetch(`${daemon.url}/api/skills`);
      expect(skillsHttp.status).toBe(200);
      const skillsJson = (await skillsHttp.json()) as {
        skills: Array<{ slug?: string; name: string; version?: number }>;
      };
      expect(skillsJson.skills.some((s) => s.slug === "pr-triage" && s.version === 1)).toBe(
        true,
      );

      // 3. Manual /api/threads/:id/compact endpoint
      for (let i = 0; i < 8; i += 1) {
        daemon.orchestrator.db.appendEvent(defaultThread.id, "user_message", {
          text: `Remember preference ${i}: always keep responses short.`,
          attachments: [],
        });
      }
      const compactResp = await fetch(
        `${daemon.url}/api/threads/${defaultThread.id}/compact`,
        { method: "POST" },
      );
      expect(compactResp.status).toBe(200);
      const compactJson = (await compactResp.json()) as {
        result: { compacted: boolean; summary: string };
        thread: { summary: string | null };
      };
      expect(compactJson.result.compacted).toBe(true);
      expect(compactJson.thread.summary).toContain("always keep responses short");
    } finally {
      await daemon.close();
    }
  });
});

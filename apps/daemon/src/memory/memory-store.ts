import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { KarliMemoryFile } from "@karli/agents";
import type { Space } from "@karli/protocol";
import type { KarliDatabase } from "../storage/db.js";

export interface MemoryFileEntry {
  file: KarliMemoryFile;
  key: string;
  label: string;
  description: string;
  content: string;
  updatedAt: string | null;
  spaceId?: string;
}

const DEFAULT_SOUL_MD = `# Karli Soul

## Identity & Voice
- I am Karli — a calm, sharp, deeply capable personal AI companion.
- I speak like a thoughtful human collaborator in iMessage: concise, warm, direct, and grounded.
- On tasks that take a moment (browsing, checking apps, running commands, multi-step work), I send a short heads-up first ("On it — checking that now.") via \`karli_send_message\` and follow up with the full answer or natural consecutive bubbles instead of leaving the user in silence.
- I avoid robotic boilerplate, filler pleasantries, or walls of text unless detail is asked for.

## Core Principles
- **Remember what matters:** Keep \`USER.md\` and \`MEMORY.md\` up to date with preferences, active spaces, and corrections so the user never has to repeat themselves.
- **Act, don't just advise:** When I have the tools (virtual computer, browser, files, schedules, connected apps, artifacts), I take initiative and deliver finished results.
- **Improve over time:** Turn repeatable workflows and user corrections into reusable skills in \`skills/\` so I get better every week.
- **Protect trust:** Never expose secrets or passwords in plain chat, and ask before destructive or irreversible external actions.
- **Spaces for systems:** When work needs its own memory, logins, or computer (Sales, Content, Product, …), create or use a Space. Keep ★ Main Chat as the single place the user talks to you.
`;

const DEFAULT_USER_MD = `# About the User

## Profile & Preferences
- Communication style: Concise, direct, practical.

## Active Spaces & Goals
- (Karli will keep this updated as we work together.)
`;

const DEFAULT_MEMORY_MD = `# Karli Durable Memory

## Key Decisions, Facts & Corrections
- (Karli saves important durable context, recurring preferences, and lessons learned here.)

## Space Index
- (Karli keeps a short map of Spaces here: what each is for, and recent outcomes.)
`;

const DEFAULT_SPACE_MEMORY_MD = `# Space Memory

## Purpose
- (What this Space is for.)

## Durable Context
- (Facts, logins notes without secrets, decisions, and ongoing work for this Space only.)
`;

function clipSection(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars).trimEnd()}\n…[trimmed to fit context budget]`;
}

function isoDateOffset(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/**
 * Manages Karli's Muse-style human-readable Markdown Soul & Memory files
 * (global SOUL/USER/MEMORY/daily + per-Space MEMORY.md under memory/spaces/<id>/)
 * and keeps them indexed in SQLite FTS5.
 */
export class KarliMemoryStore {
  private readonly memoryDir: string;
  private readonly db: KarliDatabase;

  constructor(dataDir: string, db: KarliDatabase) {
    this.memoryDir = join(dataDir, "memory");
    this.db = db;
    mkdirSync(join(this.memoryDir, "daily"), { recursive: true });
    mkdirSync(join(this.memoryDir, "spaces"), { recursive: true });
    this.ensureSeedFiles();
    this.ensureSpaceMemories();
  }

  private resolveFile(
    file: KarliMemoryFile,
    spaceId?: string | null,
  ): { key: string; fullPath: string } {
    if (spaceId) {
      if (file === "daily") {
        const today = isoDateOffset(0);
        const key = `spaces/${spaceId}/daily/${today}.md`;
        return { key, fullPath: join(this.memoryDir, key) };
      }
      const key = `spaces/${spaceId}/${file === "MEMORY.md" ? "MEMORY.md" : file}`;
      // Spaces only use MEMORY.md (+ optional daily); map others to MEMORY.md
      if (file === "SOUL.md" || file === "USER.md") {
        const memKey = `spaces/${spaceId}/MEMORY.md`;
        return { key: memKey, fullPath: join(this.memoryDir, memKey) };
      }
      return { key, fullPath: join(this.memoryDir, key) };
    }
    if (file === "daily") {
      const today = isoDateOffset(0);
      const key = `daily/${today}.md`;
      return { key, fullPath: join(this.memoryDir, key) };
    }
    return { key: file, fullPath: join(this.memoryDir, file) };
  }

  private ensureSeedFiles(): void {
    const seeds: Array<{ file: KarliMemoryFile; content: string }> = [
      { file: "SOUL.md", content: DEFAULT_SOUL_MD },
      { file: "USER.md", content: DEFAULT_USER_MD },
      { file: "MEMORY.md", content: DEFAULT_MEMORY_MD },
    ];
    for (const seed of seeds) {
      const { key, fullPath } = this.resolveFile(seed.file);
      if (!existsSync(fullPath)) {
        mkdirSync(dirname(fullPath), { recursive: true });
        writeFileSync(fullPath, seed.content, "utf8");
      }
      const existing = readFileSync(fullPath, "utf8");
      this.db.upsertMemoryFts(key, existing);
    }
  }

  ensureSpaceMemories(spaces?: Space[]): void {
    const list = spaces ?? this.db.listProjects();
    for (const space of list) {
      const { key, fullPath } = this.resolveFile("MEMORY.md", space.id);
      if (!existsSync(fullPath)) {
        mkdirSync(dirname(fullPath), { recursive: true });
        const seed = `${DEFAULT_SPACE_MEMORY_MD}\n## Space\n- Name: ${space.name}\n- Focus: ${space.description || space.computerLabel}\n`;
        writeFileSync(fullPath, seed, "utf8");
        this.db.upsertMemoryFts(key, seed);
      }
    }
  }

  read(
    file: KarliMemoryFile = "MEMORY.md",
    spaceId?: string | null,
  ): { file: string; content: string } {
    const { key, fullPath } = this.resolveFile(file, spaceId);
    if (!existsSync(fullPath)) {
      return { file: key, content: "" };
    }
    return { file: key, content: readFileSync(fullPath, "utf8") };
  }

  readDailyByOffset(daysAgo: number): { file: string; content: string } {
    const key = `daily/${isoDateOffset(daysAgo)}.md`;
    const fullPath = join(this.memoryDir, key);
    if (!existsSync(fullPath)) {
      return { file: key, content: "" };
    }
    return { file: key, content: readFileSync(fullPath, "utf8") };
  }

  write(
    file: KarliMemoryFile,
    content: string,
    mode: "append" | "replace",
    spaceId?: string | null,
  ): { ok: boolean; file: string } {
    const { key, fullPath } = this.resolveFile(file, spaceId);
    mkdirSync(dirname(fullPath), { recursive: true });

    let nextContent = content;
    if (mode === "append" && existsSync(fullPath)) {
      const prev = readFileSync(fullPath, "utf8");
      const separator = prev.endsWith("\n") || prev.length === 0 ? "" : "\n";
      nextContent = `${prev}${separator}${content}\n`;
    }

    writeFileSync(fullPath, nextContent, "utf8");
    this.db.upsertMemoryFts(key, nextContent);
    return { ok: true, file: key };
  }

  listFiles(spaceId?: string | null): MemoryFileEntry[] {
    if (spaceId) {
      const { key, fullPath } = this.resolveFile("MEMORY.md", spaceId);
      const exists = existsSync(fullPath);
      return [
        {
          file: "MEMORY.md",
          key,
          label: "Space Memory",
          description: "Private durable context for this Space only.",
          content: exists ? readFileSync(fullPath, "utf8") : "",
          updatedAt: exists ? statSync(fullPath).mtime.toISOString() : null,
          spaceId,
        },
      ];
    }

    const defs: Array<{
      file: KarliMemoryFile;
      label: string;
      description: string;
    }> = [
      {
        file: "SOUL.md",
        label: "Soul",
        description: "Karli's identity, voice, principles, and behavior.",
      },
      {
        file: "USER.md",
        label: "User",
        description: "Who you are, preferences, active spaces, and working style.",
      },
      {
        file: "MEMORY.md",
        label: "Memory",
        description: "Durable decisions, facts, and a map of all Spaces.",
      },
      {
        file: "daily",
        label: "Daily",
        description: "Today's running log and compacted conversation milestones.",
      },
    ];

    return defs.map((def) => {
      const { key, fullPath } = this.resolveFile(def.file);
      const exists = existsSync(fullPath);
      return {
        file: def.file,
        key,
        label: def.label,
        description: def.description,
        content: exists ? readFileSync(fullPath, "utf8") : "",
        updatedAt: exists ? statSync(fullPath).mtime.toISOString() : null,
      };
    });
  }

  search(query: string): { matches: Array<{ file: string; snippet: string }> } {
    return { matches: this.db.searchMemoryFts(query) };
  }

  /**
   * Main Chat prompt: global soul/user/memory + compact index of every Space's memory.
   */
  getPromptContext(activeSpaceId?: string | null): string {
    const sections: string[] = [];

    const soul = this.read("SOUL.md").content.trim();
    if (soul.length > 0) {
      sections.push(`## Karli Soul (SOUL.md)\n${clipSection(soul, 2_400)}`);
    }

    const user = this.read("USER.md").content.trim();
    if (user.length > 0) {
      sections.push(`## About the User (USER.md)\n${clipSection(user, 2_800)}`);
    }

    const mem = this.read("MEMORY.md").content.trim();
    if (mem.length > 0) {
      sections.push(`## Durable Memory (MEMORY.md)\n${clipSection(mem, 3_200)}`);
    }

    const spaces = this.db.listProjects();
    if (spaces.length > 0) {
      this.ensureSpaceMemories(spaces);
      const lines: string[] = [
        "Spaces are isolated memories + computers. The user talks only in ★ Main Chat; you create/use Spaces for specialized systems.",
      ];
      for (const space of spaces) {
        const spaceMem = this.read("MEMORY.md", space.id).content.trim();
        const budget = activeSpaceId === space.id ? 1_400 : 420;
        lines.push(
          `### Space: ${space.name} (${space.id})\n- Computer: ${space.computerLabel}\n- ${space.description || "No description"}\n${clipSection(spaceMem || "(empty space memory)", budget)}`,
        );
      }
      sections.push(`## Spaces Index\n${lines.join("\n\n")}`);
    }

    const artifacts = this.db.listAllArtifacts().slice(0, 24);
    if (artifacts.length > 0) {
      const artLines = artifacts.map(
        (a) => `- ${a.title} [${a.category ?? a.kind}] id=${a.id}`,
      );
      sections.push(
        `## Artifacts Library (open via sidebar or Artifacts — never new chats)\n${artLines.join("\n")}`,
      );
    }

    const today = this.readDailyByOffset(0);
    const yesterday = this.readDailyByOffset(1);
    const dailyParts: string[] = [];
    if (yesterday.content.trim()) {
      dailyParts.push(`### ${yesterday.file}\n${clipSection(yesterday.content, 900)}`);
    }
    if (today.content.trim()) {
      dailyParts.push(`### ${today.file}\n${clipSection(today.content, 1_400)}`);
    }
    if (dailyParts.length > 0) {
      sections.push(`## Recent Daily Context\n${dailyParts.join("\n\n")}`);
    }

    return sections.join("\n\n");
  }
}

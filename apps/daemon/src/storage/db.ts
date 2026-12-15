import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  KarliEventSchema,
  DEFAULT_MODEL_ROUTING_SETTINGS,
  ModelRoutingSettingsSchema,
  PluginConfigSchema,
  type AgentDriverId,
  type Artifact,
  type ArtifactAccessEntry,
  type ArtifactAccessLevel,
  type ArtifactCategory,
  type ArtifactComment,
  type ArtifactCommentAnchor,
  type ArtifactCommentReaction,
  type ArtifactCommentReply,
  type KarliEvent,
  type MisfirePolicy,
  type ModelRoutingSettings,
  type PluginConfig,
  type Space,
  type Schedule,
  type Team,
  type TeamMember,
  type TeamRole,
  type Thread,
  type VirtualComputerMode,
} from "@karli/protocol";
import { DEFAULT_COMPOSIO_PLUGIN_CONFIG } from "../plugins/catalog.js";

const LOCAL_USER_ID = "00000000-0000-4000-8000-000000000001";

export class KarliDatabase {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        host_id TEXT,
        active_driver TEXT NOT NULL DEFAULT 'direct-api',
        title TEXT NOT NULL DEFAULT 'New conversation',
        summary TEXT,
        compacted_through_seq INTEGER NOT NULL DEFAULT 0,
        cli_sessions_json TEXT NOT NULL DEFAULT '{}',
        pinned INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        last_seq INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(thread_id, seq)
      );

      CREATE INDEX IF NOT EXISTS events_thread_seq_idx ON events (thread_id, seq ASC);

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        category TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        source_code TEXT NOT NULL,
        ui_state_json TEXT NOT NULL DEFAULT '{}',
        team_id TEXT,
        created_by TEXT,
        created_by_name TEXT,
        shared_with_team INTEGER NOT NULL DEFAULT 0,
        share_code TEXT,
        access_level TEXT NOT NULL DEFAULT 'only-you',
        people_with_access_json TEXT NOT NULL DEFAULT '[]',
        design_system_id TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS artifact_versions (
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        source_code TEXT NOT NULL,
        ui_state_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        PRIMARY KEY (artifact_id, version)
      );

      CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        invite_code TEXT NOT NULL UNIQUE,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS team_members (
        id TEXT PRIMARY KEY,
        team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT,
        role TEXT NOT NULL DEFAULT 'editor',
        color TEXT NOT NULL DEFAULT '#0e9f84',
        online INTEGER NOT NULL DEFAULT 0,
        joined_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS team_members_team_idx ON team_members (team_id);

      CREATE TABLE IF NOT EXISTS artifact_comments (
        id TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        author_name TEXT NOT NULL,
        author_color TEXT NOT NULL DEFAULT '#0e9f84',
        quote TEXT,
        body TEXT NOT NULL,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS artifact_comments_artifact_idx ON artifact_comments (artifact_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS schedules (
        id TEXT PRIMARY KEY,
        host_id TEXT NOT NULL,
        thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        cron_expression TEXT,
        run_at TEXT,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        goal TEXT NOT NULL,
        misfire_policy TEXT NOT NULL DEFAULT 'run_once',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_run_at TEXT,
        next_run_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS schedules_due_idx ON schedules (enabled, next_run_at);

      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
        file UNINDEXED,
        content
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS plugins (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'connector',
        transport TEXT NOT NULL DEFAULT 'http',
        enabled INTEGER NOT NULL DEFAULT 1,
        command TEXT,
        args_json TEXT NOT NULL DEFAULT '[]',
        env_json TEXT NOT NULL DEFAULT '{}',
        url TEXT,
        headers_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#0e9f84',
        computer_label TEXT NOT NULL DEFAULT 'Computer',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    // Backfill newer columns for existing SQLite databases
    const threadCols = this.db
      .prepare(`PRAGMA table_info(threads)`)
      .all() as Array<{ name: string }>;
    const colNames = new Set(threadCols.map((c) => c.name));
    if (!colNames.has("pinned")) {
      this.db.exec(`ALTER TABLE threads ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;`);
    }
    if (!colNames.has("archived")) {
      this.db.exec(`ALTER TABLE threads ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;`);
    }
    if (!colNames.has("compacted_through_seq")) {
      this.db.exec(
        `ALTER TABLE threads ADD COLUMN compacted_through_seq INTEGER NOT NULL DEFAULT 0;`,
      );
    }
    if (!colNames.has("cli_sessions_json")) {
      this.db.exec(
        `ALTER TABLE threads ADD COLUMN cli_sessions_json TEXT NOT NULL DEFAULT '{}';`,
      );
    }

    const artifactCols = this.db
      .prepare(`PRAGMA table_info(artifacts)`)
      .all() as Array<{ name: string }>;
    const artColNames = new Set(artifactCols.map((c) => c.name));
    if (!artColNames.has("category")) {
      this.db.exec(`ALTER TABLE artifacts ADD COLUMN category TEXT;`);
    }
    if (!artColNames.has("team_id")) {
      this.db.exec(`ALTER TABLE artifacts ADD COLUMN team_id TEXT;`);
    }
    if (!artColNames.has("created_by")) {
      this.db.exec(`ALTER TABLE artifacts ADD COLUMN created_by TEXT;`);
    }
    if (!artColNames.has("created_by_name")) {
      this.db.exec(`ALTER TABLE artifacts ADD COLUMN created_by_name TEXT;`);
    }
    if (!artColNames.has("shared_with_team")) {
      this.db.exec(
        `ALTER TABLE artifacts ADD COLUMN shared_with_team INTEGER NOT NULL DEFAULT 0;`,
      );
    }
    if (!artColNames.has("share_code")) {
      this.db.exec(`ALTER TABLE artifacts ADD COLUMN share_code TEXT;`);
    }
    if (!artColNames.has("access_level")) {
      this.db.exec(
        `ALTER TABLE artifacts ADD COLUMN access_level TEXT NOT NULL DEFAULT 'only-you';`,
      );
    }
    if (!artColNames.has("people_with_access_json")) {
      this.db.exec(
        `ALTER TABLE artifacts ADD COLUMN people_with_access_json TEXT NOT NULL DEFAULT '[]';`,
      );
    }
    if (!artColNames.has("design_system_id")) {
      this.db.exec(`ALTER TABLE artifacts ADD COLUMN design_system_id TEXT;`);
    }

    const commentCols = this.db
      .prepare(`PRAGMA table_info(artifact_comments)`)
      .all() as Array<{ name: string }>;
    const commentColNames = new Set(commentCols.map((c) => c.name));
    if (!commentColNames.has("anchor_json")) {
      this.db.exec(`ALTER TABLE artifact_comments ADD COLUMN anchor_json TEXT;`);
    }
    if (!commentColNames.has("replies_json")) {
      this.db.exec(
        `ALTER TABLE artifact_comments ADD COLUMN replies_json TEXT NOT NULL DEFAULT '[]';`,
      );
    }
    if (!commentColNames.has("reactions_json")) {
      this.db.exec(
        `ALTER TABLE artifact_comments ADD COLUMN reactions_json TEXT NOT NULL DEFAULT '[]';`,
      );
    }
    if (!commentColNames.has("ai_status")) {
      this.db.exec(
        `ALTER TABLE artifact_comments ADD COLUMN ai_status TEXT NOT NULL DEFAULT 'idle';`,
      );
    }
    if (!commentColNames.has("edited_at")) {
      this.db.exec(`ALTER TABLE artifact_comments ADD COLUMN edited_at TEXT;`);
    }

    this.ensureDefaultProjects();
  }

  private ensureDefaultProjects(): void {
    const count = this.db
      .prepare(`SELECT COUNT(*) AS c FROM projects`)
      .get() as { c?: number } | undefined;
    if (Number(count?.c ?? 0) > 0) return;
    const now = new Date().toISOString();
    const seeds: Array<{
      name: string;
      description: string;
      color: string;
      computerLabel: string;
    }> = [
      {
        name: "Sales",
        description: "Outbound, CRM, LinkedIn, and revenue workflows.",
        color: "#0e9f84",
        computerLabel: "Sales computer",
      },
      {
        name: "Content",
        description: "Brand voice, posting calendar, and creative drafts.",
        color: "#3b82f6",
        computerLabel: "Content computer",
      },
      {
        name: "Product",
        description: "Product specs, engineering context, and shipping.",
        color: "#a855f7",
        computerLabel: "Product computer",
      },
    ];
    const insert = this.db.prepare(
      `INSERT INTO projects (id, name, description, color, computer_label, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const seed of seeds) {
      insert.run(
        crypto.randomUUID(),
        seed.name,
        seed.description,
        seed.color,
        seed.computerLabel,
        now,
        now,
      );
    }
  }

  private mapSpaceRow(row: Record<string, unknown>): Space {
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description ?? ""),
      color: String(row.color ?? "#0e9f84"),
      computerLabel: String(row.computer_label ?? "Computer"),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listSpaces(): Space[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, description, color, computer_label, created_at, updated_at
         FROM projects
         ORDER BY name COLLATE NOCASE ASC`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapSpaceRow(row));
  }

  /** @deprecated Use listSpaces */
  listProjects(): Space[] {
    return this.listSpaces();
  }

  getSpace(spaceId: string): Space | null {
    const row = this.db
      .prepare(
        `SELECT id, name, description, color, computer_label, created_at, updated_at
         FROM projects WHERE id = ?`,
      )
      .get(spaceId) as Record<string, unknown> | undefined;
    return row ? this.mapSpaceRow(row) : null;
  }

  /** @deprecated Use getSpace */
  getProject(projectId: string): Space | null {
    return this.getSpace(projectId);
  }

  createSpace(input: {
    name: string;
    description?: string;
    color?: string;
    computerLabel?: string;
  }): Space {
    const now = new Date().toISOString();
    const space: Space = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      description: (input.description ?? "").trim(),
      color: input.color?.trim() || "#0e9f84",
      computerLabel: input.computerLabel?.trim() || `${input.name.trim()} computer`,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO projects (id, name, description, color, computer_label, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        space.id,
        space.name,
        space.description,
        space.color,
        space.computerLabel,
        space.createdAt,
        space.updatedAt,
      );
    return space;
  }

  /** @deprecated Use createSpace */
  createProject(input: {
    name: string;
    description?: string;
    color?: string;
    computerLabel?: string;
  }): Space {
    return this.createSpace(input);
  }

  updateSpace(
    spaceId: string,
    patch: {
      name?: string;
      description?: string;
      color?: string;
      computerLabel?: string;
    },
  ): Space | null {
    const existing = this.getSpace(spaceId);
    if (!existing) return null;
    const next: Space = {
      ...existing,
      name: patch.name?.trim() || existing.name,
      description:
        patch.description !== undefined ? patch.description.trim() : existing.description,
      color: patch.color?.trim() || existing.color,
      computerLabel: patch.computerLabel?.trim() || existing.computerLabel,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `UPDATE projects
         SET name = ?, description = ?, color = ?, computer_label = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.description,
        next.color,
        next.computerLabel,
        next.updatedAt,
        spaceId,
      );
    return next;
  }

  /** @deprecated Use updateSpace */
  updateProject(
    projectId: string,
    patch: {
      name?: string;
      description?: string;
      color?: string;
      computerLabel?: string;
    },
  ): Space | null {
    return this.updateSpace(projectId, patch);
  }

  deleteSpace(spaceId: string): boolean {
    const result = this.db.prepare(`DELETE FROM projects WHERE id = ?`).run(spaceId);
    return Number(result.changes ?? 0) > 0;
  }

  /** @deprecated Use deleteSpace */
  deleteProject(projectId: string): boolean {
    return this.deleteSpace(projectId);
  }

  private mapThreadRow(row: Record<string, unknown>): Thread {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      hostId: row.host_id ? String(row.host_id) : null,
      activeDriver: String(row.active_driver) as AgentDriverId,
      title: String(row.title),
      summary: row.summary ? String(row.summary) : null,
      pinned: Boolean(Number(row.pinned ?? 0)),
      archived: Boolean(Number(row.archived ?? 0)),
      lastSeq: Number(row.last_seq),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listThreads(): Thread[] {
    const stmt = this.db.prepare(
      `SELECT id, user_id, host_id, active_driver, title, summary, pinned, archived, last_seq, created_at, updated_at
       FROM threads
       ORDER BY pinned DESC, updated_at DESC`,
    );
    const rows = stmt.all() as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapThreadRow(row));
  }

  getThread(threadId: string): Thread | null {
    const stmt = this.db.prepare(
      `SELECT id, user_id, host_id, active_driver, title, summary, pinned, archived, last_seq, created_at, updated_at
       FROM threads
       WHERE id = ?`,
    );
    const row = stmt.get(threadId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapThreadRow(row);
  }

  createThread(options: {
    id?: string;
    hostId?: string | null;
    activeDriver?: AgentDriverId;
    title?: string;
  }): Thread {
    const now = new Date().toISOString();
    const thread: Thread = {
      id: options.id ?? crypto.randomUUID(),
      userId: LOCAL_USER_ID,
      hostId: options.hostId ?? null,
      activeDriver: options.activeDriver ?? "direct-api",
      title: options.title ?? "New conversation",
      summary: null,
      pinned: false,
      archived: false,
      lastSeq: 0,
      createdAt: now,
      updatedAt: now,
    };

    const stmt = this.db.prepare(
      `INSERT INTO threads (id, user_id, host_id, active_driver, title, summary, pinned, archived, last_seq, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    stmt.run(
      thread.id,
      thread.userId,
      thread.hostId,
      thread.activeDriver,
      thread.title,
      thread.summary ?? null,
      thread.pinned ? 1 : 0,
      thread.archived ? 1 : 0,
      thread.lastSeq,
      thread.createdAt,
      thread.updatedAt,
    );
    return thread;
  }

  updateThreadDriver(threadId: string, driver: AgentDriverId): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE threads SET active_driver = ?, updated_at = ? WHERE id = ?`)
      .run(driver, now, threadId);
  }

  updateThreadTitle(threadId: string, title: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE threads SET title = ?, updated_at = ? WHERE id = ?`)
      .run(title, now, threadId);
  }

  updateThread(
    threadId: string,
    patch: {
      title?: string;
      pinned?: boolean;
      archived?: boolean;
      activeDriver?: AgentDriverId;
    },
  ): Thread | null {
    const existing = this.getThread(threadId);
    if (!existing) return null;

    const nextTitle =
      typeof patch.title === "string" && patch.title.trim().length > 0
        ? patch.title.trim()
        : existing.title;
    const nextPinned =
      typeof patch.pinned === "boolean" ? patch.pinned : existing.pinned;
    const nextArchived =
      typeof patch.archived === "boolean" ? patch.archived : existing.archived;
    const nextDriver = patch.activeDriver ?? existing.activeDriver;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE threads
         SET title = ?, pinned = ?, archived = ?, active_driver = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextTitle,
        nextPinned ? 1 : 0,
        nextArchived ? 1 : 0,
        nextDriver,
        now,
        threadId,
      );

    return this.getThread(threadId);
  }

  deleteThread(threadId: string): boolean {
    const result = this.db.prepare(`DELETE FROM threads WHERE id = ?`).run(threadId);
    return Number(result.changes ?? 0) > 0;
  }

  getThreadCompactionState(threadId: string): {
    summary: string | null;
    compactedThroughSeq: number;
  } {
    const row = this.db
      .prepare(`SELECT summary, compacted_through_seq FROM threads WHERE id = ?`)
      .get(threadId) as
      | { summary?: string | null; compacted_through_seq?: number | null }
      | undefined;
    return {
      summary: row?.summary ? String(row.summary) : null,
      compactedThroughSeq: Number(row?.compacted_through_seq ?? 0),
    };
  }

  updateThreadSummary(
    threadId: string,
    summary: string,
    compactedThroughSeq: number,
  ): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE threads SET summary = ?, compacted_through_seq = ?, updated_at = ? WHERE id = ?`,
      )
      .run(summary, compactedThroughSeq, now, threadId);
  }

  getThreadCliSession(
    threadId: string,
    driver: AgentDriverId,
  ): { sessionId: string; turns: number } | null {
    const row = this.db
      .prepare(`SELECT cli_sessions_json FROM threads WHERE id = ?`)
      .get(threadId) as { cli_sessions_json?: string | null } | undefined;
    if (!row?.cli_sessions_json) return null;
    try {
      const parsed = JSON.parse(row.cli_sessions_json) as Record<
        string,
        { sessionId?: string; turns?: number }
      >;
      const entry = parsed[driver];
      if (!entry?.sessionId) return null;
      return {
        sessionId: entry.sessionId,
        turns: Number(entry.turns ?? 0),
      };
    } catch {
      return null;
    }
  }

  saveThreadCliSession(
    threadId: string,
    driver: AgentDriverId,
    sessionId: string,
    turns: number,
  ): void {
    const row = this.db
      .prepare(`SELECT cli_sessions_json FROM threads WHERE id = ?`)
      .get(threadId) as { cli_sessions_json?: string | null } | undefined;
    let map: Record<string, { sessionId: string; turns: number }> = {};
    if (row?.cli_sessions_json) {
      try {
        map = JSON.parse(row.cli_sessions_json) as Record<
          string,
          { sessionId: string; turns: number }
        >;
      } catch {
        map = {};
      }
    }
    map[driver] = { sessionId, turns };
    this.db
      .prepare(`UPDATE threads SET cli_sessions_json = ? WHERE id = ?`)
      .run(JSON.stringify(map), threadId);
  }

  clearThreadCliSession(threadId: string, driver?: AgentDriverId): void {
    if (!driver) {
      this.db
        .prepare(`UPDATE threads SET cli_sessions_json = '{}' WHERE id = ?`)
        .run(threadId);
      return;
    }
    const row = this.db
      .prepare(`SELECT cli_sessions_json FROM threads WHERE id = ?`)
      .get(threadId) as { cli_sessions_json?: string | null } | undefined;
    if (!row?.cli_sessions_json) return;
    try {
      const map = JSON.parse(row.cli_sessions_json) as Record<string, unknown>;
      delete map[driver];
      this.db
        .prepare(`UPDATE threads SET cli_sessions_json = ? WHERE id = ?`)
        .run(JSON.stringify(map), threadId);
    } catch {
      // Ignore malformed JSON
    }
  }

  appendEvent<K extends KarliEvent["kind"]>(
    threadId: string,
    kind: K,
    payload: Extract<KarliEvent, { kind: K }>["payload"],
  ): Extract<KarliEvent, { kind: K }> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db
        .prepare(`SELECT last_seq FROM threads WHERE id = ?`)
        .get(threadId) as { last_seq: number } | undefined;

      if (!row) {
        throw new Error(`Thread not found: ${threadId}`);
      }

      const seq = Number(row.last_seq) + 1;
      const event = KarliEventSchema.parse({
        id,
        threadId,
        seq,
        createdAt: now,
        kind,
        payload,
      });

      this.db
        .prepare(
          `INSERT INTO events (id, thread_id, seq, kind, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(event.id, event.threadId, event.seq, event.kind, JSON.stringify(event.payload), event.createdAt);

      this.db
        .prepare(`UPDATE threads SET last_seq = ?, updated_at = ? WHERE id = ?`)
        .run(seq, now, threadId);

      this.db.exec("COMMIT");
      return event as Extract<KarliEvent, { kind: K }>;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  getEventsSince(threadId: string, sinceSeq = 0): KarliEvent[] {
    const stmt = this.db.prepare(
      `SELECT id, thread_id, seq, kind, payload_json, created_at
       FROM events
       WHERE thread_id = ? AND seq > ?
       ORDER BY seq ASC`,
    );
    const rows = stmt.all(threadId, sinceSeq) as Array<Record<string, unknown>>;
    return rows.map((row) =>
      KarliEventSchema.parse({
        id: String(row.id),
        threadId: String(row.thread_id),
        seq: Number(row.seq),
        kind: String(row.kind),
        payload: JSON.parse(String(row.payload_json)),
        createdAt: String(row.created_at),
      }),
    );
  }

  private mapArtifactRow(row: Record<string, unknown>): Artifact {
    let peopleWithAccess: ArtifactAccessEntry[] = [];
    if (row.people_with_access_json) {
      try {
        peopleWithAccess = JSON.parse(
          String(row.people_with_access_json),
        ) as ArtifactAccessEntry[];
      } catch {
        peopleWithAccess = [];
      }
    }
    const accessLevel: ArtifactAccessLevel =
      row.access_level === "team" || row.access_level === "anyone-with-link"
        ? row.access_level
        : "only-you";
    return {
      id: String(row.id),
      threadId: String(row.thread_id),
      title: String(row.title),
      kind: String(row.kind) as Artifact["kind"],
      category: row.category ? (String(row.category) as ArtifactCategory) : undefined,
      version: Number(row.version),
      sourceCode: String(row.source_code),
      uiState: JSON.parse(String(row.ui_state_json)) as Record<string, unknown>,
      teamId: row.team_id ? String(row.team_id) : null,
      createdBy: row.created_by ? String(row.created_by) : undefined,
      createdByName: row.created_by_name ? String(row.created_by_name) : undefined,
      sharedWithTeam: Boolean(Number(row.shared_with_team ?? 0)),
      shareCode: row.share_code ? String(row.share_code) : null,
      accessLevel,
      peopleWithAccess,
      designSystemId: row.design_system_id ? String(row.design_system_id) : null,
      updatedAt: String(row.updated_at),
    };
  }

  private generateShortCode(prefix: string): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) {
      code += alphabet[bytes[i]! % alphabet.length];
    }
    return `${prefix}-${code}`;
  }

  listAllArtifacts(): Artifact[] {
    const stmt = this.db.prepare(
      `SELECT id, thread_id, title, kind, category, version, source_code, ui_state_json,
              team_id, created_by, created_by_name, shared_with_team, share_code,
              access_level, people_with_access_json, design_system_id, updated_at
       FROM artifacts
       ORDER BY updated_at DESC`,
    );
    const rows = stmt.all() as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapArtifactRow(row));
  }

  listArtifacts(threadId: string): Artifact[] {
    const stmt = this.db.prepare(
      `SELECT id, thread_id, title, kind, category, version, source_code, ui_state_json,
              team_id, created_by, created_by_name, shared_with_team, share_code,
              access_level, people_with_access_json, design_system_id, updated_at
       FROM artifacts
       WHERE thread_id = ?
       ORDER BY updated_at DESC`,
    );
    const rows = stmt.all(threadId) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapArtifactRow(row));
  }

  getArtifact(artifactId: string): Artifact | null {
    const row = this.db
      .prepare(
        `SELECT id, thread_id, title, kind, category, version, source_code, ui_state_json,
                team_id, created_by, created_by_name, shared_with_team, share_code,
                access_level, people_with_access_json, design_system_id, updated_at
         FROM artifacts
         WHERE id = ?`,
      )
      .get(artifactId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapArtifactRow(row);
  }

  getArtifactByShareCode(shareCode: string): Artifact | null {
    const clean = shareCode.trim();
    const row = this.db
      .prepare(
        `SELECT id, thread_id, title, kind, category, version, source_code, ui_state_json,
                team_id, created_by, created_by_name, shared_with_team, share_code,
                access_level, people_with_access_json, design_system_id, updated_at
         FROM artifacts
         WHERE share_code = ? OR id = ?`,
      )
      .get(clean, clean) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapArtifactRow(row);
  }

  createArtifact(input: {
    id?: string;
    threadId: string;
    title: string;
    kind: Artifact["kind"];
    category?: ArtifactCategory;
    sourceCode: string;
    uiState?: Record<string, unknown>;
    teamId?: string | null;
    createdBy?: string;
    createdByName?: string;
    sharedWithTeam?: boolean;
    shareCode?: string | null;
    accessLevel?: ArtifactAccessLevel;
    peopleWithAccess?: ArtifactAccessEntry[];
    designSystemId?: string | null;
  }): Artifact {
    const now = new Date().toISOString();
    const shareCode = input.shareCode ?? this.generateShortCode("ART");
    const ownerName = input.createdByName ?? "You";
    const accessLevel: ArtifactAccessLevel =
      input.accessLevel ?? (input.teamId ? "team" : "only-you");
    const peopleWithAccess: ArtifactAccessEntry[] =
      input.peopleWithAccess && input.peopleWithAccess.length > 0
        ? input.peopleWithAccess
        : [
            {
              id: LOCAL_USER_ID,
              name: ownerName,
              role: "owner",
              color: "#f59e0b",
            },
          ];

    const artifact: Artifact = {
      id: input.id ?? crypto.randomUUID(),
      threadId: input.threadId,
      title: input.title,
      kind: input.kind,
      category: input.category,
      version: 1,
      sourceCode: input.sourceCode,
      uiState: input.uiState ?? {},
      teamId: input.teamId ?? null,
      createdBy: input.createdBy ?? LOCAL_USER_ID,
      createdByName: ownerName,
      sharedWithTeam: input.sharedWithTeam ?? Boolean(input.teamId || accessLevel !== "only-you"),
      shareCode,
      accessLevel,
      peopleWithAccess,
      designSystemId: input.designSystemId ?? null,
      updatedAt: now,
    };
    const stateJson = JSON.stringify(artifact.uiState);
    const peopleJson = JSON.stringify(peopleWithAccess);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `INSERT INTO artifacts (
             id, thread_id, title, kind, category, version, source_code, ui_state_json,
             team_id, created_by, created_by_name, shared_with_team, share_code,
             access_level, people_with_access_json, design_system_id, updated_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          artifact.id,
          artifact.threadId,
          artifact.title,
          artifact.kind,
          artifact.category ?? null,
          artifact.version,
          artifact.sourceCode,
          stateJson,
          artifact.teamId ?? null,
          artifact.createdBy ?? null,
          artifact.createdByName ?? null,
          artifact.sharedWithTeam ? 1 : 0,
          artifact.shareCode ?? null,
          artifact.accessLevel ?? "only-you",
          peopleJson,
          artifact.designSystemId ?? null,
          artifact.updatedAt,
        );

      this.db
        .prepare(
          `INSERT INTO artifact_versions (artifact_id, version, title, kind, source_code, ui_state_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          artifact.id,
          artifact.version,
          artifact.title,
          artifact.kind,
          artifact.sourceCode,
          stateJson,
          artifact.updatedAt,
        );

      this.db.exec("COMMIT");
      return artifact;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  updateArtifact(input: {
    artifactId: string;
    title?: string;
    category?: ArtifactCategory;
    sourceCode: string;
    uiState?: Record<string, unknown>;
  }): Artifact {
    const existing = this.getArtifact(input.artifactId);
    if (!existing) {
      throw new Error(`Artifact not found: ${input.artifactId}`);
    }

    const now = new Date().toISOString();
    const updated: Artifact = {
      ...existing,
      title: input.title ?? existing.title,
      category: input.category ?? existing.category,
      version: existing.version + 1,
      sourceCode: input.sourceCode,
      uiState: input.uiState ?? existing.uiState,
      updatedAt: now,
    };
    const stateJson = JSON.stringify(updated.uiState);

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `UPDATE artifacts
           SET title = ?, category = ?, version = ?, source_code = ?, ui_state_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          updated.title,
          updated.category ?? null,
          updated.version,
          updated.sourceCode,
          stateJson,
          updated.updatedAt,
          updated.id,
        );

      this.db
        .prepare(
          `INSERT INTO artifact_versions (artifact_id, version, title, kind, source_code, ui_state_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          updated.id,
          updated.version,
          updated.title,
          updated.kind,
          updated.sourceCode,
          stateJson,
          updated.updatedAt,
        );

      this.db.exec("COMMIT");
      return updated;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  updateArtifactMeta(
    artifactId: string,
    patch: {
      title?: string;
      category?: ArtifactCategory;
      teamId?: string | null;
      sharedWithTeam?: boolean;
      ensureShareCode?: boolean;
      accessLevel?: ArtifactAccessLevel;
      peopleWithAccess?: ArtifactAccessEntry[];
      designSystemId?: string | null;
    },
  ): Artifact | null {
    const existing = this.getArtifact(artifactId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextTitle =
      typeof patch.title === "string" && patch.title.trim()
        ? patch.title.trim()
        : existing.title;
    const nextCategory = patch.category ?? existing.category;
    const nextTeamId = patch.teamId !== undefined ? patch.teamId : (existing.teamId ?? null);
    const nextAccessLevel: ArtifactAccessLevel =
      patch.accessLevel ??
      (patch.teamId ? "team" : existing.accessLevel ?? "only-you");
    const nextPeople = patch.peopleWithAccess ?? existing.peopleWithAccess ?? [];
    const nextShared =
      patch.sharedWithTeam !== undefined
        ? patch.sharedWithTeam
        : nextAccessLevel !== "only-you" ||
          Boolean(nextTeamId) ||
          nextPeople.length > 1;
    const nextShareCode =
      existing.shareCode ||
      (patch.ensureShareCode || nextShared ? this.generateShortCode("ART") : null);
    const nextDesignSystemId =
      patch.designSystemId !== undefined
        ? patch.designSystemId
        : (existing.designSystemId ?? null);

    this.db
      .prepare(
        `UPDATE artifacts
         SET title = ?, category = ?, team_id = ?, shared_with_team = ?, share_code = ?,
             access_level = ?, people_with_access_json = ?, design_system_id = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextTitle,
        nextCategory ?? null,
        nextTeamId,
        nextShared ? 1 : 0,
        nextShareCode,
        nextAccessLevel,
        JSON.stringify(nextPeople),
        nextDesignSystemId,
        now,
        artifactId,
      );

    return this.getArtifact(artifactId);
  }

  deleteArtifact(artifactId: string): boolean {
    const res = this.db.prepare(`DELETE FROM artifacts WHERE id = ?`).run(artifactId);
    return Number(res.changes ?? 0) > 0;
  }

  duplicateArtifact(artifactId: string, options?: { title?: string; teamId?: string | null }): Artifact | null {
    const existing = this.getArtifact(artifactId);
    if (!existing) return null;
    return this.createArtifact({
      threadId: existing.threadId,
      title: options?.title?.trim() || `${existing.title} (Copy)`,
      kind: existing.kind,
      category: existing.category,
      sourceCode: existing.sourceCode,
      uiState: { ...existing.uiState },
      teamId: options?.teamId !== undefined ? options.teamId : existing.teamId,
      sharedWithTeam:
        options?.teamId !== undefined ? Boolean(options.teamId) : existing.sharedWithTeam,
      createdByName: existing.createdByName,
    });
  }

  restoreArtifactVersion(artifactId: string, version: number): Artifact | null {
    const versions = this.getArtifactVersions(artifactId);
    const target = versions.find((v) => v.version === version);
    if (!target) return null;
    return this.updateArtifact({
      artifactId,
      title: target.title,
      sourceCode: target.sourceCode,
      uiState: target.uiState,
    });
  }

  updateArtifactState(artifactId: string, uiState: Record<string, unknown>): Artifact {
    const existing = this.getArtifact(artifactId);
    if (!existing) {
      throw new Error(`Artifact not found: ${artifactId}`);
    }
    const now = new Date().toISOString();
    // Merge shallow keys so simultaneous collaborators editing distinct keys don't clobber each other
    const mergedState = { ...existing.uiState, ...uiState };
    const stateJson = JSON.stringify(mergedState);
    this.db
      .prepare(`UPDATE artifacts SET ui_state_json = ?, updated_at = ? WHERE id = ?`)
      .run(stateJson, now, artifactId);
    this.db
      .prepare(
        `UPDATE artifact_versions SET ui_state_json = ? WHERE artifact_id = ? AND version = ?`,
      )
      .run(stateJson, artifactId, existing.version);

    return { ...existing, uiState: mergedState, updatedAt: now };
  }

  getArtifactVersions(artifactId: string): Artifact[] {
    const parent = this.getArtifact(artifactId);
    if (!parent) return [];
    const rows = this.db
      .prepare(
        `SELECT artifact_id, version, title, kind, source_code, ui_state_json, created_at
         FROM artifact_versions
         WHERE artifact_id = ?
         ORDER BY version DESC`,
      )
      .all(artifactId) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: String(row.artifact_id),
      threadId: parent.threadId,
      title: String(row.title),
      kind: String(row.kind) as Artifact["kind"],
      category: parent.category,
      version: Number(row.version),
      sourceCode: String(row.source_code),
      uiState: JSON.parse(String(row.ui_state_json)) as Record<string, unknown>,
      teamId: parent.teamId,
      createdBy: parent.createdBy,
      createdByName: parent.createdByName,
      sharedWithTeam: parent.sharedWithTeam,
      shareCode: parent.shareCode,
      updatedAt: String(row.created_at),
    }));
  }

  // ---------------------------------------------------------------------------
  // Teams & Real-Time Artifact Comments
  // ---------------------------------------------------------------------------

  private listTeamMembers(teamId: string): TeamMember[] {
    const rows = this.db
      .prepare(
        `SELECT id, team_id, name, email, role, color, online, joined_at
         FROM team_members
         WHERE team_id = ?
         ORDER BY joined_at ASC`,
      )
      .all(teamId) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: String(row.id),
      teamId: String(row.team_id),
      name: String(row.name),
      email: row.email ? String(row.email) : undefined,
      role: String(row.role) as TeamRole,
      color: String(row.color ?? "#0e9f84"),
      online: Boolean(Number(row.online ?? 0)),
      joinedAt: String(row.joined_at),
    }));
  }

  private mapTeamRow(row: Record<string, unknown>): Team {
    const id = String(row.id);
    return {
      id,
      name: String(row.name),
      description: String(row.description ?? ""),
      inviteCode: String(row.invite_code),
      createdBy: String(row.created_by),
      members: this.listTeamMembers(id),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listTeams(): Team[] {
    const rows = this.db
      .prepare(`SELECT * FROM teams ORDER BY updated_at DESC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapTeamRow(r));
  }

  getTeam(teamId: string): Team | null {
    const row = this.db
      .prepare(`SELECT * FROM teams WHERE id = ?`)
      .get(teamId) as Record<string, unknown> | undefined;
    return row ? this.mapTeamRow(row) : null;
  }

  getTeamByInviteCode(inviteCode: string): Team | null {
    const row = this.db
      .prepare(`SELECT * FROM teams WHERE UPPER(invite_code) = UPPER(?)`)
      .get(inviteCode.trim()) as Record<string, unknown> | undefined;
    return row ? this.mapTeamRow(row) : null;
  }

  createTeam(input: {
    name: string;
    description?: string;
    ownerName?: string;
    ownerEmail?: string;
  }): Team {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const inviteCode = this.generateShortCode("KARLI");
    const ownerName = input.ownerName?.trim() || "You";

    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `INSERT INTO teams (id, name, description, invite_code, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, input.name.trim(), input.description?.trim() ?? "", inviteCode, ownerName, now, now);

      this.db
        .prepare(
          `INSERT INTO team_members (id, team_id, name, email, role, color, online, joined_at)
           VALUES (?, ?, ?, ?, 'owner', '#0e9f84', 1, ?)`,
        )
        .run(crypto.randomUUID(), id, ownerName, input.ownerEmail ?? null, now);

      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return this.getTeam(id)!;
  }

  addTeamMember(input: {
    teamId: string;
    name: string;
    email?: string;
    role?: TeamRole;
    color?: string;
    online?: boolean;
  }): Team | null {
    const team = this.getTeam(input.teamId);
    if (!team) return null;
    const palette = ["#0e9f84", "#2563eb", "#7c3aed", "#d97706", "#e11d48", "#0891b2"];
    const color = input.color || palette[team.members.length % palette.length]!;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO team_members (id, team_id, name, email, role, color, online, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        input.teamId,
        input.name.trim(),
        input.email?.trim() || null,
        input.role ?? "editor",
        color,
        input.online ? 1 : 0,
        now,
      );
    this.db
      .prepare(`UPDATE teams SET updated_at = ? WHERE id = ?`)
      .run(now, input.teamId);
    return this.getTeam(input.teamId);
  }

  removeTeamMember(teamId: string, memberId: string): Team | null {
    this.db
      .prepare(`DELETE FROM team_members WHERE team_id = ? AND id = ?`)
      .run(teamId, memberId);
    return this.getTeam(teamId);
  }

  deleteTeam(teamId: string): boolean {
    this.db
      .prepare(`UPDATE artifacts SET team_id = NULL, shared_with_team = 0 WHERE team_id = ?`)
      .run(teamId);
    const res = this.db.prepare(`DELETE FROM teams WHERE id = ?`).run(teamId);
    return Number(res.changes ?? 0) > 0;
  }

  private mapCommentRow(row: Record<string, unknown>): ArtifactComment {
    let anchor: ArtifactCommentAnchor | undefined;
    if (typeof row.anchor_json === "string" && row.anchor_json) {
      try {
        anchor = JSON.parse(row.anchor_json) as ArtifactCommentAnchor;
      } catch {
        anchor = undefined;
      }
    }
    let replies: ArtifactCommentReply[] = [];
    if (typeof row.replies_json === "string" && row.replies_json) {
      try {
        const parsed = JSON.parse(row.replies_json);
        if (Array.isArray(parsed)) replies = parsed as ArtifactCommentReply[];
      } catch {
        replies = [];
      }
    }
    let reactions: ArtifactCommentReaction[] = [];
    if (typeof row.reactions_json === "string" && row.reactions_json) {
      try {
        const parsed = JSON.parse(row.reactions_json);
        if (Array.isArray(parsed)) reactions = parsed as ArtifactCommentReaction[];
      } catch {
        reactions = [];
      }
    }
    const rawAiStatus = String(row.ai_status ?? "idle");
    const aiStatus: ArtifactComment["aiStatus"] =
      rawAiStatus === "queued" || rawAiStatus === "working" || rawAiStatus === "done"
        ? rawAiStatus
        : "idle";

    return {
      id: String(row.id),
      artifactId: String(row.artifact_id),
      authorName: String(row.author_name),
      authorColor: String(row.author_color ?? "#0e9f84"),
      quote: row.quote ? String(row.quote) : undefined,
      body: String(row.body),
      resolved: Boolean(Number(row.resolved ?? 0)),
      anchor,
      replies,
      reactions,
      aiStatus,
      editedAt: row.edited_at ? String(row.edited_at) : undefined,
      createdAt: String(row.created_at),
    };
  }

  listArtifactComments(artifactId: string): ArtifactComment[] {
    const rows = this.db
      .prepare(
        `SELECT id, artifact_id, author_name, author_color, quote, body, resolved,
                anchor_json, replies_json, reactions_json, ai_status, edited_at, created_at
         FROM artifact_comments
         WHERE artifact_id = ?
         ORDER BY created_at DESC`,
      )
      .all(artifactId) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapCommentRow(row));
  }

  addArtifactComment(input: {
    artifactId: string;
    authorName: string;
    authorColor?: string;
    quote?: string;
    body: string;
    anchor?: ArtifactCommentAnchor;
    aiStatus?: ArtifactComment["aiStatus"];
  }): ArtifactComment {
    const comment: ArtifactComment = {
      id: crypto.randomUUID(),
      artifactId: input.artifactId,
      authorName: input.authorName.trim() || "Teammate",
      authorColor: input.authorColor ?? "#0e9f84",
      quote: input.quote?.trim() || undefined,
      body: input.body.trim(),
      resolved: false,
      anchor: input.anchor,
      replies: [],
      reactions: [],
      aiStatus: input.aiStatus ?? "idle",
      createdAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO artifact_comments
           (id, artifact_id, author_name, author_color, quote, body, resolved,
            anchor_json, replies_json, reactions_json, ai_status, edited_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, '[]', '[]', ?, NULL, ?)`,
      )
      .run(
        comment.id,
        comment.artifactId,
        comment.authorName,
        comment.authorColor,
        comment.quote ?? null,
        comment.body,
        comment.anchor ? JSON.stringify(comment.anchor) : null,
        comment.aiStatus,
        comment.createdAt,
      );
    return comment;
  }

  updateArtifactComment(
    commentId: string,
    patch: {
      resolved?: boolean;
      body?: string;
      anchor?: ArtifactCommentAnchor;
      aiStatus?: ArtifactComment["aiStatus"];
      addReply?: { authorName: string; authorColor?: string; body: string };
      toggleReaction?: { emoji: string; authorName: string };
    },
  ): ArtifactComment | null {
    const row = this.db
      .prepare(
        `SELECT id, artifact_id, author_name, author_color, quote, body, resolved,
                anchor_json, replies_json, reactions_json, ai_status, edited_at, created_at
         FROM artifact_comments WHERE id = ?`,
      )
      .get(commentId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const current = this.mapCommentRow(row);
    const nextResolved =
      typeof patch.resolved === "boolean" ? patch.resolved : current.resolved;
    const nextBody =
      typeof patch.body === "string" && patch.body.trim()
        ? patch.body.trim()
        : current.body;
    const nextEditedAt =
      typeof patch.body === "string" && patch.body.trim() !== current.body
        ? new Date().toISOString()
        : current.editedAt;
    const nextAnchor = patch.anchor ?? current.anchor;
    const nextAiStatus = patch.aiStatus ?? current.aiStatus;

    let nextReplies = current.replies ?? [];
    if (patch.addReply && patch.addReply.body.trim()) {
      nextReplies = [
        ...nextReplies,
        {
          id: crypto.randomUUID(),
          authorName: patch.addReply.authorName.trim() || "You",
          authorColor: patch.addReply.authorColor ?? "#0e9f84",
          body: patch.addReply.body.trim(),
          createdAt: new Date().toISOString(),
        },
      ];
    }

    let nextReactions = current.reactions ?? [];
    if (patch.toggleReaction && patch.toggleReaction.emoji) {
      const { emoji, authorName } = patch.toggleReaction;
      const author = authorName.trim() || "You";
      const existing = nextReactions.find((r) => r.emoji === emoji);
      if (existing) {
        const hasAuthor = existing.authors.includes(author);
        const authors = hasAuthor
          ? existing.authors.filter((a) => a !== author)
          : [...existing.authors, author];
        nextReactions =
          authors.length > 0
            ? nextReactions.map((r) => (r.emoji === emoji ? { emoji, authors } : r))
            : nextReactions.filter((r) => r.emoji !== emoji);
      } else {
        nextReactions = [...nextReactions, { emoji, authors: [author] }];
      }
    }

    this.db
      .prepare(
        `UPDATE artifact_comments
         SET resolved = ?, body = ?, anchor_json = ?, replies_json = ?, reactions_json = ?, ai_status = ?, edited_at = ?
         WHERE id = ?`,
      )
      .run(
        nextResolved ? 1 : 0,
        nextBody,
        nextAnchor ? JSON.stringify(nextAnchor) : null,
        JSON.stringify(nextReplies),
        JSON.stringify(nextReactions),
        nextAiStatus,
        nextEditedAt ?? null,
        commentId,
      );

    return {
      ...current,
      resolved: nextResolved,
      body: nextBody,
      anchor: nextAnchor,
      replies: nextReplies,
      reactions: nextReactions,
      aiStatus: nextAiStatus,
      editedAt: nextEditedAt,
    };
  }

  toggleResolveArtifactComment(commentId: string, resolved: boolean): ArtifactComment | null {
    return this.updateArtifactComment(commentId, { resolved });
  }

  deleteArtifactComment(commentId: string): boolean {
    const res = this.db.prepare(`DELETE FROM artifact_comments WHERE id = ?`).run(commentId);
    return Number(res.changes ?? 0) > 0;
  }

  upsertMemoryFts(file: string, content: string): void {
    this.db.prepare(`DELETE FROM memory_fts WHERE file = ?`).run(file);
    this.db
      .prepare(`INSERT INTO memory_fts (file, content) VALUES (?, ?)`)
      .run(file, content);
  }

  searchMemoryFts(query: string, limit = 8): Array<{ file: string; snippet: string }> {
    const sanitized = query
      .trim()
      .replace(/["'*^]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .join(" OR ");
    if (!sanitized) return [];

    const stmt = this.db.prepare(
      `SELECT file, snippet(memory_fts, 1, '[', ']', '…', 24) AS snippet
       FROM memory_fts
       WHERE memory_fts MATCH ?
       LIMIT ?`,
    );
    const rows = stmt.all(sanitized, limit) as Array<{ file: string; snippet: string }>;
    return rows.map((r) => ({ file: String(r.file), snippet: String(r.snippet) }));
  }

  private mapScheduleRow(row: Record<string, unknown>): Schedule {
    return {
      id: String(row.id),
      hostId: String(row.host_id),
      threadId: row.thread_id ? String(row.thread_id) : null,
      name: String(row.name),
      cronExpression: row.cron_expression ? String(row.cron_expression) : null,
      runAt: row.run_at ? String(row.run_at) : null,
      timezone: String(row.timezone),
      goal: String(row.goal),
      misfirePolicy: String(row.misfire_policy) as MisfirePolicy,
      enabled: Number(row.enabled) === 1,
      lastRunAt: row.last_run_at ? String(row.last_run_at) : null,
      nextRunAt: row.next_run_at ? String(row.next_run_at) : null,
    };
  }

  listSchedules(): Schedule[] {
    const rows = this.db
      .prepare(`SELECT * FROM schedules ORDER BY created_at DESC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapScheduleRow(r));
  }

  getSchedule(scheduleId: string): Schedule | null {
    const row = this.db
      .prepare(`SELECT * FROM schedules WHERE id = ?`)
      .get(scheduleId) as Record<string, unknown> | undefined;
    return row ? this.mapScheduleRow(row) : null;
  }

  createSchedule(input: {
    id?: string;
    hostId: string;
    threadId?: string | null;
    name: string;
    cronExpression?: string | null;
    runAt?: string | null;
    timezone?: string;
    goal: string;
    misfirePolicy?: MisfirePolicy;
    enabled?: boolean;
    nextRunAt?: string | null;
  }): Schedule {
    const now = new Date().toISOString();
    const schedule: Schedule = {
      id: input.id ?? crypto.randomUUID(),
      hostId: input.hostId,
      threadId: input.threadId ?? null,
      name: input.name,
      cronExpression: input.cronExpression ?? null,
      runAt: input.runAt ?? null,
      timezone: input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC",
      goal: input.goal,
      misfirePolicy: input.misfirePolicy ?? "run_once",
      enabled: input.enabled ?? true,
      lastRunAt: null,
      nextRunAt: input.nextRunAt ?? input.runAt ?? null,
    };

    this.db
      .prepare(
        `INSERT INTO schedules (
          id, host_id, thread_id, name, cron_expression, run_at, timezone,
          goal, misfire_policy, enabled, last_run_at, next_run_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        schedule.id,
        schedule.hostId,
        schedule.threadId,
        schedule.name,
        schedule.cronExpression ?? null,
        schedule.runAt ?? null,
        schedule.timezone,
        schedule.goal,
        schedule.misfirePolicy,
        schedule.enabled ? 1 : 0,
        schedule.lastRunAt ?? null,
        schedule.nextRunAt ?? null,
        now,
        now,
      );

    return schedule;
  }

  getDueSchedules(nowIso: string): Schedule[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM schedules
         WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
         ORDER BY next_run_at ASC`,
      )
      .all(nowIso) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapScheduleRow(r));
  }

  updateScheduleRunState(
    scheduleId: string,
    update: { lastRunAt?: string | null; nextRunAt: string | null; enabled?: boolean },
  ): void {
    const now = new Date().toISOString();
    const existing = this.getSchedule(scheduleId);
    if (!existing) return;

    this.db
      .prepare(
        `UPDATE schedules
         SET last_run_at = ?, next_run_at = ?, enabled = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        update.lastRunAt !== undefined ? update.lastRunAt : (existing.lastRunAt ?? null),
        update.nextRunAt,
        (update.enabled ?? existing.enabled) ? 1 : 0,
        now,
        scheduleId,
      );
  }

  toggleSchedule(scheduleId: string, enabled: boolean, nextRunAt?: string | null): Schedule | null {
    const existing = this.getSchedule(scheduleId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const resolvedNext = nextRunAt !== undefined ? nextRunAt : (existing.nextRunAt ?? null);
    this.db
      .prepare(
        `UPDATE schedules SET enabled = ?, next_run_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(enabled ? 1 : 0, resolvedNext, now, scheduleId);
    return this.getSchedule(scheduleId);
  }

  deleteSchedule(scheduleId: string): boolean {
    const res = this.db.prepare(`DELETE FROM schedules WHERE id = ?`).run(scheduleId);
    return Number(res.changes) > 0;
  }

  hasSavedModelRoutingSettings(): boolean {
    const row = this.db
      .prepare(`SELECT 1 FROM settings WHERE key = ?`)
      .get("model_routing");
    return Boolean(row);
  }

  getModelRoutingSettings(): ModelRoutingSettings {
    const row = this.db
      .prepare(`SELECT value_json FROM settings WHERE key = ?`)
      .get("model_routing") as { value_json: string } | undefined;

    if (!row) {
      return DEFAULT_MODEL_ROUTING_SETTINGS;
    }

    try {
      return ModelRoutingSettingsSchema.parse(JSON.parse(String(row.value_json)));
    } catch {
      return DEFAULT_MODEL_ROUTING_SETTINGS;
    }
  }

  saveModelRoutingSettings(input: ModelRoutingSettings): ModelRoutingSettings {
    const validated = ModelRoutingSettingsSchema.parse(input);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run("model_routing", JSON.stringify(validated), now);
    return validated;
  }

  getVirtualComputerMode(): VirtualComputerMode {
    const row = this.db
      .prepare(`SELECT value_json FROM settings WHERE key = ?`)
      .get("virtual_computer_mode") as { value_json: string } | undefined;
    if (!row) return "linux-vm";
    try {
      const parsed = JSON.parse(String(row.value_json));
      if (
        parsed === "linux-vm" ||
        parsed === "host-desktop" ||
        parsed === "local-workspace"
      ) {
        return parsed;
      }
    } catch {
      // Ignore
    }
    return "linux-vm";
  }

  saveVirtualComputerMode(mode: VirtualComputerMode): VirtualComputerMode {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run("virtual_computer_mode", JSON.stringify(mode), now);
    return mode;
  }

  private mapPluginRow(row: Record<string, unknown>): PluginConfig {
    return PluginConfigSchema.parse({
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      description: String(row.description ?? ""),
      category: String(row.category ?? "connector"),
      transport: String(row.transport) as PluginConfig["transport"],
      enabled: Number(row.enabled) === 1,
      command: row.command ? String(row.command) : undefined,
      args: JSON.parse(String(row.args_json ?? "[]")),
      env: JSON.parse(String(row.env_json ?? "{}")),
      url: row.url ? String(row.url) : undefined,
      headers: JSON.parse(String(row.headers_json ?? "{}")),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    });
  }

  ensureDefaultComposioPlugin(): PluginConfig | null {
    const existing = this.db
      .prepare(`SELECT * FROM plugins WHERE slug = 'composio'`)
      .get() as Record<string, unknown> | undefined;
    if (existing) {
      return this.mapPluginRow(existing);
    }
    const optedOut = this.db
      .prepare(`SELECT value_json FROM settings WHERE key = 'composio_default_removed'`)
      .get() as { value_json: string } | undefined;
    if (optedOut?.value_json === "true") {
      return null;
    }
    return this.upsertPlugin(DEFAULT_COMPOSIO_PLUGIN_CONFIG);
  }

  clearComposioOptOut(): void {
    this.db.prepare(`DELETE FROM settings WHERE key = 'composio_default_removed'`).run();
  }

  listPlugins(): PluginConfig[] {
    const rows = this.db
      .prepare(`SELECT * FROM plugins ORDER BY updated_at DESC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapPluginRow(r));
  }

  upsertPlugin(input: {
    id?: string;
    slug: string;
    name: string;
    description?: string;
    category?: string;
    transport: PluginConfig["transport"];
    enabled?: boolean;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
  }): PluginConfig {
    const now = new Date().toISOString();
    const existing = this.db
      .prepare(`SELECT id, created_at FROM plugins WHERE slug = ?`)
      .get(input.slug) as { id: string; created_at: string } | undefined;

    const plugin = PluginConfigSchema.parse({
      id: existing?.id ?? input.id ?? crypto.randomUUID(),
      slug: input.slug.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
      name: input.name.trim(),
      description: input.description ?? "",
      category: input.category ?? "connector",
      transport: input.transport,
      enabled: input.enabled ?? true,
      command: input.command,
      args: input.args ?? [],
      env: input.env ?? {},
      url: input.url,
      headers: input.headers ?? {},
      createdAt: existing?.created_at ?? now,
      updatedAt: now,
    });

    this.db
      .prepare(
        `INSERT INTO plugins (
          id, slug, name, description, category, transport, enabled,
          command, args_json, env_json, url, headers_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          category = excluded.category,
          transport = excluded.transport,
          enabled = excluded.enabled,
          command = excluded.command,
          args_json = excluded.args_json,
          env_json = excluded.env_json,
          url = excluded.url,
          headers_json = excluded.headers_json,
          updated_at = excluded.updated_at`,
      )
      .run(
        plugin.id,
        plugin.slug,
        plugin.name,
        plugin.description,
        plugin.category,
        plugin.transport,
        plugin.enabled ? 1 : 0,
        plugin.command ?? null,
        JSON.stringify(plugin.args),
        JSON.stringify(plugin.env),
        plugin.url ?? null,
        JSON.stringify(plugin.headers),
        plugin.createdAt,
        plugin.updatedAt,
      );

    return plugin;
  }

  togglePlugin(idOrSlug: string, enabled: boolean): PluginConfig | null {
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE plugins SET enabled = ?, updated_at = ? WHERE id = ? OR slug = ?`)
      .run(enabled ? 1 : 0, now, idOrSlug, idOrSlug);
    const row = this.db
      .prepare(`SELECT * FROM plugins WHERE id = ? OR slug = ?`)
      .get(idOrSlug, idOrSlug) as Record<string, unknown> | undefined;
    return row ? this.mapPluginRow(row) : null;
  }

  deletePlugin(idOrSlug: string): boolean {
    const existing = this.db
      .prepare(`SELECT slug FROM plugins WHERE id = ? OR slug = ?`)
      .get(idOrSlug, idOrSlug) as { slug: string } | undefined;
    const res = this.db
      .prepare(`DELETE FROM plugins WHERE id = ? OR slug = ?`)
      .run(idOrSlug, idOrSlug);
    if (Number(res.changes) > 0 && existing?.slug === "composio") {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO settings (key, value_json, updated_at) VALUES ('composio_default_removed', 'true', ?)
           ON CONFLICT(key) DO UPDATE SET value_json = 'true', updated_at = excluded.updated_at`,
        )
        .run(now);
    }
    return Number(res.changes) > 0;
  }

  close(): void {
    this.db.close();
  }
}

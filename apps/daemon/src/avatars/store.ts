import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  Avatar,
  AvatarCandidate,
  AvatarClip,
  AvatarSpec,
  AvatarStatus,
} from "@karli/protocol";

const LOCAL_USER_ID = "00000000-0000-4000-8000-000000000001";

/**
 * Avatar rows live in the daemon's SQLite file; media lives on disk under
 * {dataDir}/avatars/{avatarId}/v{version}/.
 */
export class AvatarStore {
  readonly rootDir: string;

  constructor(
    private readonly db: DatabaseSync,
    dataDir: string,
  ) {
    this.rootDir = join(dataDir, "avatars");
    mkdirSync(this.rootDir, { recursive: true });
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS avatars (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        spec_json TEXT NOT NULL,
        status TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 0,
        candidates_json TEXT NOT NULL DEFAULT '[]',
        anchor_path TEXT,
        clips_json TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 0,
        provider TEXT NOT NULL,
        spent_usd REAL NOT NULL DEFAULT 0,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  create(spec: AvatarSpec, provider: string): Avatar {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO avatars (id, user_id, spec_json, status, version, provider, created_at, updated_at)
         VALUES (?, ?, ?, 'drafting', 1, ?, ?, ?)`,
      )
      .run(id, LOCAL_USER_ID, JSON.stringify(spec), provider, now, now);
    return this.get(id)!;
  }

  get(id: string): Avatar | null {
    const row = this.db.prepare("SELECT * FROM avatars WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRow(row) : null;
  }

  list(): Avatar[] {
    const rows = this.db
      .prepare("SELECT * FROM avatars WHERE user_id = ? ORDER BY created_at DESC")
      .all(LOCAL_USER_ID) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapRow(row));
  }

  getActive(): Avatar | null {
    const row = this.db
      .prepare("SELECT * FROM avatars WHERE user_id = ? AND is_active = 1 LIMIT 1")
      .get(LOCAL_USER_ID) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  update(
    id: string,
    patch: Partial<{
      spec: AvatarSpec;
      status: AvatarStatus;
      version: number;
      candidates: AvatarCandidate[];
      anchorPath: string | null;
      clips: AvatarClip[];
      provider: string;
      error: string | null;
    }>,
  ): Avatar | null {
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    const add = (col: string, value: string | number | null) => {
      sets.push(`${col} = ?`);
      values.push(value);
    };
    if (patch.spec !== undefined) add("spec_json", JSON.stringify(patch.spec));
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.version !== undefined) add("version", patch.version);
    if (patch.candidates !== undefined) add("candidates_json", JSON.stringify(patch.candidates));
    if (patch.anchorPath !== undefined) add("anchor_path", patch.anchorPath);
    if (patch.clips !== undefined) add("clips_json", JSON.stringify(patch.clips));
    if (patch.provider !== undefined) add("provider", patch.provider);
    if (patch.error !== undefined) add("error", patch.error);
    add("updated_at", new Date().toISOString());
    this.db.prepare(`UPDATE avatars SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    return this.get(id);
  }

  addSpend(id: string, usd: number): void {
    if (usd <= 0) return;
    this.db.prepare("UPDATE avatars SET spent_usd = spent_usd + ? WHERE id = ?").run(usd, id);
  }

  setActive(id: string): Avatar | null {
    this.db.prepare("UPDATE avatars SET is_active = 0 WHERE user_id = ?").run(LOCAL_USER_ID);
    this.db.prepare("UPDATE avatars SET is_active = 1 WHERE id = ?").run(id);
    return this.get(id);
  }

  clearActive(): void {
    this.db.prepare("UPDATE avatars SET is_active = 0 WHERE user_id = ?").run(LOCAL_USER_ID);
  }

  delete(id: string): boolean {
    const result = this.db.prepare("DELETE FROM avatars WHERE id = ?").run(id);
    rmSync(join(this.rootDir, id), { recursive: true, force: true });
    return Number(result.changes) > 0;
  }

  /** Writes a media file and returns its path relative to the avatar directory. */
  writeFile(avatarId: string, relPath: string, data: Uint8Array): string {
    const full = this.resolveFile(avatarId, relPath);
    if (!full) throw new Error(`Invalid avatar file path: ${relPath}`);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, data);
    return relPath;
  }

  /** Resolves a path inside an avatar's directory, refusing anything that escapes it. */
  resolveFile(avatarId: string, relPath: string): string | null {
    if (!/^[0-9a-f-]{36}$/i.test(avatarId)) return null;
    const base = join(this.rootDir, avatarId);
    const full = normalize(join(base, relPath));
    const rel = relative(base, full);
    if (!rel || rel.startsWith("..") || rel.includes(`..${sep}`)) return null;
    return full;
  }

  fileExists(avatarId: string, relPath: string): boolean {
    const full = this.resolveFile(avatarId, relPath);
    return full !== null && existsSync(full);
  }

  fileUrl(avatarId: string, relPath: string): string {
    return `/api/avatars/${avatarId}/files/${relPath}`;
  }

  private mapRow(row: Record<string, unknown>): Avatar {
    const id = String(row.id);
    const anchorPath = row.anchor_path ? String(row.anchor_path) : null;
    return {
      id,
      spec: JSON.parse(String(row.spec_json)) as AvatarSpec,
      status: String(row.status) as AvatarStatus,
      version: Number(row.version),
      candidates: JSON.parse(String(row.candidates_json)) as AvatarCandidate[],
      anchorUrl: anchorPath ? this.fileUrl(id, anchorPath) : null,
      clips: JSON.parse(String(row.clips_json)) as AvatarClip[],
      isActive: Number(row.is_active) === 1,
      provider: String(row.provider),
      spentUsd: Math.round(Number(row.spent_usd) * 10000) / 10000,
      error: row.error ? String(row.error) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}

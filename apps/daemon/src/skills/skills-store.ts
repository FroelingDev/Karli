import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export interface KarliSkillRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  triggers: string[];
  version: number;
  path: string;
  content: string;
  instructions: string;
  updatedAt: string;
}

export interface SaveKarliSkillInput {
  slug: string;
  name: string;
  description: string;
  instructions: string;
  triggers?: string[];
}

function normalizeSlug(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean || "custom-skill";
}

function parseSkillMarkdown(
  slug: string,
  fullPath: string,
  raw: string,
  updatedAt: string,
): KarliSkillRecord {
  let name = slug;
  let description = "Karli workflow skill";
  let version = 1;
  let triggers: string[] = [];
  let instructions = raw.trim();

  const fmMatch = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (fmMatch) {
    const fm = fmMatch[1] ?? "";
    instructions = (fmMatch[2] ?? "").trim();

    const nameMatch = fm.match(/^name:\s*(.+)$/m);
    if (nameMatch?.[1]) {
      name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
    }

    const descMatch = fm.match(/^description:\s*(.+)$/m);
    if (descMatch?.[1]) {
      description = descMatch[1].trim().replace(/^["']|["']$/g, "");
    }

    const verMatch = fm.match(/^version:\s*(\d+)/m);
    if (verMatch?.[1]) {
      const parsed = Number.parseInt(verMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) version = parsed;
    }

    const trigMatch = fm.match(/^triggers:\s*\[([^\]]*)\]/m);
    if (trigMatch?.[1]) {
      triggers = trigMatch[1]
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    }
  } else {
    const heading = raw.match(/^#\s+(.+)$/m);
    if (heading?.[1]) name = heading[1].trim();
  }

  return {
    id: slug,
    slug,
    name,
    description,
    triggers,
    version,
    path: fullPath,
    content: raw,
    instructions,
    updatedAt,
  };
}

function formatSkillMarkdown(params: {
  name: string;
  description: string;
  version: number;
  triggers: string[];
  updatedAt: string;
  instructions: string;
}): string {
  const esc = (s: string) => s.replace(/"/g, '\\"');
  const triggersLine =
    params.triggers.length > 0
      ? `triggers: [${params.triggers.map((t) => `"${esc(t)}"`).join(", ")}]\n`
      : "";
  return [
    "---",
    `name: "${esc(params.name)}"`,
    `description: "${esc(params.description)}"`,
    `version: ${params.version}`,
    `updatedAt: "${params.updatedAt}"`,
    triggersLine ? triggersLine.trimEnd() : null,
    "---",
    "",
    params.instructions.trim(),
    "",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/**
 * Manages Karli's self-improving workflow skills stored as human-readable
 * `skills/<slug>/SKILL.md` playbooks. Every skill has a version that auto-increments
 * as Karli refines it from experience and user feedback.
 */
export class KarliSkillsStore {
  private readonly primarySkillsDir: string;
  private readonly extraSearchDirs: string[];

  constructor(workspaceDir: string, dataDir?: string) {
    this.primarySkillsDir = join(workspaceDir, "skills");
    mkdirSync(this.primarySkillsDir, { recursive: true });
    this.extraSearchDirs =
      dataDir && join(dataDir, "skills") !== this.primarySkillsDir
        ? [join(dataDir, "skills")]
        : [];
  }

  list(): KarliSkillRecord[] {
    const bySlug = new Map<string, KarliSkillRecord>();
    const dirs = [this.primarySkillsDir, ...this.extraSearchDirs];

    for (const root of dirs) {
      if (!existsSync(root)) continue;
      let entries: string[] = [];
      try {
        entries = readdirSync(root);
      } catch {
        continue;
      }

      for (const entry of entries) {
        const skillPath = join(root, entry, "SKILL.md");
        if (!existsSync(skillPath)) continue;
        const slug = normalizeSlug(entry);
        if (bySlug.has(slug)) continue;
        try {
          const raw = readFileSync(skillPath, "utf8");
          const stat = statSync(skillPath);
          bySlug.set(
            slug,
            parseSkillMarkdown(slug, skillPath, raw, stat.mtime.toISOString()),
          );
        } catch {
          // Skip unreadable skill
        }
      }
    }

    return Array.from(bySlug.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
  }

  read(nameOrSlug: string): KarliSkillRecord | null {
    const needle = nameOrSlug.trim().toLowerCase();
    const normalized = normalizeSlug(nameOrSlug);
    const all = this.list();
    return (
      all.find((s) => s.slug === normalized) ??
      all.find((s) => s.name.toLowerCase() === needle) ??
      all.find((s) => s.slug.includes(normalized) || s.name.toLowerCase().includes(needle)) ??
      null
    );
  }

  save(input: SaveKarliSkillInput): KarliSkillRecord {
    const slug = normalizeSlug(input.slug || input.name);
    const existing = this.read(slug);
    const nextVersion = existing ? existing.version + 1 : 1;
    const now = new Date().toISOString();
    const dir = join(this.primarySkillsDir, slug);
    mkdirSync(dir, { recursive: true });
    const fullPath = join(dir, "SKILL.md");

    const name = input.name.trim() || existing?.name || slug;
    const description =
      input.description.trim() || existing?.description || "Learned Karli workflow skill";
    const triggers = (input.triggers ?? existing?.triggers ?? [])
      .map((t) => t.trim())
      .filter(Boolean);
    const instructions = input.instructions.trim() || existing?.instructions || "";

    const markdown = formatSkillMarkdown({
      name,
      description,
      version: nextVersion,
      triggers,
      updatedAt: now,
      instructions,
    });

    writeFileSync(fullPath, markdown, "utf8");
    return parseSkillMarkdown(slug, fullPath, markdown, now);
  }

  delete(slugOrId: string): boolean {
    const slug = normalizeSlug(slugOrId);
    const targetDir = join(this.primarySkillsDir, slug);
    if (!existsSync(targetDir)) return false;
    rmSync(targetDir, { recursive: true, force: true });
    return true;
  }

  /**
   * Builds a compact index of all learned skills injected into Karli's system prompt
   * so Karli automatically knows which playbooks it already owns.
   */
  getPromptIndex(maxSkills = 30): string {
    const skills = this.list().slice(0, maxSkills);
    if (skills.length === 0) {
      return "No custom skills saved yet. When you solve a repeatable workflow or learn a user preference for a recurring task, save it via `karli_skill_save`.";
    }

    const lines = skills.map((s) => {
      const trig = s.triggers.length > 0 ? ` [triggers: ${s.triggers.join(", ")}]` : "";
      return `- **${s.slug}** (v${s.version}) — ${s.name}: ${s.description}${trig}`;
    });
    return [
      "Available learned skills (call `karli_skill_read` before executing a matching task, and `karli_skill_save` to refine them as you learn):",
      ...lines,
    ].join("\n");
  }
}

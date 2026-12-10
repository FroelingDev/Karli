import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SecretCategory, SecretMetadata } from "@karli/protocol";

const KEYCHAIN_SERVICE = "dev.karli.vault";
const KEYCHAIN_ACCOUNT = "master-key";

interface EncryptedSecretEntry {
  id: string;
  name: string;
  category: SecretCategory;
  service: string;
  username?: string;
  lastFour: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  createdAt: string;
  updatedAt: string;
}

interface VaultFileShape {
  version: 1;
  entries: EncryptedSecretEntry[];
}

function maskLastFour(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

/**
 * OS Keychain-backed AES-256-GCM encrypted secrets & password vault.
 * - On macOS: stores the 256-bit master key inside the native macOS Keychain (`dev.karli.vault`).
 * - On Linux/Windows/CI: stores the master key in a `0600` owner-only key file.
 * - Never writes plaintext passwords, API keys, or MCP tokens to disk.
 */
export class KarliSecretsVault {
  private readonly vaultPath: string;
  private readonly fallbackKeyPath: string;
  private readonly useKeychain: boolean;
  private masterKey: Buffer | null = null;
  private storageBackend: "macos-keychain" | "encrypted-file" = "encrypted-file";

  constructor(dataDir: string, options: { disableKeychain?: boolean } = {}) {
    mkdirSync(dataDir, { recursive: true });
    this.vaultPath = join(dataDir, "secrets.vault.json");
    this.fallbackKeyPath = join(dataDir, ".vault.key");
    this.useKeychain =
      !options.disableKeychain &&
      process.platform === "darwin" &&
      !process.env.VITEST;
  }

  get backend(): "macos-keychain" | "encrypted-file" {
    this.ensureMasterKey();
    return this.storageBackend;
  }

  private ensureMasterKey(): Buffer {
    if (this.masterKey) return this.masterKey;

    if (this.useKeychain) {
      try {
        const existingHex = execFileSync(
          "security",
          ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"],
          { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
        ).trim();
        if (/^[0-9a-f]{64}$/i.test(existingHex)) {
          this.masterKey = Buffer.from(existingHex, "hex");
          this.storageBackend = "macos-keychain";
          return this.masterKey;
        }
      } catch {
        // Key not yet stored in macOS Keychain — create one
      }

      try {
        const key = randomBytes(32);
        execFileSync(
          "security",
          [
            "add-generic-password",
            "-U",
            "-s",
            KEYCHAIN_SERVICE,
            "-a",
            KEYCHAIN_ACCOUNT,
            "-w",
            key.toString("hex"),
          ],
          { stdio: ["ignore", "ignore", "ignore"] },
        );
        this.masterKey = key;
        this.storageBackend = "macos-keychain";
        return this.masterKey;
      } catch {
        // Fall back to 0600 key file if Keychain is locked/headless
      }
    }

    if (existsSync(this.fallbackKeyPath)) {
      const hex = readFileSync(this.fallbackKeyPath, "utf8").trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        this.masterKey = Buffer.from(hex, "hex");
        this.storageBackend = "encrypted-file";
        return this.masterKey;
      }
    }

    const freshKey = randomBytes(32);
    mkdirSync(dirname(this.fallbackKeyPath), { recursive: true });
    writeFileSync(this.fallbackKeyPath, freshKey.toString("hex"), {
      encoding: "utf8",
      mode: 0o600,
    });
    try {
      chmodSync(this.fallbackKeyPath, 0o600);
    } catch {
      // Non-fatal
    }
    this.masterKey = freshKey;
    this.storageBackend = "encrypted-file";
    return this.masterKey;
  }

  private readVault(): VaultFileShape {
    if (!existsSync(this.vaultPath)) {
      return { version: 1, entries: [] };
    }
    try {
      const parsed = JSON.parse(readFileSync(this.vaultPath, "utf8")) as VaultFileShape;
      if (parsed && Array.isArray(parsed.entries)) {
        return parsed;
      }
    } catch {
      // Ignore corrupt file
    }
    return { version: 1, entries: [] };
  }

  private writeVault(vault: VaultFileShape): void {
    writeFileSync(this.vaultPath, JSON.stringify(vault, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    try {
      chmodSync(this.vaultPath, 0o600);
    } catch {
      // Non-fatal
    }
  }

  private encrypt(plaintext: string): { iv: string; authTag: string; ciphertext: string } {
    const key = this.ensureMasterKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      iv: iv.toString("base64"),
      authTag: authTag.toString("base64"),
      ciphertext: encrypted.toString("base64"),
    };
  }

  private decrypt(entry: EncryptedSecretEntry): string {
    const key = this.ensureMasterKey();
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(entry.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(entry.authTag, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(entry.ciphertext, "base64")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  }

  private toMetadata(entry: EncryptedSecretEntry): SecretMetadata {
    this.ensureMasterKey();
    return {
      id: entry.id,
      name: entry.name,
      category: entry.category,
      service: entry.service,
      username: entry.username,
      lastFour: entry.lastFour,
      storageBackend: this.storageBackend,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    };
  }

  list(): SecretMetadata[] {
    const vault = this.readVault();
    return vault.entries
      .map((e) => this.toMetadata(e))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  set(input: {
    name: string;
    value: string;
    category?: SecretCategory;
    service?: string;
    username?: string;
  }): SecretMetadata {
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new Error("Secret name is required");
    }
    if (!input.value) {
      throw new Error("Secret value is required");
    }

    const vault = this.readVault();
    const now = new Date().toISOString();
    const enc = this.encrypt(input.value);
    const existingIdx = vault.entries.findIndex(
      (e) => e.name.toLowerCase() === cleanName.toLowerCase(),
    );

    const entry: EncryptedSecretEntry = {
      id: existingIdx >= 0 ? vault.entries[existingIdx]!.id : crypto.randomUUID(),
      name: cleanName,
      category: input.category ?? "api-key",
      service: (input.service ?? "").trim(),
      username: input.username?.trim() || undefined,
      lastFour: maskLastFour(input.value),
      ...enc,
      createdAt: existingIdx >= 0 ? vault.entries[existingIdx]!.createdAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      vault.entries[existingIdx] = entry;
    } else {
      vault.entries.push(entry);
    }

    this.writeVault(vault);
    return this.toMetadata(entry);
  }

  reveal(idOrName: string): string | null {
    const vault = this.readVault();
    const entry = vault.entries.find(
      (e) => e.id === idOrName || e.name.toLowerCase() === idOrName.toLowerCase(),
    );
    if (!entry) return null;
    try {
      return this.decrypt(entry);
    } catch {
      return null;
    }
  }

  delete(idOrName: string): boolean {
    const vault = this.readVault();
    const before = vault.entries.length;
    vault.entries = vault.entries.filter(
      (e) => e.id !== idOrName && e.name.toLowerCase() !== idOrName.toLowerCase(),
    );
    if (vault.entries.length === before) return false;
    this.writeVault(vault);
    return true;
  }

  /**
   * Resolves `{{SECRET:NAME}}` placeholders inside strings (e.g. MCP headers or env vars)
   * strictly in memory at spawn time.
   */
  resolvePlaceholders(input: string): string {
    return input.replace(/\{\{SECRET:([A-Za-z0-9_.-]+)\}\}/g, (_match, name: string) => {
      const value = this.reveal(name);
      return value ?? "";
    });
  }

  /**
   * Redacts any stored secret values accidentally echoed in shell/tool output
   * before returning output to an LLM or persisting to thread events.
   */
  redactSecrets(text: string): string {
    if (!text) return text;
    const vault = this.readVault();
    let redacted = text;
    for (const entry of vault.entries) {
      try {
        const plain = this.decrypt(entry);
        if (plain.length >= 6 && redacted.includes(plain)) {
          redacted = redacted.split(plain).join(`[REDACTED:${entry.name}]`);
        }
      } catch {
        // Ignore undecryptable entry
      }
    }
    return redacted;
  }
}

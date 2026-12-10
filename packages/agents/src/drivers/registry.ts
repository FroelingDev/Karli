import type { AgentDriverId, DetectedAgent } from "@karli/protocol";
import type { AgentDriver } from "../types.js";
import { ClaudeCodeDriver } from "./claude-code.js";
import { CodexCliDriver } from "./codex-cli.js";
import { DirectApiDriver } from "./direct-api.js";
import { GeminiCliDriver } from "./gemini-cli.js";
import { OpenCodeDriver } from "./opencode.js";

export class AgentDriverRegistry {
  private readonly drivers = new Map<AgentDriverId, AgentDriver>();

  constructor(initialDrivers?: AgentDriver[]) {
    const defaults = initialDrivers ?? [
      new ClaudeCodeDriver(),
      new GeminiCliDriver(),
      new CodexCliDriver(),
      new OpenCodeDriver(),
      new DirectApiDriver(),
    ];
    for (const driver of defaults) {
      this.drivers.set(driver.id, driver);
    }
  }

  register(driver: AgentDriver): void {
    this.drivers.set(driver.id, driver);
  }

  get(id: AgentDriverId): AgentDriver | undefined {
    return this.drivers.get(id);
  }

  list(): AgentDriver[] {
    return Array.from(this.drivers.values());
  }

  async detectAll(): Promise<DetectedAgent[]> {
    return Promise.all(this.list().map((driver) => driver.detect()));
  }
}

import {
  createArtifactTemplateSource,
  getArtifactTemplateDefinition,
} from "@karli/artifacts";
import type { ArtifactCategory, DetectedAgent } from "@karli/protocol";
import { buildKarliSystemPrompt, formatRecentHistory } from "../prompt.js";
import type { AgentDriver, AgentTurnContext, AgentTurnResult } from "../types.js";

function detectRequestedCategories(prompt: string): ArtifactCategory[] {
  const lower = prompt.toLowerCase();
  const matched: ArtifactCategory[] = [];
  const rules: Array<[ArtifactCategory, RegExp]> = [
    ["design-system", /\b(design system|brand tokens|style guide|token kit)\b/],
    ["video-editing", /\b(video|video editing|motion|clip|reel|animation|storyboard|linkedin clip)\b/],
    ["docs", /\b(doc|docs|document|brief|spec|memo|runbook|markdown|proposal|report)\b/],
    ["slides", /\b(slide|slides|deck|presentation|pitch|keynote)\b/],
    ["sheets", /\b(sheet|sheets|spreadsheet|budget|forecast|table|ledger|invoice)\b/],
    ["design", /\b(design|prototype|mockup|wireframe|artboard|ui kit|component|interface)\b/],
    ["data", /\b(data|analytics|dashboard|metrics|chart|kpi|funnel|revenue|scrollyteller)\b/],
    ["whiteboard", /\b(whiteboard|sticky|brainstorm|kanban|board|planner|canvas|roadmap)\b/],
    ["app", /\b(app|mini app|tool|calculator|tracker|workbench|interactive)\b/],
  ];

  for (const [cat, regex] of rules) {
    if (regex.test(lower)) {
      matched.push(cat);
    }
  }

  // If the prompt mentions "artifact" or "create" without specifying a subtype, default to "app"
  if (matched.length === 0 && /\b(artifact|create|build|make)\b/.test(lower)) {
    return ["app"];
  }
  return matched;
}

function extractCustomTitle(prompt: string, fallback: string): string {
  const quoted = prompt.match(/["“]([^"”]{3,64})["”]/);
  if (quoted?.[1]) return quoted[1].trim();
  const titled = prompt.match(/(?:titled|called|named)\s+([A-Za-z0-9 &:'-]{3,54})/i);
  if (titled?.[1]) return titled[1].trim();
  return fallback;
}

/**
 * Direct OpenAI-compatible API driver (works with OpenRouter, OpenAI, Ollama, LM Studio).
 * When no API key is configured, falls back to a calm local sandbox responder so new users
 * can verify Karli's multi-message UX, all 7 interactive artifact types, and team collaboration immediately.
 */
export class DirectApiDriver implements AgentDriver {
  readonly id = "direct-api" as const;
  readonly label = "Direct API / Local";

  async detect(): Promise<DetectedAgent> {
    const apiKey = process.env.KARLI_API_KEY || process.env.OPENAI_API_KEY;
    const model = process.env.KARLI_API_MODEL || "local-karli-preview";
    return {
      driver: this.id,
      label: apiKey || process.env.KARLI_API_URL ? "Direct API" : "Karli Local Preview",
      authenticated: true,
      models: [model],
    };
  }

  async runTurn(context: AgentTurnContext): Promise<AgentTurnResult> {
    const apiKey = process.env.KARLI_API_KEY || process.env.OPENAI_API_KEY;
    const apiUrl =
      process.env.KARLI_API_URL || "https://api.openai.com/v1/chat/completions";
    const hasCustomEndpoint = Boolean(process.env.KARLI_API_URL);
    const model =
      context.model ||
      process.env.KARLI_API_MODEL ||
      (hasCustomEndpoint ? "qwen3-coder:30b" : "gpt-4o-mini");

    // A custom endpoint (e.g. Ollama/LM Studio on a local ThinkPad) needs no
    // API key: sending no Authorization header lets keyless local servers work,
    // while hosted providers still receive the configured key when present.
    if (!apiKey && !hasCustomEndpoint) {
      if (context.proactive && context.prompt.includes("SILENT_CHECK")) {
        context.callbacks.onNoReply?.("Nothing new to report");
        return { silent: true };
      }

      if (context.proactive) {
        context.callbacks.onMessage(
          `Scheduled check-in: ${context.prompt}`,
          { proactive: true },
        );
        return { messagesSentViaTool: true };
      }

      context.callbacks.onToolStatus({
        toolName: "thinking",
        label: "Active thinking…",
        state: "running",
      });
      await new Promise((r) => setTimeout(r, 90));

      context.callbacks.onToolStatus({
        toolName: "karli_memory_read",
        label: "Checking memory…",
        state: "running",
      });
      await new Promise((r) => setTimeout(r, 90));

      const teamIdMatch = context.prompt.match(/\[team:([0-9a-f-]{36})\]/i);
      const requestedTeamId = teamIdMatch?.[1] ?? null;
      const cleanPrompt = context.prompt.replace(/\[team:[0-9a-f-]{36}\]/gi, "").trim();

      const wantsArtifact =
        /\b(artifact|doc|docs|document|slide|slides|deck|sheet|sheets|spreadsheet|budget|design|design system|prototype|data|dashboard|whiteboard|kanban|planner|canvas|video|motion|clip|reel|app|interactive|board)\b/i.test(
          cleanPrompt,
        );

      if (wantsArtifact && context.callbacks.onArtifact) {
        const categories = detectRequestedCategories(cleanPrompt);
        const targetCategories: ArtifactCategory[] =
          categories.length > 0 ? categories.slice(0, 4) : ["app"];

        context.callbacks.onToolStatus({
          toolName: "artifact",
          label:
            targetCategories.length > 1
              ? `Creating ${targetCategories.length} artifacts…`
              : `Creating ${getArtifactTemplateDefinition(targetCategories[0]!).label.toLowerCase()} artifact…`,
          state: "running",
        });
        await new Promise((r) => setTimeout(r, 100));

        const labels = targetCategories.map(
          (cat) => getArtifactTemplateDefinition(cat).label,
        );
        context.callbacks.onMessage(
          targetCategories.length > 1
            ? `Putting together ${targetCategories.length} collaborative artifacts for you: **${labels.join(", ")}**.`
            : `Sure — I'm building an interactive **${labels[0]}** artifact for you now.`,
        );

        let lastArtifactId: string | undefined;
        const createdTitles: string[] = [];

        for (const cat of targetCategories) {
          const def = getArtifactTemplateDefinition(cat);
          const title =
            targetCategories.length === 1
              ? extractCustomTitle(cleanPrompt, def.defaultTitle)
              : def.defaultTitle;
          const built = createArtifactTemplateSource(cat, title);
          const artifactId = crypto.randomUUID();
          lastArtifactId = artifactId;
          createdTitles.push(built.title);

          context.callbacks.onArtifact({
            id: artifactId,
            threadId: context.threadId,
            title: built.title,
            kind: built.kind,
            category: cat,
            version: 1,
            sourceCode: built.sourceCode,
            uiState: {},
            teamId: requestedTeamId,
            sharedWithTeam: Boolean(requestedTeamId),
            createdByName: "Karli",
            updatedAt: new Date().toISOString(),
          });
        }

        context.callbacks.onMessage(
          targetCategories.length > 1
            ? `All ${targetCategories.length} artifacts (${createdTitles.join(", ")}) are live in the studio! Switch between them using the top tabs, edit directly, or click **Share** to invite teammates for real-time collaboration.`
            : `**${createdTitles[0]}** is live in your artifact canvas now. Edit anything directly — changes persist and sync in real time with teammates via **Share**, or tell me what to refine next.`,
          { artifactId: lastArtifactId },
        );

        context.callbacks.onToolStatus({
          toolName: "artifact",
          label: "Ready",
          state: "completed",
        });
        return { messagesSentViaTool: true };
      }

      context.callbacks.onToolStatus({
        toolName: "karli_memory_read",
        label: "Ready",
        state: "completed",
      });

      context.callbacks.onMessage(
        "Got it — I'm running in Karli Local Preview mode right now.",
      );
      context.callbacks.onMessage(
        `You said: "${cleanPrompt}". Ask me to create a **Doc**, **Slides**, **Sheet**, **Design prototype**, **Data dashboard**, **Whiteboard**, or **App** (or several at once!), or configure Claude Code, Antigravity CLI (ACP), or Codex CLI in Settings.`,
      );
      return { messagesSentViaTool: true };
    }

    const systemPrompt = buildKarliSystemPrompt({
      memoryContext: context.memoryContext,
      skillsContext: context.skillsContext,
      threadSummary: context.threadSummary,
      hasMcpTools: false,
    });
    const historyText = formatRecentHistory(context.history);

    const response = await fetch(apiUrl, {
      method: "POST",
      signal: context.signal,
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          ...(historyText
            ? [{ role: "user", content: `Previous conversation:\n${historyText}` }]
            : []),
          { role: "user", content: context.prompt },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Direct API error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? "";
    if (text) {
      context.callbacks.onDelta(text);
    }
    return { finalText: text || undefined };
  }
}

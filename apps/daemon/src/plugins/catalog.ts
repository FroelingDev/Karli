import type { PluginTransport } from "@karli/protocol";

export interface PluginSkillDescriptor {
  id: string;
  name: string;
  description: string;
  promptHint?: string;
}

export interface PluginCatalogTemplate {
  slug: string;
  name: string;
  developer: string;
  description: string;
  category:
    | "mac"
    | "password-managers"
    | "productivity"
    | "communication"
    | "design-media"
    | "developer-tools"
    | "automation";
  transport: PluginTransport;
  /** When set, this app can be connected in 1 click via the default Composio MCP gateway. */
  composioToolkit?: string;
  brandSlug?: string;
  tileBg?: string;
  tileKind?: "brand" | "messages" | "mail" | "notes" | "reminders" | "calendar" | "composio";
  featured?: boolean;
  recommended?: boolean;
  command?: string;
  args?: string[];
  defaultUrl?: string;
  skills: PluginSkillDescriptor[];
  secretHint?: {
    secretName: string;
    label: string;
    placeholder: string;
    injectAs: "header-bearer" | "env" | "header-api-key";
    envKey?: string;
    headerName?: string;
  };
}

export const DEFAULT_COMPOSIO_PLUGIN_URL = "https://mcp.composio.dev/composio/server";

export function buildComposioToolkitUrl(toolkit: string): string {
  const clean = toolkit
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");
  return `https://mcp.composio.dev/${encodeURIComponent(clean || "composio")}`;
}

export const DEFAULT_COMPOSIO_PLUGIN_CONFIG = {
  slug: "composio",
  name: "Composio",
  description:
    "Default OAuth & MCP gateway for connecting Gmail, Calendar, Slack, Linear, Notion, GitHub, and 500+ SaaS apps.",
  category: "automation",
  transport: "http" as const,
  enabled: true,
  url: DEFAULT_COMPOSIO_PLUGIN_URL,
  headers: {
    "x-api-key": "{{SECRET:COMPOSIO_API_KEY}}",
  },
};

/**
 * Rich Connect Apps & MCP Plugin Catalog for Karli.
 * Every connector declares its developer, category, brand logo slug (runeicons-react/brands),
 * transport, encrypted Keychain secret hint, and bundled skills.
 */
export const PLUGIN_CATALOG_TEMPLATES: PluginCatalogTemplate[] = [
  {
    slug: "composio",
    name: "Composio",
    developer: "Composio",
    description:
      "Connect Gmail, Calendar, Slack, Linear, Notion, HubSpot, and 500+ SaaS tools through one OAuth MCP gateway.",
    category: "automation",
    transport: "http",
    tileKind: "composio",
    tileBg: "linear-gradient(135deg, #14ab8f 0%, #2563eb 100%)",
    featured: true,
    recommended: true,
    defaultUrl: "https://mcp.composio.dev/composio/server",
    skills: [
      {
        id: "composio-router",
        name: "composio-router",
        description:
          "Authenticate and route tool calls across 500+ connected SaaS accounts without exposing raw OAuth tokens.",
        promptHint: "List all apps connected through my Composio MCP server.",
      },
      {
        id: "composio-workflows",
        name: "composio-workflows",
        description:
          "Chain multi-app actions across Gmail, Linear, Notion, and Slack in a single autonomous turn.",
        promptHint: "Check my latest Gmail messages and log follow-ups in Linear via Composio.",
      },
      {
        id: "composio-discovery",
        name: "composio-discovery",
        description:
          "Inspect available actions, schemas, and connected account status for any enabled Composio integration.",
      },
    ],
    secretHint: {
      secretName: "COMPOSIO_API_KEY",
      label: "Composio API Key",
      placeholder: "ak_...",
      injectAs: "header-api-key",
      headerName: "x-api-key",
    },
  },
  {
    slug: "agent-desktop",
    name: "Vercel agent-desktop",
    developer: "Vercel Labs",
    description:
      "Operate native macOS, Windows, and Linux applications through the OS accessibility tree without stealing cursor focus.",
    category: "developer-tools",
    transport: "stdio",
    brandSlug: "vercel",
    tileKind: "brand",
    featured: true,
    recommended: true,
    command: "npx",
    args: ["-y", "agent-desktop", "mcp"],
    skills: [
      {
        id: "desktop-snapshot",
        name: "desktop-snapshot",
        description:
          "Capture a structured accessibility tree snapshot with interactive element refs for any open desktop window.",
      },
      {
        id: "desktop-act",
        name: "desktop-act",
        description:
          "Click buttons, type into inputs, and trigger menus headlessly using accessibility element refs.",
      },
      {
        id: "desktop-launch",
        name: "desktop-launch",
        description:
          "Launch, focus, inspect, and automate native macOS and Linux desktop workflows end-to-end.",
      },
    ],
  },
  {
    slug: "datadog",
    name: "Datadog",
    developer: "Datadog",
    description:
      "Inspect and query Datadog logs, metrics, traces, dashboards, and more from your agent.",
    category: "developer-tools",
    transport: "http",
    composioToolkit: "datadog",
    brandSlug: "datadog",
    tileKind: "brand",
    recommended: true,
    defaultUrl: "https://mcp.datadoghq.com/api/unstable/mcp-server/mcp",
    skills: [
      {
        id: "datadog-app",
        name: "datadog-app",
        description:
          "Create, scaffold, or initialize a new Datadog App project when explicitly requested.",
      },
      {
        id: "ddconfig",
        name: "ddconfig",
        description:
          "Configures or troubleshoots the plugin's Datadog MCP server, domain, and organization switching.",
      },
      {
        id: "ddsetup",
        name: "ddsetup",
        description:
          "First-time initialization of the Datadog MCP server for querying logs, traces, and monitors.",
        promptHint: "Check recent production error logs and triggered monitors in Datadog.",
      },
      {
        id: "ddtoolsets",
        name: "ddtoolsets",
        description:
          "Manages toolsets for the Datadog MCP server so you can view, enable, or disable specific observability tools.",
      },
    ],
    secretHint: {
      secretName: "DATADOG_API_KEY",
      label: "Datadog API Key",
      placeholder: "dd_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "cloudflare",
    name: "Cloudflare",
    developer: "Cloudflare",
    description:
      "Build, test, and deploy Workers, KV, D1, R2, and DNS directly from your agent.",
    category: "developer-tools",
    transport: "http",
    composioToolkit: "cloudflare",
    brandSlug: "cloudflare",
    tileKind: "brand",
    recommended: true,
    defaultUrl: "https://bindings.mcp.cloudflare.com/mcp",
    skills: [
      {
        id: "cf-workers",
        name: "cloudflare-workers",
        description:
          "Inspect deployed Workers, tail live edge logs, and manage routes or environment bindings.",
      },
      {
        id: "cf-dns",
        name: "cloudflare-dns",
        description:
          "Audit and update DNS records, SSL/TLS settings, and zone rules across your domains.",
      },
      {
        id: "cf-storage",
        name: "cloudflare-storage",
        description:
          "Query R2 buckets, KV namespaces, and D1 edge SQLite databases directly from chat.",
      },
    ],
    secretHint: {
      secretName: "CLOUDFLARE_API_TOKEN",
      label: "Cloudflare API Token",
      placeholder: "cf_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "github",
    name: "GitHub",
    developer: "GitHub",
    description:
      "Read repositories, review pull requests, triage issues, and inspect CI checks.",
    category: "developer-tools",
    transport: "stdio",
    composioToolkit: "github",
    brandSlug: "github",
    tileKind: "brand",
    recommended: true,
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-github"],
    skills: [
      {
        id: "github-pr-review",
        name: "github-pr-review",
        description:
          "Inspect pull request diffs, leave inline review comments, and verify GitHub Actions check status.",
        promptHint: "Review my open pull requests on GitHub and summarize any failing checks.",
      },
      {
        id: "github-issues",
        name: "github-issues",
        description:
          "Search, label, assign, and create GitHub issues linked to repositories and milestones.",
      },
      {
        id: "github-code-search",
        name: "github-code-search",
        description:
          "Search files, commits, branches, and release tags across your GitHub organizations.",
      },
    ],
    secretHint: {
      secretName: "GITHUB_PERSONAL_ACCESS_TOKEN",
      label: "GitHub Token",
      placeholder: "ghp_...",
      injectAs: "env",
      envKey: "GITHUB_PERSONAL_ACCESS_TOKEN",
    },
  },
  {
    slug: "gitlab",
    name: "GitLab",
    developer: "GitLab",
    description:
      "Connect Karli to GitLab merge requests, CI/CD pipelines, and project issues.",
    category: "developer-tools",
    transport: "http",
    composioToolkit: "gitlab",
    brandSlug: "gitlab",
    tileKind: "brand",
    recommended: true,
    defaultUrl: "https://gitlab.com/api/v4/mcp",
    skills: [
      {
        id: "gitlab-mr",
        name: "gitlab-merge-requests",
        description:
          "Review merge request diffs, unresolved discussion threads, and approval status.",
      },
      {
        id: "gitlab-pipelines",
        name: "gitlab-pipelines",
        description:
          "Inspect failing CI/CD jobs, download trace logs, and retry pipelines.",
      },
    ],
    secretHint: {
      secretName: "GITLAB_TOKEN",
      label: "GitLab Personal Access Token",
      placeholder: "glpat-...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "linear",
    name: "Linear",
    developer: "Linear",
    description:
      "Create issues, plan cycles, and triage bugs across teams directly from Karli.",
    category: "productivity",
    transport: "http",
    composioToolkit: "linear",
    brandSlug: "linear",
    tileKind: "brand",
    defaultUrl: "https://mcp.linear.app/mcp",
    skills: [
      {
        id: "linear-issues",
        name: "linear-issues",
        description:
          "Create, update, prioritize, and link engineering issues with team labels and assignees.",
        promptHint: "Summarize my assigned Linear issues for the current cycle.",
      },
      {
        id: "linear-cycles",
        name: "linear-cycles",
        description:
          "Track active sprint velocity, blockers, and roadmap milestones across projects.",
      },
    ],
    secretHint: {
      secretName: "LINEAR_API_KEY",
      label: "Linear API Key",
      placeholder: "lin_api_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "notion",
    name: "Notion",
    developer: "Notion",
    description:
      "Search, read, and update Notion pages, databases, and shared workspace docs.",
    category: "productivity",
    transport: "http",
    composioToolkit: "notion",
    brandSlug: "notion",
    tileKind: "brand",
    defaultUrl: "https://mcp.notion.com/mcp",
    skills: [
      {
        id: "notion-search",
        name: "notion-search",
        description:
          "Retrieve specs, meeting notes, and durable project context across your Notion workspace.",
        promptHint: "Search my Notion workspace for recent product notes.",
      },
      {
        id: "notion-writer",
        name: "notion-writer",
        description:
          "Create structured pages, append blocks, and update Notion database properties cleanly.",
      },
    ],
    secretHint: {
      secretName: "NOTION_TOKEN",
      label: "Notion Integration Token",
      placeholder: "ntn_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "google-workspace",
    name: "Google Workspace",
    developer: "Google",
    description:
      "Search Gmail, schedule Google Calendar events, and read Google Drive documents.",
    category: "productivity",
    transport: "http",
    composioToolkit: "google",
    brandSlug: "google",
    tileKind: "brand",
    defaultUrl: "https://mcp.composio.dev/google",
    skills: [
      {
        id: "gmail-inbox",
        name: "gmail-inbox",
        description:
          "Search threads, summarize unread emails, and draft crisp replies in Gmail.",
      },
      {
        id: "google-calendar",
        name: "google-calendar",
        description:
          "Check free/busy slots, create invites, and prepare daily meeting briefs.",
      },
      {
        id: "google-drive",
        name: "google-drive",
        description:
          "Locate and extract insights from Google Docs, Sheets, and shared Drive folders.",
      },
    ],
    secretHint: {
      secretName: "GOOGLE_MCP_TOKEN",
      label: "Google / Composio Token",
      placeholder: "Token or Composio key...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "slack",
    name: "Slack",
    developer: "Slack",
    description:
      "Read channels, summarize threads, and post updates to your team.",
    category: "communication",
    transport: "stdio",
    composioToolkit: "slack",
    brandSlug: "slack",
    tileKind: "brand",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-slack"],
    skills: [
      {
        id: "slack-digest",
        name: "slack-digest",
        description:
          "Summarize unread channel discussions, mentions, and follow-up action items.",
      },
      {
        id: "slack-post",
        name: "slack-post",
        description:
          "Post formatted status updates and reply directly inside Slack threads.",
      },
    ],
    secretHint: {
      secretName: "SLACK_BOT_TOKEN",
      label: "Slack Bot Token",
      placeholder: "xoxb-...",
      injectAs: "env",
      envKey: "SLACK_BOT_TOKEN",
    },
  },
  {
    slug: "discord",
    name: "Discord",
    developer: "Discord",
    description:
      "Monitor community channels, summarize discussions, and post announcements.",
    category: "communication",
    transport: "http",
    composioToolkit: "discord",
    brandSlug: "discord",
    tileKind: "brand",
    defaultUrl: "https://mcp.composio.dev/discord",
    skills: [
      {
        id: "discord-monitor",
        name: "discord-monitor",
        description:
          "Surface bug reports, feature requests, and community feedback from Discord channels.",
      },
    ],
    secretHint: {
      secretName: "DISCORD_BOT_TOKEN",
      label: "Discord Bot Token",
      placeholder: "Bot token...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "figma",
    name: "Figma",
    developer: "Figma",
    description:
      "Inspect design frames, extract design tokens, and convert specs directly to code.",
    category: "design-media",
    transport: "http",
    composioToolkit: "figma",
    brandSlug: "figma",
    tileKind: "brand",
    defaultUrl: "https://mcp.figma.com/mcp",
    skills: [
      {
        id: "figma-inspect",
        name: "figma-inspect",
        description:
          "Read layout hierarchy, spacing, typography, and component props from any Figma URL.",
      },
      {
        id: "figma-tokens",
        name: "figma-tokens",
        description:
          "Extract Figma color, radius, and typography variables into CSS tokens.",
      },
    ],
    secretHint: {
      secretName: "FIGMA_ACCESS_TOKEN",
      label: "Figma Personal Access Token",
      placeholder: "figd_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "supabase",
    name: "Supabase",
    developer: "Supabase",
    description:
      "Query Postgres tables, inspect Row Level Security policies, logs, and Edge Functions.",
    category: "developer-tools",
    transport: "http",
    composioToolkit: "supabase",
    brandSlug: "supabase",
    tileKind: "brand",
    defaultUrl: "https://mcp.supabase.com/mcp",
    skills: [
      {
        id: "supabase-sql",
        name: "supabase-sql",
        description:
          "Run read-only SQL queries, inspect schema migrations, and generate TypeScript types.",
      },
      {
        id: "supabase-rls",
        name: "supabase-rls",
        description:
          "Audit Row Level Security policies and auth rules across all public tables.",
      },
    ],
    secretHint: {
      secretName: "SUPABASE_ACCESS_TOKEN",
      label: "Supabase Access Token",
      placeholder: "sbp_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "stripe",
    name: "Stripe",
    developer: "Stripe",
    description:
      "Inspect customers, subscriptions, invoices, and webhook events.",
    category: "developer-tools",
    transport: "http",
    composioToolkit: "stripe",
    brandSlug: "stripe",
    tileKind: "brand",
    defaultUrl: "https://mcp.stripe.com",
    skills: [
      {
        id: "stripe-billing",
        name: "stripe-billing",
        description:
          "Look up customer billing state, MRR trends, active subscriptions, and failed invoices.",
      },
    ],
    secretHint: {
      secretName: "STRIPE_RESTRICTED_KEY",
      label: "Stripe Restricted API Key",
      placeholder: "rk_live_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "posthog",
    name: "PostHog",
    developer: "PostHog",
    description:
      "Query product analytics, conversion funnels, session trends, and feature flags.",
    category: "developer-tools",
    transport: "http",
    composioToolkit: "posthog",
    brandSlug: "posthog",
    tileKind: "brand",
    defaultUrl: "https://mcp.posthog.com/mcp",
    skills: [
      {
        id: "posthog-funnels",
        name: "posthog-funnels",
        description:
          "Pull signup-to-paid conversion metrics, retention cohorts, and flag rollouts.",
      },
    ],
    secretHint: {
      secretName: "POSTHOG_API_KEY",
      label: "PostHog Personal API Key",
      placeholder: "phx_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "sentry",
    name: "Sentry",
    developer: "Sentry",
    description:
      "Inspect production exceptions, stacktraces, and release regressions.",
    category: "developer-tools",
    transport: "http",
    composioToolkit: "sentry",
    brandSlug: "sentry",
    tileKind: "brand",
    defaultUrl: "https://mcp.sentry.dev/mcp",
    skills: [
      {
        id: "sentry-triage",
        name: "sentry-triage",
        description:
          "Fetch unhandled exception stacktraces, affected releases, and propose targeted fixes.",
      },
    ],
    secretHint: {
      secretName: "SENTRY_AUTH_TOKEN",
      label: "Sentry Auth Token",
      placeholder: "sntrys_...",
      injectAs: "header-bearer",
    },
  },
  {
    slug: "1password",
    name: "1Password",
    developer: "1Password",
    description:
      "Resolve credentials securely from your 1Password vaults via the `op` CLI.",
    category: "password-managers",
    transport: "stdio",
    brandSlug: "1password",
    tileKind: "brand",
    command: "npx",
    args: ["-y", "1password-mcp"],
    skills: [
      {
        id: "1password-lookup",
        name: "1password-lookup",
        description:
          "Fetch login items and API tokens on demand with macOS Touch ID approval.",
      },
      {
        id: "1password-otp",
        name: "1password-otp",
        description:
          "Retrieve time-based 2FA codes during automated browser sign-in flows.",
      },
    ],
    secretHint: {
      secretName: "OP_SERVICE_ACCOUNT_TOKEN",
      label: "1Password Service Account Token",
      placeholder: "ops_...",
      injectAs: "env",
      envKey: "OP_SERVICE_ACCOUNT_TOKEN",
    },
  },
  {
    slug: "bitwarden",
    name: "Bitwarden",
    developer: "Bitwarden",
    description:
      "Access encrypted vault credentials and TOTP codes via the Bitwarden CLI.",
    category: "password-managers",
    transport: "stdio",
    brandSlug: "bitwarden",
    tileKind: "brand",
    command: "npx",
    args: ["-y", "bitwarden-mcp"],
    skills: [
      {
        id: "bitwarden-vault",
        name: "bitwarden-vault",
        description:
          "Search and inject stored logins without exposing plaintext secrets in chat history.",
      },
    ],
    secretHint: {
      secretName: "BW_SESSION",
      label: "Bitwarden Session Key",
      placeholder: "Session key...",
      injectAs: "env",
      envKey: "BW_SESSION",
    },
  },
  // Native macOS Connectors ("This Mac" section)
  {
    slug: "mac-messages",
    name: "Messages",
    developer: "This Mac",
    description: "Read and reply to texts directly in Apple Messages on this Mac.",
    category: "mac",
    transport: "stdio",
    tileKind: "messages",
    tileBg: "linear-gradient(180deg, #4ade80 0%, #16a34a 100%)",
    command: "npx",
    args: ["-y", "agent-desktop", "mcp"],
    skills: [
      {
        id: "messages-read",
        name: "messages-read",
        description: "Find recent iMessage conversations and summarize unread texts.",
      },
      {
        id: "messages-reply",
        name: "messages-reply",
        description: "Compose and send replies in Apple Messages with your confirmation.",
      },
    ],
  },
  {
    slug: "mac-mail",
    name: "Mail",
    developer: "This Mac",
    description: "Search mail and draft replies inside Apple Mail on this Mac.",
    category: "mac",
    transport: "stdio",
    tileKind: "mail",
    tileBg: "linear-gradient(180deg, #38bdf8 0%, #2563eb 100%)",
    command: "npx",
    args: ["-y", "agent-desktop", "mcp"],
    skills: [
      {
        id: "mail-search",
        name: "mail-search",
        description: "Find messages across Apple Mail accounts by sender, subject, or date.",
      },
      {
        id: "mail-draft",
        name: "mail-draft",
        description: "Prepare clean email replies right inside Mail.app.",
      },
    ],
  },
  {
    slug: "mac-notes",
    name: "Notes",
    developer: "This Mac",
    description: "Find and save notes directly in Apple Notes on this Mac.",
    category: "mac",
    transport: "stdio",
    tileKind: "notes",
    tileBg: "linear-gradient(180deg, #facc15 0%, #eab308 100%)",
    command: "npx",
    args: ["-y", "agent-desktop", "mcp"],
    skills: [
      {
        id: "notes-search",
        name: "notes-search",
        description: "Retrieve ideas, checklists, and saved snippets from Apple Notes.",
      },
      {
        id: "notes-save",
        name: "notes-save",
        description: "Capture meeting takeaways and summaries directly into Apple Notes.",
      },
    ],
  },
  {
    slug: "mac-reminders",
    name: "Reminders",
    developer: "This Mac",
    description: "Set and check reminders synced across your Apple devices.",
    category: "mac",
    transport: "stdio",
    tileKind: "reminders",
    tileBg: "linear-gradient(180deg, #fb7185 0%, #e11d48 100%)",
    command: "npx",
    args: ["-y", "agent-desktop", "mcp"],
    skills: [
      {
        id: "reminders-list",
        name: "reminders-list",
        description: "Review today's and overdue tasks in Apple Reminders.",
      },
      {
        id: "reminders-create",
        name: "reminders-create",
        description: "Add timed reminders with lists and due dates on this Mac.",
      },
    ],
  },
  {
    slug: "mac-calendar",
    name: "Calendar",
    developer: "This Mac",
    description: "See your day and add events in Apple Calendar on this Mac.",
    category: "mac",
    transport: "stdio",
    tileKind: "calendar",
    tileBg: "linear-gradient(180deg, #ef4444 0%, #b91c1c 100%)",
    command: "npx",
    args: ["-y", "agent-desktop", "mcp"],
    skills: [
      {
        id: "calendar-agenda",
        name: "calendar-agenda",
        description: "Inspect upcoming meetings, times, locations, and attendees.",
      },
      {
        id: "calendar-create",
        name: "calendar-create",
        description: "Schedule focus blocks and calendar events on this Mac.",
      },
    ],
  },
];

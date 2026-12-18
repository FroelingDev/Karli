import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { AgentDriverId, ArtifactCategory, ArtifactKind, ModelSlot } from "@karli/protocol";

export type KarliMemoryFile = "SOUL.md" | "USER.md" | "MEMORY.md" | "daily";

export interface KarliMcpBridge {
  sendMessage(params: {
    text: string;
    artifactId?: string;
    proactive?: boolean;
  }): Promise<{ ok: boolean; seq?: number }>;
  noReply(params: { reason?: string }): Promise<{ ok: boolean }>;
  memoryRead(params: {
    file?: KarliMemoryFile;
    spaceId?: string;
  }): Promise<{ file: string; content: string }>;
  memoryWrite(params: {
    file: KarliMemoryFile;
    content: string;
    mode: "append" | "replace";
    spaceId?: string;
  }): Promise<{ ok: boolean; file: string }>;
  memorySearch(params: {
    query: string;
  }): Promise<{ matches: Array<{ file: string; snippet: string }> }>;
  spaceList(): Promise<{ spaces: Array<Record<string, unknown>> }>;
  spaceCreate(params: {
    name: string;
    description?: string;
    color?: string;
    computerLabel?: string;
    seedMemory?: string;
  }): Promise<{ space?: Record<string, unknown>; error?: string }>;
  spaceGet(params: {
    spaceId: string;
  }): Promise<Record<string, unknown>>;
  artifactCreate(params: {
    title: string;
    kind: ArtifactKind;
    category?: ArtifactCategory;
    sourceCode: string;
    uiState?: Record<string, unknown>;
    teamId?: string;
  }): Promise<{ id: string; version: number; title: string; category?: ArtifactCategory; shareCode?: string | null }>;
  artifactUpdate(params: {
    artifactId: string;
    title?: string;
    category?: ArtifactCategory;
    sourceCode?: string;
    uiState?: Record<string, unknown>;
    commentReply?: { commentId: string; body: string; resolve?: boolean };
  }): Promise<{ id: string; version: number; title: string; category?: ArtifactCategory }>;
  artifactGet(params: { artifactId: string }): Promise<Record<string, unknown>>;
  sheetRead(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  sheetUpdate(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  dataRead(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  dataUpdate(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  designRead(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  designUpdate(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  appRead(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  appUpdate(params: { artifactId: string; payload: Record<string, unknown> }): Promise<Record<string, unknown>>;
  artifactList(params?: { scope?: "thread" | "all" }): Promise<{
    artifacts: Array<{
      id: string;
      title: string;
      kind: string;
      category?: string;
      version: number;
      teamId?: string | null;
      shareCode?: string | null;
    }>;
  }>;
  sandboxExec(params: {
    command: string;
    cwd?: string;
    timeoutMs?: number;
  }): Promise<{
    stdout: string;
    stderr: string;
    exitCode: number;
    timedOut: boolean;
    durationMs: number;
  }>;
  sandboxReadFile(params: { path: string }): Promise<{ path: string; content: string }>;
  sandboxWriteFile(params: {
    path: string;
    content: string;
  }): Promise<{ path: string; bytes: number }>;
  sandboxListFiles(params: {
    path?: string;
  }): Promise<{ entries: Array<{ name: string; path: string; type: string; sizeBytes?: number }> }>;
  scheduleCreate(params: {
    name: string;
    goal: string;
    cronExpression?: string;
    runAt?: string;
    timezone?: string;
    misfirePolicy?: "run_once" | "skip";
  }): Promise<{ id: string; name: string; nextRunAt: string | null }>;
  scheduleList(): Promise<{
    schedules: Array<{
      id: string;
      name: string;
      cronExpression?: string | null;
      runAt?: string | null;
      enabled: boolean;
      nextRunAt?: string | null;
    }>;
  }>;
  scheduleToggle(params: {
    scheduleId: string;
    enabled: boolean;
  }): Promise<{ ok: boolean; enabled?: boolean }>;
  scheduleRunNow(params: { scheduleId: string }): Promise<{ ok: boolean }>;
  scheduleDelete(params: { scheduleId: string }): Promise<{ ok: boolean }>;
  threadCreate(params: {
    title?: string;
    driver?: AgentDriverId;
    switchTo?: boolean;
  }): Promise<{ id: string; title: string; activeDriver: AgentDriverId }>;
  threadList(): Promise<{
    threads: Array<{
      id: string;
      title: string;
      activeDriver: AgentDriverId;
      updatedAt: string;
    }>;
  }>;
  threadRename(params: {
    threadId?: string;
    title: string;
  }): Promise<{ ok: boolean; threadId: string; title: string }>;
  threadSwitch(params: { threadId: string }): Promise<{ ok: boolean; threadId: string }>;
  threadSwitchDriver(params: {
    threadId?: string;
    driver: AgentDriverId;
  }): Promise<{ ok: boolean; threadId: string; driver: AgentDriverId }>;
  settingsGet(): Promise<Record<string, unknown>>;
  settingsUpdateModels(params: {
    primary?: ModelSlot;
    secondary?: ModelSlot | null;
    tertiary?: ModelSlot | null;
    autoFallback?: boolean;
  }): Promise<Record<string, unknown>>;
  uiNavigate(params: {
    page?: "chat" | "settings" | "plugins" | "artifacts" | "schedules";
    artifactId?: string | null;
  }): Promise<{ ok: boolean }>;
  computerStatus(): Promise<Record<string, unknown>>;
  computerDesktop(params: { args: string[] }): Promise<Record<string, unknown>>;
  computerBrowser(params: { args: string[] }): Promise<Record<string, unknown>>;
  computerRequestSignIn(params: {
    url: string;
    service?: string;
    reason?: string;
  }): Promise<Record<string, unknown>>;
  macAppAction?(params: {
    app: "notes" | "reminders" | "calendar" | "mail" | "messages";
    action: string;
    params?: Record<string, unknown>;
  }): Promise<Record<string, unknown>>;
  secretList(): Promise<{ secrets: Array<Record<string, unknown>> }>;
  secretRequest(params: {
    name: string;
    service?: string;
    reason: string;
    category?: string;
    usernameHint?: string;
  }): Promise<{ ok: boolean; status: string; name: string }>;
  requestApproval?(params: {
    action: string;
    title: string;
    description: string;
    target?: string;
    risk?: "low" | "medium" | "high";
    category?: "communication" | "purchase" | "destructive" | "external" | "system";
    details?: Record<string, string>;
  }): Promise<{ approved: boolean; status: string; approvalId?: string }>;
  pluginList(): Promise<{ plugins: Array<Record<string, unknown>> }>;
  skillList(): Promise<{
    skills: Array<{
      slug: string;
      name: string;
      description: string;
      version: number;
      updatedAt: string;
    }>;
  }>;
  skillRead(params: { name: string }): Promise<{
    found: boolean;
    slug?: string;
    name?: string;
    description?: string;
    version?: number;
    content?: string;
  }>;
  skillSave(params: {
    slug: string;
    name: string;
    description: string;
    instructions: string;
    triggers?: string[];
  }): Promise<{
    ok: boolean;
    slug: string;
    name: string;
    version: number;
    path: string;
  }>;
}

const MODEL_SLOT_JSON_SCHEMA = {
  type: "object",
  properties: {
    driver: {
      type: "string",
      enum: ["claude-code", "gemini-cli", "codex-cli", "direct-api"],
      description:
        "Provider driver ID ('claude-code', 'gemini-cli' for Antigravity ACP, 'codex-cli', or 'direct-api').",
    },
    model: {
      type: "string",
      description:
        "Model identifier (e.g. 'claude-sonnet-4-6', 'claude-opus-4-6', 'gemini-2.5-pro', 'gemini-3-pro', 'gpt-5-codex').",
    },
  },
  required: ["driver", "model"],
};

export const KARLI_MCP_TOOLS = [
  {
    name: "karli_send_message",
    description:
      "Send an immediate iMessage-style bubble to the user right now. Use this FIRST to send a quick heads-up (e.g. 'On it — checking that for you now.') before starting slow tool calls or multi-step work, to share brief progress updates mid-task, or to send multiple natural consecutive bubbles instead of one giant response.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Message text to display to the user." },
        artifact_id: {
          type: "string",
          description: "Optional interactive artifact UUID associated with this message.",
        },
        proactive: {
          type: "boolean",
          description: "True if this message originates from a scheduled or background run.",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "karli_no_reply",
    description:
      "End a scheduled or background check silently when nothing requires the user's attention.",
    inputSchema: {
      type: "object",
      properties: {
        reason: { type: "string", description: "Internal note explaining why no reply was needed." },
      },
    },
  },
  {
    name: "karli_memory_read",
    description:
      "Read Karli's durable Soul/Memory (SOUL.md, USER.md, MEMORY.md, daily). Pass space_id to read a Space's private MEMORY.md instead of Main.",
    inputSchema: {
      type: "object",
      properties: {
        file: {
          type: "string",
          enum: ["SOUL.md", "USER.md", "MEMORY.md", "daily"],
          description: "Which memory file to read (defaults to MEMORY.md).",
        },
        space_id: {
          type: "string",
          description: "Optional Space id for private Space memory (use MEMORY.md).",
        },
      },
    },
  },
  {
    name: "karli_memory_write",
    description:
      "Save Main Soul/User/Memory/daily, or a Space's private MEMORY.md when space_id is set. Prefer Space memory for system-specific facts; keep Main for global prefs + Space index.",
    inputSchema: {
      type: "object",
      properties: {
        file: {
          type: "string",
          enum: ["SOUL.md", "USER.md", "MEMORY.md", "daily"],
          description: "Target memory file.",
        },
        content: { type: "string", description: "Markdown content to write or append." },
        mode: {
          type: "string",
          enum: ["append", "replace"],
          description: "Whether to append or replace the file contents.",
        },
        space_id: {
          type: "string",
          description: "Optional Space id — writes that Space's private memory.",
        },
      },
      required: ["file", "content", "mode"],
    },
  },
  {
    name: "karli_memory_search",
    description: "Search across all Karli durable memory files (Main + Spaces) using full-text search.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords or phrase to search for." },
      },
      required: ["query"],
    },
  },
  {
    name: "karli_space_list",
    description:
      "List Spaces (isolated memory + computer walls). The user talks only in ★ Main Chat; Spaces hold specialized systems like Sales or Content.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "karli_space_create",
    description:
      "Create a Space with its own memory + computer label. Use when the user starts a distinct ongoing system (outbound sales, LinkedIn posting, product work) or when you should suggest one. Conversation stays in Main Chat.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short Space name, e.g. Sales." },
        description: {
          type: "string",
          description: "What this Space is for.",
        },
        computer_label: {
          type: "string",
          description: "Label for the Space computer, e.g. Sales computer.",
        },
        color: { type: "string", description: "Optional hex accent color." },
        seed_memory: {
          type: "string",
          description: "Initial Markdown to append into the Space MEMORY.md.",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "karli_space_get",
    description: "Get one Space and its private MEMORY.md contents.",
    inputSchema: {
      type: "object",
      properties: {
        space_id: { type: "string", description: "Space id from karli_space_list." },
      },
      required: ["space_id"],
    },
  },
  {
    name: "karli_artifact_create",
    description:
      "Create an interactive collaborative artifact displayed in Karli's Artifacts Studio (categories: docs, slides, sheets, design, design-system, data, whiteboard, video-editing, app). For native studios, populate `ui_state` with structured studio data (e.g. for `whiteboard`, pass `ui_state: { whiteboard: { pages: [{ id, name, elements, connectors }], activePageId } }` with sticky notes, sections, shapes, arrows, text, and link cards; for `slides`, pass `ui_state: { deck: { v: 1, size: '16:9', css, fonts, sections, slides: [{ id, html: '<section id=…>…<aside>notes</aside></section>' }] } }` on a 1920×1080 canvas).",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short human-friendly title for the artifact." },
        kind: {
          type: "string",
          enum: ["html", "react-ui-sdk", "svg", "markdown", "mermaid", "code", "preview-url"],
        },
        category: {
          type: "string",
          enum: [
            "docs",
            "slides",
            "sheets",
            "design",
            "design-system",
            "data",
            "whiteboard",
            "video-editing",
            "app",
          ],
          description:
            "Artifact studio category (docs, slides, sheets, design, design-system, data, whiteboard, video-editing, or app).",
        },
        source_code: { type: "string", description: "Optional HTML/code/markdown source (can be empty when using structured ui_state for native studios)." },
        ui_state: { type: "object", description: "Structured collaborative JSON state rendered live by the native studio." },
        team_id: { type: "string", description: "Optional team UUID to share this artifact with in real time." },
      },
      required: ["title", "kind"],
    },
  },
  {
    name: "karli_artifact_update",
    description:
      "Update an existing interactive artifact (creating a new version without losing history) and sync live to the open studio & all teammates. For native studios (whiteboard, docs, slides, sheets, design, data, video-editing), pass `ui_state` directly; `source_code` is optional when updating `ui_state`.",
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Existing artifact UUID." },
        title: { type: "string", description: "Optional updated title." },
        category: {
          type: "string",
          enum: [
            "docs",
            "slides",
            "sheets",
            "design",
            "design-system",
            "data",
            "whiteboard",
            "video-editing",
            "app",
          ],
          description: "Optional updated category.",
        },
        source_code: { type: "string", description: "Optional updated artifact source code." },
        ui_state: { type: "object", description: "Updated collaborative JSON state rendered live by the native studio." },
        comment_reply: {
          type: "object",
          description: "Optional reply to an open spatial comment thread after applying the requested change.",
          properties: {
            comment_id: { type: "string" },
            body: { type: "string" },
            resolve: { type: "boolean" },
          },
          required: ["comment_id", "body"],
        },
      },
      required: ["artifact_id"],
    },
  },
  {
    name: "karli_artifact_get",
    description:
      "Read an artifact's latest source code, live collaborative uiState (including recent teammate edits), and team comments before making updates.",
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Artifact UUID to inspect." },
      },
      required: ["artifact_id"],
    },
  },
  {
    name: "karli_data_read",
    description: [
      "Read a Data artifact (dashboard, report, tracker, KPI page). payload.kind is one of:",
      "`guide` — how to build one: documents, dataset sources, the page's rules, the dash API, marks, tokens, design defaults. Read it once before your first build or redesign in a chat.",
      "`overview` — revision, title, filters, look, every dataset (kind, rows, columns, status), files, the page's last check status. Start here.",
      "`get` {path} — one document whole: dash/meta, dash/params, dash/look, datasets/<id>, files/<name>, saved/<path>.",
      "`rows` {dataset, offset?, limit? (≤500)} — a dataset's rows as the page sees them (live Sheets resolved).",
      "`check` — how the open page ran: passed | failed | still_loading, what threw, marks that match nothing or show the wrong number, each source's status, and the page's text as drawn.",
      "Every reply carries `revision`: send it as `base` with the next karli_data_update.",
    ].join("\n"),
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Data artifact UUID." },
        payload: { type: "object", description: "{kind:'guide'} | {kind:'overview'} | {kind:'get',path} | {kind:'rows',dataset,offset,limit} | {kind:'check'}" },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_data_update",
    description: [
      "Change a Data artifact. payload = {base:<revision from your last read>, ops:[…]}: all ops land as one revision or none do (a refusal names `at`, the op's index). A stale base is refused with baseIsNotTheRevision: read again.",
      "Ops: {op:'set', path, data} | {op:'update', path, data} (merges at every depth; {\"__delete__\":true} removes a key) | {op:'delete', path} | {op:'str_replace', path:'files/<name>', old, new}.",
      "Paths: dash/meta {title, lang?}; dash/params {filter: default}; dash/look; datasets/<id> {title, description?, source:{kind:'file',name,format:'csv'|'tsv'|'json'|'text',text} | {kind:'sheet',artifactId,sheet?,range?} | {kind:'store',path}, updated?:{at,by}}; files/index.html {text} (the page) and other files/<name> it loads; saved/<path> {<rowId>:{…}}.",
      "Read {kind:'guide'} with karli_data_read before building: the page has strict rules (data-draw drawings, marks on every number, theme tokens). After an update, read {kind:'check'}.",
    ].join("\n"),
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Data artifact UUID." },
        payload: { type: "object", description: "{base:<revision>, ops:[…]}" },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_design_read",
    description: [
      "Read a Design artifact (live HTML/CSS artboard canvas & clickable prototypes). payload.kind is one of:",
      "`guide` — how to author high-craft artboards, design tokens, interactive data-nav links, layout guides, and canvas notes. Read once before your first design build.",
      "`overview` — revision, title, pages, tokens, every artboard (id, title, position, size, interactive/locked flags), prototype navLinks, notes, and last check summary. Start here.",
      "`get_board` {id} — one artboard's full metadata, html, and css.",
      "`get_tokens` — shared design tokens and sharedCss.",
      "`check` — live browser report: mode, selectedBoardIds, selectedElement, and per-board script errors or overflow.",
      "Every reply carries `revision`: send it as `base` with the next karli_design_update.",
    ].join("\n"),
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Design artifact UUID." },
        payload: {
          type: "object",
          description: "{kind:'guide'} | {kind:'overview'} | {kind:'get_board',id} | {kind:'get_tokens'} | {kind:'check'}",
        },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_design_update",
    description: [
      "Change a Design artifact atomically. payload = {base:<revision from your last read>, ops:[…]}: all ops land as one revision or none do (refusal names `at`). Stale base is refused with baseIsNotTheRevision.",
      "Ops: set_meta {title?,tokens?,sharedCss?,launch?,activePageId?} | add_page {id?,name,activate?} | rename_page {id,name} | delete_page {id} | set_board {id?,title,x?,y?,w?,h?,html,css?,radius?,background?,expand?,isInteractive?,guides?} | update_board {id,…} | str_replace_board {id,field?:'html'|'css',old,new} | delete_board {id} | reorder_boards {order} | set_note {id?,kind?,x,y,w?,h?,text?,color?,fromBoardId?,toBoardId?} | update_note {id,…} | delete_note {id}.",
      "Read {kind:'guide'} with karli_design_read before your first build. After updating, read {kind:'check'}.",
    ].join("\n"),
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Design artifact UUID." },
        payload: { type: "object", description: "{base:<revision>, ops:[…]}" },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_app_read",
    description:
      "Read an App artifact's source code and live browser runtime status. payload.kind is one of: `overview` (version, lineCount, runtime errors & recent console logs), `source` ({startLine?, endLine?}), or `check` (latest runtime errors and console logs from the open preview). Send `version` as `baseVersion` on karli_app_update.",
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "App artifact UUID." },
        payload: {
          type: "object",
          description: "{kind:'overview'} | {kind:'source',startLine?,endLine?} | {kind:'check'}",
        },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_app_update",
    description:
      "Surgically update an App artifact atomically. payload = {baseVersion:<version from karli_app_read>, ops:[…]}. Ops: {op:'str_replace', old, new} (exact-once replacement in sourceCode — prefer this over full rewrites) | {op:'set_source', sourceCode} | {op:'set_title', title} | {op:'set_state', patch}. After updating, call karli_app_read {kind:'check'} to verify zero runtime errors.",
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "App artifact UUID." },
        payload: { type: "object", description: "{baseVersion:<version>, ops:[…]}" },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_sheet_read",
    description:
      "Read a Sheets artifact's cells. payload.kind is one of: `readSheets` (sheets, filled ranges, revision; start here), `readCells` {sheet, ranges:[\"A1:D20\"]} (values: null blank, numbers, {number,shown} under a format, text (a leading ' keeps it text), {date}/{time}/{dateTime}, {formula,value}, {spilledFrom,value}, {markdown}, dropdown labels, booleans for checkboxes, {error,why}), `readCellFormats` {sheet, ranges}. Every reply carries `revision`: send it as `base` with the next update.",
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Sheets artifact UUID." },
        payload: { type: "object", description: "{kind:'readSheets'} | {kind:'readCells',sheet,ranges} | {kind:'readCellFormats',sheet,ranges}" },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_sheet_update",
    description: [
      "Edit a Sheets artifact. payload = {kind:'applyEdits', base:<revision from the last read>, edits:[…]}: all edits land as one revision or none do (a refusal names editIndex). A stale base is refused with baseIsNotTheRevision: read again.",
      "Edits (rows are 1-based numbers or '3:5', columns letters or 'B:D', ranges A1-style):",
      "writeCells {sheet,topLeft,rows:[[…]]} — strings are read as typed ('50%', '$12.50', '2026-03-15', '=SUM(B2:B9)'); also {formula}, {markdown}, {date}, {time}, {dateTime}, null clears. The cell keeps its format.",
      "copyCells {sheet,range,toSheet,toTopLeft} (relative refs shift); addSheet {name}; renameSheet {sheet,name}; moveSheets {sheets,afterSheet|null}; deleteSheet {sheet}.",
      "formatCells {sheet,ranges,format:{numberFormat:{pattern},alignment:{horizontal,vertical,wrap},fillColor,font:{bold,italic,underline,strikethrough,size,color},border,cellControl:{kind:'checkbox'|'dropdown'|'none'}}}; colors are {kind:'none'} | {kind:'standard',hue:gray|red|orange|yellow|green|teal|blue|purple|magenta,shade:100|200|300|400|600|800} | {kind:'rgb',hex}.",
      "setBorders {sheet,range,edges:all|inner|innerHorizontal|innerVertical|outer|left|top|right|bottom,border:{kind:'line',style:thin|medium|thick|dashed|dotted|double,color}|{kind:'none'}}; mergeCells/unmergeCells {sheet,ranges}.",
      "setColumnWidths {sheet,columns,widthInPixels}; fitColumns {sheet,columns}; setRowHeights {sheet,rows,heightInPixels|null}.",
      "insertRows {sheet,besideRow,side:above|below,count}; insertColumns {sheet,besideColumn,side:left|right,count}; deleteRows {sheet,rows}; deleteColumns {sheet,columns}; moveRows {sheet,rows,afterRow|null}; moveColumns {sheet,columns,afterColumn|null}; sortRows {sheet,rows,byColumn,direction}; sortCells {sheet,range,byColumn,direction}. Formulas follow.",
      "setSheetSettings {sheet,settings:{lastFrozenRow,lastFrozenColumn,areGridlinesHidden,isHidden}}; groupRows/groupColumns {sheet,groups:[{rows|columns,isCollapsed}]}; ungroupRows/ungroupColumns {sheet,groups:['3:5']}.",
      "makeDropdown {sheet,range,options:[{label,color}],allowsSeveral}; setDropdownOptions {sheet,dropdownId,options:[{optionId?,label,color}]}; setCellTable {sheet,cellTableId?,cellTable:{columns:'A:E',headerRows:'1',footerRows}|null} (a header band, outline and filter).",
      "addChart {sheet,chart:{type:'column'|'bar'|'line'|'area'|'pie'|'donut',range:'A1:C8',title?,x?,y?,w?,h?,stacked?,showLegend?}}; setChart {sheet,chartId,chart:{…}}; deleteChart {sheet,chartId}.",
      "replaceConditionalFormats {sheet,rules:[{ranges:['B2:B20'],kind:'greaterThan'|'lessThan'|'between'|'equals'|'notEquals'|'contains'|'notContains'|'isEmpty'|'notEmpty'|'colorScale'|'dataBar',value?,value2?,fillColor?,textColor?,bold?,minColor?,maxColor?,barColor?}]}.",
      "setFilter {sheet,range:'A1:E20',columns:{'B':{hiddenValues?:[…],textContains?:…}}}; clearFilter {sheet}.",
      "setNamedRange {name,range:'Sheet1!B2:B9',inPlaceOf?}; deleteNamedRange {name}; setTimeZone {timeZone}; setLocale {locale}.",
      "Build a table: write headers + rows in one writeCells, formulas for totals, formatCells for header bold and number formats, setCellTable, fitColumns, freeze the header row.",
    ].join("\n"),
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Sheets artifact UUID." },
        payload: { type: "object", description: "{kind:'applyEdits', base:<revision>, edits:[…]}" },
      },
      required: ["artifact_id", "payload"],
    },
  },
  {
    name: "karli_artifact_list",
    description: "List interactive artifacts created in the current thread or across the entire workspace.",
    inputSchema: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["thread", "all"],
          description: "List only current thread artifacts (default) or all workspace/team artifacts.",
        },
      },
    },
  },
  {
    name: "karli_exec",
    description:
      "Execute a shell command inside Karli's isolated Virtual Computer sandbox.",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to run." },
        cwd: { type: "string", description: "Optional subdirectory inside the workspace." },
        timeout_ms: { type: "number", description: "Optional timeout in milliseconds." },
      },
      required: ["command"],
    },
  },
  {
    name: "karli_read_file",
    description: "Read a file inside Karli's Virtual Computer workspace.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative file path inside the workspace." },
      },
      required: ["path"],
    },
  },
  {
    name: "karli_write_file",
    description: "Write or create a file inside Karli's Virtual Computer workspace.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative file path inside the workspace." },
        content: { type: "string", description: "UTF-8 file content." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "karli_list_files",
    description: "List files and directories inside Karli's Virtual Computer workspace.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative directory path (defaults to '.')." },
      },
    },
  },
  {
    name: "karli_schedule_create",
    description:
      "Create a recurring cron job or one-shot reminder that wakes Karli up automatically.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short label for the schedule." },
        goal: { type: "string", description: "Instructions Karli should run when triggered." },
        cron_expression: {
          type: "string",
          description: "Standard 5-field cron expression (e.g. '30 8 * * 1-5' for weekdays at 8:30am).",
        },
        run_at: {
          type: "string",
          description: "ISO-8601 timestamp for a one-shot reminder.",
        },
        timezone: { type: "string", description: "IANA timezone (defaults to local/UTC)." },
        misfire_policy: {
          type: "string",
          enum: ["run_once", "skip"],
          description: "Behavior if the host computer was asleep when due.",
        },
      },
      required: ["name", "goal"],
    },
  },
  {
    name: "karli_schedule_list",
    description: "List all active and paused Karli schedules on this host.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "karli_schedule_toggle",
    description: "Enable or pause an existing scheduled run by ID.",
    inputSchema: {
      type: "object",
      properties: {
        schedule_id: { type: "string", description: "Schedule UUID to toggle." },
        enabled: { type: "boolean", description: "True to enable, false to pause." },
      },
      required: ["schedule_id", "enabled"],
    },
  },
  {
    name: "karli_schedule_run_now",
    description: "Trigger an existing scheduled run immediately.",
    inputSchema: {
      type: "object",
      properties: {
        schedule_id: { type: "string", description: "Schedule UUID to trigger right now." },
      },
      required: ["schedule_id"],
    },
  },
  {
    name: "karli_schedule_delete",
    description: "Delete a scheduled job by ID.",
    inputSchema: {
      type: "object",
      properties: {
        schedule_id: { type: "string", description: "Schedule UUID to remove." },
      },
      required: ["schedule_id"],
    },
  },
  {
    name: "karli_thread_create",
    description:
      "Create a new chat session in Karli and optionally switch the desktop app to it immediately.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Title for the new chat session." },
        driver: {
          type: "string",
          enum: ["claude-code", "gemini-cli", "codex-cli", "direct-api"],
          description: "Optional AI provider driver for the new session (defaults to the configured primary driver).",
        },
        switch_to: {
          type: "boolean",
          description: "If true, switch the Karli UI directly to this new session.",
        },
      },
    },
  },
  {
    name: "karli_thread_list",
    description: "List Main Chat and all chat sessions in Karli.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "karli_thread_rename",
    description: "Rename a chat session (defaults to the current thread if thread_id is omitted).",
    inputSchema: {
      type: "object",
      properties: {
        thread_id: { type: "string", description: "Optional thread UUID (defaults to current thread)." },
        title: { type: "string", description: "New title for the conversation." },
      },
      required: ["title"],
    },
  },
  {
    name: "karli_thread_switch",
    description: "Switch the Karli UI to another chat session by thread_id.",
    inputSchema: {
      type: "object",
      properties: {
        thread_id: { type: "string", description: "Target thread UUID to open in the UI." },
      },
      required: ["thread_id"],
    },
  },
  {
    name: "karli_thread_switch_driver",
    description:
      "Switch the active AI provider/driver ('claude-code', 'gemini-cli' for Antigravity ACP, 'codex-cli', or 'direct-api') on the current or target chat.",
    inputSchema: {
      type: "object",
      properties: {
        thread_id: { type: "string", description: "Optional thread UUID (defaults to current thread)." },
        driver: {
          type: "string",
          enum: ["claude-code", "gemini-cli", "codex-cli", "direct-api"],
          description: "Driver to switch to.",
        },
      },
      required: ["driver"],
    },
  },
  {
    name: "karli_settings_get",
    description:
      "Read Karli's current settings including default (primary), secondary, and tertiary AI models, automatic failover, detected local BYO providers, and active sandbox tier.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "karli_settings_update_models",
    description:
      "Change Karli's Default (Primary), Secondary, or Tertiary AI model/provider settings and/or automatic failover directly from chat.",
    inputSchema: {
      type: "object",
      properties: {
        primary: MODEL_SLOT_JSON_SCHEMA,
        secondary: {
          anyOf: [MODEL_SLOT_JSON_SCHEMA, { type: "null" }],
          description: "Secondary fallback model slot, or null to disable.",
        },
        tertiary: {
          anyOf: [MODEL_SLOT_JSON_SCHEMA, { type: "null" }],
          description: "Tertiary fallback model slot, or null to disable.",
        },
        auto_fallback: {
          type: "boolean",
          description: "Whether Karli automatically falls back Primary → Secondary → Tertiary on errors.",
        },
      },
    },
  },
  {
    name: "karli_ui_navigate",
    description:
      "Navigate the Karli desktop UI directly from chat (open Settings, Plugins, Artifacts, Schedules, return to Chat, or open/close an Artifact pane).",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "string",
          enum: ["chat", "settings", "plugins", "artifacts", "schedules"],
          description: "Target page to display.",
        },
        artifact_id: {
          anyOf: [{ type: "string" }, { type: "null" }],
          description: "Optional artifact UUID to open in the split pane, or null to close it.",
        },
      },
    },
  },
  {
    name: "karli_computer_status",
    description:
      "Inspect Karli's Virtual Computer status (Linux Ubuntu 24.04 desktop VM, Host Mac agent-desktop, or Local Workspace, plus live noVNC URL).",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "karli_computer_desktop",
    description:
      "Operate desktop applications via Vercel Labs `agent-desktop` CLI (accessibility-tree snapshots & ref clicks/typing) inside Karli's Linux Virtual Computer or Host Desktop.",
    inputSchema: {
      type: "object",
      properties: {
        args: {
          type: "array",
          items: { type: "string" },
          description:
            "Arguments passed to `agent-desktop`, e.g. ['snapshot', '--skeleton'] or ['click', '@s1:e4'] or ['launch', 'chromium'].",
        },
      },
      required: ["args"],
    },
  },
  {
    name: "karli_computer_browser",
    description:
      "Browse and interact with web pages via Vercel Labs `agent-browser` CLI inside Karli's single shared Virtual Computer. Each chat thread automatically gets its own parallel, persistent browser session so multiple chats can browse simultaneously without interfering. Never read, fill, or pass raw passwords, one-time codes, or other credentials. When sign-in is required, call `karli_computer_request_sign_in` and let the user complete it privately.",
    inputSchema: {
      type: "object",
      properties: {
        args: {
          type: "array",
          items: { type: "string" },
          description:
            "Arguments passed to `agent-browser`, e.g. ['open', 'https://example.com'] or ['snapshot', '-i'] or ['click', '@e1'].",
        },
      },
      required: ["args"],
    },
  },
  {
    name: "karli_computer_request_sign_in",
    description:
      "Ask the user to sign in to a website themselves in Karli's browser (embedded noVNC inside Linux Virtual Computer, or a private headed Chromium window in Host Mac mode). Opens the login page in this chat's persistent browser profile, shows an inline Take Control sign-in card in chat, and pauses all agent screen, browser, desktop, shell, and credential access until the user finishes. Passwords, OAuth, passkeys, and one-time codes stay invisible to the agent.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "HTTPS login page URL to open." },
        service: { type: "string", description: "Website or service name." },
        reason: { type: "string", description: "Short explanation shown to the user." },
      },
      required: ["url"],
    },
  },
  {
    name: "karli_secret_list",
    description:
      "List metadata (names, services, categories — never plaintext values) of secrets stored in Karli's OS Keychain-backed Secrets Vault.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "karli_secret_request",
    description:
      "Ask the user for a password, API key, or token using a secure masked modal in Karli Desktop (never ask the user to paste passwords in plain chat).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Secret key identifier (e.g. 'COMPOSIO_API_KEY')." },
        service: { type: "string", description: "Human service name (e.g. 'Composio', 'GitHub')." },
        reason: { type: "string", description: "Short explanation shown to the user." },
        category: {
          type: "string",
          enum: ["api-key", "password", "oauth", "mcp-token", "other"],
        },
        username_hint: { type: "string", description: "Optional username/email associated with the login." },
      },
      required: ["name", "reason"],
    },
  },
  {
    name: "karli_request_approval",
    description:
      "Sentinel approval gate: pause and show an inline Approve / Deny permission card in chat (and Inspector Approvals) before executing a risky or irreversible external action such as sending an email/iMessage/Slack post, making a purchase, deleting data, or mutating an external system. Wait for the user's decision before proceeding.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          description: "Short machine identifier (e.g. 'send_imessage', 'send_email', 'delete_file', 'purchase').",
        },
        title: {
          type: "string",
          description: "Clear concise title shown on the approval card (e.g. 'Send email to Alex').",
        },
        description: {
          type: "string",
          description: "Plain-English summary of exactly what will happen if approved.",
        },
        target: {
          type: "string",
          description: "Optional recipient, URL, repo, or resource target.",
        },
        risk: {
          type: "string",
          enum: ["low", "medium", "high"],
          description: "Risk level (default 'medium'; use 'high' for purchases, deletes, or public posts).",
        },
        category: {
          type: "string",
          enum: ["communication", "purchase", "destructive", "external", "system"],
        },
        details: {
          type: "object",
          additionalProperties: { type: "string" },
          description: "Optional key-value summary shown in the card (e.g. { To: 'alex@acme.com', Subject: 'Q1 Update' }).",
        },
      },
      required: ["action", "title", "description"],
    },
  },
  {
    name: "karli_plugin_list",
    description: "List all installed MCP plugin connectors (Composio, Notion, Linear, GitHub, etc.) and their enabled status.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "karli_skill_list",
    description:
      "List all learned Karli workflow skills (stored in skills/<slug>/SKILL.md) with their descriptions and versions.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "karli_skill_read",
    description:
      "Read the full SKILL.md playbook for a learned Karli skill before executing a matching workflow.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Skill slug or display name (e.g. 'weekly-brief' or 'expense-triage').",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "karli_skill_save",
    description:
      "Create a new reusable Karli skill or upgrade an existing skill (auto-incrementing its version) so Karli automatically improves on repeatable tasks.",
    inputSchema: {
      type: "object",
      properties: {
        slug: {
          type: "string",
          description: "URL-safe identifier for the skill (e.g. 'morning-brief').",
        },
        name: {
          type: "string",
          description: "Human-readable title for the skill.",
        },
        description: {
          type: "string",
          description: "Concise 1-sentence summary of when and why Karli should use this skill.",
        },
        instructions: {
          type: "string",
          description: "Detailed Markdown playbook, checklist, gotchas, and user preferences for executing this task.",
        },
        triggers: {
          type: "array",
          items: { type: "string" },
          description: "Optional keywords or task patterns that trigger this skill.",
        },
      },
      required: ["slug", "name", "description", "instructions"],
    },
  },
  {
    name: "karli_mac_notes",
    description:
      "Native built-in macOS Apple Notes connector (zero setup). List, search, read, or create notes directly in Apple Notes on the host Mac.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "search", "read", "create"] },
        query: { type: "string", description: "Search term for action=search." },
        id: { type: "string", description: "Note ID for action=read." },
        name: { type: "string", description: "Exact note title for action=read." },
        title: { type: "string", description: "Note title for action=create." },
        body: { type: "string", description: "Plaintext body for action=create." },
        folder: { type: "string", description: "Optional Apple Notes folder name." },
        limit: { type: "number", description: "Max notes to return (default 20)." },
      },
      required: ["action"],
    },
  },
  {
    name: "karli_mac_reminders",
    description:
      "Native built-in macOS Apple Reminders connector. List open reminders, create new reminders with due dates, or mark reminders completed.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "complete"] },
        list: { type: "string", description: "Optional Reminders list name." },
        title: { type: "string", description: "Reminder title for action=create." },
        notes: { type: "string", description: "Optional notes body for action=create." },
        dueDate: { type: "string", description: "Optional ISO-8601 due date for action=create." },
        id: { type: "string", description: "Reminder ID for action=complete." },
        name: { type: "string", description: "Exact reminder title for action=complete." },
        includeCompleted: { type: "boolean", description: "Include completed reminders in action=list." },
        limit: { type: "number" },
      },
      required: ["action"],
    },
  },
  {
    name: "karli_mac_calendar",
    description:
      "Native built-in macOS Apple Calendar connector. List upcoming events or create calendar events directly in Calendar.app.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list_events", "create_event"] },
        calendar: { type: "string", description: "Optional calendar name." },
        startDate: { type: "string", description: "ISO-8601 start timestamp." },
        endDate: { type: "string", description: "ISO-8601 end timestamp." },
        days: { type: "number", description: "Days ahead for action=list_events (default 7)." },
        summary: { type: "string", description: "Event title for action=create_event." },
        location: { type: "string" },
        notes: { type: "string" },
        limit: { type: "number" },
      },
      required: ["action"],
    },
  },
  {
    name: "karli_mac_mail",
    description:
      "Native built-in macOS Apple Mail connector. List recent inbox messages, search by sender/subject, or create a draft email in Mail.app.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list_recent", "search", "draft"] },
        query: { type: "string", description: "Search term for action=search." },
        to: { type: "string", description: "Recipient email address for action=draft." },
        subject: { type: "string", description: "Subject for action=draft." },
        body: { type: "string", description: "Plaintext message body for action=draft." },
        limit: { type: "number" },
      },
      required: ["action"],
    },
  },
  {
    name: "karli_mac_messages",
    description:
      "Native built-in macOS Apple Messages connector. List recent iMessage/SMS chats or send a message (ALWAYS confirm with the user before sending).",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list_chats", "send"] },
        to: { type: "string", description: "Phone number or Apple ID handle for action=send." },
        text: { type: "string", description: "Message text for action=send." },
        limit: { type: "number" },
      },
      required: ["action"],
    },
  },
] as const;

/**
 * Creates a Karli MCP Server wired to the host daemon's runtime bridge.
 */
export function createKarliMcpServer(bridge: KarliMcpBridge): Server {
  const server = new Server(
    { name: "karli-mcp", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...KARLI_MCP_TOOLS],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;

    switch (name) {
      case "karli_send_message": {
        const res = await bridge.sendMessage({
          text: String(args.text ?? ""),
          artifactId: typeof args.artifact_id === "string" ? args.artifact_id : undefined,
          proactive: typeof args.proactive === "boolean" ? args.proactive : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_no_reply": {
        const res = await bridge.noReply({
          reason: typeof args.reason === "string" ? args.reason : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_memory_read": {
        const file = (args.file as KarliMemoryFile | undefined) ?? "MEMORY.md";
        const res = await bridge.memoryRead({
          file,
          spaceId: typeof args.space_id === "string" ? args.space_id : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_memory_write": {
        const res = await bridge.memoryWrite({
          file: (args.file as KarliMemoryFile) ?? "MEMORY.md",
          content: String(args.content ?? ""),
          mode: args.mode === "replace" ? "replace" : "append",
          spaceId: typeof args.space_id === "string" ? args.space_id : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_memory_search": {
        const res = await bridge.memorySearch({ query: String(args.query ?? "") });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_space_list": {
        const res = await bridge.spaceList();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_space_create": {
        const res = await bridge.spaceCreate({
          name: String(args.name ?? ""),
          description:
            typeof args.description === "string" ? args.description : undefined,
          color: typeof args.color === "string" ? args.color : undefined,
          computerLabel:
            typeof args.computer_label === "string" ? args.computer_label : undefined,
          seedMemory:
            typeof args.seed_memory === "string" ? args.seed_memory : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_space_get": {
        const res = await bridge.spaceGet({
          spaceId: String(args.space_id ?? ""),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_artifact_create": {
        const res = await bridge.artifactCreate({
          title: String(args.title ?? "Untitled Artifact"),
          kind: (args.kind as ArtifactKind) ?? "html",
          category:
            typeof args.category === "string"
              ? (args.category as ArtifactCategory)
              : undefined,
          sourceCode: String(args.source_code ?? ""),
          uiState:
            typeof args.ui_state === "object" && args.ui_state !== null
              ? (args.ui_state as Record<string, unknown>)
              : undefined,
          teamId: typeof args.team_id === "string" ? args.team_id : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_artifact_update": {
        const rawReply =
          typeof args.comment_reply === "object" && args.comment_reply !== null
            ? (args.comment_reply as Record<string, unknown>)
            : null;
        const res = await bridge.artifactUpdate({
          artifactId: String(args.artifact_id ?? ""),
          title: typeof args.title === "string" ? args.title : undefined,
          category:
            typeof args.category === "string"
              ? (args.category as ArtifactCategory)
              : undefined,
          sourceCode: typeof args.source_code === "string" ? args.source_code : undefined,
          uiState:
            typeof args.ui_state === "object" && args.ui_state !== null
              ? (args.ui_state as Record<string, unknown>)
              : undefined,
          commentReply:
            rawReply && typeof rawReply.comment_id === "string" && typeof rawReply.body === "string"
              ? {
                  commentId: rawReply.comment_id,
                  body: rawReply.body,
                  resolve: Boolean(rawReply.resolve),
                }
              : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_artifact_get": {
        const res = await bridge.artifactGet({
          artifactId: String(args.artifact_id ?? ""),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_data_read": {
        const res = await bridge.dataRead({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_data_update": {
        const res = await bridge.dataUpdate({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_design_read": {
        const res = await bridge.designRead({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_design_update": {
        const res = await bridge.designUpdate({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_app_read": {
        const res = await bridge.appRead({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_app_update": {
        const res = await bridge.appUpdate({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_sheet_read": {
        const res = await bridge.sheetRead({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_sheet_update": {
        const res = await bridge.sheetUpdate({
          artifactId: String(args.artifact_id ?? ""),
          payload: typeof args.payload === "object" && args.payload !== null ? (args.payload as Record<string, unknown>) : {},
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_artifact_list": {
        const res = await bridge.artifactList({
          scope: args.scope === "all" ? "all" : "thread",
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_exec": {
        const res = await bridge.sandboxExec({
          command: String(args.command ?? ""),
          cwd: typeof args.cwd === "string" ? args.cwd : undefined,
          timeoutMs: typeof args.timeout_ms === "number" ? args.timeout_ms : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_read_file": {
        const res = await bridge.sandboxReadFile({ path: String(args.path ?? "") });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_write_file": {
        const res = await bridge.sandboxWriteFile({
          path: String(args.path ?? ""),
          content: String(args.content ?? ""),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_list_files": {
        const res = await bridge.sandboxListFiles({
          path: typeof args.path === "string" ? args.path : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_schedule_create": {
        const res = await bridge.scheduleCreate({
          name: String(args.name ?? "Scheduled task"),
          goal: String(args.goal ?? ""),
          cronExpression:
            typeof args.cron_expression === "string" ? args.cron_expression : undefined,
          runAt: typeof args.run_at === "string" ? args.run_at : undefined,
          timezone: typeof args.timezone === "string" ? args.timezone : undefined,
          misfirePolicy:
            args.misfire_policy === "skip" ? "skip" : "run_once",
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_schedule_list": {
        const res = await bridge.scheduleList();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_schedule_toggle": {
        const res = await bridge.scheduleToggle({
          scheduleId: String(args.schedule_id ?? ""),
          enabled: Boolean(args.enabled),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_schedule_run_now": {
        const res = await bridge.scheduleRunNow({
          scheduleId: String(args.schedule_id ?? ""),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_schedule_delete": {
        const res = await bridge.scheduleDelete({
          scheduleId: String(args.schedule_id ?? ""),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_thread_create": {
        const res = await bridge.threadCreate({
          title: typeof args.title === "string" ? args.title : undefined,
          driver:
            typeof args.driver === "string"
              ? (args.driver as AgentDriverId)
              : undefined,
          switchTo: typeof args.switch_to === "boolean" ? args.switch_to : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_thread_list": {
        const res = await bridge.threadList();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_thread_rename": {
        const res = await bridge.threadRename({
          threadId: typeof args.thread_id === "string" ? args.thread_id : undefined,
          title: String(args.title ?? ""),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_thread_switch": {
        const res = await bridge.threadSwitch({
          threadId: String(args.thread_id ?? ""),
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_thread_switch_driver": {
        const res = await bridge.threadSwitchDriver({
          threadId: typeof args.thread_id === "string" ? args.thread_id : undefined,
          driver: String(args.driver ?? "claude-code") as AgentDriverId,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_settings_get": {
        const res = await bridge.settingsGet();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_settings_update_models": {
        const res = await bridge.settingsUpdateModels({
          primary:
            typeof args.primary === "object" && args.primary !== null
              ? (args.primary as ModelSlot)
              : undefined,
          secondary:
            args.secondary === null
              ? null
              : typeof args.secondary === "object" && args.secondary !== null
                ? (args.secondary as ModelSlot)
                : undefined,
          tertiary:
            args.tertiary === null
              ? null
              : typeof args.tertiary === "object" && args.tertiary !== null
                ? (args.tertiary as ModelSlot)
                : undefined,
          autoFallback:
            typeof args.auto_fallback === "boolean" ? args.auto_fallback : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_ui_navigate": {
        const res = await bridge.uiNavigate({
          page:
            args.page === "settings" ||
            args.page === "chat" ||
            args.page === "plugins" ||
            args.page === "artifacts" ||
            args.page === "schedules"
              ? args.page
              : undefined,
          artifactId:
            args.artifact_id === null
              ? null
              : typeof args.artifact_id === "string"
                ? args.artifact_id
                : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_computer_status": {
        const res = await bridge.computerStatus();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_computer_desktop": {
        const res = await bridge.computerDesktop({
          args: Array.isArray(args.args) ? args.args.map(String) : [],
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_computer_browser": {
        const res = await bridge.computerBrowser({
          args: Array.isArray(args.args) ? args.args.map(String) : [],
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_computer_request_sign_in": {
        const res = await bridge.computerRequestSignIn({
          url: String(args.url ?? ""),
          service: typeof args.service === "string" ? args.service : undefined,
          reason: typeof args.reason === "string" ? args.reason : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_secret_list": {
        const res = await bridge.secretList();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_secret_request": {
        const res = await bridge.secretRequest({
          name: String(args.name ?? ""),
          service: typeof args.service === "string" ? args.service : undefined,
          reason: String(args.reason ?? ""),
          category: typeof args.category === "string" ? args.category : undefined,
          usernameHint:
            typeof args.username_hint === "string" ? args.username_hint : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_request_approval": {
        if (!bridge.requestApproval) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  approved: false,
                  status: "unavailable",
                }),
              },
            ],
          };
        }
        const rawDetails =
          args.details && typeof args.details === "object"
            ? Object.fromEntries(
                Object.entries(args.details as Record<string, unknown>).map(([k, v]) => [
                  k,
                  String(v ?? ""),
                ]),
              )
            : undefined;
        const res = await bridge.requestApproval({
          action: String(args.action ?? ""),
          title: String(args.title ?? ""),
          description: String(args.description ?? ""),
          target: typeof args.target === "string" ? args.target : undefined,
          risk:
            args.risk === "low" || args.risk === "medium" || args.risk === "high"
              ? args.risk
              : undefined,
          category:
            args.category === "communication" ||
            args.category === "purchase" ||
            args.category === "destructive" ||
            args.category === "external" ||
            args.category === "system"
              ? args.category
              : undefined,
          details: rawDetails,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_plugin_list": {
        const res = await bridge.pluginList();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_skill_list": {
        const res = await bridge.skillList();
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_skill_read": {
        const res = await bridge.skillRead({ name: String(args.name ?? "") });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_skill_save": {
        const res = await bridge.skillSave({
          slug: String(args.slug ?? ""),
          name: String(args.name ?? ""),
          description: String(args.description ?? ""),
          instructions: String(args.instructions ?? ""),
          triggers: Array.isArray(args.triggers) ? args.triggers.map(String) : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      case "karli_mac_notes":
      case "karli_mac_reminders":
      case "karli_mac_calendar":
      case "karli_mac_mail":
      case "karli_mac_messages": {
        const appMap = {
          karli_mac_notes: "notes",
          karli_mac_reminders: "reminders",
          karli_mac_calendar: "calendar",
          karli_mac_mail: "mail",
          karli_mac_messages: "messages",
        } as const;
        const macApp = appMap[name];
        if (!bridge.macAppAction) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  ok: false,
                  error: "Native macOS connector bridge is not enabled on this host.",
                }),
              },
            ],
          };
        }
        const { action, ...rest } = args;
        const res = await bridge.macAppAction({
          app: macApp,
          action: String(action ?? ""),
          params: rest,
        });
        return { content: [{ type: "text", text: JSON.stringify(res) }] };
      }

      default:
        return {
          isError: true,
          content: [{ type: "text", text: `Unknown Karli MCP tool: ${name}` }],
        };
    }
  });

  return server;
}

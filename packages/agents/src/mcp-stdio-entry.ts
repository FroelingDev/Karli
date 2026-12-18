import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createKarliMcpServer, type KarliMcpBridge } from "./mcp-server.js";

/**
 * Standalone stdio MCP bridge invoked by spawned BYO CLIs (Claude Code, Antigravity ACP, Codex).
 * Forwards every Karli MCP tool call over localhost HTTP with a per-daemon bearer token.
 */
async function main(): Promise<void> {
  const daemonUrl = process.env.KARLI_DAEMON_URL;
  const token = process.env.KARLI_MCP_TOKEN;
  const threadId = process.env.KARLI_THREAD_ID ?? "";
  const runId = process.env.KARLI_RUN_ID ?? "";

  if (!daemonUrl || !token) {
    process.stderr.write("Missing KARLI_DAEMON_URL or KARLI_MCP_TOKEN\n");
    process.exit(1);
  }

  async function callDaemon<T>(action: string, params: Record<string, unknown>): Promise<T> {
    const resp = await fetch(`${daemonUrl}/mcp-callback`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action, threadId, runId, params }),
    });
    if (!resp.ok) {
      throw new Error(`Daemon MCP callback failed (${resp.status}): ${await resp.text()}`);
    }
    return (await resp.json()) as T;
  }

  const bridge: KarliMcpBridge = {
    sendMessage: (params) => callDaemon("send_message", params),
    noReply: (params) => callDaemon("no_reply", params),
    memoryRead: (params) => callDaemon("memory_read", params),
    memoryWrite: (params) => callDaemon("memory_write", params),
    memorySearch: (params) => callDaemon("memory_search", params),
    spaceList: () => callDaemon("space_list", {}),
    spaceCreate: (params) => callDaemon("space_create", params),
    spaceGet: (params) => callDaemon("space_get", params),
    artifactCreate: (params) => callDaemon("artifact_create", params),
    artifactUpdate: (params) => callDaemon("artifact_update", params),
    artifactGet: (params) => callDaemon("artifact_get", params),
    sheetRead: (params) => callDaemon("sheet_read", params),
    sheetUpdate: (params) => callDaemon("sheet_update", params),
    dataRead: (params) => callDaemon("data_read", params),
    dataUpdate: (params) => callDaemon("data_update", params),
    designRead: (params) => callDaemon("design_read", params),
    designUpdate: (params) => callDaemon("design_update", params),
    appRead: (params) => callDaemon("app_read", params),
    appUpdate: (params) => callDaemon("app_update", params),
    artifactList: (params) => callDaemon("artifact_list", params ?? {}),
    sandboxExec: (params) => callDaemon("sandbox_exec", params),
    sandboxReadFile: (params) => callDaemon("sandbox_read_file", params),
    sandboxWriteFile: (params) => callDaemon("sandbox_write_file", params),
    sandboxListFiles: (params) => callDaemon("sandbox_list_files", params),
    scheduleCreate: (params) => callDaemon("schedule_create", params),
    scheduleList: () => callDaemon("schedule_list", {}),
    scheduleToggle: (params) => callDaemon("schedule_toggle", params),
    scheduleRunNow: (params) => callDaemon("schedule_run_now", params),
    scheduleDelete: (params) => callDaemon("schedule_delete", params),
    threadCreate: (params) => callDaemon("thread_create", params),
    threadList: () => callDaemon("thread_list", {}),
    threadRename: (params) => callDaemon("thread_rename", params),
    threadSwitch: (params) => callDaemon("thread_switch", params),
    threadSwitchDriver: (params) => callDaemon("thread_switch_driver", params),
    settingsGet: () => callDaemon("settings_get", {}),
    settingsUpdateModels: (params) => callDaemon("settings_update_models", params),
    uiNavigate: (params) => callDaemon("ui_navigate", params),
    computerStatus: () => callDaemon("computer_status", {}),
    computerDesktop: (params) => callDaemon("computer_desktop", params),
    computerBrowser: (params) => callDaemon("computer_browser", params),
    computerRequestSignIn: (params) => callDaemon("computer_request_sign_in", params),
    macAppAction: (params) => callDaemon("mac_app_action", params),
    secretList: () => callDaemon("secret_list", {}),
    secretRequest: (params) => callDaemon("secret_request", params),
    requestApproval: (params) => callDaemon("request_approval", params),
    pluginList: () => callDaemon("plugin_list", {}),
    skillList: () => callDaemon("skill_list", {}),
    skillRead: (params) => callDaemon("skill_read", params),
    skillSave: (params) => callDaemon("skill_save", params),
  };

  const server = createKarliMcpServer(bridge);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(
    `Karli MCP stdio error: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exit(1);
});

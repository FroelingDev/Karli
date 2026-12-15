import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type MacConnectorApp = "notes" | "reminders" | "calendar" | "mail" | "messages";

export interface MacConnectorResult {
  ok: boolean;
  app: MacConnectorApp;
  action: string;
  data?: unknown;
  error?: string;
  permissionHint?: string;
}

export interface MacConnectorDeps {
  platform?: NodeJS.Platform;
  runJxa?: (script: string, input: Record<string, unknown>) => Promise<string>;
}

const APP_DISPLAY_NAMES: Record<MacConnectorApp, string> = {
  notes: "Notes",
  reminders: "Reminders",
  calendar: "Calendar",
  mail: "Mail",
  messages: "Messages",
};

async function defaultRunJxa(
  script: string,
  input: Record<string, unknown>,
): Promise<string> {
  const { stdout } = await execFileAsync(
    "osascript",
    ["-l", "JavaScript", "-e", script],
    {
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        KARLI_JXA_INPUT: JSON.stringify(input),
      },
    },
  );
  return stdout.trim();
}

function buildJxaScript(app: MacConnectorApp, action: string): string | null {
  const preamble = `
    ObjC.import("stdlib");
    const rawIn = $.getenv("KARLI_JXA_INPUT");
    const input = rawIn ? JSON.parse(ObjC.unwrap(rawIn)) : {};
  `;

  if (app === "notes") {
    switch (action) {
      case "list":
        return `${preamble}
          const app = Application("Notes");
          const limit = Math.min(Math.max(Number(input.limit) || 20, 1), 100);
          const notes = app.notes();
          const out = [];
          for (let i = 0; i < Math.min(notes.length, limit); i++) {
            const n = notes[i];
            out.push({
              id: String(n.id()),
              name: String(n.name()),
              folder: String(n.container().name()),
              modifiedAt: n.modificationDate() ? n.modificationDate().toISOString() : null,
            });
          }
          JSON.stringify({ notes: out, total: notes.length });
        `;
      case "search":
        return `${preamble}
          const app = Application("Notes");
          const q = String(input.query || "").toLowerCase().trim();
          const limit = Math.min(Math.max(Number(input.limit) || 15, 1), 50);
          const notes = app.notes();
          const matches = [];
          for (let i = 0; i < notes.length && matches.length < limit; i++) {
            const n = notes[i];
            const name = String(n.name() || "");
            const body = String(n.plaintext() || "");
            if (!q || name.toLowerCase().includes(q) || body.toLowerCase().includes(q)) {
              matches.push({
                id: String(n.id()),
                name,
                folder: String(n.container().name()),
                snippet: body.slice(0, 280),
                modifiedAt: n.modificationDate() ? n.modificationDate().toISOString() : null,
              });
            }
          }
          JSON.stringify({ matches });
        `;
      case "read":
        return `${preamble}
          const app = Application("Notes");
          const id = String(input.id || "").trim();
          const name = String(input.name || "").trim().toLowerCase();
          const notes = app.notes();
          let found = null;
          for (let i = 0; i < notes.length; i++) {
            const n = notes[i];
            if ((id && String(n.id()) === id) || (name && String(n.name() || "").toLowerCase() === name)) {
              found = {
                id: String(n.id()),
                name: String(n.name()),
                folder: String(n.container().name()),
                plaintext: String(n.plaintext() || ""),
                modifiedAt: n.modificationDate() ? n.modificationDate().toISOString() : null,
              };
              break;
            }
          }
          JSON.stringify({ note: found });
        `;
      case "create":
        return `${preamble}
          const app = Application("Notes");
          const title = String(input.title || "Untitled Note").trim();
          const bodyText = String(input.body || "");
          const folderName = String(input.folder || "").trim();
          const html = "<h1>" + title.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</h1>" +
            bodyText.split(/\\r?\\n/).map(line => "<div>" + line.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</div>").join("");
          let targetFolder = app.defaultAccount().folders()[0];
          if (folderName) {
            const folders = app.folders();
            for (let i = 0; i < folders.length; i++) {
              if (String(folders[i].name()).toLowerCase() === folderName.toLowerCase()) {
                targetFolder = folders[i];
                break;
              }
            }
          }
          const note = app.Note({ body: html });
          targetFolder.notes.push(note);
          JSON.stringify({ created: true, id: String(note.id()), name: String(note.name()), folder: String(targetFolder.name()) });
        `;
      default:
        return null;
    }
  }

  if (app === "reminders") {
    switch (action) {
      case "list":
        return `${preamble}
          const app = Application("Reminders");
          const includeCompleted = Boolean(input.includeCompleted);
          const listName = String(input.list || "").trim().toLowerCase();
          const limit = Math.min(Math.max(Number(input.limit) || 30, 1), 100);
          const lists = app.lists();
          const out = [];
          for (let i = 0; i < lists.length && out.length < limit; i++) {
            const l = lists[i];
            const lName = String(l.name());
            if (listName && lName.toLowerCase() !== listName) continue;
            const items = l.reminders();
            for (let j = 0; j < items.length && out.length < limit; j++) {
              const r = items[j];
              const done = Boolean(r.completed());
              if (!includeCompleted && done) continue;
              out.push({
                id: String(r.id()),
                name: String(r.name()),
                list: lName,
                completed: done,
                dueDate: r.dueDate() ? r.dueDate().toISOString() : null,
                notes: r.body() ? String(r.body()) : "",
              });
            }
          }
          JSON.stringify({ reminders: out });
        `;
      case "create":
        return `${preamble}
          const app = Application("Reminders");
          const name = String(input.title || input.name || "").trim();
          if (!name) throw new Error("Reminder title is required.");
          const listName = String(input.list || "").trim().toLowerCase();
          let targetList = app.defaultList();
          if (listName) {
            const lists = app.lists();
            for (let i = 0; i < lists.length; i++) {
              if (String(lists[i].name()).toLowerCase() === listName) {
                targetList = lists[i];
                break;
              }
            }
          }
          const props = { name };
          if (input.notes) props.body = String(input.notes);
          if (input.dueDate) props.dueDate = new Date(String(input.dueDate));
          const rem = app.Reminder(props);
          targetList.reminders.push(rem);
          JSON.stringify({ created: true, id: String(rem.id()), name: String(rem.name()), list: String(targetList.name()) });
        `;
      case "complete":
        return `${preamble}
          const app = Application("Reminders");
          const id = String(input.id || "").trim();
          const name = String(input.name || "").trim().toLowerCase();
          const lists = app.lists();
          let updated = false;
          for (let i = 0; i < lists.length && !updated; i++) {
            const items = lists[i].reminders();
            for (let j = 0; j < items.length; j++) {
              const r = items[j];
              if ((id && String(r.id()) === id) || (name && String(r.name()).toLowerCase() === name)) {
                r.completed = true;
                updated = true;
                break;
              }
            }
          }
          JSON.stringify({ completed: updated });
        `;
      default:
        return null;
    }
  }

  if (app === "calendar") {
    switch (action) {
      case "list_events":
        return `${preamble}
          const app = Application("Calendar");
          const now = new Date();
          const startMs = input.startDate ? new Date(String(input.startDate)).getTime() : now.getTime();
          const days = Math.min(Math.max(Number(input.days) || 7, 1), 60);
          const endMs = input.endDate ? new Date(String(input.endDate)).getTime() : startMs + days * 86400000;
          const calFilter = String(input.calendar || "").trim().toLowerCase();
          const limit = Math.min(Math.max(Number(input.limit) || 40, 1), 100);
          const cals = app.calendars();
          const out = [];
          for (let i = 0; i < cals.length; i++) {
            const cal = cals[i];
            const calName = String(cal.name());
            if (calFilter && calName.toLowerCase() !== calFilter) continue;
            const events = cal.events();
            for (let j = 0; j < events.length; j++) {
              const ev = events[j];
              const s = ev.startDate();
              if (!s) continue;
              const sMs = s.getTime();
              if (sMs < startMs || sMs > endMs) continue;
              out.push({
                id: String(ev.uid()),
                summary: String(ev.summary() || ""),
                calendar: calName,
                startDate: s.toISOString(),
                endDate: ev.endDate() ? ev.endDate().toISOString() : null,
                location: ev.location() ? String(ev.location()) : "",
                notes: ev.description() ? String(ev.description()) : "",
              });
            }
          }
          out.sort((a, b) => a.startDate.localeCompare(b.startDate));
          JSON.stringify({ events: out.slice(0, limit) });
        `;
      case "create_event":
        return `${preamble}
          const app = Application("Calendar");
          const summary = String(input.summary || input.title || "").trim();
          if (!summary) throw new Error("Event summary is required.");
          const startDate = new Date(String(input.startDate || ""));
          if (isNaN(startDate.getTime())) throw new Error("Valid ISO startDate is required.");
          const endDate = input.endDate ? new Date(String(input.endDate)) : new Date(startDate.getTime() + 3600000);
          const calName = String(input.calendar || "").trim().toLowerCase();
          const cals = app.calendars();
          let targetCal = cals[0];
          if (calName) {
            for (let i = 0; i < cals.length; i++) {
              if (String(cals[i].name()).toLowerCase() === calName) {
                targetCal = cals[i];
                break;
              }
            }
          }
          const props = { summary, startDate, endDate };
          if (input.location) props.location = String(input.location);
          if (input.notes) props.description = String(input.notes);
          const ev = app.Event(props);
          targetCal.events.push(ev);
          JSON.stringify({ created: true, id: String(ev.uid()), summary, calendar: String(targetCal.name()), startDate: startDate.toISOString(), endDate: endDate.toISOString() });
        `;
      default:
        return null;
    }
  }

  if (app === "mail") {
    switch (action) {
      case "list_recent":
      case "search":
        return `${preamble}
          const app = Application("Mail");
          const q = String(input.query || "").toLowerCase().trim();
          const limit = Math.min(Math.max(Number(input.limit) || 15, 1), 50);
          const inbox = app.inbox;
          const msgs = inbox.messages();
          const out = [];
          const scanMax = Math.min(msgs.length, q ? 120 : limit);
          for (let i = 0; i < scanMax && out.length < limit; i++) {
            const m = msgs[i];
            const subject = String(m.subject() || "");
            const sender = String(m.sender() || "");
            if (q && !subject.toLowerCase().includes(q) && !sender.toLowerCase().includes(q)) continue;
            out.push({
              id: String(m.id()),
              subject,
              sender,
              dateReceived: m.dateReceived() ? m.dateReceived().toISOString() : null,
              read: Boolean(m.readStatus()),
            });
          }
          JSON.stringify({ messages: out });
        `;
      case "draft":
        return `${preamble}
          const app = Application("Mail");
          const to = String(input.to || "").trim();
          const subject = String(input.subject || "").trim();
          const content = String(input.body || input.content || "");
          if (!to || !subject) throw new Error("Recipient (to) and subject are required for Mail draft.");
          const msg = app.OutgoingMessage({ subject, content, visible: true });
          app.outgoingMessages.push(msg);
          msg.toRecipients.push(app.Recipient({ address: to }));
          JSON.stringify({ drafted: true, to, subject });
        `;
      default:
        return null;
    }
  }

  if (app === "messages") {
    switch (action) {
      case "list_chats":
        return `${preamble}
          const app = Application("Messages");
          const limit = Math.min(Math.max(Number(input.limit) || 15, 1), 50);
          const chats = app.chats();
          const out = [];
          for (let i = 0; i < Math.min(chats.length, limit); i++) {
            const c = chats[i];
            const participants = c.participants().map(p => String(p.handle()));
            out.push({
              id: String(c.id()),
              name: c.name() ? String(c.name()) : participants.join(", "),
              participants,
            });
          }
          JSON.stringify({ chats: out });
        `;
      case "send":
        return `${preamble}
          const app = Application("Messages");
          const to = String(input.to || "").trim();
          const text = String(input.text || input.message || "").trim();
          if (!to || !text) throw new Error("Recipient (to) and message text are required.");
          const service = app.services.whose({ serviceType: "iMessage" })[0] || app.services()[0];
          const participant = service.participants.byName(to);
          app.send(text, { to: participant });
          JSON.stringify({ sent: true, to });
        `;
      default:
        return null;
    }
  }

  return null;
}

export async function runMacConnector(
  app: MacConnectorApp,
  action: string,
  params: Record<string, unknown> = {},
  deps: MacConnectorDeps = {},
): Promise<MacConnectorResult> {
  const platform = deps.platform ?? process.platform;
  if (platform !== "darwin") {
    return {
      ok: false,
      app,
      action,
      error: `Native macOS ${APP_DISPLAY_NAMES[app]} connector is only available when Karli Daemon runs on macOS.`,
    };
  }

  const script = buildJxaScript(app, action);
  if (!script) {
    return {
      ok: false,
      app,
      action,
      error: `Unsupported action "${action}" for macOS ${APP_DISPLAY_NAMES[app]}.`,
    };
  }

  const runJxa = deps.runJxa ?? defaultRunJxa;
  try {
    const raw = await runJxa(script, params);
    const data = raw ? JSON.parse(raw) : {};
    return { ok: true, app, action, data };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isPermissionError =
      msg.includes("-1743") ||
      /not authorized|permission|automation/i.test(msg);
    return {
      ok: false,
      app,
      action,
      error: msg,
      ...(isPermissionError
        ? {
            permissionHint: `Grant Karli automation permission for ${APP_DISPLAY_NAMES[app]} in System Settings → Privacy & Security → Automation.`,
          }
        : {}),
    };
  }
}

export async function testMacConnectorAccess(
  app: MacConnectorApp,
  deps: MacConnectorDeps = {},
): Promise<MacConnectorResult> {
  const actionByApp: Record<MacConnectorApp, string> = {
    notes: "list",
    reminders: "list",
    calendar: "list_events",
    mail: "list_recent",
    messages: "list_chats",
  };
  return runMacConnector(app, actionByApp[app], { limit: 3, days: 3 }, deps);
}

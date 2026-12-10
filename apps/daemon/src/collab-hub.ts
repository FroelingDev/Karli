import type {
  Artifact,
  ArtifactCollaborator,
  ArtifactComment,
  ChannelMessage,
  Team,
  TeamRole,
} from "@karli/protocol";
import type { WebSocket } from "ws";

const COLLAB_COLORS = [
  "#0e9f84",
  "#2563eb",
  "#7c3aed",
  "#d97706",
  "#e11d48",
  "#0891b2",
  "#16a34a",
];

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COLLAB_COLORS[Math.abs(hash) % COLLAB_COLORS.length]!;
}

interface ActiveParticipant {
  collaborator: ArtifactCollaborator;
  socket?: WebSocket;
}

/**
 * Manages live multiplayer presence, cursors, and realtime state distribution
 * for collaborative artifacts across Desktop, Mobile, and Browser teammates.
 */
export class ArtifactCollabHub {
  private readonly rooms = new Map<string, Map<string, ActiveParticipant>>();
  private readonly broadcast: (message: ChannelMessage) => void;

  constructor(broadcast: (message: ChannelMessage) => void) {
    this.broadcast = broadcast;
  }

  listCollaborators(artifactId: string): ArtifactCollaborator[] {
    const room = this.rooms.get(artifactId);
    if (!room) return [];
    return Array.from(room.values()).map((entry) => entry.collaborator);
  }

  join(input: {
    artifactId: string;
    participantId: string;
    displayName: string;
    color?: string;
    role?: TeamRole;
    status?: "viewing" | "editing" | "ai";
    socket?: WebSocket;
  }): ArtifactCollaborator[] {
    let room = this.rooms.get(input.artifactId);
    if (!room) {
      room = new Map();
      this.rooms.set(input.artifactId, room);
    }

    const collaborator: ArtifactCollaborator = {
      id: input.participantId,
      name: input.displayName.trim() || "Teammate",
      color: input.color || pickColor(input.participantId + input.displayName),
      role: input.role ?? "editor",
      status: input.status ?? "viewing",
      lastSeenAt: new Date().toISOString(),
    };

    room.set(input.participantId, { collaborator, socket: input.socket });
    const list = this.listCollaborators(input.artifactId);
    this.broadcast({
      type: "artifact_presence",
      artifactId: input.artifactId,
      collaborators: list,
    });
    return list;
  }

  updatePresence(input: {
    artifactId: string;
    participantId: string;
    status?: "viewing" | "editing";
    cursor?: { x: number; y: number; section?: string };
  }): ArtifactCollaborator[] {
    const room = this.rooms.get(input.artifactId);
    if (!room) return [];
    const existing = room.get(input.participantId);
    if (!existing) return this.listCollaborators(input.artifactId);

    existing.collaborator = {
      ...existing.collaborator,
      status: input.status ?? existing.collaborator.status,
      cursor: input.cursor ?? existing.collaborator.cursor,
      lastSeenAt: new Date().toISOString(),
    };

    const list = this.listCollaborators(input.artifactId);
    this.broadcast({
      type: "artifact_presence",
      artifactId: input.artifactId,
      collaborators: list,
    });
    return list;
  }

  leave(artifactId: string, participantId: string): ArtifactCollaborator[] {
    const room = this.rooms.get(artifactId);
    if (!room || !room.has(participantId)) return this.listCollaborators(artifactId);
    room.delete(participantId);
    if (room.size === 0) {
      this.rooms.delete(artifactId);
    }
    const list = this.listCollaborators(artifactId);
    this.broadcast({
      type: "artifact_presence",
      artifactId,
      collaborators: list,
    });
    return list;
  }

  removeSocket(socket: WebSocket): void {
    for (const [artifactId, room] of this.rooms.entries()) {
      let changed = false;
      for (const [pid, entry] of room.entries()) {
        if (entry.socket === socket) {
          room.delete(pid);
          changed = true;
        }
      }
      if (room.size === 0) {
        this.rooms.delete(artifactId);
      }
      if (changed) {
        this.broadcast({
          type: "artifact_presence",
          artifactId,
          collaborators: this.listCollaborators(artifactId),
        });
      }
    }
  }

  /**
   * Temporarily shows Karli as an active AI collaborator while Karli edits an artifact.
   */
  markKarliEditing(artifactId: string, editing: boolean): void {
    const karliId = "__karli_agent__";
    if (editing) {
      this.join({
        artifactId,
        participantId: karliId,
        displayName: "Karli",
        color: "#0e9f84",
        role: "editor",
        status: "ai",
      });
    } else {
      this.leave(artifactId, karliId);
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeJson(val: unknown): string {
  return JSON.stringify(val)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/**
 * Renders a self-contained Live Multiplayer Web Collaboration page served directly
 * by the Karli daemon at `GET /collab/:shareCode`, allowing teammates in any browser
 * to edit the artifact, switch team artifacts, see live presence/cursors, and comment in real time.
 */
export function renderLiveCollabHtml(options: {
  artifact: Artifact;
  srcDoc: string;
  team: Team | null;
  teamArtifacts: Artifact[];
  comments: ArtifactComment[];
}): string {
  const { artifact, srcDoc, team, teamArtifacts, comments } = options;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(artifact.title)} · Karli Live Collab</title>
  <style>
    :root {
      --bg: #111215;
      --surface: #1b1d22;
      --subtle: #23252c;
      --border: rgba(255,255,255,0.09);
      --text: #f3f4f6;
      --muted: #9aa0ac;
      --brand: #18b89b;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif; }
    .shell { display: flex; flex-direction: column; height: 100%; }
    .topbar { height: 52px; padding: 0 16px; border-bottom: 1px solid var(--border); background: var(--surface); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-shrink: 0; }
    .left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; font-size: 13px; color: var(--brand); }
    .dot { width: 8px; height: 8px; border-radius: 999px; background: var(--brand); }
    .title { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--subtle); color: var(--muted); border: 1px solid var(--border); }
    .right { display: flex; align-items: center; gap: 10px; }
    .avatars { display: flex; align-items: center; gap: 4px; }
    .avatar { padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; color: #fff; display: inline-flex; align-items: center; gap: 5px; }
    .name-input { background: var(--subtle); border: 1px solid var(--border); border-radius: 8px; padding: 5px 9px; color: var(--text); font: inherit; font-size: 12.5px; width: 130px; }
    .btn { border: 1px solid var(--border); background: var(--subtle); color: var(--text); border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; }
    .btn-brand { background: var(--brand); color: #0b1613; border: none; font-weight: 600; }
    .body { flex: 1; display: flex; min-height: 0; }
    .tabs-bar { display: flex; align-items: center; gap: 6px; padding: 6px 16px; border-bottom: 1px solid var(--border); background: #16181d; overflow-x: auto; }
    .tab-link { text-decoration: none; font-size: 12px; padding: 5px 10px; border-radius: 8px; color: var(--muted); border: 1px solid transparent; white-space: nowrap; }
    .tab-link[data-active="true"] { background: var(--surface); color: var(--text); border-color: var(--border); font-weight: 600; }
    iframe { flex: 1; width: 100%; height: 100%; border: none; background: var(--bg); }
    .comments-pane { width: 300px; border-left: 1px solid var(--border); background: var(--surface); display: flex; flex-direction: column; }
    .comments-pane[hidden] { display: none; }
    .comments-head { padding: 12px 14px; border-bottom: 1px solid var(--border); font-weight: 600; font-size: 13px; display: flex; justify-content: space-between; align-items: center; }
    .comments-list { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .comment-card { border: 1px solid var(--border); background: var(--subtle); border-radius: 10px; padding: 10px; font-size: 12.5px; }
    .comment-author { font-weight: 600; font-size: 11.5px; margin-bottom: 4px; display: flex; align-items: center; gap: 6px; }
    .comment-form { padding: 10px; border-top: 1px solid var(--border); display: flex; gap: 6px; }
    .comment-form input { flex: 1; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font: inherit; font-size: 12.5px; }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="left">
        <span class="brand"><span class="dot" id="conn-dot"></span> Karli Live</span>
        <span class="title" id="art-title">${escapeHtml(artifact.title)}</span>
        <span class="badge" id="art-ver">v${artifact.version}</span>
        ${team ? `<span class="badge">${escapeHtml(team.name)}</span>` : ""}
      </div>
      <div class="right">
        <div id="avatars" class="avatars"></div>
        <input id="guest-name" class="name-input" aria-label="Your display name" placeholder="Your name…" />
        <button id="toggle-comments" type="button" class="btn">Comments (<span id="comment-count">${comments.length}</span>)</button>
      </div>
    </header>
    ${
      teamArtifacts.length > 1
        ? `<nav class="tabs-bar">${teamArtifacts
            .map(
              (a) =>
                `<a class="tab-link" data-active="${a.id === artifact.id ? "true" : "false"}" href="/collab/${encodeURIComponent(a.shareCode || a.id)}">${escapeHtml(a.title)}</a>`,
            )
            .join("")}</nav>`
        : ""
    }
    <div class="body">
      <iframe id="art-frame" sandbox="allow-scripts" title="${escapeHtml(artifact.title)}"></iframe>
      <aside id="comments-pane" class="comments-pane" hidden>
        <div class="comments-head">
          <span>Team Comments</span>
          <button id="close-comments" type="button" class="btn">×</button>
        </div>
        <div id="comments-list" class="comments-list"></div>
        <form id="comment-form" class="comment-form">
          <input id="comment-input" placeholder="Leave a note for the team…" />
          <button type="submit" class="btn btn-brand">Send</button>
        </form>
      </aside>
    </div>
  </div>
  <script>
  (function () {
    var INITIAL_ARTIFACT = ${safeJson(artifact)};
    var INITIAL_SRCDOC = ${safeJson(srcDoc)};
    var INITIAL_COMMENTS = ${safeJson(comments)};

    var participantId = sessionStorage.getItem("karli_collab_pid") || ("guest-" + Math.random().toString(36).slice(2, 10));
    sessionStorage.setItem("karli_collab_pid", participantId);
    var savedName = localStorage.getItem("karli_collab_name") || ("Teammate " + participantId.slice(-3).toUpperCase());
    var guestColor = ["#2563eb", "#7c3aed", "#d97706", "#e11d48", "#0891b2"][participantId.charCodeAt(participantId.length - 1) % 5];

    var nameInput = document.getElementById("guest-name");
    nameInput.value = savedName;

    var frame = document.getElementById("art-frame");
    var currentArtifact = INITIAL_ARTIFACT;
    var currentComments = INITIAL_COMMENTS;
    var lastLocalStateJson = "";
    frame.srcdoc = INITIAL_SRCDOC;

    function renderComments() {
      document.getElementById("comment-count").textContent = String(currentComments.length);
      var list = document.getElementById("comments-list");
      list.innerHTML = "";
      currentComments.forEach(function (c) {
        var card = document.createElement("div");
        card.className = "comment-card";
        card.innerHTML = '<div class="comment-author"><span style="width:7px;height:7px;border-radius:999px;background:' + (c.authorColor || "#0e9f84") + '"></span><span></span></div><div class="c-body"></div>';
        card.querySelector(".comment-author span:last-child").textContent = c.authorName;
        card.querySelector(".c-body").textContent = c.body;
        list.appendChild(card);
      });
    }
    renderComments();

    function renderCollaborators(list) {
      var wrap = document.getElementById("avatars");
      wrap.innerHTML = "";
      (list || []).forEach(function (c) {
        var pill = document.createElement("span");
        pill.className = "avatar";
        pill.style.background = c.color || "#0e9f84";
        pill.textContent = c.name + (c.status === "ai" ? " · AI" : "");
        wrap.appendChild(pill);
      });
      if (frame.contentWindow) {
        frame.contentWindow.postMessage({
          type: "karli:host:collaborators",
          artifactId: currentArtifact.id,
          collaborators: (list || []).filter(function (c) { return c.id !== participantId; })
        }, "*");
      }
    }

    var wsProto = location.protocol === "https:" ? "wss:" : "ws:";
    var ws = null;
    function connectWs() {
      ws = new WebSocket(wsProto + "//" + location.host + "/ws");
      ws.addEventListener("open", function () {
        document.getElementById("conn-dot").style.background = "#22c55e";
        ws.send(JSON.stringify({
          type: "artifact_collab_join",
          requestId: crypto.randomUUID(),
          artifactId: currentArtifact.id,
          participantId: participantId,
          displayName: nameInput.value.trim() || savedName,
          color: guestColor,
          role: "editor"
        }));
      });
      ws.addEventListener("message", function (ev) {
        try {
          var msg = JSON.parse(ev.data);
          if (msg.type === "artifact_presence" && msg.artifactId === currentArtifact.id) {
            renderCollaborators(msg.collaborators);
          }
          if (msg.type === "artifact_comments" && msg.artifactId === currentArtifact.id) {
            currentComments = msg.comments || [];
            renderComments();
          }
          if (msg.type === "event" && msg.event && msg.event.kind === "artifact_updated") {
            var updated = msg.event.payload.artifact;
            if (updated && updated.id === currentArtifact.id) {
              var versionChanged = updated.version !== currentArtifact.version || updated.sourceCode !== currentArtifact.sourceCode;
              currentArtifact = updated;
              document.getElementById("art-title").textContent = updated.title;
              document.getElementById("art-ver").textContent = "v" + updated.version;
              var stateJson = JSON.stringify(updated.uiState || {});
              if (versionChanged) {
                fetch("/api/artifacts/" + encodeURIComponent(updated.id) + "/srcdoc")
                  .then(function (r) { return r.text(); })
                  .then(function (html) { frame.srcdoc = html; });
              } else if (stateJson !== lastLocalStateJson && frame.contentWindow) {
                frame.contentWindow.postMessage({
                  type: "karli:host:hydrate",
                  artifactId: updated.id,
                  uiState: updated.uiState || {}
                }, "*");
              }
            }
          }
        } catch (e) {}
      });
      ws.addEventListener("close", function () {
        document.getElementById("conn-dot").style.background = "#f59e0b";
        setTimeout(connectWs, 1500);
      });
    }
    connectWs();

    window.addEventListener("message", function (event) {
      if (event.source !== frame.contentWindow) return;
      var msg = event.data;
      if (!msg || msg.artifactId !== currentArtifact.id) return;
      if (msg.type === "karli:artifact:ready" && frame.contentWindow) {
        frame.contentWindow.postMessage({
          type: "karli:host:hydrate",
          artifactId: currentArtifact.id,
          uiState: currentArtifact.uiState || {}
        }, "*");
      } else if (msg.type === "karli:artifact:state-change") {
        lastLocalStateJson = JSON.stringify(msg.uiState || {});
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "artifact_update_state",
            requestId: crypto.randomUUID(),
            threadId: currentArtifact.threadId,
            artifactId: currentArtifact.id,
            uiState: msg.uiState
          }));
        }
      } else if (msg.type === "karli:artifact:cursor") {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "artifact_collab_presence",
            requestId: crypto.randomUUID(),
            artifactId: currentArtifact.id,
            participantId: participantId,
            status: "editing",
            cursor: { x: msg.x, y: msg.y, section: msg.section }
          }));
        }
      } else if (msg.type === "karli:artifact:prompt") {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "send_prompt",
            requestId: crypto.randomUUID(),
            threadId: currentArtifact.threadId,
            text: "[" + (nameInput.value.trim() || "Teammate") + " on '" + currentArtifact.title + "']: " + msg.text,
            attachments: []
          }));
        }
      }
    });

    nameInput.addEventListener("change", function () {
      var next = nameInput.value.trim() || savedName;
      localStorage.setItem("karli_collab_name", next);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: "artifact_collab_join",
          requestId: crypto.randomUUID(),
          artifactId: currentArtifact.id,
          participantId: participantId,
          displayName: next,
          color: guestColor,
          role: "editor"
        }));
      }
    });

    document.getElementById("toggle-comments").addEventListener("click", function () {
      var pane = document.getElementById("comments-pane");
      pane.hidden = !pane.hidden;
    });
    document.getElementById("close-comments").addEventListener("click", function () {
      document.getElementById("comments-pane").hidden = true;
    });

    document.getElementById("comment-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var inp = document.getElementById("comment-input");
      var body = inp.value.trim();
      if (!body) return;
      inp.value = "";
      fetch("/api/artifacts/" + encodeURIComponent(currentArtifact.id) + "/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          authorName: nameInput.value.trim() || savedName,
          authorColor: guestColor,
          body: body
        })
      }).catch(function () {});
    });

    window.addEventListener("beforeunload", function () {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: "artifact_collab_leave",
          requestId: crypto.randomUUID(),
          artifactId: currentArtifact.id,
          participantId: participantId
        }));
      }
    });
  })();
  </script>
</body>
</html>`;
}

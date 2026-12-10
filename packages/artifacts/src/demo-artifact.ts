/**
 * Interactive Muse-styled Focus Planner artifact demonstrating persistent `uiState`
 * and bidirectional `window.karliArtifact.sendToKarli(...)` messaging.
 */
export const DEMO_FOCUS_PLANNER_HTML = `
<div style="max-width: 560px; margin: 0 auto;">
  <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:16px;">
    <div>
      <h2 style="margin:0; font-size:20px; letter-spacing:-0.02em;">Weekly Focus</h2>
      <p id="subtitle" style="margin:4px 0 0; font-size:13px; color:var(--muted);"></p>
    </div>
    <button id="ask-karli" type="button" style="padding:7px 12px; border-radius:999px; border:1px solid var(--border); background:var(--accent); color:var(--accent-fg); font-size:12px; cursor:pointer;">
      Ask Karli to prioritize
    </button>
  </div>

  <form id="add-form" style="display:flex; gap:8px; margin-bottom:16px;">
    <input id="new-item" aria-label="New focus item" placeholder="Add a priority…" style="flex:1; padding:9px 12px; border-radius:10px; border:1px solid var(--border); background:var(--surface); color:var(--text); font:inherit; font-size:14px;" />
    <button type="submit" style="padding:9px 14px; border-radius:10px; border:1px solid var(--border); background:var(--surface); color:var(--text); font-weight:500; cursor:pointer;">Add</button>
  </form>

  <ul id="list" style="list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:8px;"></ul>
</div>

<script>
(function () {
  var defaultItems = [
    { id: "1", title: "Connect Claude Code & Antigravity CLI in Karli", done: true },
    { id: "2", title: "Test interactive artifacts & live state sync", done: false },
    { id: "3", title: "Set up morning scheduled brief", done: false }
  ];

  function getItems() {
    var st = window.karliArtifact.getState();
    return Array.isArray(st.items) && st.items.length > 0 ? st.items : defaultItems;
  }

  function render() {
    var items = getItems();
    var remaining = items.filter(function (i) { return !i.done; }).length;
    document.getElementById("subtitle").textContent = remaining + " remaining of " + items.length;
    var ul = document.getElementById("list");
    ul.innerHTML = "";
    items.forEach(function (item) {
      var li = document.createElement("li");
      li.style.cssText = "display:flex; align-items:center; gap:10px; padding:10px 12px; border-radius:12px; border:1px solid var(--border); background:var(--surface);";
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!item.done;
      cb.setAttribute("aria-label", item.title);
      cb.addEventListener("change", function () {
        var next = items.map(function (x) { return x.id === item.id ? Object.assign({}, x, { done: cb.checked }) : x; });
        window.karliArtifact.setState({ items: next });
        render();
      });
      var span = document.createElement("span");
      span.textContent = item.title;
      span.style.cssText = "flex:1; font-size:14px;" + (item.done ? " text-decoration:line-through; color:var(--muted);" : "");
      li.appendChild(cb);
      li.appendChild(span);
      ul.appendChild(li);
    });
  }

  document.getElementById("add-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var input = document.getElementById("new-item");
    var title = input.value.trim();
    if (!title) return;
    var next = getItems().concat([{ id: String(Date.now()), title: title, done: false }]);
    window.karliArtifact.setState({ items: next });
    input.value = "";
    render();
  });

  document.getElementById("ask-karli").addEventListener("click", function () {
    var open = getItems().filter(function (i) { return !i.done; }).map(function (i) { return i.title; });
    window.karliArtifact.sendToKarli("Help me prioritize these open focus items: " + open.join("; "));
  });

  window.karliArtifact.subscribe(render);
  render();
})();
</script>
`;

// Docker Log Viewer – client-side logic

const containerListEl = document.getElementById("container-list");
const logOutput = document.getElementById("log-output");
const activeNameEl = document.getElementById("active-container");
const refreshBtn = document.getElementById("refresh-btn");
const autoscrollCb = document.getElementById("autoscroll");
const liveTailCb = document.getElementById("live-tail");

let activeContainer = null;
let ws = null;

// --- Container list ---

async function loadContainers() {
  try {
    const res = await fetch("/api/containers");
    const containers = await res.json();
    renderContainerList(containers);
  } catch {
    containerListEl.innerHTML = '<li style="padding:16px;color:var(--red)">Failed to load containers</li>';
  }
}

function renderContainerList(containers) {
  containerListEl.innerHTML = "";
  containers.forEach((c) => {
    const li = document.createElement("li");
    li.dataset.name = c.name;
    if (c.name === activeContainer) li.classList.add("active");

    const statusClass = c.status === "running" ? "running" : c.status === "exited" ? "exited" : "other";
    li.innerHTML = `
      <span class="status-dot ${statusClass}" title="${c.status}"></span>
      <span class="container-name">${esc(c.name)}</span>
      <span class="container-image">${esc(c.image)}</span>
    `;
    li.addEventListener("click", () => selectContainer(c.name));
    containerListEl.appendChild(li);
  });
}

// --- Selecting a container ---

async function selectContainer(name) {
  activeContainer = name;
  activeNameEl.textContent = name;

  // highlight
  containerListEl.querySelectorAll("li").forEach((li) => {
    li.classList.toggle("active", li.dataset.name === name);
  });

  // Load persisted logs
  logOutput.textContent = "Loading…";
  try {
    const res = await fetch(`/api/logs/${encodeURIComponent(name)}`);
    const data = await res.json();
    logOutput.textContent = data.logs || "(no logs yet)";
    scrollToBottom();
  } catch {
    logOutput.textContent = "Failed to load logs.";
  }

  // Reconnect live tail if enabled
  if (liveTailCb.checked) {
    connectWs(name);
  } else {
    disconnectWs();
  }
}

// --- WebSocket live tail ---

function connectWs(name) {
  disconnectWs();
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}/ws/logs/${encodeURIComponent(name)}`);
  ws.onmessage = (event) => {
    logOutput.textContent += event.data;
    if (autoscrollCb.checked) scrollToBottom();
  };
  ws.onclose = () => { ws = null; };
}

function disconnectWs() {
  if (ws) { ws.close(); ws = null; }
}

// --- Helpers ---

function scrollToBottom() {
  logOutput.scrollTop = logOutput.scrollHeight;
}

function esc(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

// --- Event listeners ---

refreshBtn.addEventListener("click", loadContainers);

liveTailCb.addEventListener("change", () => {
  if (liveTailCb.checked && activeContainer) {
    connectWs(activeContainer);
  } else {
    disconnectWs();
  }
});

// Initial load
loadContainers();

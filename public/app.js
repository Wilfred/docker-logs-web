/** @type {EventSource | null} */
let eventSource = null;
let activeContainer = null;

const containerList = document.getElementById('container-list');
const logOutput = document.getElementById('log-output');
const currentContainer = document.getElementById('current-container');
const searchInput = document.getElementById('search');
const autoscrollCheckbox = document.getElementById('autoscroll');
const clearBtn = document.getElementById('clear-btn');

async function fetchContainers() {
  try {
    const res = await fetch('/api/containers');
    const containers = await res.json();
    renderContainerList(containers);
  } catch (err) {
    console.error('Failed to fetch containers:', err);
  }
}

function renderContainerList(containers) {
  const filter = searchInput.value.toLowerCase();
  const filtered = containers.filter((c) => c.name.toLowerCase().includes(filter));

  containerList.innerHTML = '';
  for (const container of filtered) {
    const li = document.createElement('li');
    li.dataset.name = container.name;
    if (container.name === activeContainer) {
      li.classList.add('active');
    }

    const dot = document.createElement('span');
    dot.className = `status-dot ${container.status}`;

    const name = document.createElement('span');
    name.className = 'container-name';
    name.textContent = container.name;
    name.title = container.name;

    li.appendChild(dot);
    li.appendChild(name);
    li.addEventListener('click', () => selectContainer(container.name));
    containerList.appendChild(li);
  }
}

async function selectContainer(name) {
  if (activeContainer === name) return;
  activeContainer = name;

  // Update UI
  currentContainer.textContent = name;
  document.querySelectorAll('.container-list li').forEach((li) => {
    li.classList.toggle('active', li.dataset.name === name);
  });

  // Close existing SSE stream
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  // Fetch existing logs
  logOutput.innerHTML = '';
  try {
    const res = await fetch(`/api/logs/${encodeURIComponent(name)}?tail=2000`);
    const { lines } = await res.json();
    for (const line of lines) {
      appendLogLine(line);
    }
    scrollToBottom();
  } catch (err) {
    logOutput.innerHTML = '<div class="empty-state"><p>Failed to load logs</p></div>';
    return;
  }

  // Start SSE stream for live updates
  eventSource = new EventSource(`/api/logs/${encodeURIComponent(name)}/stream`);
  eventSource.onmessage = (event) => {
    const line = JSON.parse(event.data);
    appendLogLine(line);
    if (autoscrollCheckbox.checked) {
      scrollToBottom();
    }
  };

  eventSource.addEventListener('containerChange', () => {
    fetchContainers();
  });

  eventSource.onerror = () => {
    // EventSource will auto-reconnect
  };
}

function appendLogLine(text) {
  const div = document.createElement('div');
  div.className = 'line';
  div.textContent = text;
  logOutput.appendChild(div);

  // Keep DOM from growing unbounded
  while (logOutput.children.length > 5000) {
    logOutput.removeChild(logOutput.firstChild);
  }
}

function scrollToBottom() {
  logOutput.scrollTop = logOutput.scrollHeight;
}

clearBtn.addEventListener('click', () => {
  logOutput.innerHTML = '';
});

searchInput.addEventListener('input', () => {
  fetchContainers();
});

// Initial load
fetchContainers();

// Refresh container list periodically
setInterval(fetchContainers, 10000);

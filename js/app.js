import { createWarehouseLayout, setDropPointsOnLayout } from './warehouse.js';
import { WarehouseSimulation } from './simulation.js';
import { WarehouseScene } from './scene.js';
import { Warehouse2DView } from './view2d.js';
import { dbApi } from './api.js';

// --- State ---
const layout = createWarehouseLayout(4);
const sim = new WarehouseSimulation(layout);

let currentUser = null; // { username, role: 'admin' | 'operator' }
let isPlaying = true;
let simSpeed = 1;
let viewMode = '3d'; // '3d' | '2d'
let manualMode = false;
let selectedRobotId = null;
let taskChart = null;

// Dispatch row selections: { R1: { pkgId: '', dropId: 'D1' }, ... }
const dispatchSelections = {};
sim.robots.forEach((r, idx) => {
  dispatchSelections[r.id] = {
    pkgId: '',
    dropId: `D${(idx % layout.dropPoints.length) + 1}`,
  };
});

// --- Views ---
const el3d = document.getElementById('canvas-3d');
const el2d = document.getElementById('canvas-2d');

function toggleSelectRobot(id) {
  selectedRobotId = selectedRobotId === id ? null : id;
  scene3d.selectedRobotId = selectedRobotId;
  view2d.selectedRobotId = selectedRobotId;
  // Update dispatch row highlighting
  document.querySelectorAll('.d-row').forEach((row) => row.classList.remove('selected'));
  if (selectedRobotId) {
    const activeRow = document.querySelector(`.d-row[data-robot-id="${selectedRobotId}"]`);
    if (activeRow) activeRow.classList.add('selected');
  }
}

const scene3d = new WarehouseScene(el3d, layout, sim.robots, {
  onSelectRobot: (id) => toggleSelectRobot(id),
  onFloorClick: (gx, gz) => handleMapCellClick(gx, gz),
});

const view2d = new Warehouse2DView(el2d, layout, (gx, gz) => {
  const clickedRobot = sim.robots.find((r) => r.gx === gx && r.gz === gz);
  if (clickedRobot) {
    toggleSelectRobot(clickedRobot.id);
    return;
  }
  handleMapCellClick(gx, gz);
});

function handleMapCellClick(gx, gz) {
  if (!manualMode || currentUser?.role !== 'admin') {
    // Clicking an empty square outside Manual Mode deselects any selected robot
    selectedRobotId = null;
    scene3d.selectedRobotId = null;
    view2d.selectedRobotId = null;
    document.querySelectorAll('.d-row').forEach((row) => row.classList.remove('selected'));
    return;
  }
  if (selectedRobotId) {
    const ok = sim.sendManualMove(selectedRobotId, gx, gz);
    document.getElementById('dispatch-msg').textContent = ok
      ? `Manual: ${selectedRobotId} walking to (${gx}, ${gz})`
      : `Cell (${gx}, ${gz}) is blocked.`;
  }
}

// --- Login ---
const USERS = {
  admin: { pass: 'admin123', role: 'admin' },
  operator: { pass: 'op123', role: 'operator' },
};

function loginAs(username) {
  currentUser = { username, role: USERS[username].role };
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('user-badge').textContent = currentUser.role.toUpperCase();

  // Operators cannot use Manual Mode or view Activity Log
  const isAdmin = currentUser.role === 'admin';
  document.getElementById('wrap-manual-mode').classList.toggle('hidden', !isAdmin);
  document.getElementById('activity-log-box').classList.toggle('hidden', !isAdmin);
  if (!isAdmin) {
    manualMode = false;
    document.getElementById('chk-manual-mode').checked = false;
  }

  scene3d.resize();
  renderDispatchRows();
  refreshUI();
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const u = document.getElementById('login-user').value.trim().toLowerCase();
  const p = document.getElementById('login-pass').value;
  const res = await dbApi.login(u, p);
  if (!res.ok) {
    document.getElementById('login-error').textContent =
      res.data?.error || 'Wrong username or password!';
    return;
  }
  document.getElementById('login-error').textContent = '';
  loginAs(res.data.username);
});

document.getElementById('btn-quick-admin').addEventListener('click', () => loginAs('admin'));
document.getElementById('btn-quick-op').addEventListener('click', () => loginAs('operator'));

document.getElementById('btn-logout').addEventListener('click', () => {
  currentUser = null;
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
});

// --- Navigation Tabs ---
document.querySelectorAll('.nav-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.nav-tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(tab.dataset.page).classList.add('active');
    if (tab.dataset.page === 'page-map') scene3d.resize();
    if (tab.dataset.page === 'page-dashboard') updateChart();
  });
});

// --- 2D / 3D Toggle & Toolbar ---
document.getElementById('btn-view-3d').addEventListener('click', (e) => {
  viewMode = '3d';
  e.target.classList.add('active');
  document.getElementById('btn-view-2d').classList.remove('active');
  el3d.classList.remove('hidden');
  el2d.classList.add('hidden');
  scene3d.resize();
});

document.getElementById('btn-view-2d').addEventListener('click', (e) => {
  viewMode = '2d';
  e.target.classList.add('active');
  document.getElementById('btn-view-3d').classList.remove('active');
  el2d.classList.remove('hidden');
  el3d.classList.add('hidden');
});

document.getElementById('btn-play-pause').addEventListener('click', (e) => {
  isPlaying = !isPlaying;
  e.target.textContent = isPlaying ? 'Pause' : 'Resume';
});

document.querySelectorAll('[data-speed]').forEach((btn) => {
  btn.addEventListener('click', () => {
    simSpeed = Number(btn.dataset.speed);
    document.querySelectorAll('[data-speed]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
  });
});

document.getElementById('chk-paths').addEventListener('change', (e) => {
  scene3d.showPaths = e.target.checked;
  view2d.showPaths = e.target.checked;
});

document.getElementById('chk-auto-mode').addEventListener('change', (e) => {
  sim.autoMode = e.target.checked;
  if (sim.autoMode) {
    // Seed a couple of auto orders immediately when toggled on
    const freePkg = layout.packages.find((p) => !p.assignedRobotId);
    if (freePkg) sim.enqueueAutoOrder(freePkg.id, layout.dropPoints[0].id);
  }
});

document.getElementById('chk-manual-mode').addEventListener('change', (e) => {
  manualMode = e.target.checked;
  document.getElementById('manual-hint').classList.toggle('hidden', !manualMode);
});

// --- Dynamic Drop Points (1 to 8) ---
document.getElementById('sel-drop-count').addEventListener('change', (e) => {
  const count = Number(e.target.value);
  setDropPointsOnLayout(layout, count);
  dbApi.saveDropPointCount(count);
  scene3d.rebuildDropPoints();
  // Ensure existing row selections stay within D1..Dn
  const maxD = layout.dropPoints.length;
  for (const r of sim.robots) {
    const curNum = Number(dispatchSelections[r.id].dropId.replace('D', '')) || 1;
    if (curNum > maxD) dispatchSelections[r.id].dropId = `D${maxD}`;
  }
  renderDispatchRows();
});

// --- 10-Row Dispatch Screen ---
function renderDispatchRows() {
  const dropOpts = layout.dropPoints
    .map((d) => `<option value="${d.id}">${d.id}</option>`)
    .join('');

  const selSame = document.getElementById('sel-same-dest');
  selSame.innerHTML = `<option value="">-- Choose --</option>` + dropOpts;

  // Find packages already chosen in other rows
  const chosenSet = new Set(
    Object.values(dispatchSelections)
      .map((s) => s.pkgId)
      .filter(Boolean)
  );

  const container = document.getElementById('dispatch-rows');
  container.innerHTML = sim.robots
    .map((r) => {
      const sel = dispatchSelections[r.id];
      const pkgOptions = layout.packages
        .filter((p) => !chosenSet.has(String(p.id)) || String(p.id) === sel.pkgId)
        .map(
          (p) =>
            `<option value="${p.id}" ${String(p.id) === sel.pkgId ? 'selected' : ''}>${p.name}</option>`
        )
        .join('');

      const rDropOpts = layout.dropPoints
        .map(
          (d) =>
            `<option value="${d.id}" ${d.id === sel.dropId ? 'selected' : ''}>${d.id}</option>`
        )
        .join('');

      const isSelected = r.id === selectedRobotId;
      return `
        <div class="d-row${isSelected ? ' selected' : ''}" data-robot-id="${r.id}">
          <span class="d-row-id"><span class="d-row-dot" style="background:${r.color}"></span>${r.id}</span>
          <select class="select-xs row-pkg" data-robot="${r.id}">
            <option value="">No box</option>
            ${pkgOptions}
          </select>
          <select class="select-xs row-drop" data-robot="${r.id}">
            ${rDropOpts}
          </select>
          <div class="d-row-timer" id="timer-${r.id}">
            <span>${r.status} (${r.subState})</span>
            <span>${r.lastDeliverySec !== null ? 'Dest: ' + r.lastDeliverySec + 's' : '--'}</span>
          </div>
        </div>
      `;
    })
    .join('');

  // Click on dispatch row to select/deselect robot
  container.querySelectorAll('.d-row').forEach((el) => {
    el.addEventListener('click', (e) => {
      // Don't toggle when clicking a select dropdown
      if (e.target.tagName === 'SELECT' || e.target.tagName === 'OPTION') return;
      const rid = el.dataset.robotId;
      if (rid) toggleSelectRobot(rid);
    });
  });

  container.querySelectorAll('.row-pkg').forEach((el) => {
    el.addEventListener('change', (e) => {
      dispatchSelections[e.target.dataset.robot].pkgId = e.target.value;
      renderDispatchRows(); // Update other rows so no two robots get same box
    });
  });

  container.querySelectorAll('.row-drop').forEach((el) => {
    el.addEventListener('change', (e) => {
      dispatchSelections[e.target.dataset.robot].dropId = e.target.value;
    });
  });
}

document.getElementById('sel-same-dest').addEventListener('change', (e) => {
  if (!e.target.value) return;
  for (const r of sim.robots) {
    dispatchSelections[r.id].dropId = e.target.value;
  }
  renderDispatchRows();
});

function autoFillAllRobots() {
  // 1. Clear ALL previous selections first so every click is a fresh shuffle
  sim.robots.forEach((r) => {
    dispatchSelections[r.id].pkgId = '';
    dispatchSelections[r.id].dropId = 'D1';
  });

  // 2. Only pick from unassigned (not currently being carried) packages
  const availablePkgs = layout.packages.filter(
    (p) => !p.pickedUp && !p.assignedRobotId
  );

  // 3. Fisher-Yates shuffle
  for (let i = availablePkgs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [availablePkgs[i], availablePkgs[j]] = [availablePkgs[j], availablePkgs[i]];
  }

  // 4. Random destination offset so destinations rotate each click
  const dropOffset = Math.floor(Math.random() * layout.dropPoints.length);

  // 5. Only assign to free (idle) robots
  let pkgIdx = 0;
  sim.robots.forEach((r, idx) => {
    if (r.status === 'free' && r.subState === 'IDLE' && pkgIdx < availablePkgs.length) {
      dispatchSelections[r.id].pkgId = String(availablePkgs[pkgIdx].id);
      pkgIdx++;
    }
    dispatchSelections[r.id].dropId =
      `D${((idx + dropOffset) % layout.dropPoints.length) + 1}`;
  });

  renderDispatchRows();
  document.getElementById('dispatch-msg').textContent =
    `Auto-filled ${pkgIdx} robots with freshly shuffled boxes and destinations.`;
}

function sendAllOrders() {
  const orders = [];
  for (const r of sim.robots) {
    const sel = dispatchSelections[r.id];
    if (sel.pkgId) {
      orders.push({ robotId: r.id, packageId: sel.pkgId, dropId: sel.dropId });
      sel.pkgId = ''; // Clear after sending
    }
  }
  if (orders.length === 0) {
    document.getElementById('dispatch-msg').textContent = 'No boxes selected!';
    return;
  }
  const summary = sim.sendDispatchBatch(orders);
  renderDispatchRows();
  document.getElementById('dispatch-msg').textContent =
    `Dispatched ${orders.length} orders: ${summary.slice(0, 3).join(', ')}${orders.length > 3 ? '…' : ''}`;
}

document.getElementById('btn-autofill').addEventListener('click', autoFillAllRobots);
document.getElementById('btn-send-orders').addEventListener('click', sendAllOrders);
document.getElementById('btn-full-demo').addEventListener('click', () => {
  autoFillAllRobots();
  sendAllOrders();
});

// --- Dashboard, Manage, History & Charts ---
function refreshUI() {
  const doneCount = sim.tasks.filter((t) => t.status === 'done').length;
  const runCount = sim.tasks.filter((t) => t.status === 'running').length;
  const pendCount = sim.tasks.filter((t) => t.status === 'pending').length;

  document.getElementById('mini-done').textContent = doneCount;
  document.getElementById('mini-yields').textContent = sim.yieldEvents;
  document.getElementById('mini-collisions').textContent = sim.collisionCount;

  document.getElementById('d-robots').textContent = sim.robots.length;
  document.getElementById('d-pkgs').textContent = layout.packages.length;
  document.getElementById('d-pending').textContent = pendCount;
  document.getElementById('d-running').textContent = runCount;
  document.getElementById('d-done').textContent = doneCount;
  document.getElementById('d-collisions').textContent = sim.collisionCount;

  // Live Robot Time Tracker inside each Dispatch Row
  for (const r of sim.robots) {
    const elTimer = document.getElementById(`timer-${r.id}`);
    if (!elTimer) continue;
    let timeText = 'Idle at ' + r.homeId;
    if (r.subState === 'TO_PKG' || r.subState === 'TO_DROP') {
      const elapsed = ((sim.tickCount - r.taskStartTick) * 0.5).toFixed(1);
      timeText = `Running: <strong>${elapsed}s</strong>`;
    } else if (r.subState === 'TO_HOME') {
      const retElapsed = ((sim.tickCount - (r.activeCompletedTask?.homeStartTick ?? sim.tickCount)) * 0.5).toFixed(1);
      timeText = `Dest: <strong>${r.lastDeliverySec}s</strong> • Returning: ${retElapsed}s`;
    } else if (r.lastDeliverySec !== null) {
      timeText = `Dest: <strong>${r.lastDeliverySec}s</strong>${r.lastReturnSec !== null ? ` • Home: <strong>${r.lastReturnSec}s</strong>` : ''}`;
    }
    elTimer.innerHTML = `<span>${r.status} (${r.subState}) • ${Math.round(r.battery)}%</span><span>${timeText}</span>`;
  }

  // Robot battery bars + timing
  document.getElementById('dash-robot-bars').innerHTML = sim.robots
    .map((r) => {
      const col = r.battery > 50 ? '#10b981' : r.battery > 20 ? '#f59e0b' : '#ef4444';
      const timing =
        r.lastDeliverySec !== null
          ? `Dest: ${r.lastDeliverySec}s${r.lastReturnSec !== null ? ` | Home: ${r.lastReturnSec}s` : ''}`
          : r.status;
      return `
        <div class="r-bar-row" style="grid-template-columns: 44px 145px 1fr 44px;">
          <strong>${r.id}</strong>
          <span style="color:var(--muted);font-size:11px;">${timing}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${r.battery}%;background:${col}"></div></div>
          <span>${Math.round(r.battery)}%</span>
        </div>
      `;
    })
    .join('');

  // Manage tables
  document.getElementById('manage-robots-list').innerHTML = `
    <table>
      <tr><th>ID</th><th>Status</th><th>Battery</th><th>Pos</th><th>Home</th></tr>
      ${sim.robots
      .map(
        (r) =>
          `<tr><td>${r.id}</td><td>${r.status} (${r.subState})</td><td>${Math.round(r.battery)}%</td><td>(${r.gx},${r.gz})</td><td>${r.homeId}</td></tr>`
      )
      .join('')}
    </table>
  `;

  document.getElementById('manage-pkgs-list').innerHTML = `
    <table>
      <tr><th>Box</th><th>Location</th><th>Assigned Robot</th><th>State</th></tr>
      ${layout.packages
      .map(
        (p) =>
          `<tr><td>${p.name}</td><td>(${p.gx},${p.gz})</td><td>${p.assignedRobotId || '-'}</td><td>${p.pickedUp ? 'In Transit' : 'At Shelf'}</td></tr>`
      )
      .join('')}
    </table>
  `;

  // History Table
  const filter = document.getElementById('sel-hist-filter').value;
  const filteredTasks = sim.tasks.filter((t) => filter === 'all' || t.status === filter);
  document.getElementById('history-table').innerHTML = `
    <table>
      <tr><th>Task</th><th>Robot</th><th>Box</th><th>Drop</th><th>Status</th><th>To Dest</th><th>To Charger</th><th>Total</th></tr>
      ${filteredTasks
      .slice(0, 40)
      .map(
        (t) =>
          `<tr>
              <td>${t.id}</td>
              <td>${t.robotId}</td>
              <td>${t.packageName}</td>
              <td>${t.dropPoint}</td>
              <td>${t.status}</td>
              <td class="accent-cyan">${t.deliveryTimeSec !== null && t.deliveryTimeSec !== undefined ? t.deliveryTimeSec + 's' : '-'}</td>
              <td class="accent-green">${t.returnTimeSec !== null && t.returnTimeSec !== undefined ? t.returnTimeSec + 's' : '-'}</td>
              <td><strong>${t.totalTimeSec !== null && t.totalTimeSec !== undefined ? t.totalTimeSec + 's' : '-'}</strong></td>
            </tr>`
      )
      .join('')}
    </table>
  `;

  // Activity Log
  document.getElementById('activity-log-list').innerHTML = sim.activityLog
    .slice(0, 30)
    .map(
      (l) =>
        `<div class="log-item"><span style="color:var(--muted)">[${l.time}]</span> <strong>${l.robotId}</strong>: ${l.message}</div>`
    )
    .join('');
}

document.getElementById('sel-hist-filter').addEventListener('change', refreshUI);

function updateChart() {
  const ctx = document.getElementById('chart-tasks');
  if (!ctx || typeof Chart === 'undefined') return;
  const labels = sim.robots.map((r) => r.id);
  const data = sim.robots.map((r) => r.tasksCompleted);

  if (taskChart) {
    taskChart.data.datasets[0].data = data;
    taskChart.update();
    return;
  }

  taskChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Tasks Completed',
          data,
          backgroundColor: '#22d3ee',
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, ticks: { stepSize: 1, color: '#8b9bb4' } },
        x: { ticks: { color: '#8b9bb4' } },
      },
    },
  });
}

// --- Main Loop ---
let lastTime = performance.now();
let uiAcc = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  if (currentUser && isPlaying) {
    sim.update(dt * simSpeed);
  }

  if (viewMode === '3d') {
    scene3d.sync(sim);
  } else {
    view2d.render(sim);
  }

  uiAcc += dt;
  if (uiAcc >= 0.25) {
    uiAcc = 0;
    if (currentUser) refreshUI();
  }
}

requestAnimationFrame(animate);

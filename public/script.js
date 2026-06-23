let compareChart = null;
let tablesChart = null;
let tableSortField = 'delta';
let tableSortDir = -1;
let prevTableSnapshot = null;

async function fetchJSON(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

async function loadProjects() {
  return await fetchJSON('/api/projects');
}

async function loadAllMetrics() {
  return await fetchJSON('/api/all');
}

function renderProjectCard(metrics) {
  const dbPct = Math.min(100, +((metrics.dbSizeMB / metrics.limitMB) * 100).toFixed(1));
  const color = pct => pct > 90 ? '#ef4444' : pct > 70 ? '#f59e0b' : '#22c55e';

  return `
    <div class="project-card">
      <h2>${metrics.name}</h2>
      <div class="metric-row">
        <span class="metric-label">Banco</span>
        <span class="metric-value">${metrics.dbSizeMB} MB / ${metrics.limitMB} MB</span>
      </div>
      <div class="progress-bar">
        <div class="progress-fill" style="width:${dbPct}%;background:${color(dbPct)}"></div>
      </div>
      <div class="metric-row">
        <span class="metric-label">Conexões ativas</span>
        <span class="metric-value">${metrics.activeConnections}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Tabelas</span>
        <span class="metric-value">${metrics.tables?.length ?? 0}</span>
      </div>
    </div>
  `;
}

function updateCompareChart(data) {
  const ctx = document.getElementById('compareChart').getContext('2d');
  const labels = data.map(d => d.name);
  const sizes = data.map(d => d.dbSizeMB);
  const limits = data.map(d => d.limitMB);
  const colors = data.map(d => {
    const pct = d.dbSizeMB / d.limitMB;
    return pct > 0.9 ? '#ef4444' : pct > 0.7 ? '#f59e0b' : '#22c55e';
  });

  if (compareChart) { compareChart.destroy(); }

  compareChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Usado (MB)',
          data: sizes,
          backgroundColor: colors,
          borderRadius: 4
        },
        {
          label: 'Limite (MB)',
          data: limits,
          backgroundColor: '#334155',
          borderRadius: 4,
          borderSkipped: false
        }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: '#94a3b8' } }
      },
      scales: {
        x: { ticks: { color: '#94a3b8' } },
        y: {
          beginAtZero: true,
          ticks: { color: '#94a3b8' }
        }
      }
    }
  });
}

function updateTablesChart(metrics) {
  const ctx = document.getElementById('tablesChart').getContext('2d');

  const allTables = metrics.flatMap(m => (m.tables || []));
  allTables.sort((a, b) => b.size_bytes - a.size_bytes);
  const top = allTables.slice(0, 10);
  const labels = top.map(t => t.table_name);
  const sizes = top.map(t => +(t.size_bytes / 1024 / 1024).toFixed(2));

  if (tablesChart) { tablesChart.destroy(); }

  if (labels.length === 0) {
    tablesChart = null;
    return;
  }

  tablesChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'MB',
        data: sizes,
        backgroundColor: '#3b82f6',
        borderRadius: 4
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      plugins: {
        legend: { display: false }
      },
      scales: {
        x: { ticks: { color: '#94a3b8' } },
        y: { ticks: { color: '#94a3b8', font: { size: 10 } } }
      }
    }
  });
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return +(bytes / 1024).toFixed(1) + ' KB';
  return +(bytes / 1024 / 1024).toFixed(2) + ' MB';
}

function renderStorage(data) {
  const container = document.getElementById('storageContent');
  let html = '';
  for (const project of data) {
    const pct = Math.min(100, +((project.storageMB / project.storageLimitMB) * 100).toFixed(1));
    const color = pct > 90 ? '#ef4444' : pct > 70 ? '#f59e0b' : '#22c55e';
    html += `
      <div class="resource-item">
        <div class="value">${project.storageMB} MB</div>
        <div class="label">${project.name}</div>
        <div class="sub">${pct}% de 1 GB</div>
        <div class="resource-bar">
          <div class="resource-fill" style="width:${pct}%;background:${color}"></div>
        </div>
      </div>
    `;
  }
  if (!html) html = '<div class="resource-item"><div class="label">Nenhum dado disponivel</div></div>';
  container.innerHTML = html;
}

function renderDbStorage(data) {
  const container = document.getElementById('dbStorageContent');
  let html = '';
  for (const project of data) {
    const pct = Math.min(100, +((project.dbSizeMB / project.limitMB) * 100).toFixed(1));
    const color = pct > 90 ? '#ef4444' : pct > 70 ? '#f59e0b' : '#22c55e';
    html += `
      <div class="resource-item">
        <div class="value">${project.dbSizeMB} MB</div>
        <div class="label">${project.name}</div>
        <div class="sub">${pct}% de ${project.limitMB} MB</div>
        <div class="resource-bar">
          <div class="resource-fill" style="width:${pct}%;background:${color}"></div>
        </div>
      </div>
    `;
  }
  if (!html) html = '<div class="resource-item"><div class="label">Nenhum dado disponivel</div></div>';
  container.innerHTML = html;
}

function renderDelta(curr, prev) {
  if (prev === undefined || prev === null) return '<span class="delta-new">—</span>';
  const diff = curr - prev;
  if (diff === 0) return '<span class="delta-none">—</span>';
  const cls = diff > 0 ? 'delta-up' : 'delta-down';
  const arrow = diff > 0 ? '▲' : '▼';
  const abs = formatBytes(Math.abs(diff));
  const label = diff > 0 ? 'cresceu' : 'reduziu';
  return `<span class="${cls}" title="${label} ${abs}">${arrow} ${abs}</span>`;
}

function renderRecordDelta(curr, prev) {
  if (prev === undefined || prev === null) return '<span class="delta-new">—</span>';
  const diff = curr - prev;
  if (diff === 0) return '<span class="delta-none">—</span>';
  const cls = diff > 0 ? 'delta-up' : 'delta-down';
  return `<span class="${cls}">${diff > 0 ? '+' : ''}${diff}</span>`;
}

function updateTablesList(data) {
  const rows = [];
  let totalRecords = 0;
  const key = (p, t) => p + '::' + t;
  const snapshot = {};

  for (const project of data) {
    const counts = project.recordCounts || {};
    for (const t of (project.tables || [])) {
      const records = counts[t.table_name] ?? 0;
      const k = key(project.name, t.table_name);
      const prev = prevTableSnapshot?.[k];
      totalRecords += records;
      rows.push({
        name: t.table_name,
        records,
        sizeBytes: t.size_bytes,
        project: project.name,
        deltaSize: t.size_bytes - (prev?.sizeBytes ?? t.size_bytes),
        deltaRecords: records - (prev?.records ?? records)
      });
      snapshot[k] = { sizeBytes: t.size_bytes, records };
    }
  }

  document.getElementById('tableCount').textContent =
    rows.length + ' tabelas · ' + totalRecords.toLocaleString('pt-BR') + ' registros';

  rows.sort((a, b) => {
    let cmp;
    if (tableSortField === 'name') {
      cmp = a.name.localeCompare(b.name);
    } else if (tableSortField === 'records') {
      cmp = a.records - b.records;
    } else if (tableSortField === 'delta') {
      cmp = Math.abs(a.deltaSize) - Math.abs(b.deltaSize);
      if (cmp === 0) cmp = Math.abs(a.deltaRecords) - Math.abs(b.deltaRecords);
    } else if (tableSortField === 'size') {
      cmp = a.sizeBytes - b.sizeBytes;
    } else {
      cmp = a.sizeBytes - b.sizeBytes;
    }
    return cmp * tableSortDir;
  });

  const tbody = document.getElementById('tablesBody');
  tbody.innerHTML = rows.map(r => {
    let rowClass = '';
    if (r.deltaSize > 0) rowClass = 'row-grown';
    else if (r.deltaSize < 0) rowClass = 'row-shrunk';
    return `
    <tr class="${rowClass}">
      <td>${r.name}</td>
      <td>${r.records.toLocaleString('pt-BR')} ${r.deltaRecords !== 0 ? renderRecordDelta(r.records, r.records - r.deltaRecords) : ''}</td>
      <td>${formatBytes(r.sizeBytes)}</td>
      <td>${renderDelta(r.sizeBytes, r.sizeBytes - r.deltaSize)}</td>
      <td>${r.project}</td>
    </tr>`;
  }).join('');

  return snapshot;

  document.querySelectorAll('#tablesTable th').forEach(th => {
    const isActive = th.dataset.sort === tableSortField;
    th.classList.toggle('active', isActive);
    th.querySelector('.sort-icon')?.remove();
    if (isActive) {
      const icon = document.createElement('span');
      icon.className = 'sort-icon';
      icon.textContent = tableSortDir === 1 ? ' ▲' : ' ▼';
      th.appendChild(icon);
    }
  });
}

function renderGrowth(data) {
  const container = document.getElementById('growthContent');
  const items = [];
  let hasPrev = false;
  for (const project of data) {
    const counts = project.recordCounts || {};
    for (const t of (project.tables || [])) {
      const records = counts[t.table_name] ?? 0;
      const k = project.name + '::' + t.table_name;
      const prev = prevTableSnapshot?.[k];
      if (prev) hasPrev = true;
      const deltaSize = prev ? t.size_bytes - prev.sizeBytes : 0;
      const deltaRec = prev ? records - prev.records : 0;
      items.push({ name: t.table_name, deltaSize, deltaRec, project: project.name, sizeBytes: t.size_bytes, hasPrev: !!prev });
    }
  }

  items.sort((a, b) => Math.abs(b.deltaSize) - Math.abs(a.deltaSize));

  if (!hasPrev) {
    container.innerHTML = items.map(i => `
      <div class="growth-item stable">
        <div class="growth-name">${i.name}</div>
        <div class="growth-metrics">
          <span class="delta-none">—</span>
          <span class="growth-size">${formatBytes(i.sizeBytes)}</span>
          <span class="growth-project">${i.project}</span>
        </div>
      </div>`
    ).join('');
    return;
  }

  container.innerHTML = items.map(i => {
    if (i.deltaSize === 0 && i.deltaRec === 0) {
      return `
        <div class="growth-item stable">
          <div class="growth-name">${i.name}</div>
          <div class="growth-metrics">
            <span class="delta-none">—</span>
            <span class="growth-rec">estável</span>
            <span class="growth-size">${formatBytes(i.sizeBytes)}</span>
            <span class="growth-project">${i.project}</span>
          </div>
        </div>`;
    }
    const cls = i.deltaSize > 0 ? 'delta-up' : 'delta-down';
    const arrow = i.deltaSize > 0 ? '▲' : '▼';
    const abs = formatBytes(Math.abs(i.deltaSize));
    const rec = i.deltaRec !== 0 ? `${i.deltaRec > 0 ? '+' : ''}${i.deltaRec} registros` : '';
    return `
      <div class="growth-item ${i.deltaSize > 0 ? 'grown' : 'shrunk'}">
        <div class="growth-name">${i.name}</div>
        <div class="growth-metrics">
          <span class="${cls}">${arrow} ${abs}</span>
          ${rec ? `<span class="growth-rec">${rec}</span>` : ''}
          <span class="growth-size">${formatBytes(i.sizeBytes)}</span>
          <span class="growth-project">${i.project}</span>
        </div>
      </div>`;
  }).join('');
}

async function refresh() {
  const statusBadge = document.getElementById('statusBadge');
  const lastUpdate = document.getElementById('lastUpdate');
  statusBadge.textContent = ' ⌛ Carregando...';

  try {
    const data = await loadAllMetrics();
    const container = document.getElementById('projectsContainer');
    container.innerHTML = data.map(renderProjectCard).join('');

    updateCompareChart(data);
    updateTablesChart(data);
    const snapshot = updateTablesList(data);
    renderStorage(data);
    renderDbStorage(data);
    renderGrowth(data);
    prevTableSnapshot = snapshot;

    lastUpdate.textContent = ' ' + new Date().toLocaleTimeString('pt-BR');
    statusBadge.textContent = ' Online';
  } catch (e) {
    statusBadge.textContent = ' Offline';
    lastUpdate.textContent = ' Falha ao carregar';
  }
}

document.querySelector('#tablesTable thead').addEventListener('click', e => {
  const th = e.target.closest('th');
  if (!th || !th.dataset.sort) return;
  if (tableSortField === th.dataset.sort) {
    tableSortDir *= -1;
  } else {
    tableSortField = th.dataset.sort;
    tableSortDir = (th.dataset.sort === 'name' || th.dataset.sort === 'project') ? 1 : -1;
  }
  refresh();
});

refresh();
setInterval(refresh, 10000);

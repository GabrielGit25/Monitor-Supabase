require('dotenv').config();
const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = 3000;

app.use(express.static('public'));

const RPC_TIMEOUT = 15_000;
const CACHE_TTL = 15_000;
const metricsCache = new Map();

function createSupabaseClient(url, key) {
  return createClient(url, key, {
    auth: { persistSession: false },
    global: {
      fetch: (reqUrl, opts) =>
        fetch(reqUrl, { ...opts, signal: AbortSignal.timeout(RPC_TIMEOUT) })
    }
  });
}

function getCached(ref) {
  const entry = metricsCache.get(ref);
  if (entry && Date.now() - entry.timestamp < CACHE_TTL) {
    return entry.data;
  }
  return null;
}

function setCached(ref, data) {
  metricsCache.set(ref, { data, timestamp: Date.now() });
}

function loadProjects() {
  const projects = [];
  let i = 1;
  while (process.env[`SUPABASE_URL_${i}`]) {
    const url = process.env[`SUPABASE_URL_${i}`];
    const key = process.env[`SUPABASE_SERVICE_KEY_${i}`];
    const ref = process.env[`PROJECT_REF_${i}`];
    const name = process.env[`PROJECT_NAME_${i}`] || `Projeto ${i}`;
    if (url && key) {
      projects.push({ id: i, ref, name, url, client: createSupabaseClient(url, key) });
    }
    i++;
  }
  return projects;
}

const projects = loadProjects();
const PAT = process.env.SUPABASE_PAT;

app.get('/api/projects', (req, res) => {
  res.json(projects.map(p => ({ id: p.id, ref: p.ref, name: p.name, url: p.url })));
});

app.get('/api/metrics/:ref', async (req, res) => {
  const project = projects.find(p => p.ref === req.params.ref);
  if (!project) return res.status(404).json({ error: 'Projeto não encontrado' });

  const cached = getCached(req.params.ref);
  if (cached) return res.json(cached);

  try {
    const [sizeRes, connRes, tablesRes, countsRes, storageRes] = await Promise.all([
      project.client.rpc('get_db_size'),
      project.client.rpc('get_active_connections'),
      project.client.rpc('get_table_sizes'),
      project.client.rpc('get_record_counts'),
      project.client.rpc('get_storage_size')
    ]);

    const dbSizeBytes = sizeRes.data ?? 0;
    const activeConnections = connRes.data ?? 0;
    const tables = tablesRes.data ?? [];
    const storageBytes = storageRes.data ?? 0;
    const recordCounts = {};
    for (const row of (countsRes.data ?? [])) {
      recordCounts[row.table_name] = row.record_count;
    }

    const result = {
      ref: project.ref,
      name: project.name,
      dbSizeBytes,
      dbSizeMB: +(dbSizeBytes / 1024 / 1024).toFixed(2),
      activeConnections,
      tables,
      recordCounts,
      storageBytes,
      storageMB: +(storageBytes / 1024 / 1024).toFixed(2),
      limitMB: 500,
      storageLimitMB: 1024,
      timestamp: new Date().toISOString()
    };

    setCached(req.params.ref, result);
    res.json(result);
  } catch (err) {
    const cached = getCached(req.params.ref);
    if (cached) return res.json(cached);
    res.status(500).json({ error: err.message, hint: 'Execute o setup.sql no SQL Editor do Supabase primeiro' });
  }
});

app.get('/api/usage/:ref', async (req, res) => {
  if (!PAT) return res.json({ error: 'SUPABASE_PAT não configurado' });

  try {
    const ref = req.params.ref;
    const headers = { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' };

    // Consulta a Management API do Supabase
    const url = `https://api.supabase.com/v1/projects/${ref}/analytics/endpoints/usage`;
    const resp = await fetch(url, { headers });
    const data = await resp.json();

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/all', async (req, res) => {
  const results = await Promise.allSettled(
    projects.map(p =>
      fetch(`http://localhost:${PORT}/api/metrics/${p.ref}`).then(r => r.json())
    )
  );
  res.json(results.map((r, i) =>
    r.status === 'fulfilled' ? r.value : { ref: projects[i].ref, name: projects[i].name, error: 'Falha ao conectar' }
  ));
});

app.listen(PORT, () => {
  console.log(`\n╔══════════════════════════════════════╗`);
  console.log(`║   Supabase Monitor rodando!         ║`);
  console.log(`║   http://localhost:${PORT}                 ║`);
  console.log(`╚══════════════════════════════════════╝\n`);
});

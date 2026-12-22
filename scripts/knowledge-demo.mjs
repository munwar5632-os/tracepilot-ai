import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('dotenv').config({ path: '.env' });
const workspace = process.env.KNOWLEDGE_DEMO_WORKSPACE_ID;
const token = process.env.KNOWLEDGE_DEMO_TOKEN;
if (!workspace || !token) throw new Error('Set authorized demo workspace and token');
const api = new URL(process.env.API_URL || 'http://127.0.0.1:' + (process.env.API_PORT || 4100));
if (
  !['127.0.0.1', 'localhost', '[::1]'].includes(api.hostname) ||
  api.username ||
  api.password ||
  api.protocol !== 'http:'
) {
  throw new Error('Demo ingestion/evaluation requires a loopback HTTP API');
}
if (!/^[0-9a-f-]{36}$/i.test(workspace)) throw new Error('Invalid demo workspace ID');
const workspaceUrl = api.origin + '/api/v1/workspaces/' + workspace;
const base = workspaceUrl + '/knowledge';
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
async function request(route, method = 'GET', body) {
  const res = await fetch(base + route, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error('Knowledge API request failed: ' + res.status);
  return (await res.json()).data;
}
const scopeResponse = await fetch(workspaceUrl, { headers });
if (!scopeResponse.ok) throw new Error('Demo workspace access denied');
const scope = (await scopeResponse.json()).data.workspace;
if (!/\bdemo\b/i.test(scope.name)) throw new Error('Use an explicitly designated Demo workspace');
if (process.argv[2] === 'seed') {
  const files = (await fs.readdir('examples/knowledge-base')).filter((f) => f.endsWith('.md'));
  for (const name of files) {
    const content = await fs.readFile(path.join('examples/knowledge-base', name), 'utf8');
    await request('/documents', 'POST', {
      title: content.split('\n')[0].replace(/^# /, ''),
      category: 'demo-runbook',
      tags: [name.replace('.md', '')],
      sourceType: 'markdown',
      originalFilename: name,
      content,
    });
  }
  console.log('Submitted', files.length, 'demo documents');
} else {
  const cases = JSON.parse(
    (await fs.readFile('examples/knowledge-base/evaluation.json', 'utf8')).replace(/^\uFEFF/, ''),
  );
  const docs = await request('/documents');
  const ids = new Map(docs.map((d) => [d.id, d.tags[0]]));
  const results = {};
  for (const mode of ['semantic', 'keyword', 'hybrid']) {
    let count = 0,
      h1 = 0,
      h3 = 0,
      h5 = 0,
      recall = 0,
      multiRecall = 0,
      multiCount = 0,
      mrr = 0,
      ms = 0,
      empty = 0,
      negative = 0;
    const weak = [];
    const latencies = [];
    const falseMatches = [];
    for (const c of cases) {
      const r = await request('/search', 'POST', {
        query: c.query,
        mode,
        category: 'demo-runbook',
        limit: 5,
      });
      const titles = r.items.map((i) => ids.get(i.documentId));
      ms += r.durationMs;
      latencies.push(r.durationMs);
      if (!c.expected.length) {
        negative++;
        if (!titles.length) empty++;
        else falseMatches.push({ query: c.query, returned: titles });
        continue;
      }
      count++;
      const rank = titles.findIndex((t) => c.expected.includes(t)) + 1;
      if (rank === 1) h1++;
      if (rank && rank <= 3) h3++;
      if (rank && rank <= 5) {
        h5++;
        mrr += 1 / rank;
      } else weak.push(c.query);
      const queryRecall =
        new Set(titles.filter((t) => c.expected.includes(t))).size / c.expected.length;
      recall += queryRecall;
      if (c.expected.length > 1) {
        multiCount++;
        multiRecall += queryRecall;
      }
    }
    latencies.sort((a, b) => a - b);
    results[mode] = {
      queries: cases.length,
      hit1: h1 / count,
      hit3: h3 / count,
      hit5: h5 / count,
      recall5: recall / count,
      multiDocumentRecall5: multiCount ? multiRecall / multiCount : null,
      mrr: mrr / count,
      meanLatencyMs: ms / cases.length,
      p50LatencyMs: latencies[Math.ceil(latencies.length * 0.5) - 1],
      p95LatencyMs: latencies[Math.ceil(latencies.length * 0.95) - 1],
      noMatch: empty + '/' + negative,
      weak,
      falseMatches,
    };
  }
  console.log(JSON.stringify(results, null, 2));
}

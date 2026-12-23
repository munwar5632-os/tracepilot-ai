import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const repoRoot = process.cwd();
const requireFromApi = createRequire(path.join(repoRoot, 'apps', 'api', 'package.json'));
const dotenv = requireFromApi('dotenv');
const pg = requireFromApi('pg');
const { Redis } = requireFromApi('ioredis');

dotenv.config({ path: path.join(repoRoot, '.env') });

function resolveTestDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const parsed = new URL(process.env.DATABASE_URL);
  parsed.pathname = '/tracepilot_test';
  return parsed.toString();
}

const testDatabaseUrl = resolveTestDatabaseUrl();
const parsedDb = new URL(testDatabaseUrl);
if (parsedDb.port !== '5434' || parsedDb.pathname !== '/tracepilot_test') {
  throw new Error(`Refusing unsafe E2E target DB: ${parsedDb.port}${parsedDb.pathname}`);
}

const rlPrefix = `tracepilot:e2e:rl:${Date.now()}`;
const bullPrefix = `tp-e2e-${Date.now()}`;
const emailQueueName = `tracepilot-email-e2e-${Date.now()}`;
const apiPort = process.env.E2E_API_PORT || '4199';
const webPort = process.env.E2E_WEB_PORT || '5199';
const apiUrl = `http://127.0.0.1:${apiPort}`;
const webUrl = `http://127.0.0.1:${webPort}`;
const stateFile = path.join(repoRoot, '.e2e-state.tmp.json');
const children = [];
const procLogs = [];

function startProc(name, cmd, args, extraEnv = {}) {
  const child = spawn(cmd, args, {
    cwd: repoRoot,
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const pushLog = (stream, chunk) => {
    procLogs.push(`[${name}:${stream}] ${chunk.toString('utf8')}`);
    if (procLogs.length > 200) procLogs.shift();
  };
  child.stdout?.on('data', (d) => pushLog('out', d));
  child.stderr?.on('data', (d) => pushLog('err', d));
  children.push(child);
  return child;
}

function stopAll() {
  for (const child of children) {
    try {
      if (child.exitCode === null) {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      }
    } catch {
      // ignore
    }
  }
}

async function waitForHttp(url, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(3_000) });
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function runPlaywright(env) {
  return new Promise((resolve) => {
    const cli = path.join(repoRoot, 'node_modules', '@playwright', 'test', 'cli.js');
    const child = spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], {
      cwd: repoRoot,
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

// Isolated HTTP fixture exercises the real Express/BullMQ/validation/persistence path.
// It only binds loopback and is never used by the development API.
async function startInvestigationFixture() {
  const token = crypto.randomBytes(32).toString('hex');
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/readyz') {
      res.end(
        JSON.stringify({ dependencies: { ollama: { model: 'qwen3:4b', state: 'model_ready' } } }),
      );
      return;
    }
    if (
      ![
        '/api/v1/investigations/analyze',
        '/api/v1/knowledge/index',
        '/api/v1/knowledge/embed',
      ].includes(req.url) ||
      req.headers['x-internal-service-token'] !== token
    ) {
      res.statusCode = 401;
      res.end(JSON.stringify({ success: false, error: { code: 'INTERNAL_AUTH_FAILED' } }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const packet = JSON.parse(body);
      const embedding = [1, ...Array(383).fill(0)];
      const model = 'sentence-transformers/all-MiniLM-L6-v2';
      if (req.url === '/api/v1/knowledge/embed') {
        res.end(JSON.stringify({ model, dimensions: 384, embedding }));
        return;
      }
      if (req.url === '/api/v1/knowledge/index') {
        res.end(
          JSON.stringify({
            model,
            dimensions: 384,
            chunks: [
              {
                index: 0,
                heading: 'Pool checks',
                hierarchy: ['Pool checks'],
                text: packet.text,
                tokenCount: 15,
                checksum: crypto.createHash('sha256').update(packet.text).digest('hex'),
                embedding,
              },
            ],
          }),
        );
        return;
      }
      const ref = packet.items[0].id;
      await new Promise((resolve) => setTimeout(resolve, 900));
      res.end(
        JSON.stringify({
          success: true,
          result: {
            summary: 'Fixture analysis: the supplied evidence describes a database pool incident.',
            observed_facts: [{ statement: 'Incident trigger was recorded.', evidence_ids: [ref] }],
            probable_causes: [
              {
                hypothesis: 'Connection pool saturation',
                reasoning: 'The trigger supports further investigation.',
                confidence: 'LOW',
                evidence_ids: [ref],
              },
            ],
            alternative_explanations: [],
            recommended_checks: [
              {
                action: 'Inspect pool metrics',
                reason: 'Confirm connection pressure.',
                priority: 'HIGH',
                evidence_ids: [ref],
                runbook_ids: packet.knowledge?.sources.map((source) => source.id) ?? [],
              },
            ],
            missing_information: ['Active connection count'],
            insufficient_evidence: true,
            limitations: ['Fixture evidence only'],
          },
          metadata: {
            requestId: req.headers['x-request-id'],
            provider: 'ollama',
            model: 'qwen3:4b',
            promptVersion: 'v1.0.0',
            evidenceContractVersion: packet.contractVersion,
            durationMs: 900,
            promptTokens: 50,
            outputTokens: 40,
            retries: 0,
            evidenceCountUsed: 1,
            evidenceTruncated: false,
          },
        }),
      );
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ success: false, error: { code: 'INVALID_EVIDENCE' } }));
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { server, token, url: `http://127.0.0.1:${server.address().port}` };
}

async function main() {
  const pool = new pg.Pool({ connectionString: testDatabaseUrl, max: 3 });
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2 });

  const fixture = await startInvestigationFixture();
  try {
    startProc('api', process.execPath, ['apps/api/dist/server.js'], {
      DATABASE_URL: testDatabaseUrl,
      AI_SERVICE_URL: fixture.url,
      AI_INTERNAL_API_KEY: fixture.token,
      AUTH_RATE_LIMIT_PREFIX: rlPrefix,
      BULLMQ_PREFIX: bullPrefix,
      EMAIL_QUEUE_NAME: emailQueueName,
      API_HOST: '127.0.0.1',
      API_PORT: apiPort,
      CORS_ORIGINS: webUrl,
      FRONTEND_URL: webUrl,
      AUTH_REFRESH_RATE_LIMIT_MAX: '200',
      AUTH_LOGIN_IP_RATE_LIMIT_MAX: '100',
      AUTH_REGISTER_RATE_LIMIT_MAX: '20',
      WORKSPACE_RATE_LIMIT_MAX: '400',
      MONITORING_ALLOW_LOOPBACK_TARGETS: 'true',
      MONITORING_APPROVED_TARGETS: 'http://127.0.0.1:4200/health',
      LOG_LEVEL: 'info',
    });
    startProc('worker', process.execPath, ['apps/worker/dist/index.js'], {
      DATABASE_URL: testDatabaseUrl,
      BULLMQ_PREFIX: bullPrefix,
      EMAIL_QUEUE_NAME: emailQueueName,
      FRONTEND_URL: webUrl,
      EMAIL_OUTBOX_POLL_INTERVAL_MS: '1000',
      LOG_LEVEL: 'info',
    });
    startProc(
      'web',
      process.execPath,
      [
        'node_modules/vite/bin/vite.js',
        'apps/web',
        '--host',
        '127.0.0.1',
        '--port',
        webPort,
        '--strictPort',
      ],
      {
        VITE_API_URL: apiUrl,
        WEB_PORT: webPort,
      },
    );

    await waitForHttp(`${apiUrl}/readyz`);
    await waitForHttp(`${webUrl}/`);

    process.on('SIGINT', () => {
      stopAll();
      try {
        if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
      } catch {
        // ignore
      }
      process.exit(130);
    });
    process.on('SIGTERM', () => {
      stopAll();
      try {
        if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
      } catch {
        // ignore
      }
      process.exit(143);
    });

    try {
      if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
    } catch {
      // ignore
    }

    const exitCode = await runPlaywright({
      ...process.env,
      E2E_STATE_FILE: stateFile,
      E2E_WEB_URL: webUrl,
    });
    process.exitCode = exitCode;
    if (process.exitCode !== 0 && procLogs.length > 0) {
      console.error('\n--- E2E service logs (last 80 chunks) ---');
      console.error(procLogs.slice(-80).join(''));
    }
  } finally {
    stopAll();

    // Clean up ONLY test E2E Redis keys and E2E user created in tracepilot_test
    try {
      for (const pattern of [`${rlPrefix}*`, `${bullPrefix}*`]) {
        let cursor = '0';
        do {
          const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
          cursor = next;
          if (keys.length > 0) await redis.del(...keys);
        } while (cursor !== '0');
      }
    } catch {
      // ignore
    }

    try {
      if (fs.existsSync(stateFile)) {
        const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        const emails = [
          ...(Array.isArray(state.emails) ? state.emails : []),
          ...(state.email ? [state.email] : []),
        ];
        for (const rawEmail of emails) {
          const u = await pool.query(`SELECT id FROM users WHERE email_normalized = $1`, [
            rawEmail.toLowerCase(),
          ]);
          if (u.rows[0]?.id) {
            const uid = u.rows[0].id;
            await pool.query(
              `UPDATE knowledge_documents SET active_version_id=NULL WHERE workspace_id IN (SELECT id FROM workspaces WHERE created_by_id=$1)`,
              [uid],
            );
            await pool.query(
              `DELETE FROM knowledge_chunks WHERE version_id IN (SELECT v.id FROM knowledge_document_versions v JOIN knowledge_documents d ON d.id=v.document_id JOIN workspaces w ON w.id=d.workspace_id WHERE w.created_by_id=$1)`,
              [uid],
            );
            await pool.query(
              `DELETE FROM knowledge_document_versions WHERE document_id IN (SELECT d.id FROM knowledge_documents d JOIN workspaces w ON w.id=d.workspace_id WHERE w.created_by_id=$1)`,
              [uid],
            );
            await pool.query(
              `DELETE FROM knowledge_documents WHERE workspace_id IN (SELECT id FROM workspaces WHERE created_by_id=$1)`,
              [uid],
            );
            await pool.query(`DELETE FROM audit_logs WHERE actor_user_id = $1`, [uid]);
            await pool.query(`DELETE FROM email_deliveries WHERE user_id = $1`, [uid]);
            await pool.query(`DELETE FROM workspace_members WHERE user_id = $1`, [uid]);
            await pool.query(
              `DELETE FROM environments WHERE workspace_id IN (SELECT id FROM workspaces WHERE created_by_id = $1)`,
              [uid],
            );
            await pool.query(
              `DELETE FROM projects WHERE workspace_id IN (SELECT id FROM workspaces WHERE created_by_id = $1)`,
              [uid],
            );
            await pool.query(`DELETE FROM workspaces WHERE created_by_id = $1`, [uid]);
            await pool.query(`DELETE FROM users WHERE id = $1`, [uid]);
          }
        }
      }
    } catch {
      // ignore
    } finally {
      try {
        if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
      } catch {
        // ignore
      }
    }

    fixture.server.close();
    await Promise.race([
      Promise.allSettled([pool.end(), redis.quit()]),
      new Promise((r) => setTimeout(r, 3_000)),
    ]);
    process.exit(process.exitCode ?? 0);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

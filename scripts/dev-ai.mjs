import { spawn } from 'node:child_process';
import path from 'node:path';
import { REPO_ROOT, loadRootEnv } from './load-env.mjs';

loadRootEnv();

const aiDir = path.join(REPO_ROOT, 'apps', 'ai-service');
const host = process.env.AI_SERVICE_HOST || '127.0.0.1';
const port = process.env.AI_SERVICE_PORT || '8100';

const child = spawn(
  'uv',
  ['run', 'uvicorn', 'app.main:app', '--reload', '--host', host, '--port', port],
  {
    cwd: aiDir,
    stdio: 'inherit',
    shell: false,
  },
);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal);
    }
  });
}

child.on('error', (err) => {
  console.error(`Failed to launch FastAPI via uv: ${err.message}`);
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

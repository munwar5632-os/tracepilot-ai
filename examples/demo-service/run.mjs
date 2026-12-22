import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../..');
const mode = (process.argv[2] || 'healthy').toLowerCase();

if (mode !== 'healthy' && mode !== 'unhealthy' && mode !== 'slow') {
  console.error(`Invalid demo mode "${mode}". Use: healthy | unhealthy | slow`);
  process.exit(1);
}

const tsxCli = path.join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const serverEntry = path.join(__dirname, 'server.ts');

const child = spawn(process.execPath, [tsxCli, serverEntry], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    DEMO_HOST: process.env.DEMO_HOST || '127.0.0.1',
    DEMO_PORT: process.env.DEMO_PORT || '4200',
    DEMO_MODE: mode,
    DEMO_SLOW_DELAY_MS: process.env.DEMO_SLOW_DELAY_MS || '3500',
  },
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    child.kill(sig);
  });
}

child.on('exit', (code) => process.exit(code ?? 0));

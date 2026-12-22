import { spawn } from 'node:child_process';
import path from 'node:path';
import { REPO_ROOT } from './load-env.mjs';

const mode = process.argv[2];
const aiDir = path.join(REPO_ROOT, 'apps', 'ai-service');

let args;
if (mode === 'pytest') {
  args = ['run', 'pytest'];
} else if (mode === 'ruff') {
  args = ['run', 'ruff', 'check', '.'];
} else {
  console.error('Usage: node scripts/run-ai-cmd.mjs <pytest|ruff>');
  process.exit(1);
}

const child = spawn('uv', args, {
  cwd: aiDir,
  stdio: 'inherit',
  shell: false,
});

child.on('error', (err) => {
  console.error(`Failed to execute uv ${args.join(' ')}: ${err.message}`);
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

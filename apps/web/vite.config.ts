import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../..');

export default defineConfig(({ command, mode }) => {
  // Root .env sets NODE_ENV=development for local backend servers; force production mode
  // for `vite build` so React and dev-only routes (/dev/ui-preview) use true production output.
  if (command === 'build' && mode === 'production') {
    process.env.NODE_ENV = 'production';
  }

  // Load root .env while Vite still exposes ONLY VITE_* variables to client code.
  const env = loadEnv(mode, repoRoot, 'VITE_');
  const rawWebPort = loadEnv(mode, repoRoot, 'WEB_PORT').WEB_PORT;
  const port = Number(rawWebPort || env.VITE_WEB_PORT || 5174);

  return {
    envDir: repoRoot,
    envPrefix: 'VITE_',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
      dedupe: ['react', 'react-dom'],
    },
    esbuild:
      command === 'build' && mode === 'production'
        ? {
            jsx: 'automatic',
            jsxDev: false,
          }
        : undefined,
    define:
      command === 'build' && mode === 'production'
        ? {
            'process.env.NODE_ENV': JSON.stringify('production'),
            'import.meta.env.DEV': JSON.stringify(false),
            'import.meta.env.PROD': JSON.stringify(true),
          }
        : undefined,
    server: {
      host: '127.0.0.1',
      port: Number.isFinite(port) ? port : 5174,
      strictPort: true,
    },
    preview: {
      host: '127.0.0.1',
      port: Number.isFinite(port) ? port : 5174,
      strictPort: true,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react-router')) return 'vendor-router';
              if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
              if (id.includes('@tanstack/react-query')) return 'vendor-query';
              if (id.includes('@radix-ui')) return 'vendor-radix';
              if (id.includes('lucide-react')) return 'vendor-icons';
              if (id.includes('zod')) return 'vendor-zod';
              if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
              if (id.includes('socket.io-client') || id.includes('engine.io-client')) {
                return 'vendor-realtime';
              }
            }
            return undefined;
          },
        },
      },
    },
  };
});

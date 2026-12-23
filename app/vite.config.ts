import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { parseDevServerConfig } from './src/config/dev-server-schema.ts';
import { brandPlugin } from './vite-plugin-brand.ts';

// In development the browser only talks to Vite. Vite forwards API and image requests to the
// Fastify server, so everything is same-origin: the session cookie just works and no CORS
// configuration is needed. The port and API target come from dev-server.json.
function devServer(): NonNullable<UserConfig['server']> {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dev-server.json');
  if (!existsSync(file)) {
    throw new Error('dev-server.json not found: copy dev-server.example.json to dev-server.json');
  }
  const { port, apiTarget } = parseDevServerConfig(JSON.parse(readFileSync(file, 'utf8')));
  return {
    port,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget },
      '/uploads': { target: apiTarget },
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [brandPlugin(), react()],
  build: {
    rolldownOptions: {
      output: {
        // Long-cached vendor chunks, so an app-code change does not invalidate them.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
            },
            { name: 'vendor-mui', test: /node_modules[\\/]@(mui|emotion)[\\/]/ },
            {
              name: 'vendor-data',
              test: /node_modules[\\/](@tanstack|react-hook-form|@hookform|zod)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: command === 'serve' ? devServer() : undefined,
}));

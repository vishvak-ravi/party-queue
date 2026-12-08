import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp, type Song } from './app';

const root = new URL('../', import.meta.url);

try {
  process.loadEnvFile(fileURLToPath(new URL('.env', root)));
} catch {
  console.warn('no .env found; copy .env.example to .env to set HOST_PASSWORD');
}

const catalog: Song[] = JSON.parse(readFileSync(new URL('data/catalog.json', root), 'utf8'));

const app = createApp({
  catalog,
  storePath: fileURLToPath(new URL(process.env.STORE_PATH ?? 'data/store.json', root)),
  hostPassword: process.env.HOST_PASSWORD,
  playbackRate: Number(process.env.PLAYBACK_SPEED) || 1,
});

const port = Number(process.env.PORT ?? 4000);
serve({ fetch: app.fetch, port }, () => console.log(`api listening on :${port}`));

import { readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';

export interface Song {
  id: number;
  title: string;
  artist: string;
  album: string;
  durationS: number;
  genre: string;
  year: number;
  energy: number;
  explicit: boolean;
}

const catalog: Song[] = JSON.parse(
  readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'),
);
const byTitle = [...catalog].sort((a, b) => a.title.localeCompare(b.title));

const app = new Hono();

app.get('/api/songs', (c) => {
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  const songs = q
    ? catalog.filter((s) => [s.title, s.artist, s.album].some((f) => f.toLowerCase().includes(q)))
    : byTitle;
  return c.json({ songs: songs.slice(0, 50) });
});

const port = Number(process.env.PORT ?? 4000);
serve({ fetch: app.fetch, port }, () => console.log(`api listening on :${port}`));

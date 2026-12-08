import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { readQueue, writeQueue } from './store';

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

export interface AppOptions {
  catalog: Song[];
  storePath: string;
  /** When unset, every DELETE is refused. */
  hostPassword?: string;
}

function passwordMatches(header: string | undefined, password: string): boolean {
  const given = Buffer.from(header?.replace(/^Bearer /, '') ?? '');
  const expected = Buffer.from(password);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function createApp({ catalog, storePath, hostPassword }: AppOptions) {
  const byId = new Map(catalog.map((s) => [s.id, s]));
  const byTitle = [...catalog].sort((a, b) => a.title.localeCompare(b.title));

  const app = new Hono();

  app.get('/api/songs', (c) => {
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const songs = q
      ? catalog.filter((s) => [s.title, s.artist, s.album].some((f) => f.toLowerCase().includes(q)))
      : byTitle;
    return c.json({ songs: songs.slice(0, 50) });
  });

  app.get('/api/queue', (c) => c.json({ queue: readQueue(storePath) }));

  // Body: { "songId": 42 }. Appends that catalog song to the end of the queue.
  app.put('/api/queue', async (c) => {
    const body = await c.req.json().catch(() => null);
    const song = byId.get(body?.songId);
    if (!song) return c.json({ error: 'songId must be a catalog song id' }, 400);

    const queue = readQueue(storePath);
    queue.push(song);
    writeQueue(storePath, queue);
    return c.json({ queue });
  });

  // Header: Authorization: Bearer <HOST_PASSWORD>
  app.delete('/api/queue/:index', (c) => {
    if (!hostPassword || !passwordMatches(c.req.header('Authorization'), hostPassword)) {
      return c.json({ error: 'unauthorized' }, 401);
    }
    const index = Number(c.req.param('index'));
    if (!Number.isInteger(index) || index < 0) {
      return c.json({ error: 'index must be a non-negative integer' }, 400);
    }

    const queue = readQueue(storePath);
    if (index >= queue.length) return c.json({ error: 'no song at that index' }, 404);
    queue.splice(index, 1);
    writeQueue(storePath, queue);
    return c.json({ queue });
  });

  return app;
}

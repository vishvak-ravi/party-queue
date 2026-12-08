import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { createHostAuth } from './hostAuth';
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
  /** How often an idle event stream gets a ping. */
  heartbeatMs?: number;
}

export function createApp({ catalog, storePath, hostPassword, heartbeatMs = 20_000 }: AppOptions) {
  const byId = new Map(catalog.map((s) => [s.id, s]));
  const byTitle = [...catalog].sort((a, b) => a.title.localeCompare(b.title));
  const hostAuth = createHostAuth(hostPassword);

  const app = new Hono();

  // Host login; see hostAuth.ts for the handshake.
  app.get('/api/auth', (c) => {
    if (!hostAuth.enabled) return c.json({ error: 'no host password is set on the server' }, 503);
    return c.json({ salt: hostAuth.challenge() });
  });

  // Body: { "salt": "...", "hash": sha256("<salt>:<password>") }. On success the
  // hash is the caller's host token: send it as Authorization: Bearer <hash>.
  app.post('/api/auth', async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!hostAuth.grant(body?.salt, body?.hash)) return c.json({ error: 'wrong host token' }, 401);
    return c.json({ ok: true });
  });

  // Open SSE streams. Every write goes through commit(), which saves the queue
  // and then pushes the whole thing to everyone who is connected.
  const subscribers = new Set<(queue: Song[]) => void>();
  const commit = (queue: Song[]) => {
    writeQueue(storePath, queue);
    for (const send of subscribers) send(queue);
  };

  app.get('/api/songs', (c) => {
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const songs = q
      ? catalog.filter((s) => [s.title, s.artist, s.album].some((f) => f.toLowerCase().includes(q)))
      : byTitle;
    return c.json({ songs: songs.slice(0, 50) });
  });

  app.get('/api/queue', (c) => c.json({ queue: readQueue(storePath) }));

  // Server-sent events: a `queue` event with the full queue on connect and
  // after every change. A reconnecting client is back in sync from the first
  // event, so there is nothing to replay.
  app.get('/api/queue/events', (c) =>
    streamSSE(c, async (stream) => {
      const send = (queue: Song[]) => {
        stream.writeSSE({ event: 'queue', data: JSON.stringify({ queue }) }).catch(() => {});
      };
      subscribers.add(send);
      stream.onAbort(() => void subscribers.delete(send));
      try {
        send(readQueue(storePath));
        // Heartbeat so proxies and phone networks don't drop an idle stream.
        while (!stream.aborted && !stream.closed) {
          await stream.sleep(heartbeatMs);
          await stream.writeSSE({ event: 'ping', data: '' });
        }
      } finally {
        subscribers.delete(send);
      }
    }),
  );

  // Body: { "songId": 42 }. Appends that catalog song to the end of the queue.
  app.put('/api/queue', async (c) => {
    const body = await c.req.json().catch(() => null);
    const song = byId.get(body?.songId);
    if (!song) return c.json({ error: 'songId must be a catalog song id' }, 400);

    const queue = readQueue(storePath);
    queue.push(song);
    commit(queue);
    return c.json({ queue });
  });

  // Header: Authorization: Bearer <host token from POST /api/auth>.
  // Optional ?songId= makes it fail with 409 if the song at that index has
  // changed, so a stale screen can't remove the wrong song.
  app.delete('/api/queue/:index', (c) => {
    if (!hostAuth.isHost(c.req.header('Authorization'))) {
      return c.json({ error: 'not the host' }, 401);
    }
    const index = Number(c.req.param('index'));
    if (!Number.isInteger(index) || index < 0) {
      return c.json({ error: 'index must be a non-negative integer' }, 400);
    }

    const queue = readQueue(storePath);
    if (index >= queue.length) return c.json({ error: 'no song at that index' }, 404);
    const expectedId = c.req.query('songId');
    if (expectedId !== undefined && queue[index].id !== Number(expectedId)) {
      return c.json({ error: 'the queue changed; that song is no longer at that index' }, 409);
    }
    queue.splice(index, 1);
    commit(queue);
    return c.json({ queue });
  });

  return app;
}

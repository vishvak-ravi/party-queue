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
  /** Song-seconds per real second. 1 is real time; raise it to demo quickly. */
  playbackRate?: number;
  /** Most songs one guest can have in the queue at once, counting the one playing. */
  maxPerGuest?: number;
}

/**
 * A queued song plus who added it. `addedBy` stays on the server: if clients
 * could see other guests' IDs, they could send one and use up that guest's
 * quota. Songs queued before this field existed have none and count for nobody.
 */
export type QueueItem = Song & { addedBy?: string };

const publicQueue = (queue: QueueItem[]): Song[] => queue.map(({ addedBy, ...song }) => song);

/** Sent with every queue event so clients can draw progress for the current song. */
export interface Playback {
  /** How far into queue[0] the player is, in song seconds, when the event was sent. */
  elapsedS: number;
  /** Song seconds per real second, so clients can keep counting between events. */
  rate: number;
}

export function createApp({
  catalog,
  storePath,
  hostPassword,
  heartbeatMs = 20_000,
  playbackRate = 1,
  maxPerGuest = 2,
}: AppOptions) {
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

  // The player is a timer: queue[0] is playing, and when its duration has
  // passed it is shifted off. The clock lives in memory only, so a server
  // restart starts the current song over.
  let startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const playback = (): Playback => ({ elapsedS: ((Date.now() - startedAt) / 1000) * playbackRate, rate: playbackRate });

  const schedule = (queue: Song[]) => {
    clearTimeout(timer);
    if (queue.length === 0) return;
    const endsAt = startedAt + (queue[0].durationS * 1000) / playbackRate;
    timer = setTimeout(() => {
      const next = readQueue(storePath);
      next.shift();
      commit(next, { newSong: true });
    }, Math.max(0, endsAt - Date.now()));
    // Don't hold the process open just for the player (matters in tests).
    timer.unref?.();
  };

  // Open SSE streams. Every write goes through commit(), which saves the queue,
  // resets the player if a different song is now at the top, and pushes the
  // whole thing to everyone who is connected.
  const subscribers = new Set<(queue: Song[], playback: Playback) => void>();
  const commit = (queue: QueueItem[], { newSong }: { newSong: boolean }) => {
    if (newSong) startedAt = Date.now();
    writeQueue(storePath, queue);
    schedule(queue);
    const songs = publicQueue(queue);
    const now = playback();
    for (const send of subscribers) send(songs, now);
  };

  schedule(readQueue(storePath));

  app.get('/api/songs', (c) => {
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const songs = q
      ? catalog.filter((s) => [s.title, s.artist, s.album].some((f) => f.toLowerCase().includes(q)))
      : byTitle;
    return c.json({ songs: songs.slice(0, 50) });
  });

  app.get('/api/queue', (c) => c.json({ queue: publicQueue(readQueue(storePath)) }));

  // Server-sent events: a `queue` event with the full queue and playback
  // position on connect and after every change, including the player moving
  // on. A reconnecting client is back in sync from the first event, so there
  // is nothing to replay.
  app.get('/api/queue/events', (c) =>
    streamSSE(c, async (stream) => {
      const send = (queue: Song[], playback: Playback) => {
        stream.writeSSE({ event: 'queue', data: JSON.stringify({ queue, playback }) }).catch(() => {});
      };
      subscribers.add(send);
      stream.onAbort(() => void subscribers.delete(send));
      try {
        send(publicQueue(readQueue(storePath)), playback());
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

  // Body: { "songId": 42 }, header X-Guest-Id: <the phone's random ID>.
  // Appends that catalog song to the end of the queue, with two fairness rules:
  // a song can only be in the queue once, and one guest can have at most
  // maxPerGuest songs in it. Refusals carry a `reason` for the client.
  app.put('/api/queue', async (c) => {
    const guest = c.req.header('X-Guest-Id')?.trim().slice(0, 64);
    if (!guest) return c.json({ error: 'missing X-Guest-Id header', reason: 'no-guest' }, 400);
    const body = await c.req.json().catch(() => null);
    const song = byId.get(body?.songId);
    if (!song) return c.json({ error: 'songId must be a catalog song id', reason: 'bad-song' }, 400);

    const queue = readQueue(storePath);
    if (queue.some((s) => s.id === song.id)) {
      return c.json({ error: 'That song is already in the queue.', reason: 'duplicate' }, 409);
    }
    if (queue.filter((s) => s.addedBy === guest).length >= maxPerGuest) {
      return c.json(
        {
          error: `You already have ${maxPerGuest} songs in the queue. Add another once one has played.`,
          reason: 'limit',
        },
        429,
      );
    }

    queue.push({ ...song, addedBy: guest });
    // Into an empty queue, it starts playing now.
    commit(queue, { newSong: queue.length === 1 });
    return c.json({ queue: publicQueue(queue) });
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
    // Removing index 0 is a skip: the next song starts from the beginning.
    commit(queue, { newSong: index === 0 });
    return c.json({ queue: publicQueue(queue) });
  });

  return app;
}

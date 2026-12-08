import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, mock, test } from 'node:test';
import { sha256Hex } from '../web/src/sha256';
import { createApp, type Song } from './app';

const song = (id: number, durationS: number): Song => ({
  id,
  title: `Song ${id}`,
  artist: 'The Mocks',
  album: 'Fixtures',
  durationS,
  genre: 'pop',
  year: 2026,
  energy: 0.5,
  explicit: false,
});
// 2 minutes, 1 minute, 3 minutes.
const catalog = [song(1, 120), song(2, 60), song(3, 180)];
const PASSWORD = 'pw';

const dir = mkdtempSync(join(tmpdir(), 'party-queue-player-'));
after(() => rmSync(dir, { recursive: true, force: true }));

// A fake clock: Date.now() and setTimeout only move when the test ticks them.
beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

let stores = 0;
const freshApp = (playbackRate = 1) =>
  createApp({ catalog, storePath: join(dir, `store-${stores++}.json`), hostPassword: PASSWORD, playbackRate });
type App = ReturnType<typeof freshApp>;

// A different guest per song, so the per-guest cap doesn't get in the way.
const add = (app: App, songId: number) =>
  app.request('/api/queue', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Id': `guest-${songId}` },
    body: JSON.stringify({ songId }),
  });
const queueIds = async (app: App) =>
  ((await (await app.request('/api/queue')).json()).queue as Song[]).map((s) => s.id);
const seconds = (s: number) => mock.timers.tick(s * 1000);

async function skipAsHost(app: App) {
  const { salt } = await (await app.request('/api/auth')).json();
  const hash = sha256Hex(`${salt}:${PASSWORD}`);
  await app.request('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ salt, hash }),
  });
  return app.request('/api/queue/0', { method: 'DELETE', headers: { Authorization: `Bearer ${hash}` } });
}

test('the current song is removed when its duration has passed', async () => {
  const app = freshApp();
  await add(app, 1);
  await add(app, 2);

  seconds(119);
  assert.deepEqual(await queueIds(app), [1, 2]);
  seconds(1);
  assert.deepEqual(await queueIds(app), [2]);
  // The next song then gets its own full duration.
  seconds(59);
  assert.deepEqual(await queueIds(app), [2]);
  seconds(1);
  assert.deepEqual(await queueIds(app), []);
});

test('a song added while another is playing waits its turn', async () => {
  const app = freshApp();
  await add(app, 1);
  seconds(100);
  await add(app, 2); // must not restart song 1's clock
  seconds(20);
  assert.deepEqual(await queueIds(app), [2]);
});

test('a song added to an empty queue starts from the beginning', async () => {
  const app = freshApp();
  seconds(500); // idle time before anything is queued doesn't count
  await add(app, 2);
  seconds(59);
  assert.deepEqual(await queueIds(app), [2]);
  seconds(1);
  assert.deepEqual(await queueIds(app), []);
});

test('skipping starts the next song from the beginning', async () => {
  const app = freshApp();
  await add(app, 1);
  await add(app, 2);
  seconds(100);

  assert.equal((await skipAsHost(app)).status, 200);
  // Song 2 is 60s long. Had its clock started with song 1's, it would be gone already.
  seconds(59);
  assert.deepEqual(await queueIds(app), [2]);
  seconds(1);
  assert.deepEqual(await queueIds(app), []);
});

test('the playback rate speeds the player up', async () => {
  const app = freshApp(30);
  await add(app, 3); // 180s at 30x is 6s
  seconds(5.9);
  assert.deepEqual(await queueIds(app), [3]);
  seconds(0.1);
  assert.deepEqual(await queueIds(app), []);
});

test('queue events carry how far into the current song the player is', async () => {
  const app = freshApp(2);
  await add(app, 1);
  seconds(10);

  const res = await app.request('/api/queue/events');
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  const { value } = await reader.read();
  const data = JSON.parse(value!.match(/^data: (.*)$/m)![1]);
  assert.deepEqual(data.playback, { elapsedS: 20, rate: 2 });
  await reader.cancel();
});

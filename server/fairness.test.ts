import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, mock, test } from 'node:test';
import { createApp, type Song } from './app';

const song = (id: number): Song => ({
  id,
  title: `Song ${id}`,
  artist: 'The Mocks',
  album: 'Fixtures',
  durationS: 60,
  genre: 'pop',
  year: 2026,
  energy: 0.5,
  explicit: false,
});
const catalog = [1, 2, 3, 4, 5].map(song);

const dir = mkdtempSync(join(tmpdir(), 'party-queue-fair-'));
after(() => rmSync(dir, { recursive: true, force: true }));

// Fake clock so the player only moves when a test says so.
beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
afterEach(() => mock.timers.reset());

let stores = 0;
const freshApp = () => createApp({ catalog, storePath: join(dir, `store-${stores++}.json`) });
type App = ReturnType<typeof freshApp>;

const add = (app: App, guest: string | null, songId: number) =>
  app.request('/api/queue', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(guest ? { 'X-Guest-Id': guest } : {}) },
    body: JSON.stringify({ songId }),
  });
const queueIds = async (app: App) =>
  ((await (await app.request('/api/queue')).json()).queue as Song[]).map((s) => s.id);

test('one guest can have at most 2 songs in the queue', async () => {
  const app = freshApp();
  assert.equal((await add(app, 'alice', 1)).status, 200);
  assert.equal((await add(app, 'alice', 2)).status, 200);

  const third = await add(app, 'alice', 3);
  assert.equal(third.status, 429);
  assert.equal((await third.json()).reason, 'limit');

  // Someone else is unaffected.
  assert.equal((await add(app, 'bob', 3)).status, 200);
  assert.deepEqual(await queueIds(app), [1, 2, 3]);
});

test('a guest can add again once one of their songs has played', async () => {
  const app = freshApp();
  await add(app, 'alice', 1);
  await add(app, 'alice', 2);
  assert.equal((await add(app, 'alice', 3)).status, 429);

  mock.timers.tick(60_000); // song 1 finishes
  assert.equal((await add(app, 'alice', 3)).status, 200);
  assert.deepEqual(await queueIds(app), [2, 3]);
});

test('a song already in the queue is refused, whoever adds it', async () => {
  const app = freshApp();
  await add(app, 'alice', 1);

  const again = await add(app, 'bob', 1);
  assert.equal(again.status, 409);
  assert.equal((await again.json()).reason, 'duplicate');
  assert.deepEqual(await queueIds(app), [1]);
});

test('a song can be queued again after it has played', async () => {
  const app = freshApp();
  await add(app, 'alice', 1);
  mock.timers.tick(60_000);
  assert.equal((await add(app, 'bob', 1)).status, 200);
});

test('an add without a guest ID is refused', async () => {
  const app = freshApp();
  const res = await add(app, null, 1);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).reason, 'no-guest');
});

test('guest IDs are never sent to clients', async () => {
  const app = freshApp();
  const put = await add(app, 'alice', 1);
  assert.doesNotMatch(await put.text(), /alice|addedBy/);
  assert.doesNotMatch(await (await app.request('/api/queue')).text(), /alice|addedBy/);

  const events = await app.request('/api/queue/events');
  const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();
  assert.doesNotMatch((await reader.read()).value!, /alice|addedBy/);
  await reader.cancel();
});

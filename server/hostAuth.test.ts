import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { sha256Hex } from '../web/src/sha256';
import { createApp, type Song } from './app';
import { createHostAuth } from './hostAuth';

const song = (id: number): Song => ({
  id,
  title: `Song ${id}`,
  artist: 'The Mocks',
  album: 'Fixtures',
  durationS: 120,
  genre: 'pop',
  year: 2026,
  energy: 0.5,
  explicit: false,
});
const catalog = [song(1), song(2), song(3)];
const PASSWORD = 'party-time';

const dir = mkdtempSync(join(tmpdir(), 'party-queue-auth-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let stores = 0;
const freshApp = (opts: { hostPassword?: string } = { hostPassword: PASSWORD }) =>
  createApp({ catalog, storePath: join(dir, `store-${stores++}.json`), ...opts });

type App = ReturnType<typeof freshApp>;

const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

/** Runs the handshake the way the web client does and returns the response and token. */
async function login(app: App, password: string) {
  const { salt } = await (await app.request('/api/auth')).json();
  const hash = sha256Hex(`${salt}:${password}`);
  const res = await app.request('/api/auth', json('POST', { salt, hash }));
  return { res, token: hash, salt };
}

const addSongs = async (app: App, ...ids: number[]) => {
  // A different guest per song, so the per-guest cap doesn't get in the way.
  for (const songId of ids) {
    await app.request('/api/queue', json('PUT', { songId }, { 'X-Guest-Id': `guest-${songId}` }));
  }
};
const remove = (app: App, path: string, token?: string) =>
  app.request(path, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {} });
const queueIds = async (app: App) =>
  ((await (await app.request('/api/queue')).json()).queue as Song[]).map((s) => s.id);

test('the client sha256 matches node:crypto', () => {
  // Around the 55/56/64-byte padding edges, plus multi-byte UTF-8.
  const inputs = ['', 'abc', 'é🎉 party', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'b'.repeat(1000)];
  for (let i = 0; i < 200; i++) inputs.push(String.fromCharCode(...Array.from({ length: i }, (_, j) => 32 + ((i * 7 + j) % 95))));
  for (const s of inputs) assert.equal(sha256Hex(s), createHash('sha256').update(s).digest('hex'), JSON.stringify(s));
});

test('the right password gets a token that can remove a song', async () => {
  const app = freshApp();
  await addSongs(app, 1, 2, 3);

  const { res, token } = await login(app, PASSWORD);
  assert.equal(res.status, 200);

  assert.equal((await remove(app, '/api/queue/1', token)).status, 200);
  assert.deepEqual(await queueIds(app), [1, 3]);
});

test('a wrong password is refused and gives no removal rights', async () => {
  const app = freshApp();
  await addSongs(app, 1);

  const { res, token } = await login(app, 'not-it');
  assert.equal(res.status, 401);
  assert.equal((await remove(app, '/api/queue/0', token)).status, 401);
  // Neither does the raw password, which is what the old header used to be.
  assert.equal((await remove(app, '/api/queue/0', PASSWORD)).status, 401);
  assert.equal((await remove(app, '/api/queue/0')).status, 401);
  assert.deepEqual(await queueIds(app), [1]);
});

test('a new host login replaces the old host', async () => {
  const app = freshApp();
  await addSongs(app, 1, 2);

  const first = await login(app, PASSWORD);
  const second = await login(app, PASSWORD);
  assert.notEqual(first.token, second.token);

  assert.equal((await remove(app, '/api/queue/0', first.token)).status, 401);
  assert.equal((await remove(app, '/api/queue/0', second.token)).status, 200);
});

test('asking for a salt does not log the host out', async () => {
  const app = freshApp();
  await addSongs(app, 1);
  const { token } = await login(app, PASSWORD);

  await app.request('/api/auth');
  await app.request('/api/auth');
  assert.equal((await remove(app, '/api/queue/0', token)).status, 200);
});

test('a salt can only be used once', async () => {
  const app = freshApp();
  const { salt, token } = await login(app, PASSWORD);
  const replay = await app.request('/api/auth', json('POST', { salt, hash: token }));
  assert.equal(replay.status, 401);
});

test('a salt expires', () => {
  let clock = 0;
  const auth = createHostAuth(PASSWORD, { challengeTtlMs: 1000, now: () => clock });
  const salt = auth.challenge();
  clock = 1000;
  assert.equal(auth.grant(salt, sha256Hex(`${salt}:${PASSWORD}`)), false);
});

test('with no host password set, login is unavailable', async () => {
  const app = freshApp({});
  assert.equal((await app.request('/api/auth')).status, 503);
});

test('removing with a stale songId is refused', async () => {
  const app = freshApp();
  await addSongs(app, 1, 2);
  const { token } = await login(app, PASSWORD);

  assert.equal((await remove(app, '/api/queue/0?songId=2', token)).status, 409);
  assert.equal((await remove(app, '/api/queue/0?songId=1', token)).status, 200);
  assert.deepEqual(await queueIds(app), [2]);
});

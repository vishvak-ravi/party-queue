import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createApp, type Song } from './app';

const mockSong: Song = {
  id: 7,
  title: 'Test Track',
  artist: 'The Mocks',
  album: 'Fixtures',
  durationS: 120,
  genre: 'pop',
  year: 2026,
  energy: 0.8,
  explicit: false,
};

const dir = mkdtempSync(join(tmpdir(), 'party-queue-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('a single PUT is written to the store and read back by GET', async () => {
  const storePath = join(dir, 'store.json');
  const app = createApp({ catalog: [mockSong], storePath, hostPassword: 'pw' });

  const put = await app.request('/api/queue', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ songId: mockSong.id }),
  });
  assert.equal(put.status, 200);

  // It reached the JSON file on disk...
  assert.deepEqual(JSON.parse(readFileSync(storePath, 'utf8')), [mockSong]);

  // ...and GET reads it back.
  const get = await app.request('/api/queue');
  assert.equal(get.status, 200);
  assert.deepEqual(await get.json(), { queue: [mockSong] });
});

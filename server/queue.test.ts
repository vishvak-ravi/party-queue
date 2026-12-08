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
    headers: { 'Content-Type': 'application/json', 'X-Guest-Id': 'guest-a' },
    body: JSON.stringify({ songId: mockSong.id }),
  });
  assert.equal(put.status, 200);

  // It reached the JSON file on disk, with who added it...
  assert.deepEqual(JSON.parse(readFileSync(storePath, 'utf8')), [{ ...mockSong, addedBy: 'guest-a' }]);

  // ...and GET reads it back without that.
  const get = await app.request('/api/queue');
  assert.equal(get.status, 200);
  assert.deepEqual(await get.json(), { queue: [mockSong] });
});

test('an open event stream gets the queue on connect and again after a PUT', async () => {
  const storePath = join(dir, 'events.json');
  const app = createApp({ catalog: [mockSong], storePath, hostPassword: 'pw' });

  const res = await app.request('/api/queue/events');
  assert.equal(res.headers.get('Content-Type'), 'text/event-stream');
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  const nextQueue = async () => {
    const { value } = await reader.read();
    assert.match(value!, /^event: queue\n/);
    return JSON.parse(value!.match(/^data: (.*)$/m)![1]).queue;
  };

  assert.deepEqual(await nextQueue(), []);

  await app.request('/api/queue', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Id': 'guest-a' },
    body: JSON.stringify({ songId: mockSong.id }),
  });
  assert.deepEqual(await nextQueue(), [mockSong]);

  await reader.cancel();
});

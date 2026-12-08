import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { QueueItem } from './app';

// Synchronous on purpose: Node runs one request handler at a time, so a
// read-modify-write with no awaits in between can't interleave with another.

export function readQueue(path: string): QueueItem[] {
  if (!existsSync(path)) return [];
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeQueue(path: string, queue: QueueItem[]): void {
  mkdirSync(dirname(path), { recursive: true });
  // Write to a temp file and rename it into place, so a crash mid-write
  // never leaves a half-written store behind.
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(queue, null, 2));
  renameSync(tmp, path);
}

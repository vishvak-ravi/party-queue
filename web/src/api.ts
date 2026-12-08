import { sha256Hex } from './sha256';

// The host token lives only in memory, so a reload forgets it and the
// page asks again.
let hostToken = '';

export function clearHostToken() {
  hostToken = '';
}

/** fetch() that adds `Authorization: Bearer <token>` once a token is set. */
export function api(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (hostToken) headers.set('Authorization', `Bearer ${hostToken}`);
  return fetch(path, { ...init, headers });
}

export type LoginResult = 'ok' | 'wrong' | 'unavailable' | 'error';

/**
 * Host login: fetch a fresh salt, send back sha256("<salt>:<password>"), and on
 * success keep that hash as the token. The password itself is never sent.
 * Logging in signs out whoever was host before.
 */
export async function loginAsHost(password: string): Promise<LoginResult> {
  try {
    const challenge = await fetch('/api/auth');
    if (challenge.status === 503) return 'unavailable';
    if (!challenge.ok) return 'error';
    const { salt } = await challenge.json();

    const hash = sha256Hex(`${salt}:${password}`);
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ salt, hash }),
    });
    if (res.status === 401) return 'wrong';
    if (!res.ok) return 'error';

    hostToken = hash;
    return 'ok';
  } catch {
    return 'error';
  }
}

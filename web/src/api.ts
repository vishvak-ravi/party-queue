import { sha256Hex } from './sha256';

// The host token lives only in memory, so a reload forgets it and the
// page asks again.
let hostToken = '';

export function clearHostToken() {
  hostToken = '';
}

// A random ID per phone, kept across reloads, so the server can tell guests
// apart for the per-guest song cap. No accounts: a private tab is a new guest,
// which is fine for a party. getRandomValues works over plain http, unlike
// crypto.randomUUID.
const GUEST_KEY = 'aux-guest-id';
const guestId = (() => {
  const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const saved = localStorage.getItem(GUEST_KEY);
    if (saved) return saved;
    const id = fresh();
    localStorage.setItem(GUEST_KEY, id);
    return id;
  } catch {
    return fresh(); // storage blocked: still works, just not across reloads
  }
})();

/**
 * fetch() that sends `X-Guest-Id` always and `Authorization: Bearer <token>`
 * once a host token is set.
 */
export function api(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('X-Guest-Id', guestId);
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

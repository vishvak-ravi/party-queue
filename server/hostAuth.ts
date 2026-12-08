import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Challenge-response login for the host, so the password never crosses the
// network:
//
//   1. GET  /api/auth  -> { salt }        a fresh, single-use salt
//   2. client computes   sha256("<salt>:<password>")
//   3. POST /api/auth  { salt, hash }     checked against the same sum
//
// A hash that checks out becomes *the* host token and replaces any earlier
// one, so only one device is host at a time. Handing out a salt changes
// nothing, which means a guest asking for salts can't log the host out.

export const hostHash = (salt: string, password: string) =>
  createHash('sha256').update(`${salt}:${password}`).digest('hex');

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export interface HostAuthOptions {
  /** How long a salt can be used for. */
  challengeTtlMs?: number;
  /** Cap on outstanding salts; the oldest is dropped past this. */
  maxChallenges?: number;
  now?: () => number;
}

export function createHostAuth(
  password: string | undefined,
  { challengeTtlMs = 60_000, maxChallenges = 100, now = Date.now }: HostAuthOptions = {},
) {
  const challenges = new Map<string, number>(); // salt -> expiry
  let hostToken: string | null = null;

  return {
    /** False when no HOST_PASSWORD is set, so nobody can become host. */
    enabled: Boolean(password),

    challenge(): string {
      for (const [salt, expiry] of challenges) if (expiry <= now()) challenges.delete(salt);
      if (challenges.size >= maxChallenges) challenges.delete(challenges.keys().next().value!);
      const salt = randomBytes(16).toString('hex');
      challenges.set(salt, now() + challengeTtlMs);
      return salt;
    },

    /** Makes `hash` the host token if it answers `salt`. Each salt works once. */
    grant(salt: unknown, hash: unknown): boolean {
      if (!password || typeof salt !== 'string' || typeof hash !== 'string') return false;
      const expiry = challenges.get(salt);
      challenges.delete(salt);
      if (expiry === undefined || expiry <= now()) return false;
      if (!safeEqual(hash, hostHash(salt, password))) return false;
      hostToken = hash;
      return true;
    },

    /** Checks an `Authorization: Bearer <token>` header against the current host. */
    isHost(authorization: string | undefined): boolean {
      const token = authorization?.replace(/^Bearer /, '');
      return Boolean(hostToken && token && safeEqual(token, hostToken));
    },
  };
}

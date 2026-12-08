// The host token lives only in memory, so a reload forgets it and the
// page asks again.
let hostToken = '';

export function setHostToken(token: string) {
  hostToken = token.trim();
}

/** fetch() that adds `Authorization: Bearer <token>` once a token is set. */
export function api(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (hostToken) headers.set('Authorization', `Bearer ${hostToken}`);
  return fetch(path, { ...init, headers });
}

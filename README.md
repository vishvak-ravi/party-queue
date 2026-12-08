# aux

A small starting point: a 600-song catalog (`data/catalog.json`) and a search page over it.

- `server/` is a Hono API on port 4000 with one endpoint, `GET /api/songs?q=`, which
  searches title, artist and album and returns at most 50 songs. The catalog is loaded
  into memory at startup.
- `web/` is a Vite + React page on port 5173 that proxies `/api` to the server.

## Setup

Node 22+.

    npm install
    npm run dev        # API on :4000 (override with PORT), web on :5173
    npm run typecheck

This is a starting point; keep it, change it, or throw it away.

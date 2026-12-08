import { defineConfig } from '@playwright/test';

// The e2e run gets its own ports and its own store file, so it never touches
// a dev server you have running or the real data/store.json.
const API_PORT = 4101;
const WEB_PORT = 5174;

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: `http://localhost:${WEB_PORT}` },
  webServer: [
    {
      command: 'npx tsx server/index.ts',
      env: { PORT: String(API_PORT), STORE_PATH: 'data/store.e2e.json' },
      url: `http://localhost:${API_PORT}/api/queue`,
      reuseExistingServer: false,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      env: { PORT: String(API_PORT) },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
    },
  ],
});

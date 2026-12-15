import { defineConfig } from '@playwright/test';

export default defineConfig({
  webServer: {
    command:
      'pnpm run build && pnpm exec vite preview --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
  testMatch: '**/*.e2e.{ts,js}',
});

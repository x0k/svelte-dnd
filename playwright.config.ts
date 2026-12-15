import { defineConfig } from '@playwright/test';

export default defineConfig({
  webServer: {
    // Serve the deployed artifact (`build/`) directly: `vite preview`
    // cannot see post-build assets such as the Pagefind index.
    command: 'pnpm run build && node scripts/serve-build.mjs',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
  testMatch: '**/*.e2e.{ts,js}',
});

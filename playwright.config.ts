import { defineConfig, devices } from '@playwright/test';

// E2E: сервер в production-режиме с чистым каталогом данных. Перед запуском: npm run build.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:3199', trace: 'retain-on-failure' },
  webServer: {
    command: 'rm -rf .e2e-data && node server/index.ts',
    url: 'http://localhost:3199/api/me',
    env: { NODE_ENV: 'production', PORT: '3199', DATA_DIR: '.e2e-data', LEADER_PASSWORD: 'e2e-pass' },
    reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // Повторная проверка аудита v2 — и в WebKit (движок Safari): меню, читалка, медиа, редактор.
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /audit-v2\.spec\.ts/ },
  ],
});

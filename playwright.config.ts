import { defineConfig } from '@playwright/test';
import { voiceFile } from './tests/e2e/voice';

const PORT = 4173;

/** `npm run build` first: the e2e tests drive the exported app in out/ */
export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  workers: 3,
  reporter: 'list',
  use: { trace: 'off' },
  projects: [
    { name: 'audio', testMatch: 'audio/**/*.spec.ts' },
    {
      name: 'e2e',
      testMatch: 'e2e/**/*.spec.ts',
      use: {
        baseURL: `http://localhost:${PORT}/`,
        viewport: { width: 1440, height: 900 },
        locale: 'th-TH',
        actionTimeout: 6000,
        acceptDownloads: true,
        // a microphone that sings: the browser plays this file into getUserMedia over and over
        // (a UTF-8 locale, or Chromium replaces Thai file names of downloads)
        launchOptions: {
          env: { ...(process.env as Record<string, string>), LC_ALL: 'C.UTF-8' },
          args: [
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            `--use-file-for-fake-audio-capture=${voiceFile()}`,
            '--autoplay-policy=no-user-gesture-required',
          ],
        },
      },
    },
  ],
  webServer: { command: `node scripts/serve.mjs out ${PORT}`, port: PORT, reuseExistingServer: true },
});

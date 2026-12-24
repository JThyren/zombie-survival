import { defineConfig } from 'vitest/config';

// `npm run balance`: bots play many runs and print how far they get.
export default defineConfig({
  test: { include: ['test/**/*.balance.ts'], testTimeout: 600_000, disableConsoleIntercept: true },
});

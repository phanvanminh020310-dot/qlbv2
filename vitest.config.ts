import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['{packages,apps,tools}/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 120_000 } });

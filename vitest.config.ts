import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';

// Only the Brand Hub specs run here, the rest of the repository stays on Jest
export default defineConfig(({ mode }) => ({
  plugins: [tsconfigPaths()],
  test: {
    environment: 'node',
    include: [
      'libraries/nestjs-libraries/src/database/prisma/brand-hub/**/*.spec.ts',
      'libraries/helpers/src/utils/accept.svg.spec.ts',
    ],
    env: loadEnv(mode, process.cwd(), ''),
    testTimeout: 30000,
    hookTimeout: 30000,
  },
}));

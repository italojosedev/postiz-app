import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';

// Only the Brand Hub specs run here, the rest of the repository stays on Jest
export default defineConfig(({ mode }) => ({
  plugins: [tsconfigPaths()],
  // The frontend tsconfig keeps JSX for Next, the specs compile it here
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    environment: 'node',
    include: [
      'libraries/nestjs-libraries/src/database/prisma/brand-hub/**/*.spec.ts',
      'libraries/nestjs-libraries/src/database/prisma/campaigns/**/*.spec.ts',
      'libraries/nestjs-libraries/src/database/prisma/posts/**/*.spec.ts',
      'libraries/nestjs-libraries/src/database/prisma/ads/**/*.spec.ts',
      'libraries/nestjs-libraries/src/ads/**/*.spec.ts',
      'apps/orchestrator/src/workflows/ads.proposal.workflow.spec.ts',
      'libraries/nestjs-libraries/src/database/prisma/sales/**/*.spec.ts',
      'libraries/nestjs-libraries/src/prospect-sources/**/*.spec.ts',
      'libraries/nestjs-libraries/src/sales-channels/**/*.spec.ts',
      'libraries/helpers/src/utils/accept.svg.spec.ts',
      'libraries/helpers/src/subdomain/subdomain.management.spec.ts',
      'apps/frontend/src/components/approvals/**/*.spec.ts',
      'apps/frontend/src/components/approvals/**/*.spec.tsx',
      'apps/frontend/src/components/ads/**/*.spec.ts',
      'apps/frontend/src/components/ads/**/*.spec.tsx',
      'apps/frontend/src/components/sales/**/*.spec.ts',
      'apps/frontend/src/components/sales/**/*.spec.tsx',
      'apps/frontend/src/components/brand-hub/**/*.spec.ts',
      'apps/frontend/src/components/brand-hub/**/*.spec.tsx',
      'apps/frontend/src/components/help/**/*.spec.ts',
      'libraries/nestjs-libraries/src/chat/**/*.spec.ts',
      'libraries/nestjs-libraries/src/database/prisma/comments/**/*.spec.ts',
      'libraries/nestjs-libraries/src/integrations/social/*.comments.spec.ts',
      'apps/orchestrator/src/workflows/comments.channel.workflow.spec.ts',
      'apps/frontend/src/components/comments/**/*.spec.tsx',
      'apps/frontend/src/components/agents/**/*.spec.tsx',
      'apps/frontend/src/components/settings/**/*.spec.tsx',
    ],
    env: loadEnv(mode, process.cwd(), ''),
    testTimeout: 30000,
    hookTimeout: 30000,
  },
}));

import type { AdDraftLineKey } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.repository';

// The lines the agent writes, in this order. People see them 1-based.
// adDraftWorkflow walks this list, so it stays free of Nest and Prisma
// imports; a change to the order needs a new version of the workflow
export const AD_DRAFT_LINES: AdDraftLineKey[] = [
  'name',
  'objective',
  'dailyBudget',
  'landingUrl',
  'audience',
  'platforms',
  'copyShort',
  'copyLong',
  'copyAggressive',
  'assets',
];

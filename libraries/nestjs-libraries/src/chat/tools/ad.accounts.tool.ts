import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';

@Injectable()
export class AdAccountsTool implements AgentToolInterface {
  constructor(
    private _adsAccountsService: AdsAccountsService,
    private _adsService: AdsService,
    private _adsProviderManager: AdsProviderManager
  ) {}
  name = 'adAccountsTool';
  optionalOnSelfHosted = true;

  available() {
    return this._adsProviderManager.list().some((p) => p.available());
  }

  run() {
    return createTool({
      id: 'adAccountsTool',
      mcp: {
        annotations: {
          title: 'Ad Accounts',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Show the ad accounts connected to this organization and the link to connect more.
Connecting happens in the app, not here: the person signs in to the platform and chooses the account and the page there. Give them "connectUrl", and call this tool again afterwards to check that the account shows up.
"platforms" tells which ad platforms this instance supports. "needs_admin" means this connection cannot see ad accounts.
`,
      inputSchema: z.object({}),
      outputSchema: z.union([
        z.object({ state: z.literal('needs_admin'), message: z.string() }),
        z.object({
          state: z.literal('ok'),
          connectUrl: z.string(),
          platforms: z.array(
            z.object({ platform: z.string(), available: z.boolean() })
          ),
          accounts: z.array(
            z.object({
              platform: z.string(),
              name: z.string(),
              status: z.string(),
              currency: z.string(),
            })
          ),
          spendingLimitSet: z.boolean(),
          limitsUrl: z.string(),
        }),
      ]),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId, userId } = toolSession(context);
        const frontend = process.env.FRONTEND_URL;

        // a missing user means fewer rights
        const view = userId
          ? await this._adsAccountsService.forOrganization(
              userId,
              organizationId
            )
          : null;
        if (!view) {
          return {
            state: 'needs_admin' as const,
            message:
              'Only an admin of this organization, connected through the OAuth connector, can see and connect ad accounts. Connecting happens in the Postiz app.',
          };
        }

        const [limit] = await this._adsService.limits(userId!, [
          organizationId,
        ]);

        return {
          state: 'ok' as const,
          connectUrl: `${frontend}/ads/connections`,
          platforms: this._adsProviderManager.list().map((p) => ({
            platform: p.platform as string,
            available: p.available(),
          })),
          accounts: view.accounts.map(
            ({ platform, name, status, currency }) => ({
              platform,
              name,
              status,
              currency,
            })
          ),
          spendingLimitSet: limit?.limitCents != null,
          limitsUrl: `${frontend}/ads/limits`,
        };
      },
    });
  }
}

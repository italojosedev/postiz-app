import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AdPlatform } from '@prisma/client';
import {
  checkAuth,
  toolSession,
} from '@gitroom/nestjs-libraries/chat/auth.context';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { AdsAccountsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.accounts.service';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsProviderManager } from '@gitroom/nestjs-libraries/ads/providers/ads.provider.manager';

type AdAccountsStatus =
  | { state: 'not_available' }
  | { state: 'needs_admin' }
  | {
      state: 'ok';
      accounts: {
        platform: AdPlatform;
        name: string;
        status: 'CONNECTED' | 'EXPIRED';
        currency: string;
      }[];
      spendingLimitSet: boolean;
      connectUrl: string;
    };

@Injectable()
export class SetupStatusTool implements AgentToolInterface {
  constructor(
    private _integrationService: IntegrationService,
    private _brandHubService: BrandHubService,
    private _adsAccountsService: AdsAccountsService,
    private _adsService: AdsService,
    private _adsProviderManager: AdsProviderManager
  ) {}
  name = 'setupStatusTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'setupStatusTool',
      mcp: {
        annotations: {
          title: 'Setup Status',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Get what the organization still has to configure: the brand, the channels and the ad accounts, and the next step.
Call it at the start of each conversation, and onboard only what is missing, in this order: brand, channels, ad accounts.
"nextStep" is the first thing missing ("done" when nothing is). Ad accounts can only be connected by an admin of the organization, "needs_admin" means this connection cannot see them: it never blocks "nextStep", mention once that an admin can connect them and do not insist.
Ad accounts are optional: do not push them on an organization that does not want to run ads.
`,
      inputSchema: z.object({}),
      outputSchema: z.object({
        brand: z.object({
          complete: z.boolean(),
          parts: z.array(
            z.object({
              key: z.string(),
              filled: z.boolean(),
              required: z.boolean(),
            })
          ),
          editUrl: z.string(),
        }),
        channels: z.object({
          count: z.number(),
          items: z.array(
            z.object({
              name: z.string(),
              platform: z.string(),
              disabled: z.boolean(),
              refreshNeeded: z.boolean(),
            })
          ),
        }),
        adAccounts: z.union([
          z.object({ state: z.literal('not_available') }),
          z.object({ state: z.literal('needs_admin') }),
          z.object({
            state: z.literal('ok'),
            accounts: z.array(
              z.object({
                platform: z.string(),
                name: z.string(),
                status: z.string(),
                currency: z.string(),
              })
            ),
            spendingLimitSet: z.boolean(),
            connectUrl: z.string(),
          }),
        ]),
        nextStep: z.enum(['brand', 'channels', 'ad_accounts', 'done']),
        docsUrl: z.string(),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const { organizationId, userId } = toolSession(context);
        const frontend = process.env.FRONTEND_URL;

        const [brand, integrations] = await Promise.all([
          this._brandHubService.completeness(organizationId),
          this._integrationService.getIntegrationsList(organizationId),
        ]);
        const channels = {
          count: integrations.length,
          items: integrations.map((p) => ({
            name: p.customName || p.name,
            platform: p.providerIdentifier,
            disabled: p.disabled,
            refreshNeeded: p.refreshNeeded,
          })),
        };

        let adAccounts: AdAccountsStatus = { state: 'not_available' };
        if (this._adsProviderManager.list().some((p) => p.available())) {
          // a missing user means fewer rights
          const view = userId
            ? await this._adsAccountsService.forOrganization(
                userId,
                organizationId
              )
            : null;
          if (!view) {
            adAccounts = { state: 'needs_admin' };
          } else {
            const [limit] = await this._adsService.limits(userId!, [
              organizationId,
            ]);
            adAccounts = {
              state: 'ok',
              accounts: view.accounts,
              spendingLimitSet: limit?.limitCents != null,
              connectUrl: `${frontend}/ads/connections`,
            };
          }
        }

        // only an admin who can connect one is asked for it: needs_admin and
        // not_available never block the setup
        const adAccountsPending =
          adAccounts.state === 'ok' &&
          !adAccounts.accounts.some((a) => a.status === 'CONNECTED');

        return {
          brand: {
            complete: brand.complete,
            parts: brand.parts,
            editUrl: `${frontend}/brand`,
          },
          channels,
          adAccounts,
          nextStep: !brand.complete
            ? ('brand' as const)
            : !channels.count
            ? ('channels' as const)
            : adAccountsPending
            ? ('ad_accounts' as const)
            : ('done' as const),
          docsUrl: `${frontend}/help/mcp`,
        };
      },
    });
  }
}

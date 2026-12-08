import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import {
  brandInput,
  brandRefusal,
  brandWriter,
} from '@gitroom/nestjs-libraries/chat/brand.write';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import {
  BrandAudienceDto,
  MAX_AUDIENCE_INTEREST_LENGTH,
  MAX_AUDIENCE_INTERESTS,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.audience.dto';
import {
  AD_AGE_MAX,
  AD_AGE_MIN,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

@Injectable()
export class BrandAudienceWriteTool implements AgentToolInterface {
  constructor(private _brandHubService: BrandHubService) {}
  name = 'brandAudienceWriteTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'brandAudienceWriteTool',
      mcp: {
        annotations: {
          title: 'Write Brand Audience',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Save the Audience of the organization in the Brand Hub: the age range and the interests of the people the brand talks to.
A field left out keeps its current value. "interests" replaces the whole list, so send every interest to keep.
Show the client the audience and get their agreement before saving it.
Only a member with the Brand Editor right can save it. The result is { saved } with the Audience as stored, or { error } explaining why nothing was saved.
`,
      inputSchema: z.object({
        ageMin: z
          .number()
          .int()
          .nullable()
          .optional()
          .describe(
            `Minimum age, ${AD_AGE_MIN} to ${AD_AGE_MAX}. Set both ages or clear both with null.`
          ),
        ageMax: z
          .number()
          .int()
          .nullable()
          .optional()
          .describe(
            `Maximum age, ${AD_AGE_MIN} to ${AD_AGE_MAX}, not below the minimum age.`
          ),
        interests: z
          .array(z.string())
          .optional()
          .describe(
            `Every interest of the audience, at most ${MAX_AUDIENCE_INTERESTS}, each at most ${MAX_AUDIENCE_INTEREST_LENGTH} characters.`
          ),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const writer = brandWriter(context);
        if ('error' in writer) {
          return writer;
        }

        const { audience } = await this._brandHubService.getBrandDna(
          writer.organizationId
        );
        const input = await brandInput(BrandAudienceDto, {
          ageMin:
            inputData.ageMin !== undefined ? inputData.ageMin : audience.ageMin,
          ageMax:
            inputData.ageMax !== undefined ? inputData.ageMax : audience.ageMax,
          interests: inputData.interests ?? audience.interests,
        });
        if ('error' in input) {
          return input;
        }

        try {
          const dna = await this._brandHubService.saveAudience(
            writer.organizationId,
            writer.userId,
            input.body
          );
          return { saved: dna.audience };
        } catch (err) {
          return brandRefusal(err);
        }
      },
    });
  }
}

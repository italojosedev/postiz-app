import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';
import {
  brandRefusal,
  brandWriter,
} from '@gitroom/nestjs-libraries/chat/brand.write';
import { BrandHubService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import {
  COLOR_ROLES,
  FONT_CATALOG,
  FONT_ROLES,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';

const color = z
  .string()
  .nullable()
  .optional()
  .describe('Hex color with 6 digits, like #D82D7E. null clears it.');

const font = z
  .object({
    family: z.string().describe('A family of the font list'),
    weight: z.number().int().describe('A weight that family comes in'),
  })
  .nullable()
  .optional()
  .describe('null clears it');

@Injectable()
export class BrandVisualIdentityWriteTool implements AgentToolInterface {
  constructor(private _brandHubService: BrandHubService) {}
  name = 'brandVisualIdentityWriteTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'brandVisualIdentityWriteTool',
      mcp: {
        annotations: {
          title: 'Write Brand Colors and Fonts',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Save the colors and fonts of the organization's Visual Identity in the Brand Hub.
A color or font role left out keeps its current value, null clears it.
Fonts come only from this list (family: weights): ${FONT_CATALOG.map(
        (entry) => `${entry.family}: ${entry.weights.join('/')}`
      ).join(', ')}.
Logos and graphic elements cannot be changed here and are kept as they are: the client uploads them in the Brand Hub at ${
        process.env.FRONTEND_URL
      }/brand.
Show the client the colors and fonts and get their agreement before saving them.
Only a member with the Brand Editor right can save them. The result is { saved } with the colors and fonts as stored, or { error } explaining why nothing was saved.
`,
      inputSchema: z.object({
        colors: z
          .object({
            primary: color,
            secondary: color,
            accent: color,
            background: color,
            surface: color,
            text: color,
          })
          .optional(),
        fonts: z
          .object({
            headings: font,
            body: font,
          })
          .optional(),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const writer = brandWriter(context);
        if ('error' in writer) {
          return writer;
        }

        // The kit the Brand Hub screen sends, from the stored one: the same
        // elements and no file, so the logos and elements stay
        const { visualIdentity } = await this._brandHubService.getBrandDna(
          writer.organizationId
        );
        const colors: Record<string, string | null | undefined> =
          inputData.colors || {};
        const fonts: Record<string, unknown> = inputData.fonts || {};
        const kit = {
          colors: Object.fromEntries(
            COLOR_ROLES.map((role) => [
              role,
              colors[role] !== undefined
                ? colors[role]
                : visualIdentity.colors[role],
            ])
          ),
          fonts: Object.fromEntries(
            FONT_ROLES.map((role) => [
              role,
              fonts[role] !== undefined
                ? fonts[role]
                : visualIdentity.fonts[role],
            ])
          ),
          elements: visualIdentity.elements.map(({ id, name }) => ({
            id,
            name,
          })),
          clear: [] as string[],
        };

        try {
          const dna = await this._brandHubService.saveVisualIdentity(
            writer.organizationId,
            writer.userId,
            JSON.stringify(kit),
            []
          );
          return {
            saved: {
              colors: dna.visualIdentity.colors,
              fonts: dna.visualIdentity.fonts,
              updatedAt: dna.visualIdentity.updatedAt,
              updatedBy: dna.visualIdentity.updatedBy,
            },
          };
        } catch (err) {
          return brandRefusal(err);
        }
      },
    });
  }
}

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
import { BrandDocumentDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.document.dto';

@Injectable()
export class BrandPositioningWriteTool implements AgentToolInterface {
  constructor(private _brandHubService: BrandHubService) {}
  name = 'brandPositioningWriteTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'brandPositioningWriteTool',
      mcp: {
        annotations: {
          title: 'Write Brand Positioning',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Save the Positioning of the organization in the Brand Hub: what the brand offers, for whom, and why it is different from the alternatives, as Markdown.
It replaces the whole document. To change part of it, read the current text with brandContextTool first and send the whole new version.
Show the client the text and get their agreement before saving it.
Only a member with the Brand Editor right can save it. The result is { saved } with the Positioning as stored, or { error } explaining why nothing was saved.
`,
      inputSchema: z.object({
        markdown: z
          .string()
          .describe(
            'The whole Positioning document in Markdown, at most 20,000 characters. An empty text clears it.'
          ),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const writer = brandWriter(context);
        if ('error' in writer) {
          return writer;
        }

        const input = await brandInput(BrandDocumentDto, {
          markdown: inputData.markdown,
        });
        if ('error' in input) {
          return input;
        }

        try {
          const dna = await this._brandHubService.savePositioning(
            writer.organizationId,
            writer.userId,
            input.body.markdown
          );
          return { saved: dna.positioning };
        } catch (err) {
          return brandRefusal(err);
        }
      },
    });
  }
}

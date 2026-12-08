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
  CreateProductDto,
  MAX_PRODUCTS,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';

@Injectable()
export class BrandProductWriteTool implements AgentToolInterface {
  constructor(private _brandHubService: BrandHubService) {}
  name = 'brandProductWriteTool';
  destructive = true;
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'brandProductWriteTool',
      mcp: {
        annotations: {
          title: 'Write Brand Product',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      description: `
Create or update a product of the organization in the Brand Hub. Active products are part of the brand context used to write posts.
Without "id" it creates a product (active unless "active" is false), at most ${MAX_PRODUCTS} per organization.
With the "id" of an existing product it replaces its name, description and value proposition, so send them all (a description left out is cleared); "landingUrl" left out keeps the stored page, and "active" is changed only when given.
Product images cannot be added here: the client uploads them in the Brand Hub.
Show the client the product and get their agreement before saving it.
Only a member with the Brand Editor right can save it. The result is { saved } with the product as stored, or { error } explaining why nothing was saved, except when an update saved the fields but could not change "active": then the error says so.
`,
      inputSchema: z.object({
        id: z
          .string()
          .optional()
          .describe('The id of the product to update, left out to create one'),
        name: z
          .string()
          .describe(
            'One line, at most 100 characters, unique in the organization'
          ),
        description: z
          .string()
          .optional()
          .describe('One paragraph, at most 500 characters'),
        valueProposition: z
          .string()
          .describe(
            'Markdown, at most 4,000 characters, naming at least one pain the product solves'
          ),
        landingUrl: z
          .string()
          .nullable()
          .optional()
          .describe('The https:// page of the product, null clears it'),
        active: z.boolean().optional(),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const writer = brandWriter(context);
        if ('error' in writer) {
          return writer;
        }

        const { id, ...fields } = inputData;
        const input = await brandInput(CreateProductDto, fields);
        if ('error' in input) {
          return input;
        }

        const { organizationId, userId } = writer;
        let product;
        try {
          if (!id) {
            return {
              saved: await this._brandHubService.createProduct(
                organizationId,
                userId,
                input.body
              ),
            };
          }

          product = await this._brandHubService.updateProduct(
            organizationId,
            userId,
            id,
            input.body
          );
        } catch (err) {
          return brandRefusal(err);
        }

        if (input.body.active === undefined) {
          return { saved: product };
        }

        // a second write: the fields above are already saved
        try {
          return {
            saved: await this._brandHubService.setProductActive(
              organizationId,
              userId,
              id,
              input.body.active
            ),
          };
        } catch (err) {
          const { error } = brandRefusal(err);
          return {
            error: `The name, description and value proposition of the product were saved, but it was not ${
              input.body.active ? 'activated' : 'deactivated'
            }: ${error}`,
          };
        }
      },
    });
  }
}

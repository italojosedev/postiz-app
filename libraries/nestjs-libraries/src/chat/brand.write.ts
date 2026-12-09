import { HttpException } from '@nestjs/common';
import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { toolSession } from '@gitroom/nestjs-libraries/chat/auth.context';
import {
  KitError,
  shapeErrors,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';

// What the brand writing tools share. The Brand Editor right is checked by
// BrandHubService on every save, never here

// The user who writes the brand. An API key connection has none, and a
// missing user never writes
export const brandWriter = (
  context: any
): { organizationId: string; userId: string } | { error: string } => {
  const { organizationId, userId } = toolSession(context);
  if (!userId) {
    return {
      error: `Writing the brand needs a Postiz user: connect with an OAuth connection (not an API key), or edit it in the Brand Hub at ${process.env.FRONTEND_URL}/brand. A self-hosted Postiz connected through Postiz Cloud edits the brand in the app.`,
    };
  }

  return { organizationId, userId };
};

// Errors as path: message, the way the Brand Hub screen lists them
const listErrors = (errors: KitError[]) =>
  errors.map((error) => `${error.path}: ${error.message}`).join('; ');

// The input as the DTO of the Brand Hub route, with its @Transform applied,
// or the messages of the DTO
export const brandInput = async <T extends object>(
  dto: ClassConstructor<T>,
  input: unknown
): Promise<{ body: T } | { error: string }> => {
  const body = plainToInstance(dto, input);
  const errors = shapeErrors(await validate(body));
  return errors.length ? { error: listErrors(errors) } : { body };
};

// A refusal of BrandHubService (not a Brand Editor, a kit or product check,
// the export cap) is told to Claude, anything else is a failure
export const brandRefusal = (err: unknown) => {
  if (!(err instanceof HttpException)) {
    throw err;
  }

  if (err.getStatus() === 403) {
    return {
      error: `This Postiz user does not have the Brand Editor right in this organization. An admin can grant it in the Brand Hub (Brand Editors) at ${process.env.FRONTEND_URL}/brand, or an admin can make the change.`,
    };
  }

  const response = err.getResponse() as { errors?: KitError[] };

  return {
    error:
      Array.isArray(response?.errors) && response.errors.length
        ? `${err.message}: ${listErrors(response.errors)}`
        : err.message,
  };
};

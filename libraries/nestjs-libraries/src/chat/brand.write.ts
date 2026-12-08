import { HttpException } from '@nestjs/common';
import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { toolSession } from '@gitroom/nestjs-libraries/chat/auth.context';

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
      error: `Writing the brand needs a Postiz user: connect Claude with the OAuth connector (Settings > Connectors > add custom connector) or edit it in the Brand Hub at ${process.env.FRONTEND_URL}/brand.`,
    };
  }

  return { organizationId, userId };
};

// class-validator messages with their property path, like name or colors.primary
const messages = (errors: ValidationError[], parent = ''): string[] =>
  errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    return [
      ...Object.values(error.constraints || {}).map(
        (message) => `${path}: ${message}`
      ),
      ...messages(error.children || [], path),
    ];
  });

// The input as the DTO of the Brand Hub route, with its @Transform applied,
// or every message of the DTO
export const brandInput = async <T extends object>(
  dto: ClassConstructor<T>,
  input: unknown
): Promise<{ body: T } | { error: string }> => {
  const body = plainToInstance(dto, input);
  const errors = messages(await validate(body));
  return errors.length ? { error: errors.join('; ') } : { body };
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

  const response = err.getResponse() as {
    errors?: { path: string; message: string }[];
  };
  const errors = Array.isArray(response?.errors)
    ? response.errors.map((error) => `${error.path}: ${error.message}`)
    : [];

  return {
    error: errors.length ? `${err.message}: ${errors.join('; ')}` : err.message,
  };
};

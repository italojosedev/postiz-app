import { HttpException } from '@nestjs/common';
import { ClassConstructor, plainToInstance } from 'class-transformer';
import { ValidationError, validate } from 'class-validator';
import { toolSession } from '@gitroom/nestjs-libraries/chat/auth.context';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';

// What the Sales tools share. Every one starts with checkAuth and salesActor,
// and passes the session organization to the services, never an id from the
// input

// The user who works in Sales: an active member of the session organization,
// with Sales on for it. An API key connection has no user
export const salesActor = async (
  context: any,
  organizationService: Pick<OrganizationService, 'getOrgsByUserId'>
): Promise<{ organizationId: string; userId: string } | { error: string }> => {
  const { organizationId, userId } = toolSession(context);
  if (!userId) {
    return {
      error: `Sales needs a Postiz user: connect with OAuth (not an API key), or use Sales in the app at ${process.env.FRONTEND_URL}/sales.`,
    };
  }

  const organizations = await organizationService.getOrgsByUserId(userId);
  const organization = organizations.find(({ id }) => id === organizationId);
  if (!organization?.users?.[0] || organization.users[0].disabled) {
    return {
      error: 'This Postiz user is not an active member of this organization.',
    };
  }

  if (process.env.STRIPE_PUBLISHABLE_KEY && !organization.salesEnabled) {
    return { error: 'Sales is not enabled for this organization.' };
  }

  return { organizationId, userId };
};

// Errors as property: message, with the nested ones flattened
const listErrors = (errors: ValidationError[], parent = ''): string[] =>
  errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    return [
      ...Object.values(error.constraints ?? {}).map(
        (message) => `${path}: ${message}`
      ),
      ...listErrors(error.children ?? [], path),
    ];
  });

// The input as the DTO of the Sales route, with its @Transform applied, or the
// messages of the DTO
export const salesInput = async <T extends object>(
  dto: ClassConstructor<T>,
  input: unknown
): Promise<{ body: T } | { error: string }> => {
  const body = plainToInstance(dto, input);
  const errors = listErrors(await validate(body));
  return errors.length ? { error: errors.join('; ') } : { body };
};

// A refusal of a Sales service (not found, a rule of the stage) is told to
// Claude, anything else is a failure
export const salesRefusal = (err: unknown): { error: string } => {
  if (!(err instanceof HttpException)) {
    throw err;
  }

  return { error: err.message };
};

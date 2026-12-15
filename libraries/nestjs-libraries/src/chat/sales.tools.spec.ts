import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContext } from '@mastra/core/request-context';
import { toolList } from '@gitroom/nestjs-libraries/chat/tools/tool.list';
import { SalesContextTool } from '@gitroom/nestjs-libraries/chat/tools/sales.context.tool';
import { salesInput } from '@gitroom/nestjs-libraries/chat/sales.tools';
import { SalesNoteDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.deal.dto';

const NO_USER =
  'Sales needs a Postiz user: connect with OAuth (not an API key), or use Sales in the app at https://app.test/sales.';
const NOT_MEMBER =
  'This Postiz user is not an active member of this organization.';
const SALES_OFF = 'Sales is not enabled for this organization.';

// what the MCP session hands the tool: the Organization, and the user of an
// OAuth connection (an API key has none)
const call = (
  tool: any,
  input: Record<string, unknown>,
  { user, org = 'org1' }: { user?: string; org?: string } = {}
) => {
  const requestContext = new RequestContext();
  requestContext.set('organization', JSON.stringify({ id: org }));
  if (user) {
    requestContext.set('user', user);
  }
  return tool.execute(input, { requestContext });
};

const orgOf = (over: Record<string, unknown> = {}) => ({
  id: 'org1',
  salesEnabled: true,
  users: [{ disabled: false, role: 'USER' }],
  ...over,
});

describe('sales tools access', () => {
  const stripeKey = process.env.STRIPE_PUBLISHABLE_KEY;
  let organizations: any;
  let sales: any;
  let sequences: any;
  let mailboxes: any;
  let context: any;

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.test';
    delete process.env.STRIPE_PUBLISHABLE_KEY;
    organizations = {
      getOrgsByUserId: vi.fn().mockResolvedValue([orgOf()]),
    };
    sales = {
      members: vi
        .fn()
        .mockResolvedValue([{ id: 'u1', name: 'Bea', picture: 'x.png' }]),
      plans: vi.fn().mockResolvedValue([
        {
          id: 'p1',
          name: 'Q1',
          preset: null,
          period: 'QUARTER',
          goalCents: 100000,
          currency: 'BRL',
          actual: { contacts: 3, replies: 1, meetings: 0, proposals: 0, won: 0 },
        },
      ]),
    };
    sequences = {
      sequences: vi.fn().mockResolvedValue([
        {
          id: 's1',
          name: 'Intro',
          locale: 'pt',
          planId: null,
          steps: 3,
          activeEnrollments: 2,
          replies: 1,
        },
      ]),
    };
    mailboxes = {
      mailboxes: vi.fn().mockResolvedValue([
        {
          id: 'm1',
          address: 'a@b.com',
          fromName: 'Bea',
          hosts: { smtpHost: 'smtp.b.com', smtpPort: 587 },
          dailyCap: 30,
          sentToday: 4,
          status: 'ACTIVE',
          dns: { spf: true },
          dkimSelector: 'sel',
        },
      ]),
    };
    context = new SalesContextTool(
      organizations,
      sales,
      sequences,
      mailboxes
    ).run();
  });

  afterEach(() => {
    if (stripeKey === undefined) {
      delete process.env.STRIPE_PUBLISHABLE_KEY;
    } else {
      process.env.STRIPE_PUBLISHABLE_KEY = stripeKey;
    }
  });

  it('registers the context tool as a read-only tool', () => {
    expect(toolList).toContain(SalesContextTool);
    const tool = new SalesContextTool(
      organizations,
      sales,
      sequences,
      mailboxes
    );
    expect(tool.optionalOnSelfHosted).toBe(true);
    expect((tool as any).destructive).toBeUndefined();
    expect((context as any).mcp.annotations.readOnlyHint).toBe(true);
  });

  it('an API key connection is refused', async () => {
    const result = await call(context, {});

    expect(result.output.errors).toBe(NO_USER);
    expect(organizations.getOrgsByUserId).not.toHaveBeenCalled();
  });

  it('a non-member is refused', async () => {
    organizations.getOrgsByUserId.mockResolvedValue([orgOf({ id: 'other' })]);

    const result = await call(context, {}, { user: 'u1' });

    expect(result.output.errors).toBe(NOT_MEMBER);
    expect(sales.members).not.toHaveBeenCalled();
  });

  it('a disabled member is refused', async () => {
    organizations.getOrgsByUserId.mockResolvedValue([
      orgOf({ users: [{ disabled: true, role: 'USER' }] }),
    ]);

    const result = await call(context, {}, { user: 'u1' });

    expect(result.output.errors).toBe(NOT_MEMBER);
    expect(sales.members).not.toHaveBeenCalled();
  });

  it('Sales off is refused only with Stripe on', async () => {
    organizations.getOrgsByUserId.mockResolvedValue([
      orgOf({ salesEnabled: false }),
    ]);

    process.env.STRIPE_PUBLISHABLE_KEY = 'pk';
    const refused = await call(context, {}, { user: 'u1' });
    expect(refused.output.errors).toBe(SALES_OFF);

    delete process.env.STRIPE_PUBLISHABLE_KEY;
    const allowed = await call(context, {}, { user: 'u1' });
    expect(allowed.output.errors).toBeUndefined();
    expect(allowed.output.members).toEqual([{ id: 'u1', name: 'Bea' }]);
  });

  it('a member gets the context of the session organization only', async () => {
    const result = await call(context, {}, { user: 'u1' });

    expect(organizations.getOrgsByUserId).toHaveBeenCalledWith('u1');
    expect(sales.members).toHaveBeenCalledWith('org1');
    expect(sales.plans).toHaveBeenCalledWith('org1');
    expect(sequences.sequences).toHaveBeenCalledWith('org1');
    expect(mailboxes.mailboxes).toHaveBeenCalledWith('org1');
    expect(result.output.plans).toEqual([
      {
        id: 'p1',
        name: 'Q1',
        period: 'QUARTER',
        goalCents: 100000,
        currency: 'BRL',
        actual: { contacts: 3, replies: 1, meetings: 0, proposals: 0, won: 0 },
      },
    ]);
    expect(result.output.sequences).toEqual([
      { id: 's1', name: 'Intro', steps: 3 },
    ]);
    expect(Object.keys(result.output.mailboxes[0]).sort()).toEqual([
      'address',
      'dailyCap',
      'fromName',
      'id',
      'sentToday',
      'status',
    ]);
  });

  it('a member without a name is listed, not an error', async () => {
    sales.members.mockResolvedValue([{ id: 'u2', name: null, picture: null }]);

    const result = await call(context, {}, { user: 'u1' });

    expect(result.output.errors).toBeUndefined();
    expect(result.output.members).toEqual([{ id: 'u2', name: null }]);
  });

  it('salesInput lists DTO errors and never throws', async () => {
    const result: any = await salesInput(SalesNoteDto, { body: '' });

    expect(result.error).toContain('body');
    expect(result.body).toBeUndefined();
  });
});

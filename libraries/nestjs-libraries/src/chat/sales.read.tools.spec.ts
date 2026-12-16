import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { RequestContext } from '@mastra/core/request-context';
import { toolList } from '@gitroom/nestjs-libraries/chat/tools/tool.list';
import { SalesDealsListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deals.list.tool';
import { SalesDealTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.tool';
import { SalesOutboxListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.list.tool';
import { SalesRepliesListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.replies.list.tool';
import { SalesSearchesListTool } from '@gitroom/nestjs-libraries/chat/tools/sales.searches.list.tool';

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

const deal = (id: string) => ({
  id,
  pipeline: 'NEW_BUSINESS',
  stage: 'LEAD',
  winBackStage: null,
  valueCents: null,
  currency: 'BRL',
  owner: { id: 'u1', name: null, picture: null },
  company: { id: 'c1', name: 'Acme', city: null, signals: {} },
  contact: null,
  plan: null,
  fitScore: 70,
  fitParts: { parts: [], disqualified: null },
  engagement: 0,
  nextAction: null,
  nextActionAt: null,
  stageChangedAt: '2026-01-01T00:00:00.000Z',
  stale: false,
  ready: true,
  lostReason: null,
  lostNote: null,
  winBackOf: null,
  reopenedFrom: null,
});

describe('sales read tools', () => {
  let organizations: any;
  let sales: any;
  let outbox: any;
  let replies: any;
  let prospects: any;
  let tools: Record<string, any>;

  beforeEach(() => {
    organizations = {
      getOrgsByUserId: vi.fn().mockResolvedValue([
        {
          id: 'org1',
          salesEnabled: true,
          users: [{ disabled: false, role: 'USER' }],
        },
      ]),
    };
    sales = {
      deals: vi.fn().mockResolvedValue([deal('d1')]),
      deal: vi.fn().mockResolvedValue({ ...deal('d1'), activities: [] }),
      company: vi.fn().mockResolvedValue({ id: 'c1', name: 'Acme' }),
    };
    outbox = {
      outbox: vi.fn().mockResolvedValue({
        groups: [],
        counts: { ready: 0, held: 0, blocked: 0 },
        kpis: { waiting: 0, sentToday: 0, totalCap: 0, repliesToday: 0 },
      }),
    };
    replies = {
      reply: vi.fn().mockResolvedValue({ id: 'r1', kind: 'NEW' }),
      replies: vi.fn().mockResolvedValue([{ id: 'r1', kind: 'NEW' }]),
    };
    prospects = {
      getSearch: vi.fn().mockResolvedValue({ id: 's1', status: 'DONE' }),
      candidates: vi.fn().mockResolvedValue([{ id: 'k1' }]),
      searches: vi.fn().mockResolvedValue([{ id: 's1', status: 'DONE' }]),
    };
    tools = {
      deals: new SalesDealsListTool(organizations, sales).run(),
      deal: new SalesDealTool(organizations, sales).run(),
      outbox: new SalesOutboxListTool(organizations, outbox).run(),
      replies: new SalesRepliesListTool(organizations, replies).run(),
      searches: new SalesSearchesListTool(organizations, prospects).run(),
    };
  });

  it('each read tool refuses an API key', async () => {
    const inputs: Record<string, any> = {
      deals: { pipeline: 'NEW_BUSINESS' },
      deal: { dealId: 'd1' },
      outbox: {},
      replies: {},
      searches: {},
    };
    for (const [name, tool] of Object.entries(tools)) {
      const result = await call(tool, inputs[name]);
      expect(result.output.errors).toContain('Sales needs a Postiz user');
    }
    expect(sales.deals).not.toHaveBeenCalled();
    expect(outbox.outbox).not.toHaveBeenCalled();
  });

  it('deals pass the session org and the DTO, and cap at 50', async () => {
    sales.deals.mockResolvedValue(
      Array.from({ length: 60 }, (_, i) => deal(`d${i}`))
    );

    const result = await call(
      tools.deals,
      { pipeline: 'NEW_BUSINESS', minFit: 50 },
      { user: 'u1' }
    );

    expect(sales.deals).toHaveBeenCalledWith(
      'org1',
      expect.objectContaining({ pipeline: 'NEW_BUSINESS', minFit: 50 })
    );
    expect(result.output.deals).toHaveLength(50);
    expect(result.output.truncated).toBe(true);
    expect(result.output.deals[0].fitParts).toBeUndefined();
    expect(result.output.deals[0].owner.name).toBeNull();
  });

  it('an invalid pipeline is a DTO error, the service is not called', async () => {
    const result = await call(tools.deals, { pipeline: 'NOPE' }, { user: 'u1' });

    expect(result.output.errors).toContain('pipeline');
    expect(sales.deals).not.toHaveBeenCalled();
  });

  it('a deal comes with its company', async () => {
    const result = await call(tools.deal, { dealId: 'd1' }, { user: 'u1' });

    expect(sales.deal).toHaveBeenCalledWith('org1', 'd1');
    expect(sales.company).toHaveBeenCalledWith('org1', 'c1');
    expect(result.output.deal.id).toBe('d1');
    expect(result.output.company.name).toBe('Acme');
  });

  it('a deal of another organization is not found', async () => {
    sales.deal.mockRejectedValue(new HttpException('Deal not found', 404));

    const result = await call(tools.deal, { dealId: 'x' }, { user: 'u1' });

    expect(result.output.errors).toBe('Deal not found');
    expect(sales.company).not.toHaveBeenCalled();
  });

  it('a failure that is not an HttpException is thrown', async () => {
    sales.deal.mockRejectedValue(new Error('db down'));

    await expect(
      call(tools.deal, { dealId: 'x' }, { user: 'u1' })
    ).rejects.toThrow('db down');
  });

  it('the outbox passes the session org and the filter', async () => {
    const result = await call(
      tools.outbox,
      { show: 'ready', sequenceId: 'q1' },
      { user: 'u1' }
    );

    expect(outbox.outbox).toHaveBeenCalledWith(
      'org1',
      expect.objectContaining({ show: 'ready', sequenceId: 'q1' })
    );
    expect(result.output.groups).toEqual([]);
    expect(result.output.truncated).toBe(false);

    const bad = await call(tools.outbox, { show: 'all' }, { user: 'u1' });
    expect(bad.output.errors).toContain('show');
  });

  it('the outbox cuts the e-mails at 50 across the groups and keeps the counts', async () => {
    const item = (id: string) => ({ id });
    const group = (id: string, size: number) => ({
      sequence: { id, name: id },
      items: Array.from({ length: size }, (_, i) => item(`${id}-${i}`)),
    });
    const counts = { ready: 70, held: 0, blocked: 0 };
    outbox.outbox.mockResolvedValue({
      groups: [group('a', 40), group('b', 20), group('c', 10)],
      counts,
      kpis: { waiting: 70 },
    });

    const result = await call(tools.outbox, {}, { user: 'u1' });

    expect(result.output.truncated).toBe(true);
    expect(result.output.groups.map((g: any) => g.items.length)).toEqual([
      40, 10,
    ]);
    expect(result.output.counts).toEqual(counts);
    expect(result.output.kpis).toEqual({ waiting: 70 });
  });

  it('one reply by id, or the list by kind', async () => {
    const one = await call(tools.replies, { replyId: 'r1' }, { user: 'u1' });
    expect(replies.reply).toHaveBeenCalledWith('org1', 'r1');
    expect(replies.replies).not.toHaveBeenCalled();
    expect(one.output.reply.id).toBe('r1');

    const list = await call(
      tools.replies,
      { kind: 'INTERESTED', days: 7 },
      { user: 'u1' }
    );
    expect(replies.replies).toHaveBeenCalledWith('org1', {
      kind: 'INTERESTED',
      days: 7,
    });
    expect(list.output.replies).toHaveLength(1);

    const bad = await call(tools.replies, { kind: 'X' }, { user: 'u1' });
    expect(bad.output.errors).toContain('kind');
  });

  it('a search with its pending candidates by default', async () => {
    const one = await call(tools.searches, { searchId: 's1' }, { user: 'u1' });
    expect(prospects.getSearch).toHaveBeenCalledWith('org1', 's1');
    expect(prospects.candidates).toHaveBeenCalledWith('org1', 's1', 'pending');
    expect(one.output.search.id).toBe('s1');
    expect(one.output.candidates).toHaveLength(1);

    const list = await call(tools.searches, {}, { user: 'u1' });
    expect(prospects.searches).toHaveBeenCalledWith('org1');
    expect(list.output.searches).toHaveLength(1);
  });

  it('no read tool is destructive and each is in toolList', () => {
    for (const Tool of [
      SalesDealsListTool,
      SalesDealTool,
      SalesOutboxListTool,
      SalesRepliesListTool,
      SalesSearchesListTool,
    ]) {
      expect(toolList).toContain(Tool);
    }
    for (const tool of Object.values(tools)) {
      expect(tool.mcp.annotations.readOnlyHint).toBe(true);
      expect(tool.mcp.annotations.destructiveHint).toBe(false);
    }
  });
});

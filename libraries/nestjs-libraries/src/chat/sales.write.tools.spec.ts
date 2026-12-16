import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { RequestContext } from '@mastra/core/request-context';
import { SalesDealUpdateTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.update.tool';
import { SalesDealNoteTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.note.tool';
import { SalesCandidatesReviewTool } from '@gitroom/nestjs-libraries/chat/tools/sales.candidates.review.tool';
import { SalesEnrollTool } from '@gitroom/nestjs-libraries/chat/tools/sales.enroll.tool';
import { SalesOutboxEditTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.edit.tool';
import { SalesReplyTool } from '@gitroom/nestjs-libraries/chat/tools/sales.reply.tool';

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

describe('sales write tools', () => {
  let organizations: any;
  let sales: any;
  let prospects: any;
  let sequences: any;
  let outbox: any;
  let replies: any;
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
      updateDeal: vi.fn().mockResolvedValue({ id: 'd1', valueCents: 5000 }),
      addNote: vi.fn().mockResolvedValue({ id: 'n1' }),
    };
    prospects = {
      accept: vi.fn().mockResolvedValue({ accepted: 2 }),
      discard: vi.fn().mockResolvedValue({ discarded: 2 }),
    };
    sequences = {
      enroll: vi.fn().mockResolvedValue({ enrolled: 1, skipped: [] }),
    };
    outbox = {
      edit: vi.fn().mockResolvedValue({ id: 'm1' }),
      skip: vi.fn().mockResolvedValue({ skipped: 1 }),
    };
    replies = {
      classify: vi.fn().mockResolvedValue({ id: 'r1', kind: 'INTERESTED' }),
      linkToDeal: vi.fn().mockResolvedValue({ id: 'r1', dealId: 'd1' }),
    };
    tools = {
      update: new SalesDealUpdateTool(organizations, sales).run(),
      note: new SalesDealNoteTool(organizations, sales).run(),
      review: new SalesCandidatesReviewTool(organizations, prospects).run(),
      enroll: new SalesEnrollTool(organizations, sequences).run(),
      outbox: new SalesOutboxEditTool(organizations, outbox).run(),
      reply: new SalesReplyTool(organizations, replies).run(),
    };
  });

  it('each write tool refuses an API key and a non-member', async () => {
    const inputs: Record<string, any> = {
      update: { dealId: 'd1', valueCents: 5000 },
      note: { dealId: 'd1', body: 'Called' },
      review: { action: 'accept', ids: ['k1'] },
      enroll: { sequenceId: 's1', dealIds: ['d1'] },
      outbox: { action: 'skip', ids: ['m1'] },
      reply: { replyId: 'r1', action: 'link', dealId: 'd1' },
    };
    for (const [name, tool] of Object.entries(tools)) {
      const result = await call(tool, inputs[name]);
      expect(result.output.errors).toContain('Sales needs a Postiz user');
    }

    organizations.getOrgsByUserId.mockResolvedValue([
      { id: 'org1', salesEnabled: true, users: [] },
    ]);
    for (const [name, tool] of Object.entries(tools)) {
      const result = await call(tool, inputs[name], { user: 'u1' });
      expect(result.output.errors).toContain('not an active member');
    }

    expect(sales.updateDeal).not.toHaveBeenCalled();
    expect(sales.addNote).not.toHaveBeenCalled();
    expect(prospects.accept).not.toHaveBeenCalled();
    expect(sequences.enroll).not.toHaveBeenCalled();
    expect(outbox.skip).not.toHaveBeenCalled();
    expect(replies.linkToDeal).not.toHaveBeenCalled();
  });

  it('update and note pass the session org and user', async () => {
    const updated = await call(
      tools.update,
      { dealId: 'd1', valueCents: 5000 },
      { user: 'u1' }
    );
    expect(updated.output.errors).toBeUndefined();
    expect(sales.updateDeal).toHaveBeenCalledWith('org1', 'u1', 'd1', {
      valueCents: 5000,
    });

    await call(tools.note, { dealId: 'd1', body: ' Called ' }, { user: 'u1' });
    expect(sales.addNote).toHaveBeenCalledWith(
      'org1',
      'u1',
      'd1',
      expect.objectContaining({ body: 'Called' })
    );
  });

  it('an action without its fields is a DTO error', async () => {
    const edit = await call(
      tools.outbox,
      { action: 'edit', id: 'm1', body: 'Hello' },
      { user: 'u1' }
    );
    expect(edit.output.errors).toContain('subject:');
    expect(outbox.edit).not.toHaveBeenCalled();

    const classify = await call(
      tools.reply,
      { replyId: 'r1', action: 'classify', kind: 'OPT_OUT' },
      { user: 'u1' }
    );
    expect(classify.output.errors).toContain('kind:');
    expect(replies.classify).not.toHaveBeenCalled();
  });

  it('accept and discard call their own service method', async () => {
    await call(
      tools.review,
      { action: 'accept', ids: ['k1', 'k2'], planId: 'p1' },
      { user: 'u1' }
    );
    expect(prospects.accept).toHaveBeenCalledWith(
      'org1',
      'u1',
      expect.objectContaining({ ids: ['k1', 'k2'], planId: 'p1' })
    );
    expect(prospects.discard).not.toHaveBeenCalled();

    await call(
      tools.review,
      { action: 'discard', ids: ['k3'], reason: 'Not a fit' },
      { user: 'u1' }
    );
    expect(prospects.discard).toHaveBeenCalledWith(
      'org1',
      'u1',
      expect.objectContaining({ ids: ['k3'], reason: 'Not a fit' })
    );
    expect(prospects.accept).toHaveBeenCalledTimes(1);
  });

  it('edit, skip, classify and link call their own service method', async () => {
    await call(
      tools.outbox,
      { action: 'edit', id: 'm1', subject: 'Hi', body: 'Hello' },
      { user: 'u1' }
    );
    expect(outbox.edit).toHaveBeenCalledWith(
      'org1',
      'u1',
      'm1',
      expect.objectContaining({ subject: 'Hi', body: 'Hello' })
    );

    await call(
      tools.outbox,
      { action: 'skip', ids: ['m1', 'm2'] },
      { user: 'u1' }
    );
    expect(outbox.skip).toHaveBeenCalledWith('org1', 'u1', ['m1', 'm2']);

    await call(
      tools.reply,
      { replyId: 'r1', action: 'classify', kind: 'INTERESTED' },
      { user: 'u1' }
    );
    expect(replies.classify).toHaveBeenCalledWith(
      'org1',
      'u1',
      'r1',
      'INTERESTED'
    );

    await call(
      tools.reply,
      { replyId: 'r1', action: 'link', dealId: 'd1' },
      { user: 'u1' }
    );
    expect(replies.linkToDeal).toHaveBeenCalledWith('org1', 'u1', 'r1', 'd1');
  });

  it('enroll passes the DTO as is', async () => {
    const result = await call(
      tools.enroll,
      { sequenceId: 's1', dealIds: ['d1', 'd2'], mailboxId: 'mb1' },
      { user: 'u1' }
    );
    expect(result.output.errors).toBeUndefined();
    expect(sequences.enroll).toHaveBeenCalledWith(
      'org1',
      'u1',
      expect.objectContaining({
        sequenceId: 's1',
        dealIds: ['d1', 'd2'],
        mailboxId: 'mb1',
      })
    );

    const empty = await call(
      tools.enroll,
      { sequenceId: 's1', dealIds: [] },
      { user: 'u1' }
    );
    expect(empty.output.errors).toContain('dealIds:');
  });

  it('a service refusal comes back as errors', async () => {
    sales.updateDeal.mockRejectedValue(
      new HttpException('The deal is closed', 409)
    );

    const result = await call(
      tools.update,
      { dealId: 'd1', valueCents: 5000 },
      { user: 'u1' }
    );
    expect(result.output.errors).toBe('The deal is closed');

    sales.updateDeal.mockRejectedValue(new Error('boom'));
    await expect(
      call(tools.update, { dealId: 'd1', valueCents: 5000 }, { user: 'u1' })
    ).rejects.toThrow('boom');
  });

  it('the six tools are destructive', () => {
    for (const tool of Object.values(tools)) {
      expect(tool.mcp.annotations).toMatchObject({
        destructiveHint: true,
        readOnlyHint: false,
      });
    }
  });
});

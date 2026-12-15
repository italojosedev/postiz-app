import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { RequestContext } from '@mastra/core/request-context';
import { McpConfirmationService } from '@gitroom/nestjs-libraries/chat/mcp.confirmation.service';
import { SalesOutboxApproveTool } from '@gitroom/nestjs-libraries/chat/tools/sales.outbox.approve.tool';
import { SalesDealStageTool } from '@gitroom/nestjs-libraries/chat/tools/sales.deal.stage.tool';

const call = (
  tool: any,
  input: Record<string, unknown>,
  {
    user = 'u1',
    org = 'org1',
    ui,
  }: { user?: string; org?: string; ui?: string } = {}
) => {
  const requestContext = new RequestContext();
  requestContext.set('organization', JSON.stringify({ id: org }));
  requestContext.set('user', user);
  if (ui) {
    requestContext.set('ui', ui);
  }
  return tool.execute(input, { requestContext });
};

const email = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  status: 'WAITING_APPROVAL',
  state: 'READY',
  reason: null,
  missing: [],
  sequence: 'Padaria',
  position: 1,
  dayOffset: 0,
  asReply: false,
  toEmail: `${id}@padaria.test`,
  subject: `Subject ${id}`,
  body: `Body ${id}`,
  edited: false,
  dueAt: null,
  approvedAt: null,
  contact: { name: 'Ana' },
  company: { name: 'Padaria Central' },
  source: 'CNPJ',
  legalBasis: 'LEGITIMATE_INTEREST',
  mailbox: { id: 'mb1', address: 'vendas@postiz.test' },
  ...over,
});

describe('sales confirmed tools', () => {
  let organizations: any;
  let sales: any;
  let outbox: any;
  let emails: any[];
  let approve: any;
  let stage: any;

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
    emails = [email('m1'), email('m2')];
    outbox = {
      outbox: vi.fn().mockImplementation(async () => ({
        groups: [{ sequence: 'Padaria', items: emails }],
        counts: {},
        kpis: {},
      })),
      approve: vi
        .fn()
        .mockResolvedValue({ approved: 2, blocked: 0, skipped: 0 }),
    };
    sales = {
      deal: vi.fn().mockResolvedValue({
        id: 'd1',
        pipeline: 'NEW_BUSINESS',
        stage: 'NEGOTIATION',
        winBackStage: null,
        valueCents: null,
        currency: 'BRL',
        company: { name: 'Padaria Central' },
      }),
      moveStage: vi.fn().mockResolvedValue({ id: 'd1', stage: 'MEETING' }),
    };
    const confirmation = new McpConfirmationService();
    approve = new SalesOutboxApproveTool(
      organizations,
      outbox,
      confirmation
    ).run();
    stage = new SalesDealStageTool(organizations, sales, confirmation).run();
  });

  describe('salesOutboxApproveTool', () => {
    it('approve without a token previews and approves nothing', async () => {
      const { output } = await call(approve, { ids: ['m1', 'm2'] });

      expect(outbox.approve).not.toHaveBeenCalled();
      expect(output.confirmation.token).toBeTruthy();
      expect(output.confirmation.preview.emails).toHaveLength(2);
      expect(output.confirmation.preview.emails[0]).toMatchObject({
        id: 'm1',
        toEmail: 'm1@padaria.test',
        subject: 'Subject m1',
        body: 'Body m1',
        contact: { name: 'Ana' },
        company: { name: 'Padaria Central' },
        mailbox: { address: 'vendas@postiz.test' },
      });
      expect(output.confirmation.preview.willBeSkipped).toEqual([]);
    });

    it('approve with the token approves once', async () => {
      const { output: preview } = await call(approve, { ids: ['m1', 'm2'] });
      const input = {
        ids: ['m1', 'm2'],
        confirmationToken: preview.confirmation.token,
      };

      const { output } = await call(approve, input);
      expect(output).toEqual({ approved: 2, blocked: 0, skipped: 0 });
      expect(outbox.approve).toHaveBeenCalledWith('org1', 'u1', ['m1', 'm2']);

      const again = await call(approve, input);
      expect(again.output.errors).toContain('confirmation token is invalid');
      expect(outbox.approve).toHaveBeenCalledTimes(1);
    });

    it('an edit after the preview invalidates the token', async () => {
      const { output: preview } = await call(approve, { ids: ['m1'] });
      emails[0] = email('m1', { body: 'Changed after the preview' });

      const { output } = await call(approve, {
        ids: ['m1'],
        confirmationToken: preview.confirmation.token,
      });

      expect(output.errors).toContain('an e-mail changed since the preview');
      expect(outbox.approve).not.toHaveBeenCalled();
    });

    it('a changed recipient invalidates the token', async () => {
      const { output: preview } = await call(approve, { ids: ['m1'] });
      emails[0] = email('m1', { toEmail: 'someone@else.test' });

      const { output } = await call(approve, {
        ids: ['m1'],
        confirmationToken: preview.confirmation.token,
      });

      expect(output.errors).toContain('invalid');
      expect(outbox.approve).not.toHaveBeenCalled();
    });

    it('an e-mail that became approvable after the preview invalidates the token', async () => {
      emails[1] = email('m2', { missing: ['subject'] });
      const { output: preview } = await call(approve, { ids: ['m1', 'm2'] });
      expect(preview.confirmation.preview.willBeSkipped).toEqual(['m2']);
      emails[1] = email('m2');

      const { output } = await call(approve, {
        ids: ['m1', 'm2'],
        confirmationToken: preview.confirmation.token,
      });

      expect(output.errors).toContain('invalid');
      expect(outbox.approve).not.toHaveBeenCalled();
    });

    it('more than 20 ids is refused', async () => {
      const ids = Array.from({ length: 21 }, (_, i) => `m${i}`);
      const { output } = await call(approve, { ids });

      expect(output.errors).toContain('ids');
      expect(output.confirmation).toBeUndefined();
      expect(outbox.outbox).not.toHaveBeenCalled();
    });

    it('approving ids of another organization only lists them as skipped', async () => {
      const { output } = await call(approve, { ids: ['m1', 'other-org'] });

      expect(output.confirmation.preview.emails.map((e: any) => e.id)).toEqual([
        'm1',
      ]);
      expect(output.confirmation.preview.willBeSkipped).toEqual(['other-org']);
      expect(outbox.outbox).toHaveBeenCalledWith('org1', {});
    });

    it('skips what is not waiting for approval or has something missing', async () => {
      emails = [
        email('m1'),
        email('m2', { status: 'APPROVED' }),
        email('m3', { missing: ['mailbox'] }),
      ];
      const { output } = await call(approve, { ids: ['m1', 'm2', 'm3'] });

      expect(output.confirmation.preview.emails).toHaveLength(1);
      expect(output.confirmation.preview.willBeSkipped).toEqual(['m2', 'm3']);
    });

    it('the in-app chat needs the token too', async () => {
      const { output } = await call(approve, { ids: ['m1'] }, { ui: 'true' });

      expect(output.confirmation.token).toBeTruthy();
      expect(outbox.approve).not.toHaveBeenCalled();
    });

    it('a token of another user or action is refused', async () => {
      const { output: preview } = await call(approve, { ids: ['m1'] });

      const other = await call(
        approve,
        { ids: ['m1'], confirmationToken: preview.confirmation.token },
        { user: 'u2' }
      );
      expect(other.output.errors).toContain('invalid');

      const { output: closing } = await call(stage, {
        dealId: 'd1',
        from: 'NEGOTIATION',
        to: 'WON',
      });
      const wrongAction = await call(approve, {
        ids: ['m1'],
        confirmationToken: closing.confirmation.token,
      });
      expect(wrongAction.output.errors).toContain('invalid');
      expect(outbox.approve).not.toHaveBeenCalled();
    });
  });

  describe('salesDealStageTool', () => {
    it('moving to an open stage needs no token', async () => {
      const { output } = await call(stage, {
        dealId: 'd1',
        from: 'NEGOTIATION',
        to: 'MEETING',
      });

      expect(output.deal).toEqual({ id: 'd1', stage: 'MEETING' });
      expect(sales.moveStage).toHaveBeenCalledWith(
        'org1',
        'u1',
        'd1',
        expect.objectContaining({ from: 'NEGOTIATION', to: 'MEETING' })
      );
    });

    it('closing as WON previews first, then moves with the token', async () => {
      const input = { dealId: 'd1', from: 'NEGOTIATION', to: 'WON' };
      const { output: preview } = await call(stage, input);

      expect(sales.moveStage).not.toHaveBeenCalled();
      expect(preview.confirmation.preview).toMatchObject({
        company: 'Padaria Central',
        valueCents: null,
        currency: 'BRL',
        from: 'NEGOTIATION',
        to: 'WON',
      });

      const { output } = await call(stage, {
        ...input,
        confirmationToken: preview.confirmation.token,
      });
      expect(output.deal).toEqual({ id: 'd1', stage: 'MEETING' });
      expect(sales.moveStage).toHaveBeenCalledTimes(1);

      const again = await call(stage, {
        ...input,
        confirmationToken: preview.confirmation.token,
      });
      expect(again.output.errors).toContain('invalid');
      expect(sales.moveStage).toHaveBeenCalledTimes(1);
    });

    it('closing a Win-back deal reads its win-back stage', async () => {
      sales.deal.mockResolvedValue({
        id: 'd1',
        pipeline: 'WIN_BACK',
        stage: null,
        winBackStage: 'NEW_OFFER',
        valueCents: 1000,
        currency: 'BRL',
        company: { name: 'Padaria Central' },
      });

      const { output } = await call(stage, {
        dealId: 'd1',
        from: 'NEW_OFFER',
        to: 'CLOSED',
      });

      expect(output.confirmation.preview).toMatchObject({
        from: 'NEW_OFFER',
        to: 'CLOSED',
        valueCents: 1000,
      });
    });

    it('a deal that is no longer in the stage given gets no token', async () => {
      const { output } = await call(stage, {
        dealId: 'd1',
        from: 'PROPOSAL',
        to: 'WON',
      });

      expect(output.errors).toContain('NEGOTIATION');
      expect(output.errors).toContain('salesDealTool');
      expect(output.confirmation).toBeUndefined();
    });

    it('LOST without a reason is a DTO error before any token', async () => {
      const { output } = await call(stage, {
        dealId: 'd1',
        from: 'NEGOTIATION',
        to: 'LOST',
      });

      expect(output.errors).toContain('lostReason');
      expect(output.confirmation).toBeUndefined();
      expect(sales.deal).not.toHaveBeenCalled();
    });

    it('a token for WON does not close as LOST', async () => {
      const { output: preview } = await call(stage, {
        dealId: 'd1',
        from: 'NEGOTIATION',
        to: 'WON',
      });

      const { output } = await call(stage, {
        dealId: 'd1',
        from: 'NEGOTIATION',
        to: 'LOST',
        lostReason: 'PRICE',
        confirmationToken: preview.confirmation.token,
      });

      expect(output.errors).toContain('invalid');
      expect(sales.moveStage).not.toHaveBeenCalled();
    });

    it('a not found deal comes back as an error', async () => {
      sales.deal.mockRejectedValue(new HttpException('Deal not found', 404));

      const { output } = await call(stage, {
        dealId: 'x',
        from: 'NEGOTIATION',
        to: 'WON',
      });

      expect(output.errors).toBe('Deal not found');
    });
  });
});

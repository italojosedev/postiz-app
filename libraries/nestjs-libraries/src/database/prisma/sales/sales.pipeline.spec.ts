import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ModuleRef } from '@nestjs/core';
import { SalesLostReason, SalesStage } from '@prisma/client';
import { TemporalService } from 'nestjs-temporal-core';
import dayjs from 'dayjs';
import {
  SalesOrgs,
  createSalesOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/sales/test/sales.fixture';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { GooglePlacesProvider } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import { CnpjLookupProvider } from '@gitroom/nestjs-libraries/prospect-sources/cnpj/cnpj.lookup.provider';

const google = new GooglePlacesProvider();
const cnpj = new CnpjLookupProvider();
const manager = new ProspectSourceManager({
  get: (target: any) => (target === GooglePlacesProvider ? google : cnpj),
} as unknown as ModuleRef);

let counter = 0;
const unique = () => `${Date.now()}${++counter}`;

// A CNPJ with valid check digits that no other test uses
const newCnpj = () => {
  const base = `${Date.now()}${++counter}`.slice(-12).padStart(12, '0');
  for (let check = 0; check < 100; check++) {
    const cnpj = CnpjLookupProvider.normalize(
      `${base}${String(check).padStart(2, '0')}`
    );
    if (cnpj) {
      return cnpj;
    }
  }
  throw new Error('no CNPJ');
};

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (err: any) {
    return err.getStatus?.() ?? 500;
  }
};

describe('SalesService pipeline', () => {
  let ctx: SalesOrgs;
  let prospect: ProspectService;
  let service: SalesService;

  beforeAll(async () => {
    ctx = await createSalesOrgs();
    prospect = new ProspectService(
      ctx.prospect,
      ctx.sales,
      manager,
      {} as unknown as TemporalService,
      {} as IbgeDirectory
    );
    service = new SalesService(prospect, ctx.sales, ctx.outreach);
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const activities = (dealId: string, kind?: string) =>
    ctx.prisma.salesActivity.findMany({
      where: { dealId, kind },
      orderBy: { at: 'asc' },
    });

  const move = (dealId: string, from: string, to: string, extra: object = {}) =>
    service.moveStage(ctx.a.id, ctx.a.admin, dealId, {
      from,
      to,
      ...extra,
    } as any);

  it('moveStage NEW → MEETING sets furthestStage MEETING and writes a STAGE activity', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await move(id, 'NEW', 'MEETING');

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(deal.stage).toBe('MEETING');
    expect(deal.furthestStage).toBe('MEETING');
    const [stage] = await activities(id, 'STAGE');
    expect(stage.meta).toEqual({ from: 'NEW', to: 'MEETING' });
    expect(stage.byId).toBe(ctx.a.admin);
  });

  it('moving back to REPLIED keeps furthestStage MEETING', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await move(id, 'NEW', 'MEETING');
    await move(id, 'MEETING', 'REPLIED');

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(deal.stage).toBe('REPLIED');
    expect(deal.furthestStage).toBe('MEETING');
  });

  it('moveStage with a stale from returns 409', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await move(id, 'NEW', 'MEETING');

    expect(await status(move(id, 'NEW', 'REPLIED'))).toBe(409);
    expect(await activities(id, 'STAGE')).toHaveLength(1);
  });

  it('two concurrent moves create one activity', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    const results = await Promise.all([
      status(move(id, 'NEW', 'MEETING')),
      status(move(id, 'NEW', 'REPLIED')),
    ]);

    expect(results.sort()).toEqual([200, 409]);
    expect(await activities(id, 'STAGE')).toHaveLength(1);
  });

  it('LOST without a reason is 400', async () => {
    const id = await ctx.seedDeal(ctx.a.id);

    expect(await status(move(id, 'NEW', 'LOST'))).toBe(400);
    expect(
      (await ctx.prisma.salesDeal.findUniqueOrThrow({ where: { id } })).stage
    ).toBe('NEW');
  });

  it('LOST with a reason closes the deal and keeps furthestStage', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await move(id, 'NEW', 'PROPOSAL');
    await move(id, 'PROPOSAL', 'LOST', {
      lostReason: SalesLostReason.PRICE,
      lostNote: 'Too expensive',
    });

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(deal.stage).toBe('LOST');
    expect(deal.furthestStage).toBe('PROPOSAL');
    expect(deal.lostReason).toBe('PRICE');
    expect(deal.lostNote).toBe('Too expensive');
    expect(await activities(id, 'LOST')).toHaveLength(1);
  });

  it('a LOST deal cannot move (409)', async () => {
    const id = await ctx.seedDeal(ctx.a.id, {
      stage: SalesStage.LOST,
      lostReason: SalesLostReason.PRICE,
    });

    expect(await status(move(id, 'LOST', 'NEW'))).toBe(409);
  });

  it('a WON deal cannot move (409) and WON writes a WON activity', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await move(id, 'NEW', 'WON');

    expect(await activities(id, 'WON')).toHaveLength(1);
    expect(await status(move(id, 'WON', 'NEW'))).toBe(409);
  });

  it('moving a deal to WON stops its sequence and skips its unsent e-mails', async () => {
    const dealId = await ctx.seedDeal(ctx.a.id);
    const mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 2);
    const enrollmentId = await ctx.seedEnrollment(ctx.a.id, ctx.a.admin, {
      dealId,
      sequenceId,
      mailboxId,
    });
    const messageId = await ctx.seedOutbox(ctx.a.id, {
      enrollmentId,
      dealId,
      mailboxId,
      status: 'APPROVED',
    });

    await move(dealId, 'NEW', 'WON');

    expect(
      await ctx.prisma.salesEnrollment.findUniqueOrThrow({
        where: { id: enrollmentId },
      })
    ).toMatchObject({ status: 'STOPPED', stoppedReason: 'Deal closed' });
    expect(
      await ctx.prisma.salesOutboxMessage.findUniqueOrThrow({
        where: { id: messageId },
      })
    ).toMatchObject({ status: 'SKIPPED', reason: 'Deal closed' });
  });

  it('a stage of the other pipeline is 400', async () => {
    const id = await ctx.seedDeal(ctx.a.id);

    expect(await status(move(id, 'NEW', 'REQUALIFY'))).toBe(400);
  });

  it('a win-back deal moves on winBackStage and never raises furthestStage', async () => {
    const id = await ctx.seedDeal(ctx.a.id, { pipeline: 'WIN_BACK' });
    await move(id, 'ELIGIBLE', 'REQUALIFY');

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(deal.winBackStage).toBe('REQUALIFY');
    expect(deal.stage).toBeNull();
    expect(deal.furthestStage).toBe('NEW');
    expect(await status(move(id, 'NEW', 'MEETING'))).toBe(400);
  });

  it('deals marks stale after 7 days in NEW', async () => {
    const old = await ctx.seedDeal(ctx.a.id, {
      stageChangedAt: dayjs().subtract(8, 'day').toDate(),
    });
    const fresh = await ctx.seedDeal(ctx.a.id, {
      stageChangedAt: dayjs().subtract(2, 'day').toDate(),
    });

    const views = await service.deals(ctx.a.id, { pipeline: 'NEW_BUSINESS' });
    expect(views.find((view) => view.id === old)?.stale).toBe(true);
    expect(views.find((view) => view.id === fresh)?.stale).toBe(false);
  });

  it('deals shows the owner, company and plan and nothing of another organization', async () => {
    const plan = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    const id = await ctx.seedDeal(ctx.a.id, { planId: plan });
    const other = await ctx.seedDeal(ctx.b.id);

    const views = await service.deals(ctx.a.id, { pipeline: 'NEW_BUSINESS' });
    const view = views.find((item) => item.id === id)!;
    expect(view.owner.id).toBe(ctx.a.admin);
    expect(view.owner.name).toBe('Admin');
    expect(view.plan?.id).toBe(plan);
    expect(view.fitParts).toEqual({ parts: [], disqualified: null });
    expect(views.some((item) => item.id === other)).toBe(false);
    expect(JSON.stringify(view)).not.toMatch(/password|activated|credentials/i);
  });

  it('ready is true at Fit 84 Engagement 60', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await ctx.prisma.salesDeal.update({
      where: { id },
      data: { fitScore: 84, engagement: 60 },
    });
    const low = await ctx.seedDeal(ctx.a.id);
    await ctx.prisma.salesDeal.update({
      where: { id: low },
      data: { fitScore: 84, engagement: 59 },
    });

    const views = await service.deals(ctx.a.id, { pipeline: 'NEW_BUSINESS' });
    expect(views.find((view) => view.id === id)?.ready).toBe(true);
    expect(views.find((view) => view.id === low)?.ready).toBe(false);
  });

  it('changing planId recomputes Fit', async () => {
    const plan = await ctx.seedPlan(ctx.a.id, ctx.a.admin);
    await ctx.prisma.salesPlan.update({
      where: { id: plan },
      data: { icp: { categories: ['bakery'], exclude: [] } },
    });
    const companyId = await ctx.seedCompany(ctx.a.id, {
      categories: ['bakery'],
      signals: {
        noWebsite: true,
        siteDown: false,
        notHttps: false,
        rating: 4.8,
        reviewsCount: 50,
        openedMonthsAgo: null,
        hasPhone: false,
        hasEmail: false,
      },
    });
    const id = await ctx.seedDeal(ctx.a.id, { companyId });

    await service.updateDeal(ctx.a.id, ctx.a.admin, id, { planId: plan });

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    // no_website 20 + icp_category 20
    expect(deal.fitScore).toBe(40);
    expect(deal.planId).toBe(plan);
    expect((deal.fitParts as any).parts).toContainEqual({
      key: 'icp_category',
      points: 20,
    });
    const [edited] = await activities(id, 'EDITED');
    expect(edited.meta).toMatchObject({ field: 'planId', to: plan });
  });

  it('updateDeal writes one EDITED activity per change and refuses an owner outside the organization', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await service.updateDeal(ctx.a.id, ctx.a.admin, id, {
      valueCents: 150000,
      nextAction: 'Call back',
      ownerId: ctx.a.user,
    });

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(deal.valueCents).toBe(150000);
    expect(deal.ownerId).toBe(ctx.a.user);
    expect(await activities(id, 'EDITED')).toHaveLength(3);
    expect(
      await status(
        service.updateDeal(ctx.a.id, ctx.a.admin, id, { ownerId: ctx.b.user })
      )
    ).toBe(400);
  });

  it('addNote writes a NOTE activity', async () => {
    const id = await ctx.seedDeal(ctx.a.id);
    await service.addNote(ctx.a.id, ctx.a.user, id, { body: 'Called them' });

    const [note] = await activities(id, 'NOTE');
    expect(note.body).toBe('Called them');
    expect(note.byId).toBe(ctx.a.user);
  });

  it('the deal detail carries its active enrollment and null after stop', async () => {
    const dealId = await ctx.seedDeal(ctx.a.id);
    expect((await service.deal(ctx.a.id, dealId)).enrollment).toBeNull();

    const mailboxId = await ctx.seedMailbox(ctx.a.id, ctx.a.admin);
    const sequenceId = await ctx.seedSequence(ctx.a.id, ctx.a.admin, 4);
    const enrollmentId = await ctx.seedEnrollment(ctx.a.id, ctx.a.admin, {
      dealId,
      sequenceId,
      mailboxId,
    });
    await ctx.prisma.salesEnrollment.update({
      where: { id: enrollmentId },
      data: { position: 1 },
    });

    const running = (await service.deal(ctx.a.id, dealId)).enrollment;
    expect(running).toMatchObject({
      id: enrollmentId,
      sequence: { id: sequenceId },
      position: 2,
      steps: 4,
    });
    expect(Object.keys(running!).sort()).toEqual([
      'id',
      'position',
      'sequence',
      'steps',
    ]);
    // another organization never sees it
    await expect(status(service.deal(ctx.b.id, dealId))).resolves.toBe(404);

    await ctx.prisma.salesEnrollment.update({
      where: { id: enrollmentId },
      data: { status: 'STOPPED' },
    });
    expect((await service.deal(ctx.a.id, dealId)).enrollment).toBeNull();
  });

  it('createManual with an existing domain reuses the company', async () => {
    vi.spyOn(prospect, 'checkWebsite').mockResolvedValue({
      ok: true,
      https: true,
      status: 200,
      cnpj: null,
    });
    const host = `acme-${unique()}.com.br`;
    const dto = (name: string, email: string) =>
      ({
        company: { name, website: `https://www.${host}/about` },
        contact: { name: 'Ana', email },
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      } as any);

    const first = await service.createManual(
      ctx.a.id,
      ctx.a.admin,
      dto('Acme', `ana@${host}`)
    );
    const second = await service.createManual(
      ctx.a.id,
      ctx.a.admin,
      dto('Acme Filial', `bia@${host}`)
    );

    const one = await service.deal(ctx.a.id, first.id);
    const two = await service.deal(ctx.a.id, second.id);
    expect(two.company.id).toBe(one.company.id);
    expect(one.company.name).toBe('Acme');
    expect(
      await ctx.prisma.salesCompany.count({
        where: { organizationId: ctx.a.id, domainKey: host },
      })
    ).toBe(1);
    expect(one.stage).toBe('NEW');
    expect(one.owner.id).toBe(ctx.a.admin);
    expect(await activities(first.id, 'CREATED')).toHaveLength(1);
    // two different people at the same company
    expect(
      await ctx.prisma.salesContact.count({
        where: { companyId: one.company.id },
      })
    ).toBe(2);
  });

  it('createManual leaves a suppressed e-mail out of the contact', async () => {
    const email = `gone-${unique()}@optout.test`;
    await ctx.sales.addSuppression(ctx.a.id, {
      kind: 'EMAIL',
      valueHash: prospect.hashKey('EMAIL', email),
      valueHint: 'g***@optout.test',
      reason: 'Asked to stop',
    });

    const { id } = await service.createManual(ctx.a.id, ctx.a.admin, {
      company: { name: `Optout ${unique()}` },
      contact: { email },
      source: 'manual',
      legalBasis: 'LEGITIMATE_INTEREST',
    } as any);

    const deal = await service.deal(ctx.a.id, id);
    expect(deal.contact).toBeNull();
  });

  it('deleteContact adds e-mail and phone hashes to the opt-out list and keeps a masked hint', async () => {
    const companyId = await ctx.seedCompany(ctx.a.id);
    const contact = await ctx.prisma.salesContact.create({
      data: {
        organizationId: ctx.a.id,
        companyId,
        name: 'Joana',
        email: 'Joana@Acme.com.br',
        emailKey: 'joana@acme.com.br',
        phone: '(11) 98765-4321',
        phoneKey: '5511987654321',
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
    });

    await service.deleteContact(ctx.a.id, ctx.a.admin, contact.id);

    expect(
      (
        await ctx.prisma.salesContact.findUniqueOrThrow({
          where: { id: contact.id },
        })
      ).deletedAt
    ).not.toBeNull();
    const rows = await ctx.sales.listSuppression(ctx.a.id);
    const email = rows.find(
      (row) => row.valueHash === prospect.hashKey('EMAIL', 'joana@acme.com.br')
    );
    const phone = rows.find(
      (row) => row.valueHash === prospect.hashKey('PHONE', '5511987654321')
    );
    expect(email?.valueHint).toBe('j***@acme.com.br');
    expect(email?.reason).toBe('Deleted on request');
    expect(phone?.valueHint).toBe('+55 11 ****-4321');
    expect(JSON.stringify(rows)).not.toContain('Joana@Acme');
  });

  it('deal().contact is null after deleteContact', async () => {
    const companyId = await ctx.seedCompany(ctx.a.id);
    const contact = await ctx.prisma.salesContact.create({
      data: {
        organizationId: ctx.a.id,
        companyId,
        name: 'Marta',
        email: 'marta@gone.test',
        emailKey: 'marta@gone.test',
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
    });
    const id = await ctx.seedDeal(ctx.a.id, { companyId });
    await ctx.prisma.salesDeal.update({
      where: { id },
      data: { contactId: contact.id },
    });
    expect((await service.deal(ctx.a.id, id)).contact?.name).toBe('Marta');

    await service.deleteContact(ctx.a.id, ctx.a.admin, contact.id);

    expect((await service.deal(ctx.a.id, id)).contact).toBeNull();
  });

  it('deals() shows no contact after deleteCompany', async () => {
    const companyId = await ctx.seedCompany(ctx.a.id);
    const contact = await ctx.prisma.salesContact.create({
      data: {
        organizationId: ctx.a.id,
        companyId,
        name: 'Paulo',
        email: 'paulo@gone.test',
        emailKey: 'paulo@gone.test',
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
    });
    const id = await ctx.seedDeal(ctx.a.id, { companyId });
    await ctx.prisma.salesDeal.update({
      where: { id },
      data: { contactId: contact.id },
    });
    // a deleted contact that still sits on the deal is hidden by the view
    await ctx.prisma.salesContact.update({
      where: { id: contact.id },
      data: { deletedAt: new Date() },
    });

    const views = await service.deals(ctx.a.id, { pipeline: 'NEW_BUSINESS' });
    expect(views.find((view) => view.id === id)?.contact).toBeNull();
    expect((await service.deal(ctx.a.id, id)).contact).toBeNull();
  });

  it('deleteCompany soft-deletes its contacts and deals and suppresses its domain', async () => {
    const companyId = await ctx.seedCompany(ctx.a.id, {
      domainKey: `gone-${unique()}.test`,
      phoneKey: '5511911112222',
    });
    const dealId = await ctx.seedDeal(ctx.a.id, { companyId });
    const domain = (await ctx.prisma.salesCompany.findUniqueOrThrow({
      where: { id: companyId },
    }))!.domainKey!;

    await service.deleteCompany(ctx.a.id, ctx.a.admin, companyId);

    expect(
      (
        await ctx.prisma.salesCompany.findUniqueOrThrow({
          where: { id: companyId },
        })
      ).deletedAt
    ).not.toBeNull();
    expect(
      (await ctx.prisma.salesDeal.findUniqueOrThrow({ where: { id: dealId } }))
        .deletedAt
    ).not.toBeNull();
    const rows = await ctx.sales.listSuppression(ctx.a.id);
    expect(
      rows.find((row) => row.valueHash === prospect.hashKey('DOMAIN', domain))
        ?.valueHint
    ).toBe(domain);
    expect(
      rows.some(
        (row) => row.valueHash === prospect.hashKey('PHONE', '5511911112222')
      )
    ).toBe(true);
    expect(await status(service.deal(ctx.a.id, dealId))).toBe(404);
  });

  it('moveStage to the stage the deal is in is 400 and writes nothing', async () => {
    const id = await ctx.seedDeal(ctx.a.id, { stage: 'MEETING' });
    const before = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });

    expect(await status(move(id, 'MEETING', 'MEETING'))).toBe(400);

    const after = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(after.stageChangedAt).toEqual(before.stageChangedAt);
    expect(await activities(id)).toHaveLength(0);
  });

  it('moveStage to REOPENED is 400: only Reopen creates the new deal', async () => {
    const id = await ctx.seedDeal(ctx.a.id, { pipeline: 'WIN_BACK' });

    expect(await status(move(id, 'ELIGIBLE', 'REOPENED'))).toBe(400);

    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(deal.winBackStage).toBe('ELIGIBLE');
    // the deal can still be reopened the right way
    const view = await service.reopen(ctx.a.id, ctx.a.admin, id);
    expect(view.reopenedFrom).toEqual({ id });
  });

  it('deleteCompany frees its place and CNPJ, so the same company can be added again', async () => {
    vi.spyOn(cnpj, 'lookupCnpj').mockResolvedValue(null);
    const taxId = newCnpj();
    const placeId = `place-${unique()}`;
    const companyId = await ctx.seedCompany(ctx.a.id, {
      cnpj: taxId,
      placeId,
    });

    await service.deleteCompany(ctx.a.id, ctx.a.admin, companyId);

    expect(
      await ctx.prisma.salesCompany.findUniqueOrThrow({
        where: { id: companyId },
      })
    ).toMatchObject({ cnpj: null, placeId: null });
    const { id } = await service.createManual(ctx.a.id, ctx.a.admin, {
      company: { name: 'Back again', cnpj: taxId },
      source: 'manual',
      legalBasis: 'LEGITIMATE_INTEREST',
    } as any);
    const deal = await service.deal(ctx.a.id, id);
    expect(deal.company.id).not.toBe(companyId);

    // and another company may take a CNPJ a deleted one had
    const other = newCnpj();
    const gone = await ctx.seedCompany(ctx.a.id, { cnpj: other });
    await service.deleteCompany(ctx.a.id, ctx.a.admin, gone);
    const live = await ctx.seedCompany(ctx.a.id);
    expect(await service.setCnpj(ctx.a.id, live, other)).toEqual({
      id: live,
      cnpj: other,
    });
    vi.restoreAllMocks();
  });

  it('createManual with a homepage CNPJ of another company links that company', async () => {
    vi.spyOn(cnpj, 'lookupCnpj').mockResolvedValue(null);
    const taxId = newCnpj();
    const existing = await ctx.seedCompany(ctx.a.id, { cnpj: taxId });
    vi.spyOn(prospect, 'checkWebsite').mockResolvedValue({
      ok: true,
      https: true,
      status: 200,
      cnpj: taxId,
    });

    const { id } = await service.createManual(ctx.a.id, ctx.a.admin, {
      company: {
        name: 'Same company, new site',
        website: `https://new-${unique()}.com.br`,
      },
      source: 'manual',
      legalBasis: 'LEGITIMATE_INTEREST',
    } as any);

    expect((await service.deal(ctx.a.id, id)).company.id).toBe(existing);
    vi.restoreAllMocks();
  });

  it('createManual answers 409 when the company cannot be created or found', async () => {
    vi.spyOn(ctx.sales, 'findCompany').mockResolvedValue(null);
    vi.spyOn(ctx.sales, 'createCompany').mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    );

    expect(
      await status(
        service.createManual(ctx.a.id, ctx.a.admin, {
          company: { name: 'Clash' },
          source: 'manual',
          legalBasis: 'LEGITIMATE_INTEREST',
        } as any)
      )
    ).toBe(409);
    vi.restoreAllMocks();
  });

  // A candidate of a search, with what the source said about its contact
  const candidateWith = async (
    orgId: string,
    raw: object,
    companyId?: string
  ) => {
    const { id: searchId } = await ctx.prospect.createSearch(
      orgId,
      ctx.a.admin,
      { provider: 'google', query: { text: 'padaria', limit: 20 } }
    );
    const ref = `place-${unique()}`;
    const [id] = await ctx.prospect.createCandidates(orgId, searchId, [
      {
        sourceRef: ref,
        raw: { sourceRef: ref, name: 'Padaria', categories: [], ...raw },
      },
    ]);
    if (companyId) {
      await ctx.prospect.updateCandidate(id, { companyId });
    }
    return id;
  };
  const rawOf = async (id: string) =>
    (await ctx.prisma.prospectCandidate.findUniqueOrThrow({ where: { id } }))
      .raw as Record<string, unknown>;

  it('deleteCompany scrubs phone, e-mail and contact name from its candidates and those with its keys', async () => {
    const phone = `(11) 9${String(++counter).padStart(4, '0')}-1111`;
    const phoneKey = prospect.normalizeKey('PHONE', phone)!;
    const companyId = await ctx.seedCompany(ctx.a.id, { phoneKey });
    const linked = await candidateWith(
      ctx.a.id,
      {
        phone: '(21) 3333-0000',
        email: 'owner@linked.test',
        contactName: 'Rita',
        website: 'https://linked.test',
      },
      companyId
    );
    const samePhone = await candidateWith(ctx.a.id, { phone });
    const unrelated = await candidateWith(ctx.a.id, {
      phone: '(31) 3333-0000',
      email: 'keep@other.test',
    });
    const otherOrg = await candidateWith(ctx.b.id, { phone });

    await service.deleteCompany(ctx.a.id, ctx.a.admin, companyId);

    const scrubbed = await rawOf(linked);
    expect(scrubbed).not.toHaveProperty('phone');
    expect(scrubbed).not.toHaveProperty('email');
    expect(scrubbed).not.toHaveProperty('contactName');
    expect(scrubbed.website).toBe('https://linked.test');
    expect(await rawOf(samePhone)).not.toHaveProperty('phone');
    expect(await rawOf(unrelated)).toMatchObject({
      phone: '(31) 3333-0000',
      email: 'keep@other.test',
    });
    expect((await rawOf(otherOrg)).phone).toBe(phone);
  });

  it('deleteContact scrubs the candidates with its e-mail or phone', async () => {
    const email = `Lia-${unique()}@contact.test`;
    const companyId = await ctx.seedCompany(ctx.a.id);
    const contact = await ctx.prisma.salesContact.create({
      data: {
        organizationId: ctx.a.id,
        companyId,
        name: 'Lia',
        email,
        emailKey: email.toLowerCase(),
        source: 'manual',
        legalBasis: 'LEGITIMATE_INTEREST',
      },
    });
    const sameEmail = await candidateWith(ctx.a.id, {
      email: email.toUpperCase(),
      contactName: 'Lia',
      phone: '(41) 3333-0000',
    });

    await service.deleteContact(ctx.a.id, ctx.a.admin, contact.id);

    const scrubbed = await rawOf(sameEmail);
    expect(scrubbed).not.toHaveProperty('email');
    expect(scrubbed).not.toHaveProperty('contactName');
    expect(scrubbed).not.toHaveProperty('phone');
  });

  it('setCnpj refuses an invalid CNPJ with 400', async () => {
    const companyId = await ctx.seedCompany(ctx.a.id);

    expect(await status(service.setCnpj(ctx.a.id, companyId, '123'))).toBe(400);
    await service.setCnpj(ctx.a.id, companyId, '11.222.333/0001-81');
    expect(
      (
        await ctx.prisma.salesCompany.findUniqueOrThrow({
          where: { id: companyId },
        })
      ).cnpj
    ).toBe('11222333000181');
  });

  it('refreshCompany checks the website, recomputes signals and live deals, and writes REFRESHED', async () => {
    vi.spyOn(prospect, 'checkWebsite').mockResolvedValue({
      ok: false,
      https: true,
      status: 500,
      cnpj: null,
    });
    const companyId = await ctx.seedCompany(ctx.a.id, {
      website: 'https://down.example.test',
      domainKey: `down-${unique()}.test`,
      signals: { noWebsite: true },
    });
    const id = await ctx.seedDeal(ctx.a.id, { companyId });

    await service.refreshCompany(ctx.a.id, ctx.a.admin, companyId);

    const company = await ctx.prisma.salesCompany.findUniqueOrThrow({
      where: { id: companyId },
    });
    expect((company.signals as any).siteDown).toBe(true);
    expect((company.signals as any).noWebsite).toBe(false);
    const deal = await ctx.prisma.salesDeal.findUniqueOrThrow({
      where: { id },
    });
    expect(
      (deal.fitParts as any).parts.find((part: any) => part.key === 'site_down')
        .points
    ).toBe(10);
    expect(await activities(id, 'REFRESHED')).toHaveLength(1);
  });

  it('company shows the origin of the data, contacts and the timeline', async () => {
    const companyId = await ctx.seedCompany(ctx.a.id);
    const id = await ctx.seedDeal(ctx.a.id, { companyId });
    await service.addNote(ctx.a.id, ctx.a.admin, id, { body: 'Hello' });

    const view = await service.company(ctx.a.id, companyId);
    expect(view.source).toBe('manual');
    expect(view.sourceFetchedAt).toBeTruthy();
    expect(view.deals).toHaveLength(1);
    expect(view.activities.some((item) => item.kind === 'NOTE')).toBe(true);
  });

  it('company says whether its phone is on the opt-out list and never shows the organization', async () => {
    const phone = `1190000${String(unique()).slice(-4)}`;
    const phoneKey = prospect.normalizeKey('PHONE', phone)!;
    const listed = await ctx.seedCompany(ctx.a.id, { phone, phoneKey });
    const clean = await ctx.seedCompany(ctx.a.id, {
      phone: '11911112222',
      phoneKey: prospect.normalizeKey(
        'PHONE',
        `1191${String(unique()).slice(-7)}`
      ),
    });
    await service.addSuppression(ctx.a.id, ctx.a.admin, {
      kind: 'PHONE',
      value: phone,
      reason: 'asked to stop',
    });

    const view = await service.company(ctx.a.id, listed);
    expect(view.suppressed).toBe(true);
    expect((await service.company(ctx.a.id, clean)).suppressed).toBe(false);
    expect(view).not.toHaveProperty('organizationId');
    expect(view).not.toHaveProperty('deletedAt');
  });

  it('deal of org B is 404 for org A', async () => {
    const id = await ctx.seedDeal(ctx.b.id);
    const companyId = await ctx.seedCompany(ctx.b.id);

    expect(await status(service.deal(ctx.a.id, id))).toBe(404);
    expect(await status(move(id, 'NEW', 'MEETING'))).toBe(404);
    expect(
      await status(
        service.updateDeal(ctx.a.id, ctx.a.admin, id, { valueCents: 1 })
      )
    ).toBe(404);
    expect(
      await status(service.addNote(ctx.a.id, ctx.a.admin, id, { body: 'x' }))
    ).toBe(404);
    expect(await status(service.company(ctx.a.id, companyId))).toBe(404);
    expect(
      await status(service.deleteCompany(ctx.a.id, ctx.a.admin, companyId))
    ).toBe(404);
    expect(
      (await ctx.prisma.salesDeal.findUniqueOrThrow({ where: { id } })).stage
    ).toBe('NEW');
  });
});

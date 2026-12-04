import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdDraftDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

describe('AdsService', () => {
  let ctx: AdsOrgs;
  let service: AdsService;
  let imageA: string;
  let imageB: string;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    service = new AdsService(ctx.repository);
    imageA = await ctx.seedMedia(ctx.a.id, 'image');
    imageB = await ctx.seedMedia(ctx.b.id, 'image');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  const valid = (overrides: Partial<AdDraftDto> = {}): AdDraftDto => ({
    organizationId: ctx.a.id,
    name: 'Black Friday',
    objective: AdObjective.SALES,
    landingUrl: 'https://shop.example.com/offer',
    platforms: [AdPlatform.META],
    audience: { ageMin: 18, ageMax: 45, interests: [{ label: 'Running' }] },
    dailyBudgetCents: 2500,
    copies: [{ name: 'Short', text: 'Run faster' }],
    assets: [{ mediaId: imageA }],
    ...overrides,
  });

  const landing = (ok = true, status: number | null = 200) =>
    vi.spyOn(service, 'checkLanding').mockResolvedValue({ ok, status });

  const failed = (checks: { key: string; ok: boolean }[], key: string) =>
    checks.find((check) => check.key === key && !check.ok);

  it('create stores a HUMAN draft with the user as createdBy', async () => {
    const view = await service.create(ctx.a.admin, valid());

    expect(view.status).toBe(AdCampaignStatus.DRAFT);
    expect(view.createdByAi).toBe(false);
    expect(view.createdBy?.id).toBe(ctx.a.admin);
    expect(view.copies[0].author).toBe(AdAuthor.HUMAN);
    expect(view.copies[0].authorName).toBe('Admin');
    expect(view.assets[0].label).toBe('Image A');
    expect(view.currency).toBe(AdCurrency.USD);
    expect(view.hasPendingChanges).toBe(false);
  });

  it('a USER of org B gets 404 on get', async () => {
    const id = await ctx.seedCampaign(ctx.b.id);

    await expect(service.get(ctx.b.user, id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.get(ctx.a.admin, id)).rejects.toMatchObject({
      status: 404,
    });
    expect((await service.get(ctx.b.admin, id)).id).toBe(id);
  });

  it('list filters by status and madeBy', async () => {
    const draft = await ctx.seedCampaign(ctx.b.id, { createdByAi: false });
    const awaiting = await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.AWAITING_APPROVAL,
      createdByAi: true,
    });
    const ended = await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.ENDED,
    });

    const all = await service.list(ctx.b.admin, { orgs: ctx.b.id });
    const ids = all.map(({ id }) => id);
    expect(ids.indexOf(awaiting)).toBeLessThan(ids.indexOf(draft));
    expect(ids.indexOf(draft)).toBeLessThan(ids.indexOf(ended));

    const byStatus = await service.list(ctx.b.admin, {
      orgs: ctx.b.id,
      status: 'AWAITING_APPROVAL',
    });
    expect(byStatus.map(({ id }) => id)).toContain(awaiting);
    expect(byStatus.map(({ id }) => id)).not.toContain(draft);

    const byAi = await service.list(ctx.b.admin, {
      orgs: ctx.b.id,
      madeBy: 'AI',
    });
    expect(byAi.map(({ id }) => id)).toContain(awaiting);
    expect(byAi.map(({ id }) => id)).not.toContain(draft);

    // organizations the user does not administer are ignored
    expect(await service.list(ctx.b.admin, { orgs: ctx.a.id })).toEqual([]);
  });

  it('counts returns per status and per author', async () => {
    const before = await service.counts(ctx.b.admin, [ctx.b.id]);
    await ctx.seedCampaign(ctx.b.id, {
      status: AdCampaignStatus.PAUSED,
      createdByAi: true,
    });
    await ctx.seedCampaign(ctx.b.id, { status: AdCampaignStatus.PAUSED });

    const after = await service.counts(ctx.b.admin, [ctx.b.id]);
    expect(after.status.PAUSED).toBe(before.status.PAUSED + 2);
    expect(after.madeBy.AI).toBe(before.madeBy.AI + 1);
    expect(after.madeBy.HUMAN).toBe(before.madeBy.HUMAN + 1);

    const ai = await service.counts(ctx.b.admin, [ctx.b.id], 'AI');
    expect(ai.status.PAUSED).toBe(before.status.PAUSED + 1);
  });

  it('update of an AWAITING campaign returns it to DRAFT', async () => {
    const { id } = await service.create(ctx.a.admin, valid());
    landing();
    await service.send(ctx.a.admin, id);
    expect((await service.get(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.AWAITING_APPROVAL
    );

    const view = await service.update(
      ctx.a.admin,
      id,
      valid({ name: 'Renamed' })
    );
    expect(view.status).toBe(AdCampaignStatus.DRAFT);
    expect(view.name).toBe('Renamed');
  });

  it('update refuses an organization the user does not administer', async () => {
    const { id } = await service.create(ctx.a.admin, valid());

    await expect(
      service.update(ctx.a.admin, id, valid({ organizationId: ctx.b.id }))
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.update(ctx.b.admin, id, valid({ organizationId: ctx.b.id }))
    ).rejects.toMatchObject({ status: 404 });
  });

  it('update keeps the author of an existing copy', async () => {
    const { id, copies } = await service.create(ctx.a.admin, valid());

    const view = await service.update(
      ctx.a.admin,
      id,
      valid({ copies: [{ id: copies[0].id, name: 'Short', text: 'Edited' }] })
    );
    expect(view.copies[0].id).toBe(copies[0].id);
    expect(view.copies[0].text).toBe('Edited');
    expect(view.copies[0].author).toBe(AdAuthor.HUMAN);
  });

  it('create rejects a media of another org', async () => {
    await expect(
      service.create(ctx.a.admin, valid({ assets: [{ mediaId: imageB }] }))
    ).rejects.toMatchObject({
      status: 400,
      message: 'This file is not in the media of the organization.',
    });
  });

  it('send with an empty name returns ok false with the name check failing and keeps DRAFT', async () => {
    const { id } = await service.create(ctx.a.admin, valid({ name: '' }));
    landing();

    const result = await service.send(ctx.a.admin, id);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(failed(result.checks, 'name')).toBeTruthy();
    expect(result.campaign.status).toBe(AdCampaignStatus.DRAFT);
    expect((await service.get(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.DRAFT
    );
  });

  it('send with $2.00 and two platforms fails the budget check with min 1000', async () => {
    const { id } = await service.create(
      ctx.a.admin,
      valid({
        dailyBudgetCents: 200,
        platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
      })
    );
    landing();

    const result = await service.send(ctx.a.admin, id);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(failed(result.checks, 'budget')?.params).toMatchObject({
      min: 1000,
    });
  });

  it('send with a BRL org uses the same 500 minimum per platform', async () => {
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsCurrency: AdCurrency.BRL },
      select: { id: true },
    });
    try {
      const { id } = await service.create(
        ctx.a.admin,
        valid({ dailyBudgetCents: 499 })
      );
      landing();

      const result = await service.send(ctx.a.admin, id);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.campaign.currency).toBe(AdCurrency.BRL);
      expect(failed(result.checks, 'budget')?.params).toMatchObject({
        min: 500,
        currency: 'BRL',
      });
    } finally {
      await ctx.prisma.organization.update({
        where: { id: ctx.a.id },
        data: { adsCurrency: AdCurrency.USD },
        select: { id: true },
      });
    }
  });

  it('send with a 404 landing fails landing', async () => {
    const { id } = await service.create(ctx.a.admin, valid());
    landing(false, 404);

    const result = await service.send(ctx.a.admin, id);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(failed(result.checks, 'landing')?.params).toEqual({ status: 404 });
  });

  it('send with 3 copies and 0 assets fails variants', async () => {
    const { id } = await service.create(
      ctx.a.admin,
      valid({
        assets: [],
        copies: [
          { name: 'One', text: 'a' },
          { name: 'Two', text: 'b' },
          { name: 'Three', text: 'c' },
        ],
      })
    );
    landing();

    const result = await service.send(ctx.a.admin, id);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(failed(result.checks, 'variants')).toBeTruthy();
  });

  it('send with a 95-character copy and Google passes with a google_length warning', async () => {
    const { id } = await service.create(
      ctx.a.admin,
      valid({
        platforms: [AdPlatform.GOOGLE_ADS],
        copies: [{ name: 'Long', text: 'x'.repeat(95) }],
      })
    );
    landing();

    const result = await service.send(ctx.a.admin, id);
    expect(result.ok).toBe(true);
    const checks = await service.checks(
      await service.get(ctx.a.admin, id),
      false
    );
    expect(checks.find(({ key }) => key === 'google_length')).toMatchObject({
      ok: false,
      blocking: false,
      params: { count: 1 },
    });
    expect(
      checks.find(({ key }) => key === 'platform_connected')
    ).toMatchObject({ ok: false, blocking: false });
  });

  it('send when everything is valid moves to AWAITING_APPROVAL', async () => {
    const { id } = await service.create(ctx.a.admin, valid());
    landing();

    const result = await service.send(ctx.a.admin, id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.campaign.status).toBe(AdCampaignStatus.AWAITING_APPROVAL);

    // only a draft can be sent
    await expect(service.send(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('checkLanding refuses http and private addresses', async () => {
    expect(await service.checkLanding('http://example.com')).toEqual({
      ok: false,
      status: null,
    });
    expect(await service.checkLanding('https://127.0.0.1/')).toEqual({
      ok: false,
      status: null,
    });
    expect(await service.checkLanding('not a url')).toEqual({
      ok: false,
      status: null,
    });
  });
});

describe('AdDraftDto', () => {
  const dto = (overrides: Record<string, unknown>) =>
    plainToInstance(AdDraftDto, {
      organizationId: 'org',
      name: '',
      landingUrl: '',
      platforms: [],
      audience: { interests: [] },
      dailyBudgetCents: 0,
      copies: [],
      assets: [],
      ...overrides,
    });

  it('accepts an empty draft', async () => {
    expect(await validate(dto({}))).toEqual([]);
  });

  it('AdDraftDto rejects ageMax below ageMin', async () => {
    const errors = await validate(
      dto({ audience: { ageMin: 40, ageMax: 30, interests: [] } })
    );

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('audience');
  });

  it('AdDraftDto rejects duplicate platforms', async () => {
    const errors = await validate(dto({ platforms: ['META', 'META'] }));

    expect(errors.map(({ property }) => property)).toEqual(['platforms']);
  });
});

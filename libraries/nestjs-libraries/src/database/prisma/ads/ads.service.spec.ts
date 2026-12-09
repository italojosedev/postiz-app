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
import { NotFoundException } from '@nestjs/common';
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
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { AdDraftDto } from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

const media = { getMedia: vi.fn() };

describe('AdsService', () => {
  let ctx: AdsOrgs;
  let service: AdsService;
  let imageA: string;
  let imageB: string;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    service = new AdsService(
      ctx.repository,
      media as unknown as MediaService,
      { request: async () => undefined } as unknown as AdsSyncService,
      ctx.metrics,
      ctx.sales
    );
    imageA = await ctx.seedMedia(ctx.a.id, 'image');
    imageB = await ctx.seedMedia(ctx.b.id, 'image');
    // org A sells through a gateway, so its Sales drafts can go out
    await ctx.seedSalesSource(ctx.a.id);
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

  it('a media file named .mp4 is a VIDEO asset even when its type column says image', async () => {
    const video = await ctx.seedMedia(ctx.a.id, 'video');
    expect(
      (await ctx.prisma.media.findUniqueOrThrow({ where: { id: video } })).type
    ).toBe('image');

    const view = await service.create(
      ctx.a.admin,
      valid({ assets: [{ mediaId: imageA }, { mediaId: video }] })
    );

    expect(view.assets.map(({ kind }) => kind)).toEqual(['IMAGE', 'VIDEO']);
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

  it('update leaves the campaign untouched when the rewrite fails', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      name: 'Untouched',
      status: AdCampaignStatus.AWAITING_APPROVAL,
    });
    // passes the service check, then fails inside the transaction, after the
    // guarded write of the campaign
    vi.spyOn(ctx.repository, 'orgMedia').mockResolvedValue([{} as never]);

    await expect(
      service.update(
        ctx.a.admin,
        id,
        valid({ name: 'Changed', assets: [{ mediaId: imageB }] })
      )
    ).rejects.toThrow('Media not found');

    vi.restoreAllMocks();
    const view = await service.get(ctx.a.admin, id);
    expect(view.name).toBe('Untouched');
    expect(view.status).toBe(AdCampaignStatus.AWAITING_APPROVAL);
    expect(view.organization.id).toBe(ctx.a.id);
  });

  it('update returns 409 for a campaign that is no longer a draft', async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      status: AdCampaignStatus.APPROVED,
    });

    await expect(
      service.update(ctx.a.admin, id, valid())
    ).rejects.toMatchObject({ status: 409 });
  });

  it('send returns 409 when the draft changed during validation', async () => {
    const { id } = await service.create(ctx.a.admin, valid());
    vi.spyOn(service, 'checkLanding').mockImplementation(async () => {
      await ctx.prisma.adCampaign.update({
        where: { id },
        data: { name: 'Edited meanwhile' },
        select: { id: true },
      });

      return { ok: true, status: 200 };
    });

    await expect(service.send(ctx.a.admin, id)).rejects.toMatchObject({
      status: 409,
    });
    expect((await service.get(ctx.a.admin, id)).status).toBe(
      AdCampaignStatus.DRAFT
    );
  });

  describe('sources before it goes out (C3-13)', () => {
    const sendAs = async (userId: string, overrides: Partial<AdDraftDto>) => {
      const { id } = await service.create(userId, valid(overrides));
      landing();

      return service.send(userId, id);
    };
    const sourceChecks = (checks: { key: string }[]) =>
      checks.filter(
        ({ key }) => key === 'sales_source' || key === 'lead_source'
      );

    afterEach(async () => {
      await ctx.prisma.adSalesSource.deleteMany({
        where: { organizationId: ctx.b.id },
      });
      await ctx.prisma.adLeadSource.deleteMany({
        where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
      });
    });

    it('a Sales campaign needs a sales source to go out', async () => {
      const draftB = () => ({
        organizationId: ctx.b.id,
        assets: [{ mediaId: imageB }],
      });
      const blocked = await sendAs(ctx.b.admin, draftB());
      expect(blocked.ok).toBe(false);
      if (blocked.ok || !('checks' in blocked)) return;
      expect(sourceChecks(blocked.checks)).toEqual([
        {
          key: 'sales_source',
          ok: false,
          blocking: true,
          params: { org: blocked.campaign.organization.name },
        },
      ]);
      expect(blocked.campaign.status).toBe(AdCampaignStatus.DRAFT);

      // a disconnected one does not count; a lead source does not either
      await ctx.seedSalesSource(ctx.b.id, { deleted: true });
      await ctx.seedLeadSource(ctx.b.id);
      const stillBlocked = await sendAs(ctx.b.admin, draftB());
      expect(stillBlocked.ok).toBe(false);

      await ctx.seedSalesSource(ctx.b.id);
      const sent = await sendAs(ctx.b.admin, draftB());
      expect(sent.ok).toBe(true);
      if (!sent.ok) return;
      expect(
        sourceChecks(await service.checks(sent.campaign, false))
      ).toMatchObject([{ key: 'sales_source', ok: true, blocking: true }]);
    });

    it('a Lead generation campaign needs a lead source', async () => {
      // org A has a sales source and no lead source
      const blocked = await sendAs(ctx.a.admin, {
        objective: AdObjective.LEAD_GENERATION,
      });
      expect(blocked.ok).toBe(false);
      if (blocked.ok || !('checks' in blocked)) return;
      expect(sourceChecks(blocked.checks)).toEqual([
        {
          key: 'lead_source',
          ok: false,
          blocking: true,
          params: { org: blocked.campaign.organization.name },
        },
      ]);

      await ctx.seedLeadSource(ctx.a.id, { deleted: true });
      expect(
        (await sendAs(ctx.a.admin, { objective: AdObjective.LEAD_GENERATION }))
          .ok
      ).toBe(false);

      await ctx.seedLeadSource(ctx.a.id);
      expect(
        (await sendAs(ctx.a.admin, { objective: AdObjective.LEAD_GENERATION }))
          .ok
      ).toBe(true);
    });

    it('Awareness needs neither', async () => {
      // org B has no source of any kind
      const sent = await sendAs(ctx.b.admin, {
        organizationId: ctx.b.id,
        assets: [{ mediaId: imageB }],
        objective: AdObjective.AWARENESS,
      });

      expect(sent.ok).toBe(true);
      if (!sent.ok) return;
      expect(sourceChecks(await service.checks(sent.campaign, false))).toEqual(
        []
      );
    });
  });

  describe('landing', () => {
    it('a non-admin gets 404 and the page is not fetched', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(null, { status: 200 }));
      const body = {
        organizationId: ctx.a.id,
        url: 'https://shop.example.com/',
      };

      await expect(service.landing(ctx.a.user, body)).rejects.toThrow(
        NotFoundException
      );
      await expect(service.landing(ctx.b.admin, body)).rejects.toThrow(
        NotFoundException
      );
      expect(fetchSpy).not.toHaveBeenCalled();

      expect(await service.landing(ctx.a.admin, body)).toEqual({
        ok: true,
        status: 200,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('checkLanding', () => {
    const answer = (status: number) =>
      vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response(null, { status }));

    it('checkLanding passes the SSRF-safe dispatcher and redirect manual', async () => {
      const fetchSpy = answer(200);

      expect(await service.checkLanding('https://shop.example.com/')).toEqual({
        ok: true,
        status: 200,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] as [string, any];
      expect(url).toBe('https://shop.example.com/');
      expect(init.redirect).toBe('manual');
      expect(init.dispatcher).toBeDefined();
      expect(init.signal).toBeInstanceOf(AbortSignal);
    });

    it('checkLanding counts a 301 as ok without following it', async () => {
      const fetchSpy = answer(301);

      expect(await service.checkLanding('https://shop.example.com/')).toEqual({
        ok: true,
        status: 301,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('checkLanding treats 404 and 500 as not ok with their status', async () => {
      answer(404);
      expect(await service.checkLanding('https://shop.example.com/')).toEqual({
        ok: false,
        status: 404,
      });

      vi.restoreAllMocks();
      answer(500);
      expect(await service.checkLanding('https://shop.example.com/')).toEqual({
        ok: false,
        status: 500,
      });
    });

    it('checkLanding returns status null when fetch aborts on timeout', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(
        new DOMException('The operation timed out.', 'TimeoutError')
      );

      expect(await service.checkLanding('https://shop.example.com/')).toEqual({
        ok: false,
        status: null,
      });
    });

    it('checkLanding refuses http without fetching', async () => {
      const fetchSpy = answer(200);

      expect(await service.checkLanding('http://example.com')).toEqual({
        ok: false,
        status: null,
      });
      expect(await service.checkLanding('not a url')).toEqual({
        ok: false,
        status: null,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  it('media returns only the org files mapped to the fields and the kind of each and 404s for a non-admin', async () => {
    media.getMedia.mockResolvedValue({
      pages: 2,
      results: [
        {
          id: 'm1',
          name: 'a.png',
          originalName: 'secret.png',
          path: 'https://fixture.test/a.png',
          thumbnail: null,
          alt: 'alt',
          createdAt: new Date(),
        },
        {
          id: 'm2',
          name: 'b.mp4',
          path: 'https://fixture.test/b.mp4',
          thumbnail: null,
          alt: null,
          createdAt: new Date(),
        },
      ],
    });

    expect(await service.media(ctx.a.admin, ctx.a.id, 3)).toEqual({
      pages: 2,
      results: [
        {
          id: 'm1',
          name: 'a.png',
          path: 'https://fixture.test/a.png',
          thumbnail: null,
          kind: 'IMAGE',
        },
        {
          id: 'm2',
          name: 'b.mp4',
          path: 'https://fixture.test/b.mp4',
          thumbnail: null,
          kind: 'VIDEO',
        },
      ],
    });
    expect(media.getMedia).toHaveBeenCalledWith(ctx.a.id, 3);

    media.getMedia.mockClear();
    await expect(service.media(ctx.a.admin, ctx.b.id, 1)).rejects.toThrow(
      NotFoundException
    );
    expect(media.getMedia).not.toHaveBeenCalled();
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

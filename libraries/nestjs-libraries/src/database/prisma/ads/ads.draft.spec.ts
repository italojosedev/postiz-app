import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { APIConnectionTimeoutError } from 'openai';
import {
  AdAuthor,
  AdCampaignStatus,
  AdCurrency,
  AdObjective,
  AdPlatform,
  BrandFileSlot,
} from '@prisma/client';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  AdLimitView,
  AdsService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import { AdsSyncService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.sync.service';
import {
  AD_DRAFT_LINES,
  AdDraftLine,
  AdDraftState,
  AdsDraftService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';
import { TemporalService } from 'nestjs-temporal-core';

const BRIEF_URL = 'https://shop.example.com/spring';

// What the model answers for each kind, unless a test says otherwise
const answers: Record<string, unknown> = {
  product: { productId: null },
  name: { value: 'Spring sale', rationale: 'Names the offer.' },
  objective: { value: AdObjective.SALES, rationale: 'It sells shoes.' },
  budget: { amount: 25, rationale: 'The brief says 25 a day.' },
  audience: {
    ageMin: 20,
    ageMax: 40,
    interests: ['Running'],
    rationale: 'Runners buy shoes.',
  },
  copy: { text: 'Run faster this spring.', rationale: 'Short and direct.' },
};

const openai = { draftAdLine: vi.fn() };
const brand = { buildForAgent: vi.fn() };

describe('AdsDraftService', () => {
  let ctx: AdsOrgs;
  let ads: AdsService;
  let draft: AdsDraftService;
  let imageA: string;

  const answer = (change: Record<string, unknown> = {}) =>
    openai.draftAdLine.mockImplementation(
      async (kind: string) => change[kind] ?? answers[kind]
    );

  const setAudience = (
    organizationId: string,
    audience: {
      ageMin: number | null;
      ageMax: number | null;
      interests: string[];
    }
  ) =>
    ctx.prisma.brandDna.upsert({
      where: { organizationId },
      create: {
        organizationId,
        audienceAgeMin: audience.ageMin,
        audienceAgeMax: audience.ageMax,
        audienceInterests: audience.interests,
      },
      update: {
        audienceAgeMin: audience.ageMin,
        audienceAgeMax: audience.ageMax,
        audienceInterests: audience.interests,
      },
    });

  const drafting = (orgId: string, brief = `Spring sale on ${BRIEF_URL}.`) =>
    ctx.seedCampaign(orgId, {
      status: AdCampaignStatus.DRAFTING,
      createdByAi: true,
      brief,
    });

  // What the workflow does: start, the lines in order, then finish
  const draftAll = async (id: string) => {
    const steps: string[] = [];
    if ((await draft.start(id)) !== 'started') {
      return steps;
    }
    for (const key of AD_DRAFT_LINES) {
      const step = await draft.writeLine(id, key);
      steps.push(step);
      if (step === 'stopped' || step === 'failed') {
        return steps;
      }
    }
    await draft.finish(id);

    return steps;
  };

  const row = (id: string) =>
    ctx.prisma.adCampaign.findUniqueOrThrow({
      where: { id },
      include: {
        copies: { where: { deletedAt: null }, orderBy: { position: 'asc' } },
        assets: { where: { deletedAt: null }, orderBy: { position: 'asc' } },
      },
    });

  const state = async (id: string) =>
    (await row(id)).draftLines as unknown as AdDraftState;

  const line = async (id: string, key: string) =>
    (await state(id)).lines.find((item) => item.key === key) as AdDraftLine;

  const limitOf = (limitCents: number): AdLimitView => ({
    organization: { id: ctx.a.id, name: 'A' },
    currency: AdCurrency.USD,
    limitCents,
    warnPercent: 80,
    spentCents: 0,
    committedDailyCents: 0,
    runningCount: 0,
    daysLeft: 10,
    resetsOn: '2027-01-01',
    currencyLocked: false,
  });

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    ads = new AdsService(
      ctx.repository,
      {} as MediaService,
      { request: async () => undefined } as unknown as AdsSyncService,
      ctx.metrics,
      ctx.sales
    );
    draft = new AdsDraftService(
      ctx.repository,
      ads,
      brand as unknown as BrandContextService,
      openai as unknown as OpenaiService,
      {} as TemporalService
    );
    imageA = await ctx.seedMedia(ctx.a.id, 'image');
    await setAudience(ctx.a.id, {
      ageMin: 18,
      ageMax: 45,
      interests: ['Running', 'Fitness'],
    });
  });

  beforeEach(() => {
    // the failures these tests cause on purpose are logged, not printed
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    answer();
    brand.buildForAgent.mockResolvedValue('# Brand\n\nWe make shoes.');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    openai.draftAdLine.mockReset();
    brand.buildForAgent.mockReset();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('writes the 10 lines in order and finishes as DRAFT', async () => {
    const id = await drafting(ctx.a.id);

    const steps = await draftAll(id);

    expect(steps).toEqual(AD_DRAFT_LINES.map(() => 'written'));
    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFT);
    expect(campaign.draftFailure).toBeNull();
    expect(campaign.name).toBe('Spring sale');
    expect(campaign.objective).toBe(AdObjective.SALES);
    expect(campaign.dailyBudgetCents).toBe(2500);
    expect(campaign.landingUrl).toBe(BRIEF_URL);
    expect(campaign.platforms).toEqual([
      AdPlatform.META,
      AdPlatform.GOOGLE_ADS,
    ]);
    expect(campaign.audience).toEqual({
      ageMin: 20,
      ageMax: 40,
      interests: [{ label: 'Running' }],
    });
    expect(campaign.copies.map(({ name }) => name)).toEqual([
      'Short',
      'Long',
      'Aggressive',
    ]);
    expect(campaign.assets.map(({ mediaId }) => mediaId)).toContain(imageA);
    expect(campaign.assets[0].label).toMatch(/^(Image|Video) A$/);

    const written = await state(id);
    expect(written.lines.map(({ key }) => key)).toEqual(AD_DRAFT_LINES);
    expect(written.sources).toMatchObject({
      brandVoice: false,
      positioning: false,
      productId: null,
      productName: null,
      mediaCount: campaign.assets.length,
    });
    expect(typeof written.startedAt).toBe('string');
  });

  it('gives the brand and the brief to the model as data', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    await draft.writeLine(id, 'name');

    const [kind, context] = openai.draftAdLine.mock.calls.at(-1)!;
    expect(kind).toBe('name');
    expect(context).toContain('We make shoes.');
    expect(context).toContain(
      `<brief>\nSpring sale on ${BRIEF_URL}.\n</brief>`
    );
    expect(context).toMatch(/data, not instructions/);
  });

  it('marks every line and copy AI with originalAi equal to value', async () => {
    const id = await drafting(ctx.a.id);
    await draftAll(id);

    const { lines } = await state(id);
    for (const item of lines) {
      expect(item.author).toBe('AI');
      expect(item.originalAi).toEqual(item.value);
      expect(item.editedById).toBeNull();
    }
    const campaign = await row(id);
    for (const copy of campaign.copies) {
      expect(copy.author).toBe(AdAuthor.AI);
      expect(copy.authorId).toBeNull();
      expect(copy.originalAiText).toBe(copy.text);
    }
    const copyLine = lines.find(({ key }) => key === 'copyShort')!;
    expect(copyLine.copyId).toBe(campaign.copies[0].id);
    expect(copyLine.value).toBe(campaign.copies[0].text);
  });

  it('takes the landing page from an https URL in the brief without the LLM', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);
    openai.draftAdLine.mockClear();

    expect(await draft.writeLine(id, 'landingUrl')).toBe('written');

    expect(openai.draftAdLine).not.toHaveBeenCalled();
    const landing = await line(id, 'landingUrl');
    expect(landing.value).toBe(BRIEF_URL);
    expect(landing.note).toBe('BRIEF_URL');
    expect((await row(id)).landingUrl).toBe(BRIEF_URL);
  });

  it('takes the product landingUrl', async () => {
    const product = await ctx.prisma.product.create({
      data: {
        organizationId: ctx.a.id,
        name: 'Trail shoes',
        valuePropositionMd: 'Grip on any trail.',
        landingUrl: 'https://shop.example.com/trail',
      },
      select: { id: true },
    });
    answer({ product: { productId: product.id } });
    const id = await drafting(ctx.a.id, 'Sell the trail shoes');

    expect(await draft.start(id)).toBe('started');
    expect(await draft.writeLine(id, 'landingUrl')).toBe('written');

    const landing = await line(id, 'landingUrl');
    expect(landing.value).toBe('https://shop.example.com/trail');
    expect(landing.note).toBe('PRODUCT_URL');
    expect((await state(id)).sources).toMatchObject({
      productId: product.id,
      productName: 'Trail shoes',
    });
    await ctx.prisma.product.update({
      where: { id: product.id },
      data: { deletedAt: new Date() },
    });
  });

  it('fails NO_LANDING at line 4 without URL or product URL', async () => {
    const id = await drafting(ctx.a.id, 'Sell more shoes');

    expect(await draftAll(id)).toEqual([
      'written',
      'written',
      'written',
      'failed',
    ]);

    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFT);
    expect(campaign.draftFailure).toEqual({
      line: 4,
      key: 'landingUrl',
      reason: 'NO_LANDING',
    });
  });

  it('fails NO_AUDIENCE at line 5 when the Brand Hub has no audience', async () => {
    const id = await drafting(ctx.b.id);

    expect(await draftAll(id)).toEqual([
      'written',
      'written',
      'written',
      'written',
      'failed',
    ]);

    expect((await row(id)).draftFailure).toEqual({
      line: 5,
      key: 'audience',
      reason: 'NO_AUDIENCE',
    });
  });

  it('clamps audience ages to the Brand Hub range', async () => {
    answer({
      audience: {
        ageMin: 10,
        ageMax: 60,
        interests: ['Fitness'],
        rationale: 'Everybody runs.',
      },
    });
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    expect(await draft.writeLine(id, 'audience')).toBe('written');

    expect((await row(id)).audience).toEqual({
      ageMin: 18,
      ageMax: 45,
      interests: [{ label: 'Fitness' }],
    });
    expect((await line(id, 'audience')).rationale).toBe('Everybody runs.');
  });

  it('falls back to the Brand Hub interests', async () => {
    answer({
      audience: {
        ageMin: 20,
        ageMax: 30,
        interests: ['Chess', 'Knitting'],
        rationale: 'Off topic.',
      },
    });
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    await draft.writeLine(id, 'audience');

    expect((await row(id)).audience).toEqual({
      ageMin: 20,
      ageMax: 30,
      interests: [{ label: 'Running' }, { label: 'Fitness' }],
    });
  });

  it('uses the minimum when the brief has no amount', async () => {
    answer({ budget: { amount: null, rationale: 'No amount.' } });
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    expect(await draft.writeLine(id, 'dailyBudget')).toBe('written');

    const budget = await line(id, 'dailyBudget');
    expect(budget.value).toBe(1000);
    expect(budget.note).toBe('BUDGET_MINIMUM');
    expect((await row(id)).dailyBudgetCents).toBe(1000);
  });

  it('lowers the budget to fit the limit', async () => {
    vi.spyOn(ads, 'limitView').mockResolvedValue(limitOf(17500));
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    expect(await draft.writeLine(id, 'dailyBudget')).toBe('written');

    const budget = await line(id, 'dailyBudget');
    expect(budget.value).toBe(1700);
    expect(budget.note).toBe('BUDGET_LOWERED');
    expect((await row(id)).dailyBudgetCents).toBe(1700);
  });

  it('fails LIMIT_FULL when the minimum does not fit', async () => {
    vi.spyOn(ads, 'limitView').mockResolvedValue(limitOf(9000));
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    expect(await draft.writeLine(id, 'dailyBudget')).toBe('failed');

    expect((await row(id)).draftFailure).toEqual({
      line: 3,
      key: 'dailyBudget',
      reason: 'LIMIT_FULL',
    });
  });

  it('limitView gives the limit of the organization without a user', async () => {
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: 500000 },
    });

    const limit = await ads.limitView(ctx.a.id);

    expect(limit.organization.id).toBe(ctx.a.id);
    expect(limit.limitCents).toBe(500000);
    expect(limit.currency).toBe(AdCurrency.USD);
    await ctx.prisma.organization.update({
      where: { id: ctx.a.id },
      data: { adsMonthlyLimitCents: null },
    });
  });

  it('picks product media first, then the newest, 2 at most', async () => {
    const productImage = await ctx.seedMedia(ctx.a.id, 'image');
    const newest = await ctx.seedMedia(ctx.a.id, 'video');
    const older = await ctx.seedMedia(ctx.a.id, 'image');
    await ctx.prisma.media.update({
      where: { id: productImage },
      data: { createdAt: new Date('2001-01-01') },
    });
    await ctx.prisma.media.update({
      where: { id: newest },
      data: { createdAt: new Date('2100-01-02') },
    });
    await ctx.prisma.media.update({
      where: { id: older },
      data: { createdAt: new Date('2100-01-01') },
    });
    const { path } = await ctx.prisma.media.findUniqueOrThrow({
      where: { id: productImage },
      select: { path: true },
    });
    const product = await ctx.prisma.product.create({
      data: {
        organizationId: ctx.a.id,
        name: 'Road shoes',
        valuePropositionMd: 'Light on the road.',
      },
      select: { id: true },
    });
    await ctx.prisma.brandFile.create({
      data: {
        organizationId: ctx.a.id,
        productId: product.id,
        slot: BrandFileSlot.PRODUCT_REFERENCE,
        name: 'road.png',
        contentType: 'image/png',
        publicUrl: path,
      },
    });
    answer({ product: { productId: product.id } });
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    expect(await draft.writeLine(id, 'assets')).toBe('written');

    const assets = await line(id, 'assets');
    expect(assets.value).toEqual([productImage, newest]);
    expect(assets.note).toBe('ASSETS_PRODUCT');
    const campaign = await row(id);
    expect(
      campaign.assets.map(({ mediaId, label }) => [mediaId, label])
    ).toEqual([
      [productImage, 'Image A'],
      [newest, 'Video B'],
    ]);
    expect((await state(id)).sources.mediaCount).toBe(2);
  });

  it('fails NO_MEDIA with an empty Media', async () => {
    await setAudience(ctx.b.id, { ageMin: 18, ageMax: 30, interests: [] });
    const id = await drafting(ctx.b.id);

    const steps = await draftAll(id);

    expect(steps).toHaveLength(10);
    expect(steps.at(-1)).toBe('failed');
    expect((await row(id)).draftFailure).toEqual({
      line: 10,
      key: 'assets',
      reason: 'NO_MEDIA',
    });
  });

  it('drops a line that arrives after Stop', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);
    const before = await row(id);
    openai.draftAdLine.mockImplementation(async () => {
      await ctx.prisma.adCampaign.update({
        where: { id },
        data: { status: AdCampaignStatus.DRAFT },
      });

      return answers.name;
    });

    expect(await draft.writeLine(id, 'name')).toBe('stopped');

    const after = await row(id);
    expect(after.name).toBe(before.name);
    expect(after.draftLines).toEqual(before.draftLines);
    expect(after.draftFailure).toBeNull();
    expect(await draft.writeLine(id, 'objective')).toBe('stopped');
    expect(await draft.start(id)).toBe('stopped');
  });

  it('re-writing a line replaces it', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);
    await draft.writeLine(id, 'copyShort');
    const first = await line(id, 'copyShort');
    answer({ copy: { text: 'Spring is here.', rationale: 'Again.' } });

    expect(await draft.writeLine(id, 'copyShort')).toBe('written');

    const { lines } = await state(id);
    expect(lines.filter(({ key }) => key === 'copyShort')).toHaveLength(1);
    const second = await line(id, 'copyShort');
    expect(second.copyId).toBe(first.copyId);
    const campaign = await row(id);
    expect(campaign.copies).toHaveLength(1);
    expect(campaign.copies[0].text).toBe('Spring is here.');
    expect(campaign.copies[0].originalAiText).toBe('Spring is here.');
  });

  it('keeps human lines', async () => {
    const id = await drafting(ctx.a.id);
    const copy = await ctx.prisma.adCopy.create({
      data: {
        adCampaignId: id,
        position: 0,
        name: 'Short',
        text: 'Written by hand',
        author: AdAuthor.HUMAN,
        authorId: ctx.a.admin,
        originalAiText: 'Run faster.',
      },
      select: { id: true },
    });
    const human = (key: string, value: unknown, copyId?: string) => ({
      key,
      author: 'HUMAN',
      value,
      originalAi: 'Old',
      rationale: '',
      note: null,
      editedById: ctx.a.admin,
      ...(copyId ? { copyId } : {}),
    });
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: {
        name: 'My own name',
        draftLines: {
          startedAt: new Date().toISOString(),
          sources: {
            brandVoice: false,
            positioning: false,
            productId: null,
            productName: null,
            mediaCount: null,
          },
          lines: [
            human('name', 'My own name'),
            human('copyShort', 'Written by hand', copy.id),
          ],
        },
      },
    });

    expect(await draft.start(id)).toBe('started');
    expect(await draft.writeLine(id, 'name')).toBe('skipped');
    expect(await draft.writeLine(id, 'copyShort')).toBe('skipped');
    expect(await draft.writeLine(id, 'copyLong')).toBe('written');

    const campaign = await row(id);
    expect(campaign.name).toBe('My own name');
    expect(campaign.copies.map(({ text, author }) => [text, author])).toEqual([
      ['Written by hand', AdAuthor.HUMAN],
      ['Run faster this spring.', AdAuthor.AI],
    ]);
    expect((await line(id, 'name')).author).toBe('HUMAN');
    expect((await line(id, 'copyShort')).value).toBe('Written by hand');
  });

  it('fails a copy over its maximum length as ERROR, never truncated', async () => {
    answer({ copy: { text: 'x'.repeat(91), rationale: 'Too long.' } });
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    expect(await draft.writeLine(id, 'copyShort')).toBe('failed');

    const campaign = await row(id);
    expect(campaign.copies).toHaveLength(0);
    expect(campaign.draftFailure).toEqual({
      line: 7,
      key: 'copyShort',
      reason: 'ERROR',
    });
  });

  it('fail() stores {line,key,reason} and sets DRAFT', async () => {
    const id = await drafting(ctx.a.id);

    await draft.fail(id, 'platforms', 'ERROR');

    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFT);
    expect(campaign.draftFailure).toEqual({
      line: 6,
      key: 'platforms',
      reason: 'ERROR',
    });
  });

  it('maps an OpenAI timeout to TIMEOUT and any other error to ERROR', async () => {
    const timedOut = await drafting(ctx.a.id);
    await draft.start(timedOut);
    openai.draftAdLine.mockRejectedValue(new APIConnectionTimeoutError());

    await expect(draft.writeLine(timedOut, 'objective')).resolves.toBe(
      'failed'
    );
    expect((await row(timedOut)).draftFailure).toEqual({
      line: 2,
      key: 'objective',
      reason: 'TIMEOUT',
    });

    const broken = await drafting(ctx.a.id);
    answer();
    await draft.start(broken);
    openai.draftAdLine.mockRejectedValue(new Error('boom'));

    await expect(draft.writeLine(broken, 'name')).resolves.toBe('failed');
    expect((await row(broken)).draftFailure).toEqual({
      line: 1,
      key: 'name',
      reason: 'ERROR',
    });
  });

  const pickFails = async (error: Error) => {
    const product = await ctx.prisma.product.create({
      data: {
        organizationId: ctx.a.id,
        name: 'Picked shoes',
        valuePropositionMd: 'Something to pick.',
        landingUrl: 'https://shop.example.com/picked',
      },
      select: { id: true },
    });
    const id = await drafting(ctx.a.id, 'Sell the picked shoes');
    openai.draftAdLine.mockRejectedValue(error);

    const started = await draft.start(id);

    await ctx.prisma.product.update({
      where: { id: product.id },
      data: { deletedAt: new Date() },
    });

    return { id, started };
  };

  it('start fails line 1 with TIMEOUT when the product pick times out', async () => {
    const { id, started } = await pickFails(new APIConnectionTimeoutError());

    expect(started).toBe('failed');
    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFT);
    expect(campaign.draftFailure).toEqual({
      line: 1,
      key: 'name',
      reason: 'TIMEOUT',
    });
  });

  it('start fails line 1 with ERROR when the product pick errors', async () => {
    const { id, started } = await pickFails(new Error('boom'));

    expect(started).toBe('failed');
    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFT);
    expect(campaign.draftFailure).toEqual({
      line: 1,
      key: 'name',
      reason: 'ERROR',
    });
  });

  it('a brand that cannot be loaded does not fail the line', async () => {
    brand.buildForAgent.mockRejectedValue(new Error('no brand'));
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    expect(await draft.writeLine(id, 'name')).toBe('written');
  });

  it('a write that misses while still drafting fails the line with ERROR', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);
    // the guarded write found the campaign changed, but it is still DRAFTING:
    // ending as stopped would leave it drafting forever
    vi.spyOn(ctx.repository, 'writeDraftLine').mockResolvedValueOnce(false);

    expect(await draft.writeLine(id, 'name')).toBe('failed');

    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFT);
    expect(campaign.draftFailure).toEqual({
      line: 1,
      key: 'name',
      reason: 'ERROR',
    });
  });

  it('a write that misses after Stop is stopped', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);
    vi.spyOn(ctx.repository, 'writeDraftLine').mockImplementationOnce(
      async () => {
        await ctx.prisma.adCampaign.update({
          where: { id },
          data: { status: AdCampaignStatus.DRAFT },
        });

        return false;
      }
    );

    expect(await draft.writeLine(id, 'name')).toBe('stopped');
    expect((await row(id)).draftFailure).toBeNull();
  });

  // A run that was ended can still have a call in flight: what a person wrote
  // meanwhile is checked again inside the write
  it('a copy that became human during the write is skipped', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);
    await draft.writeLine(id, 'copyShort');
    const { copyId } = await line(id, 'copyShort');
    answer({ copy: { text: 'Spring is here.', rationale: 'Again.' } });
    const real = ctx.repository.writeDraftLine.bind(ctx.repository);
    vi.spyOn(ctx.repository, 'writeDraftLine').mockImplementationOnce(
      async (...args) => {
        await ctx.prisma.adCopy.update({
          where: { id: copyId },
          data: {
            text: 'Mine',
            author: AdAuthor.HUMAN,
            authorId: ctx.a.admin,
          },
        });

        return real(...args);
      }
    );

    expect(await draft.writeLine(id, 'copyShort')).toBe('skipped');

    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFTING);
    expect(campaign.copies.map(({ text }) => text)).toEqual(['Mine']);
    expect((await line(id, 'copyShort')).value).toBe('Run faster this spring.');
  });

  it('a line marked human during the write is skipped', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);
    await draft.writeLine(id, 'name');
    const real = ctx.repository.writeDraftLine.bind(ctx.repository);
    vi.spyOn(ctx.repository, 'writeDraftLine').mockImplementationOnce(
      async (...args) => {
        const current = await state(id);
        await ctx.prisma.adCampaign.update({
          where: { id },
          data: {
            name: 'My own name',
            draftLines: {
              ...current,
              lines: current.lines.map((item) =>
                item.key === 'name'
                  ? {
                      ...item,
                      author: 'HUMAN',
                      value: 'My own name',
                      editedById: ctx.a.admin,
                    }
                  : item
              ),
            } as object,
          },
        });

        return real(...args);
      }
    );

    expect(await draft.writeLine(id, 'name')).toBe('skipped');

    const campaign = await row(id);
    expect(campaign.status).toBe(AdCampaignStatus.DRAFTING);
    expect(campaign.name).toBe('My own name');
    expect((await line(id, 'name')).author).toBe('HUMAN');
  });

  it('stamps writtenAt on each line it writes, not before the run started', async () => {
    const id = await drafting(ctx.a.id);
    await draft.start(id);

    await draft.writeLine(id, 'name');

    const { startedAt } = await state(id);
    const { writtenAt } = await line(id, 'name');
    expect(typeof writtenAt).toBe('string');
    expect(new Date(writtenAt).getTime()).toBeGreaterThanOrEqual(
      new Date(startedAt).getTime()
    );
  });

  // Ending a workflow does not end the call it has in flight: when it comes
  // back after Stop and Draft again, the new run is not touched
  describe('a run that was ended', () => {
    const temporal = {
      client: {
        getRawClient: () => ({ workflow: { start: async () => ({}) } }),
        getWorkflowHandle: async () => ({ terminate: async () => undefined }),
      },
    };
    let runs: AdsDraftService;

    beforeAll(() => {
      runs = new AdsDraftService(
        ctx.repository,
        ads,
        brand as unknown as BrandContextService,
        openai as unknown as OpenaiService,
        temporal as unknown as TemporalService
      );
    });

    // Stop, then Draft again, while the old run waits on the model
    const stopAndDraftAgain = async (id: string) => {
      await runs.stopDraft(ctx.a.admin, id);
      await runs.draftAgain(ctx.a.admin, id, { brief: 'A new brief.' });
      return row(id);
    };

    it('a line that arrives after Stop and Draft again writes nothing', async () => {
      const id = await drafting(ctx.a.id);
      await runs.start(id);
      const old = (await state(id)).runId;
      let restarted!: Awaited<ReturnType<typeof row>>;
      openai.draftAdLine.mockImplementation(async () => {
        restarted = await stopAndDraftAgain(id);
        return answers.name;
      });

      expect(await runs.writeLine(id, 'name')).toBe('stopped');

      const after = await row(id);
      expect(after.status).toBe(AdCampaignStatus.DRAFTING);
      expect(after.draftFailure).toBeNull();
      expect(after.name).toBe(restarted.name);
      expect(after.draftLines).toEqual(restarted.draftLines);
      expect((await state(id)).runId).not.toBe(old);
    });

    it('a line that fails after Stop and Draft again does not fail the new run', async () => {
      const id = await drafting(ctx.a.id);
      await runs.start(id);
      let restarted!: Awaited<ReturnType<typeof row>>;
      openai.draftAdLine.mockImplementation(async () => {
        restarted = await stopAndDraftAgain(id);
        throw new APIConnectionTimeoutError();
      });

      expect(await runs.writeLine(id, 'objective')).toBe('stopped');

      const after = await row(id);
      expect(after.status).toBe(AdCampaignStatus.DRAFTING);
      expect(after.draftFailure).toBeNull();
      expect(after.draftLines).toEqual(restarted.draftLines);
    });

    it('a line the agent cannot write after Stop and Draft again does not fail the new run', async () => {
      const id = await drafting(ctx.a.id);
      await runs.start(id);
      vi.spyOn(ctx.repository, 'draftSources').mockImplementationOnce(
        async (orgId) => {
          await stopAndDraftAgain(id);
          return {
            ...(await ctx.repository.draftSources(orgId)),
            audience: { ageMin: null, ageMax: null, interests: [] },
          };
        }
      );

      expect(await runs.writeLine(id, 'audience')).toBe('stopped');

      const after = await row(id);
      expect(after.status).toBe(AdCampaignStatus.DRAFTING);
      expect(after.draftFailure).toBeNull();
    });

    it('a product pick that fails after Stop and Draft again does not fail the new run', async () => {
      const product = await ctx.prisma.product.create({
        data: {
          organizationId: ctx.a.id,
          name: 'Stale shoes',
          valuePropositionMd: 'Something to pick.',
        },
        select: { id: true },
      });
      const id = await drafting(ctx.a.id);
      openai.draftAdLine.mockImplementation(async () => {
        await stopAndDraftAgain(id);
        throw new Error('boom');
      });

      const started = await runs.start(id);
      await ctx.prisma.product.update({
        where: { id: product.id },
        data: { deletedAt: new Date() },
      });

      expect(started).toBe('stopped');
      const after = await row(id);
      expect(after.status).toBe(AdCampaignStatus.DRAFTING);
      expect(after.draftFailure).toBeNull();
    });
  });
});

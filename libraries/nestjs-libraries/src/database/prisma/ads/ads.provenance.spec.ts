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
import { HttpException } from '@nestjs/common';
import { APIConnectionTimeoutError } from 'openai';
import {
  AdAuthor,
  AdCampaignStatus,
  AdObjective,
  AdPlatform,
  Role,
} from '@prisma/client';
import { TemporalService } from 'nestjs-temporal-core';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import { AdsService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.service';
import {
  AdDraftLine,
  AdDraftState,
  AdsDraftService,
} from '@gitroom/nestjs-libraries/database/prisma/ads/ads.draft.service';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import { OpenaiService } from '@gitroom/nestjs-libraries/openai/openai.service';
import {
  AdCopyWriteDto,
  AdDraftDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

const LANDING = 'https://shop.example.com/spring';
const AI_COPY = 'Run faster this spring.';

const openai = { draftAdLine: vi.fn() };
const brand = { buildForAgent: vi.fn() };

describe('Ads line provenance', () => {
  let ctx: AdsOrgs;
  let ads: AdsService;
  let draft: AdsDraftService;
  let imageA: string;
  // a second administrator of A: the one who edits what the first created
  let editor: string;

  const aiLine = (
    key: AdDraftLine['key'],
    value: unknown,
    extra: Partial<AdDraftLine> = {}
  ): AdDraftLine => ({
    key,
    author: 'AI',
    value,
    originalAi: value,
    rationale: 'Because.',
    note: null,
    editedById: null,
    ...extra,
  });

  // A draft the agent finished: the columns, one AI copy and the lines
  const aiDraft = async () => {
    const id = await ctx.seedCampaign(ctx.a.id, {
      name: 'Spring sale',
      status: AdCampaignStatus.DRAFT,
      createdByAi: true,
      brief: 'Spring sale.',
      dailyBudgetCents: 1000,
    });
    const { id: copyId } = await ctx.prisma.adCopy.create({
      data: {
        adCampaignId: id,
        position: 0,
        name: 'Short',
        text: AI_COPY,
        author: AdAuthor.AI,
        originalAiText: AI_COPY,
      },
      select: { id: true },
    });
    const state: AdDraftState = {
      startedAt: new Date().toISOString(),
      sources: {
        brandVoice: true,
        positioning: false,
        productId: null,
        productName: null,
        mediaCount: 1,
      },
      lines: [
        aiLine('name', 'Spring sale'),
        aiLine('objective', AdObjective.SALES),
        aiLine('dailyBudget', 1000),
        aiLine('landingUrl', LANDING),
        aiLine('audience', {
          ageMin: 20,
          ageMax: 40,
          interests: [{ label: 'Running' }],
        }),
        aiLine('platforms', [AdPlatform.META, AdPlatform.GOOGLE_ADS]),
        aiLine('copyShort', AI_COPY, { copyId }),
        aiLine('assets', [imageA]),
      ],
    };
    await ctx.prisma.adCampaign.update({
      where: { id },
      data: {
        objective: AdObjective.SALES,
        landingUrl: LANDING,
        platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
        audience: { ageMin: 20, ageMax: 40, interests: [{ label: 'Running' }] },
        draftLines: state as never,
      },
    });

    return { id, copyId };
  };

  // The form as the agent left it
  const form = (
    copyId: string,
    overrides: Partial<AdDraftDto> = {}
  ): AdDraftDto => ({
    organizationId: ctx.a.id,
    name: 'Spring sale',
    objective: AdObjective.SALES,
    landingUrl: LANDING,
    platforms: [AdPlatform.META, AdPlatform.GOOGLE_ADS],
    audience: { ageMin: 20, ageMax: 40, interests: [{ label: 'Running' }] },
    dailyBudgetCents: 1000,
    copies: [{ id: copyId, name: 'Short', text: AI_COPY }],
    assets: [{ mediaId: imageA }],
    ...overrides,
  });

  const campaign = (id: string) =>
    ctx.prisma.adCampaign.findUniqueOrThrow({
      where: { id },
      include: {
        copies: { where: { deletedAt: null }, orderBy: { position: 'asc' } },
      },
    });

  const lineOf = async (id: string, key: string) =>
    ((await campaign(id)).draftLines as unknown as AdDraftState).lines.find(
      (line) => line.key === key
    )!;

  const writeBody = (
    overrides: Partial<AdCopyWriteDto> = {}
  ): AdCopyWriteDto => ({
    organizationId: ctx.a.id,
    name: 'Short',
    context: {
      name: 'Spring sale',
      objective: AdObjective.SALES,
      landingUrl: LANDING,
      interests: ['Running'],
      otherCopies: ['Buy now.'],
    },
    ...overrides,
  });

  const httpError = async (promise: Promise<unknown>) => {
    const err = await promise.catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);

    return { status: err.getStatus(), body: err.getResponse() };
  };

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    ads = new AdsService(ctx.repository, {} as MediaService);
    draft = new AdsDraftService(
      ctx.repository,
      ads,
      brand as unknown as BrandContextService,
      openai as unknown as OpenaiService,
      {} as TemporalService
    );
    imageA = await ctx.seedMedia(ctx.a.id, 'image');
    editor = ctx.b.admin;
    await ctx.prisma.userOrganization.create({
      data: { userId: editor, organizationId: ctx.a.id, role: Role.ADMIN },
    });
  });

  beforeEach(() => {
    brand.buildForAgent.mockResolvedValue('# Brand\n\nWe make shoes.');
    openai.draftAdLine.mockResolvedValue({
      text: ` ${AI_COPY} `,
      rationale: 'Short and direct.',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    openai.draftAdLine.mockReset();
    brand.buildForAgent.mockReset();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('editing an AI line makes it HUMAN with editedById and adds the editor once', async () => {
    const { id, copyId } = await aiDraft();

    const view = await ads.update(
      editor,
      id,
      form(copyId, { name: 'Summer sale' })
    );

    expect(await lineOf(id, 'name')).toMatchObject({
      author: 'HUMAN',
      value: 'Summer sale',
      originalAi: 'Spring sale',
      editedById: editor,
    });
    expect(view.draft?.lines.find(({ key }) => key === 'name')).toMatchObject({
      author: 'HUMAN',
      editedBy: { id: editor, name: 'Admin' },
    });
    expect(await lineOf(id, 'objective')).toMatchObject({ author: 'AI' });
    expect((await campaign(id)).editedByIds).toEqual([editor]);

    await ads.update(editor, id, form(copyId, { name: 'Summer sale!' }));
    expect((await campaign(id)).editedByIds).toEqual([editor]);
    expect(await lineOf(id, 'name')).toMatchObject({
      value: 'Summer sale!',
      editedById: editor,
    });
  });

  it('saving an unchanged AI line keeps it AI', async () => {
    const { id, copyId } = await aiDraft();

    // the same values, platforms in another order
    await ads.update(
      editor,
      id,
      form(copyId, { platforms: [AdPlatform.GOOGLE_ADS, AdPlatform.META] })
    );

    const row = await campaign(id);
    expect(
      (row.draftLines as unknown as AdDraftState).lines.map(
        ({ author, editedById }) => [author, editedById]
      )
    ).toEqual(Array(8).fill(['AI', null]));
    expect(row.editedByIds).toEqual([]);
    expect(row.copies[0]).toMatchObject({
      author: AdAuthor.AI,
      authorId: null,
      originalAiText: AI_COPY,
    });
  });

  it('restoring originalAi makes it AI again', async () => {
    const { id, copyId } = await aiDraft();
    const audience = {
      ageMin: 25,
      ageMax: 40,
      interests: [{ label: 'Running' }],
    };
    await ads.update(editor, id, form(copyId, { audience }));
    expect(await lineOf(id, 'audience')).toMatchObject({
      author: 'HUMAN',
      editedById: editor,
    });

    await ads.update(editor, id, form(copyId));

    expect(await lineOf(id, 'audience')).toMatchObject({
      author: 'AI',
      editedById: null,
      value: { ageMin: 20, ageMax: 40, interests: [{ label: 'Running' }] },
    });
    // the history keeps who edited it
    expect((await campaign(id)).editedByIds).toEqual([editor]);
  });

  it('editing an AI copy makes it HUMAN and keeps originalAiText', async () => {
    const { id, copyId } = await aiDraft();

    const view = await ads.update(
      editor,
      id,
      form(copyId, {
        copies: [{ id: copyId, name: 'Short', text: 'Run much faster.' }],
      })
    );

    expect((await campaign(id)).copies[0]).toMatchObject({
      id: copyId,
      text: 'Run much faster.',
      author: AdAuthor.HUMAN,
      authorId: editor,
      originalAiText: AI_COPY,
    });
    expect(await lineOf(id, 'copyShort')).toMatchObject({
      author: 'HUMAN',
      value: 'Run much faster.',
      originalAi: AI_COPY,
      editedById: editor,
    });
    expect(
      view.draft?.lines.find(({ key }) => key === 'copyShort')
    ).toMatchObject({
      author: AdAuthor.HUMAN,
      value: 'Run much faster.',
      originalAi: AI_COPY,
      editedBy: { id: editor, name: 'Admin' },
    });
    expect((await campaign(id)).editedByIds).toEqual([editor]);
  });

  it('restoring an AI copy text makes it AI', async () => {
    const { id, copyId } = await aiDraft();
    await ads.update(
      editor,
      id,
      form(copyId, {
        copies: [{ id: copyId, name: 'Short', text: 'Run much faster.' }],
      })
    );

    await ads.update(editor, id, form(copyId));

    expect((await campaign(id)).copies[0]).toMatchObject({
      text: AI_COPY,
      author: AdAuthor.AI,
      authorId: null,
      originalAiText: AI_COPY,
    });
    expect(await lineOf(id, 'copyShort')).toMatchObject({
      author: 'AI',
      value: AI_COPY,
      editedById: null,
    });
  });

  it('a copy rewritten with AI on an existing row is AI with the new text', async () => {
    const { id, copyId } = await aiDraft();

    await ads.update(
      editor,
      id,
      form(copyId, {
        copies: [
          {
            id: copyId,
            name: 'Short',
            text: 'Spring is here.',
            author: AdAuthor.AI,
            originalAiText: 'Spring is here.',
          },
        ],
      })
    );

    expect((await campaign(id)).copies[0]).toMatchObject({
      author: AdAuthor.AI,
      authorId: null,
      originalAiText: 'Spring is here.',
    });
    expect(await lineOf(id, 'copyShort')).toMatchObject({
      author: 'AI',
      value: 'Spring is here.',
      originalAi: 'Spring is here.',
    });
  });

  it('removing the copy of an AI line makes the line HUMAN', async () => {
    const { id, copyId } = await aiDraft();

    await ads.update(editor, id, form(copyId, { copies: [] }));

    expect(await lineOf(id, 'copyShort')).toMatchObject({
      author: 'HUMAN',
      value: null,
      editedById: editor,
    });
  });

  it('a new copy with author AI and text === originalAiText is saved as AI', async () => {
    const { id, copyId } = await aiDraft();

    await ads.update(
      editor,
      id,
      form(copyId, {
        copies: [
          { id: copyId, name: 'Short', text: AI_COPY },
          {
            name: 'Long',
            text: 'A longer story.',
            author: AdAuthor.AI,
            originalAiText: 'A longer story.',
          },
        ],
      })
    );

    expect((await campaign(id)).copies[1]).toMatchObject({
      name: 'Long',
      author: AdAuthor.AI,
      authorId: null,
      originalAiText: 'A longer story.',
    });
  });

  it('create keeps a copy written with AI as AI', async () => {
    const view = await ads.create(
      ctx.a.admin,
      form('', {
        copies: [
          {
            name: 'Short',
            text: 'Fresh.',
            author: AdAuthor.AI,
            originalAiText: 'Fresh.',
          },
        ],
      })
    );

    expect(view.copies[0]).toMatchObject({
      author: AdAuthor.AI,
      authorName: null,
      originalAiText: 'Fresh.',
    });
  });

  it('a new copy whose text differs from originalAiText is HUMAN', async () => {
    const { id, copyId } = await aiDraft();

    await ads.update(
      editor,
      id,
      form(copyId, {
        copies: [
          { id: copyId, name: 'Short', text: AI_COPY },
          {
            name: 'Long',
            text: 'A longer story, edited.',
            author: AdAuthor.AI,
            originalAiText: 'A longer story.',
          },
        ],
      })
    );

    expect((await campaign(id)).copies[1]).toMatchObject({
      author: AdAuthor.HUMAN,
      authorId: editor,
      originalAiText: 'A longer story.',
    });
  });

  it('a manual campaign (no draft) saves exactly as before', async () => {
    const created = await ads.create(
      ctx.a.admin,
      form('', { copies: [{ name: 'Short', text: 'Mine.' }] })
    );

    const view = await ads.update(
      editor,
      created.id,
      form(created.copies[0].id, {
        name: 'Renamed',
        copies: [{ id: created.copies[0].id, name: 'Short', text: 'Edited.' }],
      })
    );

    expect(view.draft).toBeNull();
    expect(view.editedBy).toEqual([]);
    expect(view.copies[0]).toMatchObject({
      text: 'Edited.',
      author: AdAuthor.HUMAN,
      authorName: 'Admin',
      originalAiText: null,
    });
    const row = await campaign(created.id);
    expect(row.copies[0].authorId).toBe(ctx.a.admin);
    expect(row.draftLines).toBeNull();
    expect(row.editedByIds).toEqual([]);
  });

  it('writeCopy returns an AI copy and saves nothing', async () => {
    // other spec files write copies meanwhile: only this organization counts
    const copies = () =>
      ctx.prisma.adCopy.count({
        where: { adCampaign: { organizationId: ctx.a.id } },
      });
    const before = await copies();

    const result = await draft.writeCopy(
      ctx.a.admin,
      writeBody({ rewrite: 'Old text to rewrite.' })
    );

    expect(result).toEqual({
      name: 'Short',
      text: AI_COPY,
      author: 'AI',
      originalAiText: AI_COPY,
    });
    expect(await copies()).toBe(before);
    expect(openai.draftAdLine).toHaveBeenCalledTimes(1);
    const [kind, context, instruction] = openai.draftAdLine.mock.calls[0];
    expect(kind).toBe('copy');
    expect(context).toContain('We make shoes.');
    expect(context).toContain('Old text to rewrite.');
    expect(context).toContain('Buy now.');
    expect(context).toContain('Spring sale');
    expect(instruction).toContain('90');
  });

  it('writeCopy for a non-admin org is 404', async () => {
    await expect(
      draft.writeCopy(ctx.a.user, writeBody())
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      draft.writeCopy(ctx.a.admin, writeBody({ organizationId: ctx.b.id }))
    ).rejects.toMatchObject({ status: 404 });
    expect(openai.draftAdLine).not.toHaveBeenCalled();
  });

  it('writeCopy maps a timeout to 504 TIMEOUT and other errors to 502 ERROR', async () => {
    openai.draftAdLine.mockRejectedValueOnce(new APIConnectionTimeoutError());
    expect(await httpError(draft.writeCopy(ctx.a.admin, writeBody()))).toEqual({
      status: 504,
      body: { reason: 'TIMEOUT' },
    });

    openai.draftAdLine.mockRejectedValueOnce(new Error('boom'));
    expect(await httpError(draft.writeCopy(ctx.a.admin, writeBody()))).toEqual({
      status: 502,
      body: { reason: 'ERROR' },
    });

    openai.draftAdLine.mockResolvedValueOnce(null);
    expect(await httpError(draft.writeCopy(ctx.a.admin, writeBody()))).toEqual({
      status: 502,
      body: { reason: 'ERROR' },
    });
  });

  it('writeCopy never cuts a copy that is too long', async () => {
    openai.draftAdLine.mockResolvedValueOnce({
      text: 'x'.repeat(91),
      rationale: 'Too long.',
    });

    expect(await httpError(draft.writeCopy(ctx.a.admin, writeBody()))).toEqual({
      status: 502,
      body: { reason: 'ERROR' },
    });
  });
});

import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import {
  BadRequestException,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { AdsController } from '@gitroom/backend/api/routes/ads.controller';
import { AdsProposalController } from '@gitroom/backend/api/routes/ads.proposal.controller';
import {
  AdApprovalsQueryDto,
  AdApproveDto,
  AdChangesApproveDto,
  AdProposalApproveDto,
  AdProposalEditDto,
} from '@gitroom/nestjs-libraries/dtos/ads/ad.campaign.dto';

const pipeFor = (
  method: keyof AdsController,
  index: number,
  type: 'body' | 'query'
) => {
  const metatype = Reflect.getMetadata(
    'design:paramtypes',
    AdsController.prototype,
    method
  )[index];
  const pipe = new ValidationPipe({ transform: true });
  return (value: unknown) => pipe.transform(value, { type, metatype });
};

const messagesOf = async (promise: Promise<unknown>) => {
  const err = await promise.catch((e) => e);
  expect(err).toBeInstanceOf(BadRequestException);
  return (err.getResponse() as { message: string[] }).message;
};

describe('AdsController', () => {
  const routes: [keyof AdsController, RequestMethod, string][] = [
    ['organizations', RequestMethod.GET, '/organizations'],
    ['counts', RequestMethod.GET, '/counts'],
    ['limits', RequestMethod.GET, '/limits'],
    ['saveLimits', RequestMethod.PUT, '/limits'],
    ['media', RequestMethod.GET, '/media'],
    ['checkLanding', RequestMethod.POST, '/check-landing'],
    ['draft', RequestMethod.POST, '/draft'],
    ['writeCopy', RequestMethod.POST, '/copies/write'],
    ['list', RequestMethod.GET, '/'],
    ['create', RequestMethod.POST, '/'],
    ['approvals', RequestMethod.GET, '/approvals'],
    ['get', RequestMethod.GET, '/:id'],
    ['checks', RequestMethod.GET, '/:id/checks'],
    ['update', RequestMethod.PUT, '/:id'],
    ['saveRunning', RequestMethod.PUT, '/:id/running'],
    ['send', RequestMethod.POST, '/:id/send'],
    ['approve', RequestMethod.POST, '/:id/approve'],
    ['start', RequestMethod.POST, '/:id/start'],
    ['backToDraft', RequestMethod.POST, '/:id/back-to-draft'],
    ['pause', RequestMethod.POST, '/:id/pause'],
    ['resume', RequestMethod.POST, '/:id/resume'],
    ['end', RequestMethod.POST, '/:id/end'],
    ['approveChanges', RequestMethod.POST, '/:id/changes/approve'],
    ['discardChanges', RequestMethod.POST, '/:id/changes/discard'],
    ['stopDraft', RequestMethod.POST, '/:id/draft/stop'],
    ['retryDraft', RequestMethod.POST, '/:id/draft/retry'],
    ['draftAgain', RequestMethod.POST, '/:id/draft/again'],
    ['losingMoney', RequestMethod.POST, '/:id/losing-money'],
  ];

  it('routes and methods match the table above', () => {
    for (const [method, verb, path] of routes) {
      const handler = AdsController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    }
    expect(Reflect.getMetadata(PATH_METADATA, AdsController)).toBe('/ads');
  });

  it('static routes are declared before :id', () => {
    const paths = Object.getOwnPropertyNames(AdsController.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) =>
        Reflect.getMetadata(
          PATH_METADATA,
          AdsController.prototype[name as keyof AdsController]
        )
      );
    const firstParam = paths.findIndex((path) => path.startsWith('/:id'));
    for (const fixed of [
      '/organizations',
      '/counts',
      '/limits',
      '/media',
      '/check-landing',
      '/draft',
      '/copies/write',
      '/approvals',
    ]) {
      const indexes = paths
        .map((path, index) => (path === fixed ? index : -1))
        .filter((index) => index !== -1);
      expect(indexes.length).toBeGreaterThan(0);
      expect(Math.max(...indexes)).toBeLessThan(firstParam);
    }
  });

  it('GET /ads/approvals is not taken by /:id', () => {
    const names = Object.getOwnPropertyNames(AdsController.prototype);
    const pathOf = (name: string) =>
      Reflect.getMetadata(
        PATH_METADATA,
        AdsController.prototype[name as keyof AdsController]
      );
    const methodOf = (name: string) =>
      Reflect.getMetadata(
        METHOD_METADATA,
        AdsController.prototype[name as keyof AdsController]
      );
    const approvals = names.findIndex(
      (name) =>
        pathOf(name) === '/approvals' && methodOf(name) === RequestMethod.GET
    );
    const get = names.findIndex(
      (name) => pathOf(name) === '/:id' && methodOf(name) === RequestMethod.GET
    );

    expect(approvals).toBeGreaterThan(-1);
    expect(approvals).toBeLessThan(get);
    expect(
      Reflect.getMetadata(
        'design:paramtypes',
        AdsController.prototype,
        'approvals'
      )[1]
    ).toBe(AdApprovalsQueryDto);
  });

  it('changes approve takes an optional expectedUpdatedAt', async () => {
    const pipe = pipeFor('approveChanges', 2, 'body');
    expect(
      Reflect.getMetadata(
        'design:paramtypes',
        AdsController.prototype,
        'approveChanges'
      )[2]
    ).toBe(AdChangesApproveDto);

    expect(await pipe(undefined)).toBeInstanceOf(AdChangesApproveDto);
    expect(
      (await pipe({ expectedUpdatedAt: '2026-12-08T10:00:00.000Z' }))
        .expectedUpdatedAt
    ).toBe('2026-12-08T10:00:00.000Z');
    expect(
      (await messagesOf(pipe({ expectedUpdatedAt: 'yesterday' }))).length
    ).toBe(1);
  });

  it('approve takes an optional expectedUpdatedAt', async () => {
    const pipe = pipeFor('approve', 2, 'body');
    expect(
      Reflect.getMetadata(
        'design:paramtypes',
        AdsController.prototype,
        'approve'
      )[2]
    ).toBe(AdApproveDto);

    expect(await pipe(undefined)).toBeInstanceOf(AdApproveDto);
    expect(
      (await pipe({ expectedUpdatedAt: '2026-12-08T10:00:00.000Z' }))
        .expectedUpdatedAt
    ).toBe('2026-12-08T10:00:00.000Z');
    expect(
      (await messagesOf(pipe({ expectedUpdatedAt: 'yesterday' }))).length
    ).toBe(1);
  });

  it('list rejects an unknown status', async () => {
    const message = await messagesOf(
      pipeFor('list', 1, 'query')({ status: 'DRAFT,NOPE' })
    );
    expect(message).toContain(
      'Use a comma separated list of campaign statuses.'
    );
  });

  it('the losing money choice is KEEP, TURN_OFF or V2', async () => {
    const pipe = pipeFor('losingMoney', 2, 'body');
    expect((await messagesOf(pipe({ choice: 'TURN_OFF_V2' }))).length).toBe(1);
    expect((await messagesOf(pipe({}))).length).toBe(1);
    expect((await pipe({ choice: 'KEEP' })).choice).toBe('KEEP');
    expect((await pipe({ choice: 'TURN_OFF' })).choice).toBe('TURN_OFF');
    expect((await pipe({ choice: 'V2' })).choice).toBe('V2');
  });

  it('the proposal routes are under /ads/:id/proposal', () => {
    const routes: [keyof AdsProposalController, RequestMethod, string][] = [
      ['view', RequestMethod.GET, '/:id/proposal'],
      ['cancel', RequestMethod.POST, '/:id/proposal/cancel'],
      ['discard', RequestMethod.POST, '/:id/proposal/discard'],
      ['retry', RequestMethod.POST, '/:id/proposal/retry'],
      ['edit', RequestMethod.PUT, '/:id/proposal'],
      ['approve', RequestMethod.POST, '/:id/proposal/approve'],
    ];
    for (const [method, verb, path] of routes) {
      const handler = AdsProposalController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    }
    expect(Reflect.getMetadata(PATH_METADATA, AdsProposalController)).toBe(
      '/ads'
    );
  });

  it('a proposal is approved as it was reviewed', async () => {
    // the body the approve handler validates
    const metatype = Reflect.getMetadata(
      'design:paramtypes',
      AdsProposalController.prototype,
      'approve'
    )[2];
    expect(metatype).toBe(AdProposalApproveDto);
    const pipe = new ValidationPipe({ transform: true });
    const approve = (value: unknown) =>
      pipe.transform(value, { type: 'body', metatype });

    expect(
      await approve({ expectedUpdatedAt: '2026-12-08T10:00:00.000Z' })
    ).toBeInstanceOf(AdProposalApproveDto);
    expect((await messagesOf(approve({}))).length).toBe(1);
    expect(
      (await messagesOf(approve({ expectedUpdatedAt: 'yesterday' }))).length
    ).toBe(1);
  });

  it('a proposal edit keeps one to ten copies and assets', async () => {
    const pipe = new ValidationPipe({ transform: true });
    const edit = (body: Record<string, unknown>) =>
      pipe.transform(
        {
          expectedUpdatedAt: '2026-12-08T10:00:00.000Z',
          dailyBudgetCents: 4000,
          copies: [{ name: 'One', text: 'Run faster' }],
          assets: [{ mediaId: 'media-1' }],
          ...body,
        },
        { type: 'body', metatype: AdProposalEditDto }
      );

    await expect(edit({})).resolves.toBeInstanceOf(AdProposalEditDto);
    expect((await messagesOf(edit({ copies: [] }))).length).toBeGreaterThan(0);
    expect((await messagesOf(edit({ assets: [] }))).length).toBeGreaterThan(0);
    expect(
      (
        await messagesOf(
          edit({
            copies: Array.from({ length: 11 }, () => ({
              name: 'One',
              text: 'Run faster',
            })),
          })
        )
      ).length
    ).toBeGreaterThan(0);
    expect(
      (await messagesOf(edit({ expectedUpdatedAt: 'yesterday' }))).length
    ).toBeGreaterThan(0);
  });

  it('saveLimits rejects warnPercent 75', async () => {
    const message = await messagesOf(
      pipeFor(
        'saveLimits',
        1,
        'body'
      )({
        rows: [
          {
            organizationId: 'org',
            limitCents: 1000,
            warnPercent: 75,
            currency: 'USD',
          },
        ],
      })
    );
    expect(message.length).toBeGreaterThan(0);
  });

  describe('limitCents', () => {
    const rows = (row: Record<string, unknown>) => ({
      rows: [
        { organizationId: 'org', warnPercent: 80, currency: 'USD', ...row },
      ],
    });

    it('is required: omitted is 400', async () => {
      const message = await messagesOf(
        pipeFor('saveLimits', 1, 'body')(rows({}))
      );
      expect(message.length).toBeGreaterThan(0);
    });

    it('null clears the limit and a number sets it', async () => {
      const pipe = pipeFor('saveLimits', 1, 'body');
      expect((await pipe(rows({ limitCents: null }))).rows[0].limitCents).toBe(
        null
      );
      expect((await pipe(rows({ limitCents: 5000 }))).rows[0].limitCents).toBe(
        5000
      );
    });

    it('a negative or fractional number is still 400', async () => {
      await messagesOf(
        pipeFor('saveLimits', 1, 'body')(rows({ limitCents: -1 }))
      );
      await messagesOf(
        pipeFor('saveLimits', 1, 'body')(rows({ limitCents: 1.5 }))
      );
    });
  });

  it('check-landing needs the organization', async () => {
    const message = await messagesOf(
      pipeFor('checkLanding', 1, 'body')({ url: 'https://shop.example.com/' })
    );
    expect(message).toContain('organizationId should not be empty');
  });

  describe('copies/write', () => {
    const body = (change: Record<string, unknown> = {}) => ({
      organizationId: 'org',
      name: 'Short',
      context: { otherCopies: [] },
      ...change,
    });

    it('takes a name of 1 to 40 characters and a rewrite of at most 600', async () => {
      const pipe = pipeFor('writeCopy', 1, 'body');
      expect((await pipe(body({ name: ' Short ' }))).name).toBe('Short');
      expect(
        (await messagesOf(pipe(body({ name: 'x'.repeat(41) })))).length
      ).toBeGreaterThan(0);
      expect(
        (await messagesOf(pipe(body({ rewrite: 'x'.repeat(601) })))).length
      ).toBeGreaterThan(0);
      expect(await messagesOf(pipe(body({ organizationId: '' })))).toContain(
        'organizationId should not be empty'
      );
    });

    it('takes at most 10 other copies and needs the context', async () => {
      const pipe = pipeFor('writeCopy', 1, 'body');
      expect(
        (
          await messagesOf(
            pipe(body({ context: { otherCopies: Array(11).fill('a') } }))
          )
        ).length
      ).toBeGreaterThan(0);
      expect(
        (await messagesOf(pipe(body({ context: undefined })))).length
      ).toBeGreaterThan(0);
    });
  });

  it('a saved copy may say it was written with AI', async () => {
    const pipe = pipeFor('update', 2, 'body');
    const draft = {
      organizationId: 'org',
      name: 'Launch',
      landingUrl: '',
      platforms: [],
      audience: { interests: [] },
      dailyBudgetCents: 0,
      assets: [],
    };
    const saved = await pipe({
      ...draft,
      copies: [
        { name: 'Short', text: ' Hi ', author: 'AI', originalAiText: ' Hi ' },
      ],
    });
    expect(saved.copies[0]).toMatchObject({
      author: 'AI',
      text: 'Hi',
      originalAiText: 'Hi',
    });
    expect(
      (
        await messagesOf(
          pipe({
            ...draft,
            copies: [{ name: 'Short', text: 'Hi', author: 'ROBOT' }],
          })
        )
      ).length
    ).toBeGreaterThan(0);
  });

  describe('brief', () => {
    it('draft needs the organization and a brief of 1 to 2000 characters', async () => {
      const pipe = pipeFor('draft', 1, 'body');
      expect(
        await messagesOf(pipe({ organizationId: 'org', brief: '   ' }))
      ).toContain('brief should not be empty');
      expect(
        (await messagesOf(pipe({ brief: 'Spring sale' }))).length
      ).toBeGreaterThan(0);
      expect(
        (
          await messagesOf(
            pipe({ organizationId: 'org', brief: 'x'.repeat(2001) })
          )
        ).length
      ).toBeGreaterThan(0);
      expect(
        (await pipe({ organizationId: 'org', brief: ' Spring sale ' })).brief
      ).toBe('Spring sale');
    });

    it('again needs a brief of 1 to 2000 characters', async () => {
      const pipe = pipeFor('draftAgain', 2, 'body');
      expect(await messagesOf(pipe({ brief: '' }))).toContain(
        'brief should not be empty'
      );
      expect(
        (await messagesOf(pipe({ brief: 'x'.repeat(2001) }))).length
      ).toBeGreaterThan(0);
      expect((await pipe({ brief: 'x'.repeat(2000) })).brief).toHaveLength(
        2000
      );
    });
  });
});

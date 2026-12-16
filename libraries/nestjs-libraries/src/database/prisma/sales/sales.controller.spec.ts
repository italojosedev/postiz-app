import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ProspectEstimateDto } from '@gitroom/nestjs-libraries/dtos/sales/prospect.search.dto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ExecutionContext,
  HttpException,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { Organization, User } from '@prisma/client';
import { SalesController } from '@gitroom/backend/api/routes/sales.controller';
import { SalesPublicController } from '@gitroom/backend/api/routes/sales.public.controller';
import { AdminController } from '@gitroom/backend/api/routes/admin.controller';
import { SalesEnabledGuard } from '@gitroom/backend/services/auth/sales.enabled.guard';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { ErrorsService } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.service';
import { SalesMailboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.mailbox.service';
import { SalesSequenceService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.sequence.service';
import { SalesOutboxService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.outbox.service';
import { SalesReplyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.reply.service';
import { SalesPrivacyService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.privacy.service';
import { IbgeDirectory } from '@gitroom/nestjs-libraries/prospect-sources/ibge/ibge.directory';
import { AdminStatsService } from '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.service';

const pipeFor = (
  method: keyof SalesController,
  index: number,
  type: 'body' | 'query'
) => {
  const metatype = Reflect.getMetadata(
    'design:paramtypes',
    SalesController.prototype,
    method
  )[index];
  const pipe = new ValidationPipe({ transform: true });
  return (value: unknown) => pipe.transform(value, { type, metatype });
};

const messagesOf = async (promise: Promise<unknown>) => {
  const err = (await promise.catch((e) => e)) as BadRequestException;
  expect(err).toBeInstanceOf(BadRequestException);
  return (err.getResponse() as { message: string[] }).message;
};

// Every service method is a spy, so a route can be called without a database
const stub = <T>() => {
  const spies: Record<string, ReturnType<typeof vi.fn>> = {};
  return new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, {
    get: (_, name: string) =>
      (spies[name] = spies[name] || vi.fn().mockResolvedValue({})),
  }) as unknown as T & Record<string, ReturnType<typeof vi.fn>>;
};

const orgAs = (role: 'USER' | 'ADMIN' | 'SUPERADMIN', salesEnabled = false) =>
  ({
    id: 'org',
    salesEnabled,
    users: [{ role, disabled: false }],
  } as unknown as Organization);

const user = { id: 'user', isSuperAdmin: false } as User;

const contextOf = (org?: Organization) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ org }) }),
  } as unknown as ExecutionContext);

const errorOf = async (run: () => unknown) =>
  Promise.resolve()
    .then(run)
    .then(
      () => undefined,
      (e) => e
    );

type Deps = {
  sales: SalesService;
  prospect: ProspectService;
  mailboxes: SalesMailboxService;
  sequences: SalesSequenceService;
  outbox: SalesOutboxService;
  replies: SalesReplyService;
  privacy: SalesPrivacyService;
};

const build = (over: Partial<Deps> = {}) => {
  const deps: Deps = {
    sales: stub<SalesService>(),
    prospect: stub<ProspectService>(),
    mailboxes: stub<SalesMailboxService>(),
    sequences: stub<SalesSequenceService>(),
    outbox: stub<SalesOutboxService>(),
    replies: stub<SalesReplyService>(),
    privacy: stub<SalesPrivacyService>(),
    ...over,
  };
  return {
    ...deps,
    controller: new SalesController(
      deps.sales,
      deps.prospect,
      deps.mailboxes,
      deps.sequences,
      deps.outbox,
      deps.replies,
      deps.privacy
    ),
  };
};

describe('SalesController', () => {
  const stripeKey = process.env.STRIPE_PUBLISHABLE_KEY;

  afterEach(() => {
    if (stripeKey === undefined) {
      delete process.env.STRIPE_PUBLISHABLE_KEY;
    } else {
      process.env.STRIPE_PUBLISHABLE_KEY = stripeKey;
    }
  });

  const routes: [keyof SalesController, RequestMethod, string][] = [
    ['sources', RequestMethod.GET, '/sources'],
    ['saveGoogleKey', RequestMethod.PUT, '/sources/google'],
    ['testGoogleKey', RequestMethod.POST, '/sources/google/test'],
    ['removeGoogleKey', RequestMethod.DELETE, '/sources/google'],
    ['settings', RequestMethod.GET, '/settings'],
    ['saveSettings', RequestMethod.PUT, '/settings'],
    ['estimate', RequestMethod.POST, '/searches/estimate'],
    ['startSearch', RequestMethod.POST, '/searches'],
    ['searches', RequestMethod.GET, '/searches'],
    ['search', RequestMethod.GET, '/searches/:id'],
    ['candidates', RequestMethod.GET, '/searches/:id/candidates'],
    ['accept', RequestMethod.POST, '/candidates/accept'],
    ['discard', RequestMethod.POST, '/candidates/discard'],
    ['members', RequestMethod.GET, '/members'],
    ['deals', RequestMethod.GET, '/deals'],
    ['createDeal', RequestMethod.POST, '/deals'],
    ['deal', RequestMethod.GET, '/deals/:id'],
    ['updateDeal', RequestMethod.PUT, '/deals/:id'],
    ['moveStage', RequestMethod.POST, '/deals/:id/stage'],
    ['addNote', RequestMethod.POST, '/deals/:id/notes'],
    ['addToWinBack', RequestMethod.POST, '/deals/:id/win-back'],
    ['reopen', RequestMethod.POST, '/deals/:id/reopen'],
    ['company', RequestMethod.GET, '/companies/:id'],
    ['refreshCompany', RequestMethod.POST, '/companies/:id/refresh'],
    ['setCnpj', RequestMethod.PUT, '/companies/:id/cnpj'],
    ['deleteCompany', RequestMethod.DELETE, '/companies/:id'],
    ['deleteContact', RequestMethod.DELETE, '/contacts/:id'],
    ['previewImport', RequestMethod.POST, '/import/preview'],
    ['import', RequestMethod.POST, '/import'],
    ['suppression', RequestMethod.GET, '/suppression'],
    ['addSuppression', RequestMethod.POST, '/suppression'],
    ['plans', RequestMethod.GET, '/plans'],
    ['createPlan', RequestMethod.POST, '/plans'],
    ['plan', RequestMethod.GET, '/plans/:id'],
    ['updatePlan', RequestMethod.PUT, '/plans/:id'],
    ['deletePlan', RequestMethod.DELETE, '/plans/:id'],
    ['mailboxes', RequestMethod.GET, '/mailboxes'],
    ['mailboxSummary', RequestMethod.GET, '/mailboxes/summary'],
    ['connectMailbox', RequestMethod.POST, '/mailboxes'],
    ['updateMailbox', RequestMethod.PUT, '/mailboxes/:id'],
    ['testMailbox', RequestMethod.POST, '/mailboxes/:id/test'],
    ['checkMailboxDns', RequestMethod.POST, '/mailboxes/:id/dns'],
    ['pauseMailbox', RequestMethod.POST, '/mailboxes/:id/pause'],
    ['resumeMailbox', RequestMethod.POST, '/mailboxes/:id/resume'],
    ['removeMailbox', RequestMethod.DELETE, '/mailboxes/:id'],
    ['sequences', RequestMethod.GET, '/sequences'],
    ['defaultSequence', RequestMethod.GET, '/sequences/default'],
    ['createSequence', RequestMethod.POST, '/sequences'],
    ['sequence', RequestMethod.GET, '/sequences/:id'],
    ['updateSequence', RequestMethod.PUT, '/sequences/:id'],
    ['deleteSequence', RequestMethod.DELETE, '/sequences/:id'],
    ['previewSequence', RequestMethod.GET, '/sequences/:id/preview'],
    ['enroll', RequestMethod.POST, '/enrollments'],
    ['stopEnrollment', RequestMethod.POST, '/enrollments/:id/stop'],
    ['outbox', RequestMethod.GET, '/outbox'],
    ['approveOutbox', RequestMethod.POST, '/outbox/approve'],
    ['skipOutbox', RequestMethod.POST, '/outbox/skip'],
    ['editOutbox', RequestMethod.PUT, '/outbox/:id'],
    ['replies', RequestMethod.GET, '/replies'],
    ['reply', RequestMethod.GET, '/replies/:id'],
    ['classifyReply', RequestMethod.POST, '/replies/:id/classify'],
    ['linkReply', RequestMethod.POST, '/replies/:id/link'],
    ['undoOptOut', RequestMethod.POST, '/replies/:id/undo-opt-out'],
    ['setScraper', RequestMethod.PUT, '/sources/scraper'],
    ['ibgeMunicipalities', RequestMethod.GET, '/ibge/municipalities'],
    ['ibgeCnaes', RequestMethod.GET, '/ibge/cnaes'],
    ['ibgeCentre', RequestMethod.GET, '/ibge/centre'],
    ['saveSourceKey', RequestMethod.PUT, '/sources/keys/:provider'],
    ['testSourceKey', RequestMethod.POST, '/sources/keys/:provider/test'],
    ['removeSourceKey', RequestMethod.DELETE, '/sources/keys/:provider'],
    ['setCnpjProvider', RequestMethod.PUT, '/settings/cnpj-provider'],
    ['privacyFind', RequestMethod.POST, '/privacy/find'],
    ['privacyErasePerson', RequestMethod.POST, '/privacy/erase-person'],
    ['privacyErase', RequestMethod.POST, '/privacy/erase'],
    ['privacyErasures', RequestMethod.GET, '/privacy/erasures'],
  ];

  const handlers = () =>
    Object.getOwnPropertyNames(SalesController.prototype).filter(
      (name) =>
        name !== 'constructor' &&
        Reflect.getMetadata(
          PATH_METADATA,
          SalesController.prototype[name as keyof SalesController]
        ) !== undefined
    );

  it('routes and methods match the list', () => {
    for (const [method, verb, path] of routes) {
      const handler = SalesController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    }
    expect(handlers().sort()).toEqual(routes.map(([name]) => name).sort());
    expect(Reflect.getMetadata(PATH_METADATA, SalesController)).toBe('/sales');
    expect(Reflect.getMetadata(GUARDS_METADATA, SalesController)).toContain(
      SalesEnabledGuard
    );
  });

  it('static routes are declared before :id', () => {
    const paths = handlers().map((name) =>
      Reflect.getMetadata(
        PATH_METADATA,
        SalesController.prototype[name as keyof SalesController]
      )
    ) as string[];
    // a param route that would also match a static path must come after it
    const shadows = (param: string, fixed: string) => {
      const a = param.split('/');
      const b = fixed.split('/');
      return (
        a.length === b.length &&
        a.some((part) => part.startsWith(':')) &&
        a.every((part, i) => part.startsWith(':') || part === b[i])
      );
    };

    let pairs = 0;
    paths.forEach((fixed, fixedIndex) => {
      if (fixed.includes(':')) {
        return;
      }
      paths.forEach((param, paramIndex) => {
        if (shadows(param, fixed)) {
          pairs++;
          expect(fixedIndex, `${fixed} before ${param}`).toBeLessThan(
            paramIndex
          );
        }
      });
    });
    expect(pairs).toBeGreaterThan(0);
  });

  it('the guard refuses an org with salesEnabled false when billing is on', () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test';
    const guard = new SalesEnabledGuard();

    let err: HttpException | undefined;
    try {
      guard.canActivate(contextOf(orgAs('ADMIN', false)));
    } catch (e) {
      err = e as HttpException;
    }
    expect(err).toBeInstanceOf(HttpException);
    expect(err!.getStatus()).toBe(403);
    expect(err!.getResponse()).toEqual({
      msg: 'Sales is not enabled for this organization.',
    });

    expect(guard.canActivate(contextOf(orgAs('USER', true)))).toBe(true);
  });

  it('the guard passes when STRIPE_PUBLISHABLE_KEY is empty', () => {
    process.env.STRIPE_PUBLISHABLE_KEY = '';
    expect(
      new SalesEnabledGuard().canActivate(contextOf(orgAs('USER', false)))
    ).toBe(true);
  });

  it('PUT /sources/google is refused for a USER', async () => {
    const prospect = stub<ProspectService>();
    const controller = new SalesController(stub<SalesService>(), prospect);

    const err = await errorOf(() =>
      controller.saveGoogleKey(orgAs('USER'), { apiKey: 'AIza-key' })
    );

    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(403);
    expect(prospect.saveGoogleKey).not.toHaveBeenCalled();
  });

  it('a USER cannot connect a mailbox', async () => {
    const { controller, mailboxes } = build();

    const err = await errorOf(() =>
      controller.connectMailbox(orgAs('USER'), user, {} as never)
    );

    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(403);
    expect(mailboxes.connect).not.toHaveBeenCalled();
  });

  it('every mailbox, scraper and source key write is admin only', async () => {
    const calls: [string, (c: SalesController, o: Organization) => unknown][] =
      [
        ['connect', (c, o) => c.connectMailbox(o, user, {} as never)],
        ['update', (c, o) => c.updateMailbox(o, 'm', {})],
        ['test', (c, o) => c.testMailbox(o, 'm')],
        ['dns', (c, o) => c.checkMailboxDns(o, 'm')],
        ['pause', (c, o) => c.pauseMailbox(o, user, 'm', {})],
        ['resume', (c, o) => c.resumeMailbox(o, user, 'm')],
        ['remove', (c, o) => c.removeMailbox(o, user, 'm')],
        ['scraper', (c, o) => c.setScraper(o, user, { on: true })],
        ['saveKey', (c, o) => c.saveSourceKey(o, user, 'p', { apiKey: 'k' })],
        ['testKey', (c, o) => c.testSourceKey(o, user, 'p')],
        ['removeKey', (c, o) => c.removeSourceKey(o, user, 'p')],
        ['cnpj', (c, o) => c.setCnpjProvider(o, user, { provider: null })],
      ];

    for (const [name, call] of calls) {
      const { controller } = build();
      const err = await errorOf(() => call(controller, orgAs('USER')));
      expect(err, name).toBeInstanceOf(HttpException);
      expect(err.getStatus(), name).toBe(403);
      expect(
        await errorOf(() => call(controller, orgAs('ADMIN'))),
        name
      ).toBeUndefined();
    }
  });

  it('the mailbox list never contains credentials or password', async () => {
    const view = {
      id: 'm1',
      address: 'sales@acme.test',
      fromName: 'Acme',
      hosts: {
        smtpHost: 'smtp.acme.test',
        smtpPort: 587,
        imapHost: 'imap.acme.test',
        imapPort: 993,
      },
    };
    const mailboxes = stub<SalesMailboxService>();
    mailboxes.mailboxes.mockResolvedValue([view]);
    mailboxes.connect.mockResolvedValue(view);
    const { controller } = build({ mailboxes });

    const bodies = [
      await controller.mailboxes(orgAs('USER')),
      await controller.connectMailbox(orgAs('ADMIN'), user, {
        address: 'sales@acme.test',
        password: 'app-password-123',
      } as never),
    ];

    for (const body of bodies) {
      const text = JSON.stringify(body);
      expect(text).not.toMatch(/credentials|password|secret/i);
      expect(text).not.toContain('app-password-123');
    }
    expect(mailboxes.mailboxes).toHaveBeenCalledWith('org');
    expect(bodies[0]).toEqual([view]);
  });

  it('the mailbox summary is open to a USER and holds no credentials', async () => {
    const summary = {
      mailboxes: 2,
      sentToday: 12,
      totalCap: 60,
      bounceRate7d: 0.004,
      repliesToday: 3,
      lastPolledAt: '2026-12-06T10:00:00.000Z',
    };
    const mailboxes = stub<SalesMailboxService>();
    mailboxes.summary.mockResolvedValue(summary);
    const { controller } = build({ mailboxes });

    const body = await controller.mailboxSummary(orgAs('USER'));

    expect(body).toEqual(summary);
    expect(mailboxes.summary).toHaveBeenCalledWith('org');
    expect(JSON.stringify(body)).not.toMatch(/credentials|password|secret/i);
  });

  it('a USER can approve the outbox', async () => {
    const outbox = stub<SalesOutboxService>();
    const { controller } = build({ outbox });

    await controller.approveOutbox(orgAs('USER'), user, { ids: ['a', 'b'] });
    await controller.skipOutbox(orgAs('USER'), user, { ids: ['c'] });

    expect(outbox.approve).toHaveBeenCalledWith('org', 'user', ['a', 'b']);
    expect(outbox.skip).toHaveBeenCalledWith('org', 'user', ['c']);
  });

  it('routes are 403 when Sales is disabled', () => {
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test';
    expect(Reflect.getMetadata(GUARDS_METADATA, SalesController)).toContain(
      SalesEnabledGuard
    );

    for (const [method] of routes) {
      // no handler opts out of the class guard
      expect(
        Reflect.getMetadata(GUARDS_METADATA, SalesController.prototype[method])
      ).toBeUndefined();
    }
    const err = (() => {
      try {
        new SalesEnabledGuard().canActivate(contextOf(orgAs('ADMIN', false)));
      } catch (e) {
        return e as HttpException;
      }
    })();
    expect(err!.getStatus()).toBe(403);
  });

  it('undo-opt-out is 403 for a USER', async () => {
    const replies = stub<SalesReplyService>();
    const { controller } = build({ replies });

    const err = await errorOf(() =>
      controller.undoOptOut(orgAs('USER'), user, 'r')
    );
    expect(err.getStatus()).toBe(403);
    expect(replies.undoOptOut).not.toHaveBeenCalled();

    await controller.undoOptOut(orgAs('ADMIN'), user, 'r');
    expect(replies.undoOptOut).toHaveBeenCalledWith('org', 'user', 'r');
  });

  it('privacy routes are 403 for a USER', async () => {
    const calls: [string, (c: SalesController, o: Organization) => unknown][] =
      [
        ['find', (c, o) => c.privacyFind(o, user, { email: 'a@b.co' })],
        [
          'person',
          (c, o) => c.privacyErasePerson(o, user, { email: 'a@b.co' }),
        ],
        ['erase', (c, o) => c.privacyErase(o, user, { kind: 'DELETED_ROWS' })],
        ['erasures', (c, o) => c.privacyErasures(o, user)],
      ];

    for (const [name, call] of calls) {
      const privacy = stub<SalesPrivacyService>();
      const { controller } = build({ privacy });
      const err = await errorOf(() => call(controller, orgAs('USER')));
      expect(err, name).toBeInstanceOf(HttpException);
      expect(err.getStatus(), name).toBe(403);
      expect(
        await errorOf(() => call(controller, orgAs('ADMIN'))),
        name
      ).toBeUndefined();
    }
  });

  it('the privacy DTOs ask for one value and a known kind', async () => {
    const find = pipeFor('privacyFind', 2, 'body');
    const message = await messagesOf(find({}));
    expect(message.join(' ')).toContain(
      'Give an e-mail, phone, CNPJ or domain'
    );
    await expect(find({ domain: 'acme.test' })).resolves.toBeTruthy();
    await expect(find({ phone: '+5511999990000' })).resolves.toBeTruthy();

    const erase = pipeFor('privacyErase', 2, 'body');
    await messagesOf(erase({ kind: 'EVERYTHING_ELSE' }));
    await expect(
      erase({ kind: 'EVERYTHING', confirm: 'Acme' })
    ).resolves.toBeTruthy();
  });

  it('a source key route never returns the key', async () => {
    const prospect = stub<ProspectService>();
    prospect.saveSourceKey.mockResolvedValue({ ok: true });
    prospect.testSourceKey.mockResolvedValue({ ok: true });
    prospect.removeSourceKey.mockResolvedValue(undefined);
    const { controller } = build({ prospect });

    const bodies = [
      await controller.saveSourceKey(orgAs('ADMIN'), user, 'cnpja', {
        apiKey: 'secret-key-123',
      }),
      await controller.testSourceKey(orgAs('ADMIN'), user, 'cnpja'),
      await controller.removeSourceKey(orgAs('ADMIN'), user, 'cnpja'),
    ];

    for (const body of bodies) {
      expect(JSON.stringify(body ?? null)).not.toContain('secret-key-123');
    }
    expect(prospect.saveSourceKey).toHaveBeenCalledWith(
      'org',
      'user',
      'cnpja',
      'secret-key-123'
    );
  });

  it('an estimate of 200 records with a provider is valid', async () => {
    const dto = plainToInstance(ProspectEstimateDto, {
      limit: 200,
      provider: 'cnpja',
    });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('an estimate above 200 is refused', async () => {
    const dto = plainToInstance(ProspectEstimateDto, { limit: 201 });
    expect(await validate(dto)).toHaveLength(1);
  });

  it('the estimate for a CNPJ source reaches the service with its provider', async () => {
    const prospect = stub<ProspectService>();
    const { controller } = build({ prospect });

    await controller.estimate(orgAs('ADMIN'), { limit: 50, provider: 'cnpja' });
    await controller.estimate(orgAs('ADMIN'), { limit: 20 });

    expect(prospect.estimate).toHaveBeenNthCalledWith(1, 'org', 50, 'cnpja');
    expect(prospect.estimate).toHaveBeenNthCalledWith(2, 'org', 20, undefined);
  });

  it('an unknown provider is a 4xx, not a 500', async () => {
    const real = new ProspectService(
      {} as never,
      { memberRole: async () => 'ADMIN' } as never,
      { get: () => undefined } as never,
      {} as never,
      {} as never
    );
    const { controller } = build({ prospect: real });

    const estimate = await errorOf(() => real.estimate('org', 10, 'nope'));
    expect(estimate).toBeInstanceOf(HttpException);
    expect(estimate.getStatus()).toBe(400);

    const key = await errorOf(() =>
      controller.saveSourceKey(orgAs('ADMIN'), user, 'nope', { apiKey: 'k' })
    );
    expect(key.getStatus()).toBe(404);
  });

  it('a search by CNAE is a 503 when the IBGE list cannot be read', async () => {
    const ibge = new IbgeDirectory();
    vi.spyOn(ibge, 'fetch').mockRejectedValue(new Error('IBGE is down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const real = new ProspectService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      ibge
    ) as any;
    real._cnpjProvider = vi.fn().mockResolvedValue('cnpja');
    real.estimate = vi.fn().mockResolvedValue({
      passesFree: false,
      passesHard: false,
      noKey: false,
    });
    real._refusal = vi.fn().mockReturnValue(null);

    const err = await errorOf(() =>
      real.startSearch('org', 'user', {
        mode: 'cnpj',
        limit: 10,
        cnaes: ['5611201'],
        municipalityCode: '3550308',
      })
    );
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(503);
  });

  it('the IBGE routes pass the text to the prospect service', async () => {
    const prospect = stub<ProspectService>();
    prospect.municipalities.mockResolvedValue([
      { code: '3550308', name: 'Sao Paulo', state: 'SP' },
    ]);
    const { controller } = build({ prospect });

    expect(await controller.ibgeMunicipalities({ q: 'sao' })).toEqual([
      { code: '3550308', name: 'Sao Paulo', state: 'SP' },
    ]);
    await controller.ibgeCnaes({ q: '5611' });
    expect(prospect.municipalities).toHaveBeenCalledWith('sao');
    expect(prospect.cnaes).toHaveBeenCalledWith('5611');

    prospect.centre.mockResolvedValue({ status: 'not_found' });
    expect(await controller.ibgeCentre({ q: 'Caratinga, MG' })).toEqual({
      status: 'not_found',
    });
    expect(prospect.centre).toHaveBeenCalledWith('Caratinga, MG');
  });

  it('a sequence preview and the default steps reach the service', async () => {
    const sequences = stub<SalesSequenceService>();
    const { controller } = build({ sequences });

    await controller.previewSequence(orgAs('USER'), 's1', { dealId: 'd1' });
    expect(sequences.preview).toHaveBeenCalledWith('org', 's1', 'd1');

    controller.defaultSequence({ locale: 'en' });
    expect(sequences.defaultSteps).toHaveBeenCalledWith('en');
  });

  it('every admin route is refused for a USER and reaches the service for an ADMIN', async () => {
    const calls: [
      string,
      (c: SalesController, org: Organization) => unknown
    ][] = [
      ['saveGoogleKey', (c, org) => c.saveGoogleKey(org, { apiKey: 'k' })],
      ['testGoogleKey', (c, org) => c.testGoogleKey(org)],
      ['removeGoogleKey', (c, org) => c.removeGoogleKey(org)],
      ['saveSettings', (c, org) => c.saveSettings(org, {} as never)],
      ['deleteCompany', (c, org) => c.deleteCompany(org, user, 'c')],
      ['deleteContact', (c, org) => c.deleteContact(org, user, 'c')],
      ['suppression', (c, org) => c.suppression(org)],
      ['addSuppression', (c, org) => c.addSuppression(org, user, {} as never)],
    ];

    for (const [name, call] of calls) {
      const sales = stub<SalesService>();
      const prospect = stub<ProspectService>();
      const controller = new SalesController(sales, prospect);

      const err = await errorOf(() => call(controller, orgAs('USER')));
      expect(err, name).toBeInstanceOf(HttpException);
      expect(err.getStatus(), name).toBe(403);

      for (const role of ['ADMIN', 'SUPERADMIN'] as const) {
        expect(
          await errorOf(() => call(controller, orgAs(role))),
          `${name} as ${role}`
        ).toBeUndefined();
      }
    }

    // a USER still works the pipeline
    const sales = stub<SalesService>();
    await new SalesController(sales, stub<ProspectService>()).deals(
      orgAs('USER'),
      { pipeline: 'NEW_BUSINESS' }
    );
    expect(sales.deals).toHaveBeenCalledWith('org', {
      pipeline: 'NEW_BUSINESS',
    });
  });

  it('SalesStageDto rejects LOST without lostReason', async () => {
    const pipe = pipeFor('moveStage', 3, 'body');
    const message = await messagesOf(pipe({ from: 'PROPOSAL', to: 'LOST' }));
    expect(message.join(' ')).toContain('lostReason');

    await expect(
      pipe({ from: 'PROPOSAL', to: 'LOST', lostReason: 'PRICE' })
    ).resolves.toBeTruthy();
    await expect(pipe({ from: 'NEW', to: 'MEETING' })).resolves.toBeTruthy();
  });

  it('SalesImportDto rejects 2001 rows', async () => {
    const pipe = pipeFor('import', 2, 'body');
    const body = (count: number) => ({
      source: 'csv',
      origin: 'list.csv',
      legalBasis: 'Legitimate interest',
      rows: Array.from({ length: count }, (_, i) => ({ company: `Co ${i}` })),
    });

    const message = await messagesOf(pipe(body(2001)));
    expect(message).toContain('rows must contain no more than 2000 elements');
    await expect(pipe(body(2000))).resolves.toBeTruthy();
  });

  it('PUT /admin/sales is for a superadmin and acts on the current organization', async () => {
    const organizations = stub<OrganizationService>();
    const admin = new AdminController(
      {} as ErrorsService,
      {} as AdminStatsService,
      organizations
    );
    const handler = AdminController.prototype.setSales;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.PUT
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('/sales');

    const err = await errorOf(() =>
      admin.setSales(user, orgAs('SUPERADMIN'), { enabled: true })
    );
    expect(err).toBeInstanceOf(HttpException);
    expect(organizations.setSalesEnabled).not.toHaveBeenCalled();

    await admin.setSales({ ...user, isSuperAdmin: true }, orgAs('USER'), {
      enabled: true,
    });
    expect(organizations.setSalesEnabled).toHaveBeenCalledWith('org', true);
  });
});

describe('SalesPublicController', () => {
  const frontend = process.env.FRONTEND_URL;
  const id = '0b7c4a52-6d1e-4c8f-9a3b-2f5e8d1c7a90';

  afterEach(() => {
    process.env.FRONTEND_URL = frontend;
  });

  const response = () => ({ redirect: vi.fn(), json: vi.fn() });

  it('a browser opening the List-Unsubscribe link is sent to the page', async () => {
    process.env.FRONTEND_URL = 'https://app.postiz.test';
    const outbox = stub<SalesOutboxService>();
    const res = response();

    await new SalesPublicController(outbox).unsubscribeInfo(
      id,
      'text/html,application/xhtml+xml,*/*;q=0.8',
      res as any
    );

    expect(res.redirect).toHaveBeenCalledWith(
      302,
      `https://app.postiz.test/p/unsubscribe/${id}`
    );
    expect(res.json).not.toHaveBeenCalled();
    expect(outbox.unsubscribeInfo).not.toHaveBeenCalled();
  });

  it("the page's own fetch still gets the sender as JSON", async () => {
    const outbox = stub<SalesOutboxService>();
    outbox.unsubscribeInfo.mockResolvedValue({ sender: 'Acme' });

    for (const accept of ['application/json', undefined]) {
      const res = response();
      await new SalesPublicController(outbox).unsubscribeInfo(
        id,
        accept,
        res as any
      );

      expect(res.json).toHaveBeenCalledWith({ sender: 'Acme' });
      expect(res.redirect).not.toHaveBeenCalled();
    }
    expect(outbox.unsubscribeInfo).toHaveBeenCalledWith(id);
  });
});

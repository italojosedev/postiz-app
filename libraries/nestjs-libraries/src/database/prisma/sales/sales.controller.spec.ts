import 'reflect-metadata';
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
import { AdminController } from '@gitroom/backend/api/routes/admin.controller';
import { SalesEnabledGuard } from '@gitroom/backend/services/auth/sales.enabled.guard';
import { SalesService } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.service';
import { ProspectService } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { ErrorsService } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.service';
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

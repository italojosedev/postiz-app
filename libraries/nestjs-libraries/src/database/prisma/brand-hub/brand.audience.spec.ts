import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BadRequestException,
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
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import { LoadedOrgGuard } from '@gitroom/backend/services/auth/loaded.org.guard';
import { BrandAudienceDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.audience.dto';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const VP = '## Pains it solves\n\n- Posting by hand.';
const URL = 'https://postiz.example.com/cloud?utm=a';

describe('Brand audience and product landing page', () => {
  let ctx: TwoOrgs;

  const org = (id: string) => ({ id } as Organization);
  const user = (id: string) => ({ id } as User);
  const controller = () => new BrandHubController(ctx.service, ctx.context);

  const pipeFor = (method: keyof BrandHubController, index: number) => {
    const metatype = Reflect.getMetadata(
      'design:paramtypes',
      BrandHubController.prototype,
      method
    )[index];
    const pipe = new ValidationPipe({ transform: true });
    return (value: unknown) =>
      pipe.transform(value, { type: 'body', metatype });
  };

  const messages = async (method: keyof BrandHubController, plain: unknown) => {
    const index =
      method === 'saveAudience' ? 2 : method === 'createProduct' ? 2 : 3;
    const err = await pipeFor(method, index)(plain).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    return (err.getResponse() as { message: string[] }).message;
  };

  const audience = (change: Record<string, unknown> = {}) => ({
    ageMin: 18,
    ageMax: 24,
    interests: ['Students', 'Game development'],
    ...change,
  });

  const save = async (organizationId: string, userId: string, plain: unknown) =>
    controller().saveAudience(
      org(organizationId),
      user(userId),
      await pipeFor('saveAudience', 2)(plain)
    );

  const create = async (plain: Record<string, unknown>) =>
    controller().createProduct(
      org(ctx.a.id),
      user(ctx.a.admin),
      await pipeFor(
        'createProduct',
        2
      )({ name: 'Postiz Cloud', valueProposition: VP, ...plain })
    );

  const update = async (id: string, plain: Record<string, unknown>) =>
    controller().updateProduct(
      org(ctx.a.id),
      user(ctx.a.admin),
      id,
      await pipeFor(
        'updateProduct',
        3
      )({ name: 'Postiz Cloud', valueProposition: VP, ...plain })
    );

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_BACKEND_URL = 'https://api.example.com';
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    const where = { organizationId: { in: [ctx.a.id, ctx.b.id] } };
    await ctx.prisma.brandFile.deleteMany({ where });
    await ctx.prisma.product.deleteMany({ where });
    await ctx.prisma.brandDna.deleteMany({ where });
  });

  it('declares PUT /audience with the loaded org guard', () => {
    const handler = BrandHubController.prototype.saveAudience;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.PUT
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('/audience');
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
      LoadedOrgGuard,
    ]);
    expect(
      Reflect.getMetadata(
        'design:paramtypes',
        BrandHubController.prototype,
        'saveAudience'
      )[2]
    ).toBe(BrandAudienceDto);
  });

  it('returns an empty audience before anything is saved', async () => {
    expect((await controller().getBrandDna(org(ctx.a.id))).audience).toEqual({
      ageMin: null,
      ageMax: null,
      interests: [],
    });
  });

  it('saves and returns the audience', async () => {
    const saved = await save(ctx.a.id, ctx.a.admin, audience());
    const expected = {
      ageMin: 18,
      ageMax: 24,
      interests: ['Students', 'Game development'],
    };
    expect(saved.audience).toEqual(expected);
    expect((await controller().getBrandDna(org(ctx.a.id))).audience).toEqual(
      expected
    );
    expect((await controller().getBrandDna(org(ctx.b.id))).audience).toEqual({
      ageMin: null,
      ageMax: null,
      interests: [],
    });

    const cleared = await save(ctx.a.id, ctx.a.admin, {
      ageMin: null,
      ageMax: null,
      interests: [],
    });
    expect(cleared.audience).toEqual({
      ageMin: null,
      ageMax: null,
      interests: [],
    });
  });

  it('rejects ageMin > ageMax', async () => {
    expect(
      await messages('saveAudience', audience({ ageMin: 30, ageMax: 20 }))
    ).toContain('The maximum age cannot be below the minimum age.');
  });

  it('rejects one age alone and ages out of the ads range', async () => {
    await messages('saveAudience', audience({ ageMax: null }));
    await messages('saveAudience', audience({ ageMin: null }));
    await messages('saveAudience', audience({ ageMin: 12 }));
    await messages('saveAudience', audience({ ageMax: 66 }));
    await messages('saveAudience', audience({ ageMin: 18.5 }));
  });

  it('rejects 21 interests and an interest of 41 chars', async () => {
    const many = Array.from({ length: 21 }, (_, i) => `Interest ${i}`);
    expect(
      await messages('saveAudience', audience({ interests: many }))
    ).toContain('Use at most 20 interests.');
    expect(
      await messages('saveAudience', audience({ interests: ['a'.repeat(41)] }))
    ).toContain('Use at most 40 characters for each interest.');
    const saved = await save(
      ctx.a.id,
      ctx.a.admin,
      audience({ interests: ['a'.repeat(40)] })
    );
    expect(saved.audience.interests).toEqual(['a'.repeat(40)]);
  });

  it('rejects an empty interest', async () => {
    expect(
      await messages('saveAudience', audience({ interests: ['  '] }))
    ).toContain('An interest cannot be empty.');
  });

  it('trims and dedupes interests case-insensitively', async () => {
    const saved = await save(
      ctx.a.id,
      ctx.a.admin,
      audience({ interests: ['  Students ', 'students', 'Gaming', 'GAMING '] })
    );
    expect(saved.audience.interests).toEqual(['Students', 'Gaming']);
  });

  it('refuses a non-editor', async () => {
    const err = await save(ctx.a.id, ctx.a.user, audience()).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(403);
    expect(
      await ctx.prisma.brandDna.count({ where: { organizationId: ctx.a.id } })
    ).toBe(0);
  });

  it('saves a product landingUrl and clears it with null', async () => {
    const created = await create({ landingUrl: ` ${URL} ` });
    expect(created.landingUrl).toBe(URL);
    expect(await controller().getProducts(org(ctx.a.id))).toEqual([created]);

    const cleared = await update(created.id, { landingUrl: null });
    expect(cleared.landingUrl).toBeNull();

    await update(created.id, { landingUrl: URL });
    const emptied = await update(created.id, { landingUrl: '' });
    expect(emptied.landingUrl).toBeNull();
  });

  it('creates a product without a landingUrl as null', async () => {
    expect((await create({})).landingUrl).toBeNull();
  });

  it('rejects an http:// landingUrl, a bare host and a 2049 char URL', async () => {
    for (const landingUrl of [
      'http://postiz.example.com',
      'postiz.example.com',
      `https://postiz.example.com/${'a'.repeat(2040)}`,
    ]) {
      await messages('createProduct', {
        name: 'Postiz Cloud',
        valueProposition: VP,
        landingUrl,
      });
    }
  });

  it('keeps landingUrl when an update omits it', async () => {
    const created = await create({ landingUrl: URL });
    const updated = await update(created.id, { name: 'Postiz Cloud 2' });
    expect(updated.name).toBe('Postiz Cloud 2');
    expect(updated.landingUrl).toBe(URL);
  });

  it('does not put audience or landingUrl in the export', async () => {
    await save(ctx.a.id, ctx.a.admin, audience());
    await create({ landingUrl: URL });
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'We are friendly.');

    const markdown = await ctx.context.build(ctx.a.id);
    expect(markdown).toContain('Postiz Cloud');
    expect(markdown).not.toContain('Students');
    expect(markdown).not.toContain('Game development');
    expect(markdown).not.toContain(URL);
    expect(markdown).not.toContain('postiz.example.com');
  });
});

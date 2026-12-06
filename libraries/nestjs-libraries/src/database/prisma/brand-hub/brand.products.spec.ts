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
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Organization, User } from '@prisma/client';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import { LoadedOrgGuard } from '@gitroom/backend/services/auth/loaded.org.guard';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import {
  BrandSnapshot,
  BrandSnapshotProduct,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';
import {
  CreateProductDto,
  hasPain,
  MAX_PRODUCTS,
  ProductActiveDto,
  ProductDto,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const now = new Date('2026-12-02T10:00:00.000Z');

const VP = '## Pains it solves\n\n- Posting by hand.';

const product = (
  change: Partial<BrandSnapshotProduct> = {}
): BrandSnapshotProduct => ({
  id: 'p1',
  name: 'Postiz Cloud',
  description: 'Hosted.',
  valuePropositionMd: VP,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  assets: [],
  ...change,
});

const snapshot = (change: Partial<BrandSnapshot> = {}): BrandSnapshot => ({
  organizationName: 'Postiz',
  brandVoiceMd: null,
  positioningMd: null,
  visualIdentity: null,
  logos: {},
  elements: [],
  products: [],
  ...change,
});

// render never touches the repository
const pure = new BrandContextService(null as any);
const body = (change: Partial<BrandSnapshot> = {}) =>
  pure.render(snapshot(change), now).split('\n\n').slice(2).join('\n\n');

const errorsOf = async (Dto: any, plain: Record<string, unknown>) => {
  const errors = await validate(plainToInstance(Dto, plain) as object);
  return errors.flatMap((error) => Object.values(error.constraints || {}));
};

describe('Product DTOs', () => {
  it('trims the name and description and keeps the Value Proposition as sent', async () => {
    const dto = plainToInstance(ProductDto, {
      name: '  Postiz Cloud ',
      description: ' Hosted. ',
      valueProposition: '  ## Pains\n\n- Slow posting  \n',
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto.name).toBe('Postiz Cloud');
    expect(dto.description).toBe('Hosted.');
    expect(dto.valueProposition).toBe('  ## Pains\n\n- Slow posting  \n');
  });

  it('refuses an empty name, a description with a line break and a Value Proposition without a pain', async () => {
    const errors = await errorsOf(ProductDto, {
      name: '   ',
      description: 'One\nTwo',
      valueProposition: '## Pains\n-',
    });
    expect(errors).toContain('Name is required.');
    expect(errors).toContain(
      'Write the description as one paragraph, with no line breaks.'
    );
    expect(errors).toContain('Write at least one pain this product solves.');
  });

  it('refuses a multi-line name and the length limits', async () => {
    expect(
      await errorsOf(ProductDto, { name: 'a\nb', valueProposition: '- x' })
    ).toEqual(['Use one line for the name.']);
    expect(
      await errorsOf(ProductDto, {
        name: 'a'.repeat(101),
        description: 'd'.repeat(501),
        valueProposition: '- ' + 'x'.repeat(3999),
      })
    ).toEqual([
      'Use at most 100 characters.',
      'Use at most 500 characters.',
      'Use at most 4,000 characters.',
    ]);
    expect(
      await errorsOf(ProductDto, {
        name: 'a'.repeat(100),
        description: 'd'.repeat(500),
        valueProposition: '- ' + 'x'.repeat(3998),
      })
    ).toEqual([]);
  });

  it('makes the description optional', async () => {
    expect(
      await errorsOf(ProductDto, { name: 'A', valueProposition: '- x' })
    ).toEqual([]);
  });

  it('accepts an optional boolean active on create only', async () => {
    expect(
      await errorsOf(CreateProductDto, {
        name: 'A',
        valueProposition: '- x',
        active: false,
      })
    ).toEqual([]);
    expect(
      await errorsOf(CreateProductDto, {
        name: 'A',
        valueProposition: '- x',
        active: 'no',
      })
    ).toHaveLength(1);
  });

  it('requires a boolean active on the toggle', async () => {
    expect(await errorsOf(ProductActiveDto, { active: true })).toEqual([]);
    expect(await errorsOf(ProductActiveDto, {})).not.toEqual([]);
    expect(await errorsOf(ProductActiveDto, { active: 'true' })).not.toEqual(
      []
    );
  });

  it('exports the limit of 50 products', () => {
    expect(MAX_PRODUCTS).toBe(50);
  });
});

describe('hasPain', () => {
  it.each([
    ['## Pains\n- Slow posting', true],
    ['## Pains it solves\n\n- Posting by hand.', true],
    ['Posting by hand takes hours.', true],
    ['## Pains\n\n1. 24/7 support', true],
    ['> Quote with words', true],
    ['## Pains it solves\n-', false],
    ['## Pains', false],
    ['', false],
    ['-', false],
    ['- [ ]', false],
    ['---', false],
    ['## A\n\n### B\n\n---\n\n- \n- !', false],
  ])('%j → %s', (markdown, expected) => {
    expect(hasPain(markdown)).toBe(expected);
  });
});

describe('Products render', () => {
  it('matches the golden block after Visual Identity', () => {
    expect(body({ products: [product()] })).toBe(
      '## Products\n\n### Postiz Cloud\n\nHosted.\n\n##### Pains it solves\n\n- Posting by hand.\n'
    );

    const markdown = pure.render(
      snapshot({
        positioningMd: 'Position',
        visualIdentity: {
          colors: {
            primary: '#612BD3',
            secondary: null,
            accent: null,
            background: null,
            surface: null,
            text: null,
          },
          fonts: { headings: null, body: null },
        },
        products: [product()],
      }),
      now
    );
    expect(markdown.indexOf('## Visual Identity')).toBeLessThan(
      markdown.indexOf('## Products')
    );
    expect(markdown.indexOf('## Positioning')).toBeLessThan(
      markdown.indexOf('## Visual Identity')
    );
  });

  it('has no Products section without Active Products', () => {
    expect(pure.render(snapshot(), now)).not.toContain('## Products');
  });

  it('omits an empty description', () => {
    expect(body({ products: [product({ description: '' })] })).toBe(
      '## Products\n\n### Postiz Cloud\n\n##### Pains it solves\n\n- Posting by hand.\n'
    );
  });

  it('demotes the Value Proposition by three levels, at most ######', () => {
    expect(
      body({
        products: [
          product({
            description: '',
            valuePropositionMd:
              '# One\n\n## Two\n\n### Three\n\n- x\n\nSetext\n===',
          }),
        ],
      })
    ).toBe(
      '## Products\n\n### Postiz Cloud\n\n#### One\n\n##### Two\n\n###### Three\n\n- x\n\n#### Setext\n'
    );
  });

  it('keeps the order of the snapshot', () => {
    const markdown = body({
      products: [
        product({ id: 'a', name: 'First' }),
        product({ id: 'b', name: 'Second' }),
      ],
    });
    expect(markdown.indexOf('### First')).toBeLessThan(
      markdown.indexOf('### Second')
    );
  });

  it('never lets a name or description write a # or ## line', () => {
    const markdown = body({
      products: [
        product({ name: '# Hack', description: '# x' }),
        product({ id: 'p2', name: 'a: b', description: '' }),
        product({ id: 'p3', name: 'one\ntwo\r\n## three', description: '' }),
      ],
    });
    expect(markdown).toContain('### # Hack\n\n\\# x\n\n');
    expect(markdown).toContain('### a: b\n\n');
    expect(markdown).toContain('### one two ## three\n\n');
    const lines = markdown.split('\n');
    expect(lines.filter((line) => /^##? /.test(line))).toEqual(['## Products']);
  });

  it('keeps a trailing run of # in a name instead of losing it as a closing sequence', () => {
    const markdown = body({
      products: [
        product({ name: 'Plan #', description: '' }),
        product({ id: 'p2', name: '#', description: '' }),
      ],
    });
    expect(markdown).toContain('### Plan \\#\n\n');
    expect(markdown).toContain('### \\#\n\n');
  });

  it('closes an open fence or HTML block in a description', () => {
    const markdown = body({
      products: [
        product({ description: '```js' }),
        product({ id: 'p2', name: 'Next', description: '<!-- open' }),
      ],
    });
    expect(markdown).toContain('### Postiz Cloud\n\n```js\n```\n\n');
    expect(markdown).toContain('### Next\n\n<!-- open -->\n\n');
  });
});

describe('Products API', () => {
  let ctx: TwoOrgs;

  const org = (id: string) => ({ id } as Organization);
  const user = (id: string) => ({ id } as User);
  const controller = () => new BrandHubController(ctx.service, ctx.context);

  const status = async (promise: Promise<unknown>) => {
    const err = await promise.catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    return err as HttpException;
  };

  const create = (
    organizationId: string,
    userId: string,
    change: Partial<CreateProductDto> = {}
  ) =>
    ctx.service.createProduct(organizationId, userId, {
      name: 'Postiz Cloud',
      description: 'Hosted.',
      valueProposition: VP,
      ...change,
    });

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

  const stored = (organizationId: string) =>
    ctx.prisma.product.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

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

  it('declares the five routes with the guard on the mutations only', () => {
    const routes: [keyof BrandHubController, RequestMethod, string][] = [
      ['getProducts', RequestMethod.GET, '/products'],
      ['createProduct', RequestMethod.POST, '/products'],
      ['updateProduct', RequestMethod.PUT, '/products/:id'],
      ['setProductActive', RequestMethod.PATCH, '/products/:id/active'],
      ['deleteProduct', RequestMethod.DELETE, '/products/:id'],
    ];
    for (const [method, verb, path] of routes) {
      const handler = BrandHubController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual(
        method === 'getProducts' ? undefined : [LoadedOrgGuard]
      );
    }

    const params = (method: keyof BrandHubController) =>
      Reflect.getMetadata(
        'design:paramtypes',
        BrandHubController.prototype,
        method
      );
    expect(params('createProduct')[2]).toBe(CreateProductDto);
    expect(params('updateProduct')[3]).toBe(ProductDto);
    expect(params('setProductActive')[3]).toBe(ProductActiveDto);
  });

  it('refuses a missing x-loaded-org on every mutation with 409', async () => {
    for (const method of [
      'createProduct',
      'updateProduct',
      'setProductActive',
      'deleteProduct',
    ] as const) {
      const req = { org: { id: ctx.a.id }, headers: {} };
      const err = await status(
        Promise.resolve().then(() =>
          new LoadedOrgGuard().canActivate({
            switchToHttp: () => ({ getRequest: () => req }),
            getHandler: () => BrandHubController.prototype[method],
            getClass: () => BrandHubController,
          } as any)
        )
      );
      expect(err.getStatus()).toBe(409);
    }
  });

  it('creates a product trimmed, active by default, and exports it', async () => {
    const body = await pipeFor(
      'createProduct',
      2
    )({
      name: '  Postiz Cloud ',
      description: 'Hosted.',
      valueProposition: VP,
    });
    const created = await controller().createProduct(
      org(ctx.a.id),
      user(ctx.a.admin),
      body
    );

    expect(created).toEqual({
      id: expect.any(String),
      name: 'Postiz Cloud',
      description: 'Hosted.',
      valueProposition: VP,
      landingUrl: null,
      active: true,
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
      updatedBy: 'Admin Fixture',
      assets: [],
    });

    const [row] = await stored(ctx.a.id);
    expect(row.updatedById).toBe(ctx.a.admin);
    expect(row.deletedAt).toBeNull();

    const markdown = await ctx.context.build(ctx.a.id);
    expect(markdown).toContain(
      '## Products\n\n### Postiz Cloud\n\nHosted.\n\n##### Pains it solves\n\n- Posting by hand.\n'
    );
    const payload = await ctx.context.getExportPayload(ctx.a.id);
    expect(payload.included.products).toEqual({ count: 1 });

    expect(await controller().getProducts(org(ctx.a.id))).toEqual([created]);
  });

  it('stores an inactive product without exporting or capping it', async () => {
    const created = await create(ctx.a.id, ctx.a.admin, { active: false });
    expect(created.active).toBe(false);
    expect(await ctx.context.build(ctx.a.id)).not.toContain('## Products');
    expect(
      (await ctx.context.getExportPayload(ctx.a.id)).included.products
    ).toBeNull();
  });

  it('refuses invalid bodies through the ValidationPipe', async () => {
    const err = await pipeFor(
      'createProduct',
      2
    )({
      name: '',
      description: 'a\nb',
      valueProposition: '## Pains\n-',
    }).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    const message = (err.getResponse() as { message: string[] }).message;
    expect(message).toContain('Name is required.');
    expect(message).toContain(
      'Write the description as one paragraph, with no line breaks.'
    );
    expect(message).toContain('Write at least one pain this product solves.');

    await expect(
      pipeFor('setProductActive', 3)({ active: 'yes' })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a duplicate name ignoring case, until the first is deleted', async () => {
    const first = await create(ctx.a.id, ctx.a.admin);
    const err = await status(
      create(ctx.a.id, ctx.a.admin, { name: 'postiz cloud' })
    );
    expect(err.getStatus()).toBe(400);
    expect(err.getResponse()).toEqual({
      message: '1 thing needs fixing before you can save',
      errors: [
        { path: 'name', message: 'A product with this name already exists.' },
      ],
    });
    expect(await stored(ctx.a.id)).toHaveLength(1);

    // the same name in another Organization is fine
    await create(ctx.b.id, ctx.b.admin, { name: 'POSTIZ CLOUD' });

    // an edit keeping its own name is fine, taking another one is not
    await ctx.service.updateProduct(ctx.a.id, ctx.a.admin, first.id, {
      name: 'POSTIZ cloud',
      valueProposition: VP,
    });
    const other = await create(ctx.a.id, ctx.a.admin, { name: 'Other' });
    expect(
      (
        await status(
          ctx.service.updateProduct(ctx.a.id, ctx.a.admin, other.id, {
            name: 'postiz CLOUD',
            valueProposition: VP,
          })
        )
      ).getStatus()
    ).toBe(400);

    await ctx.service.deleteProduct(ctx.a.id, ctx.a.admin, first.id);
    const again = await create(ctx.a.id, ctx.a.admin, { name: 'postiz cloud' });
    expect(again.name).toBe('postiz cloud');
  });

  it('refuses the 51st product, counting inactive ones and not deleted ones', async () => {
    await ctx.prisma.product.createMany({
      data: Array.from({ length: MAX_PRODUCTS }, (_, index) => ({
        organizationId: ctx.a.id,
        name: `Product ${index}`,
        valuePropositionMd: '- x',
        active: index % 2 === 0,
      })),
    });

    const err = await status(create(ctx.a.id, ctx.a.admin));
    expect(err.getStatus()).toBe(400);
    expect(err.getResponse()).toBe('You can have at most 50 products.');
    expect(await stored(ctx.a.id)).toHaveLength(MAX_PRODUCTS);

    const [firstRow] = await stored(ctx.a.id);
    await ctx.service.deleteProduct(ctx.a.id, ctx.a.admin, firstRow.id);
    await create(ctx.a.id, ctx.a.admin);
  });

  it('never changes active through PUT, even when the body carries it', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const body = await pipeFor(
      'updateProduct',
      3
    )({
      name: 'Renamed',
      description: '',
      valueProposition: '- New pain',
      active: false,
    });
    const updated = await controller().updateProduct(
      org(ctx.a.id),
      user(ctx.a.admin),
      created.id,
      body
    );

    expect(updated).toMatchObject({
      id: created.id,
      name: 'Renamed',
      description: '',
      valueProposition: '- New pain',
      active: true,
    });
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(
      created.updatedAt.getTime()
    );
  });

  it('toggles a product out of and back into the export, in createdAt, id order', async () => {
    const first = await create(ctx.a.id, ctx.a.admin, { name: 'First' });
    await create(ctx.a.id, ctx.a.admin, { name: 'Second' });

    const off = await controller().setProductActive(
      org(ctx.a.id),
      user(ctx.a.admin),
      first.id,
      { active: false }
    );
    expect(off.active).toBe(false);
    let markdown = await ctx.context.build(ctx.a.id);
    expect(markdown).not.toContain('### First');
    expect(markdown).toContain('### Second');

    await ctx.service.setProductActive(ctx.a.id, ctx.a.admin, first.id, true);
    markdown = await ctx.context.build(ctx.a.id);
    expect(markdown.indexOf('### First')).toBeGreaterThan(0);
    expect(markdown.indexOf('### First')).toBeLessThan(
      markdown.indexOf('### Second')
    );

    // the list keeps the same order, inactive products included
    await ctx.service.setProductActive(ctx.a.id, ctx.a.admin, first.id, false);
    expect(
      (await ctx.service.getProducts(ctx.a.id)).map((item) => item.name)
    ).toEqual(['First', 'Second']);
  });

  it('refuses a change that grows the export over the cap, and nothing is stored', async () => {
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'a'.repeat(59700));
    const small = await create(ctx.a.id, ctx.a.admin, {
      name: 'Small',
      description: '',
      valueProposition: '- x',
    });
    const big = '- ' + 'p'.repeat(400);
    const capMessage =
      /^The context export would have [\d,]+ characters\. The limit is 60,000\.$/;

    const created = await status(
      create(ctx.a.id, ctx.a.admin, { name: 'Big', valueProposition: big })
    );
    expect(created.getStatus()).toBe(400);
    expect(created.getResponse()).toMatch(capMessage);
    expect(await stored(ctx.a.id)).toHaveLength(1);

    const inactive = await create(ctx.a.id, ctx.a.admin, {
      name: 'Big',
      valueProposition: big,
      active: false,
    });

    const toggled = await status(
      ctx.service.setProductActive(ctx.a.id, ctx.a.admin, inactive.id, true)
    );
    expect(toggled.getResponse()).toMatch(capMessage);

    const edited = await status(
      ctx.service.updateProduct(ctx.a.id, ctx.a.admin, small.id, {
        name: 'Small',
        valueProposition: big,
      })
    );
    expect(edited.getResponse()).toMatch(capMessage);

    // the same edit of an inactive product succeeds
    await ctx.service.updateProduct(ctx.a.id, ctx.a.admin, inactive.id, {
      name: 'Big',
      valueProposition: big + 'q',
    });

    const rows = await stored(ctx.a.id);
    expect(
      rows.map((row) => [row.name, row.active, row.valuePropositionMd])
    ).toEqual([
      ['Small', true, '- x'],
      ['Big', false, big + 'q'],
    ]);
  });

  it('soft-deletes a product: gone from the list and the export', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    expect(
      await controller().deleteProduct(
        org(ctx.a.id),
        user(ctx.a.admin),
        created.id
      )
    ).toEqual({ id: created.id });

    const [row] = await stored(ctx.a.id);
    expect(row.deletedAt).toBeInstanceOf(Date);
    expect(row.updatedById).toBe(ctx.a.admin);
    expect(await ctx.service.getProducts(ctx.a.id)).toEqual([]);
    expect(await ctx.context.build(ctx.a.id)).not.toContain('## Products');

    // a deleted product is not found any more
    expect(
      (
        await status(
          ctx.service.deleteProduct(ctx.a.id, ctx.a.admin, created.id)
        )
      ).getStatus()
    ).toBe(404);
    expect(
      (
        await status(
          ctx.service.updateProduct(ctx.a.id, ctx.a.admin, created.id, {
            name: 'Back',
            valueProposition: '- x',
          })
        )
      ).getStatus()
    ).toBe(404);
    expect(
      (
        await status(
          ctx.service.setProductActive(ctx.a.id, ctx.a.admin, created.id, true)
        )
      ).getStatus()
    ).toBe(404);
  });

  it('keeps the products of B away from A', async () => {
    const productB = await create(ctx.b.id, ctx.b.admin, {
      name: 'B secret',
      description: 'Only B.',
    });
    await create(ctx.a.id, ctx.a.admin, { name: 'A product' });
    const [before] = await stored(ctx.b.id);

    const notFound = async (promise: Promise<unknown>) => {
      const err = await status(promise);
      expect(err.getStatus()).toBe(404);
      expect(err.getResponse()).toBe('Product not found');
    };

    await notFound(
      controller().updateProduct(
        org(ctx.a.id),
        user(ctx.a.admin),
        productB.id,
        {
          name: 'Hacked',
          valueProposition: '- x',
        }
      )
    );
    await notFound(
      controller().setProductActive(
        org(ctx.a.id),
        user(ctx.a.admin),
        productB.id,
        { active: false }
      )
    );
    await notFound(
      controller().deleteProduct(org(ctx.a.id), user(ctx.a.admin), productB.id)
    );

    expect(await stored(ctx.b.id)).toEqual([before]);

    const listA = await controller().getProducts(org(ctx.a.id));
    expect(listA.map((item) => item.name)).toEqual(['A product']);
    const exportA = await ctx.context.build(ctx.a.id);
    expect(exportA).not.toContain('B secret');
    expect(exportA).not.toContain('Only B.');
    expect(await ctx.context.build(ctx.b.id)).not.toContain('A product');
  });

  it('refuses a USER member, a disabled ADMIN and an ADMIN of another organization with 403', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const [before] = await stored(ctx.a.id);

    for (const userId of [ctx.a.user, ctx.a.disabledAdmin, ctx.b.admin]) {
      const forbidden = async (promise: Promise<unknown>) =>
        expect((await status(promise)).getStatus()).toBe(403);

      await forbidden(create(ctx.a.id, userId, { name: 'Other' }));
      await forbidden(
        ctx.service.updateProduct(ctx.a.id, userId, created.id, {
          name: 'Changed',
          valueProposition: '- x',
        })
      );
      await forbidden(
        ctx.service.setProductActive(ctx.a.id, userId, created.id, false)
      );
      await forbidden(ctx.service.deleteProduct(ctx.a.id, userId, created.id));
    }

    expect(await stored(ctx.a.id)).toEqual([before]);

    // any member can read
    expect(await ctx.service.getProducts(ctx.a.id)).toHaveLength(1);
  });

  it('returns updatedBy: null when the last editor is gone', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    await ctx.prisma.product.update({
      where: { id: created.id },
      data: { updatedById: null },
    });
    const [listed] = await ctx.service.getProducts(ctx.a.id);
    expect(listed.updatedBy).toBeNull();
  });

  it('compares names exactly, ignoring case only: _ and % are not wildcards', async () => {
    await create(ctx.a.id, ctx.a.admin, { name: 'A_C' });
    await create(ctx.a.id, ctx.a.admin, { name: 'ABC' });
    await create(ctx.a.id, ctx.a.admin, { name: '100%' });
    const err = await status(create(ctx.a.id, ctx.a.admin, { name: 'abc' }));
    expect(err.getStatus()).toBe(400);
    expect((err.getResponse() as any).errors[0].path).toBe('name');
    expect((await stored(ctx.a.id)).map((row) => row.name)).toEqual([
      'A_C',
      'ABC',
      '100%',
    ]);
  });

  it('lets only one of two concurrent creates with the same name through', async () => {
    const results = await Promise.allSettled([
      create(ctx.a.id, ctx.a.admin, { name: 'Postiz Cloud' }),
      create(ctx.a.id, ctx.a.admin, { name: 'postiz cloud' }),
    ]);
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    );
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(HttpException);
    expect(rejected[0].reason.getResponse().errors).toEqual([
      { path: 'name', message: 'A product with this name already exists.' },
    ]);
    expect(await stored(ctx.a.id)).toHaveLength(1);
  });

  it('never goes over 50 products with two concurrent creates', async () => {
    await ctx.prisma.product.createMany({
      data: Array.from({ length: MAX_PRODUCTS - 1 }, (_, index) => ({
        organizationId: ctx.a.id,
        name: `Product ${index}`,
        valuePropositionMd: '- x',
      })),
    });

    const results = await Promise.allSettled([
      create(ctx.a.id, ctx.a.admin, { name: 'One' }),
      create(ctx.a.id, ctx.a.admin, { name: 'Two' }),
    ]);
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    );
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.getResponse()).toBe(
      'You can have at most 50 products.'
    );
    expect(await stored(ctx.a.id)).toHaveLength(MAX_PRODUCTS);
  });
});

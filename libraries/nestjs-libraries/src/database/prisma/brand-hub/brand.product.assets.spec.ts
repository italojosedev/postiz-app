import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import { lastValueFrom, of } from 'rxjs';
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
import { HttpException, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { BrandFileSlot, Organization, User } from '@prisma/client';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import { LoadedOrgGuard } from '@gitroom/backend/services/auth/loaded.org.guard';
import { BrandFilePart } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import { BrandContextService } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.context.service';
import {
  BrandSnapshot,
  BrandSnapshotProduct,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand.snapshot';
import {
  ASSET_KINDS,
  ASSET_MAX_BYTES,
  ASSET_PART_MAX_BYTES,
  MAX_ASSETS,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/product.dto';
import { SVG_ERRORS } from '@gitroom/helpers/utils/accept.svg';
import { CloudflareStorage } from '@gitroom/nestjs-libraries/upload/cloudflare.storage';
import { LocalStorage } from '@gitroom/nestjs-libraries/upload/local.storage';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const BACKEND = 'https://api.example.com';
const UPLOADS = 'https://uploads.example.com';
const MB = 1024 * 1024;

const VP = '## Pains it solves\n\n- Posting by hand.';

const MESSAGES = {
  kind: 'Mark this file as Reference or Cutout.',
  upload: 'This file could not be uploaded. Try again.',
  type: 'Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG).',
  limit: 'A product can hold at most 20 assets.',
};

const svg = (label: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>${label}</title><path d="M0 0h10v10z"/></svg>`
  );

// A real 1x1 PNG, so file-type recognizes it in the storage tests
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1');
const GIF = Buffer.from('GIF89a\x01\x00', 'latin1');
// pass the magic bytes but not the provider's file-type sniffing
const PNG_CHUNK = (type: string, data: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([
    length,
    Buffer.from(type, 'latin1'),
    data,
    Buffer.alloc(4),
  ]);
};
const APNG = Buffer.concat([
  PNG.subarray(0, 33),
  PNG_CHUNK('acTL', Buffer.alloc(8)),
  PNG.subarray(33),
]);
const TRUNCATED_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const MP4 = Buffer.from('\x00\x00\x00\x18ftypisom\x00\x00\x02\x00', 'latin1');

const sized = (header: Buffer, bytes: number) =>
  Buffer.concat([header, Buffer.alloc(bytes - header.length)]);

const part = (
  fieldname: string,
  buffer: Buffer,
  originalname = 'file.png'
): BrandFilePart => ({ fieldname, originalname, buffer });

const assetUrlRe = (kind: string) =>
  new RegExp(
    `^- ${kind}: https://api\\.example\\.com/public/brand-files/[A-Za-z0-9_-]{43}\\.svg$`,
    'm'
  );

// An upload provider that keeps nothing: each raster gets a random URL
const fakeStorage = () => {
  let next = 0;
  const storage = {
    uploaded: [] as string[],
    removed: [] as string[],
    failUpload: false,
    failRemove: false,
    uploadFile: vi.fn(async (file: Express.Multer.File) => {
      if (storage.failUpload) {
        throw new Error('provider down');
      }
      const path = `${UPLOADS}/${String(next++).padStart(32, '0')}.${
        file.mimetype.split('/')[1]
      }`;
      storage.uploaded.push(path);
      return { path };
    }),
    removeFile: vi.fn(async (path: string) => {
      if (storage.failRemove) {
        throw new Error('provider down');
      }
      storage.removed.push(path);
    }),
  };
  return storage;
};

const asset = (
  kind: 'reference' | 'cutout',
  change: { svgToken?: string | null; publicUrl?: string | null } = {}
) => ({ kind, svgToken: null, publicUrl: null, ...change });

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

describe('Product assets render', () => {
  const now = new Date('2026-12-02T10:00:00.000Z');
  // render never touches the repository
  const pure = new BrandContextService(null as any);

  beforeAll(() => {
    process.env.NEXT_PUBLIC_BACKEND_URL = BACKEND;
  });

  it('lists the assets after the Value Proposition, in snapshot order', () => {
    const token = 'a'.repeat(43);
    const markdown = pure.render(
      snapshot({
        products: [
          product({
            assets: [
              asset('reference', { publicUrl: `${UPLOADS}/5d1e.png` }),
              asset('cutout', { svgToken: token }),
            ],
          }),
        ],
      }),
      now
    );

    expect(
      markdown.endsWith(
        [
          '## Products',
          '### Postiz Cloud',
          'Hosted.',
          '##### Pains it solves',
          '- Posting by hand.',
          `Assets:\n- reference: ${UPLOADS}/5d1e.png\n- cutout: ${BACKEND}/public/brand-files/${token}.svg`,
        ].join('\n\n') + '\n'
      )
    ).toBe(true);
  });

  it('writes no Assets line for a product without assets', () => {
    const markdown = pure.render(
      snapshot({
        products: [
          product({ name: 'Without' }),
          product({
            id: 'p2',
            name: 'With',
            assets: [asset('cutout', { publicUrl: `${UPLOADS}/c.webp` })],
          }),
        ],
      }),
      now
    );

    expect(markdown.match(/^Assets:$/gm)).toHaveLength(1);
    expect(markdown).toContain(
      '- Posting by hand.\n\n### With\n\nHosted.\n\n##### Pains it solves\n\n- Posting by hand.\n\nAssets:\n- cutout: '
    );
  });

  it('starts the Assets block on its own line after an open fence', () => {
    const markdown = pure.render(
      snapshot({
        products: [
          product({
            valuePropositionMd: '- x\n\n```\nopen',
            assets: [asset('reference', { publicUrl: `${UPLOADS}/r.png` })],
          }),
        ],
      }),
      now
    );

    expect(markdown).toContain('```\nopen\n```\n\nAssets:\n- reference: ');
  });
});

describe('Upload provider file names', () => {
  it('names Cloudflare objects with 32 hex characters', async () => {
    const storage = new CloudflareStorage(
      'account',
      'key',
      'secret',
      'auto',
      'bucket',
      UPLOADS
    );
    const send = vi.fn().mockResolvedValue({});
    (storage as any)._client = { send };

    const uploaded = await storage.uploadFile({
      buffer: PNG,
      mimetype: 'image/png',
      size: PNG.length,
    } as Express.Multer.File);

    const key = send.mock.calls[0][0].input.Key;
    expect(key).toMatch(/^[0-9a-f]{32}\.png$/);
    expect(uploaded.path).toBe(`${UPLOADS}/${key}`);

    const simple = await storage.uploadSimple(
      `data:image/png;base64,${PNG.toString('base64')}`
    );
    expect(simple).toMatch(
      new RegExp(`^${UPLOADS.replace(/\./g, '\\.')}/[0-9a-f]{32}\\.png$`)
    );
  });

  it('keeps 32 hex characters for local files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brand-hub-local-'));
    try {
      const uploaded = await new LocalStorage(dir).uploadFile({
        buffer: PNG,
      } as Express.Multer.File);
      expect(uploaded.filename).toMatch(/^[0-9a-f]{32}\.png$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Product assets API', () => {
  let ctx: TwoOrgs;
  let storage: ReturnType<typeof fakeStorage>;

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
    change: { name?: string; active?: boolean; valueProposition?: string } = {}
  ) =>
    ctx.service.createProduct(organizationId, userId, {
      name: 'Postiz Cloud',
      description: 'Hosted.',
      valueProposition: VP,
      ...change,
    });

  const upload = (
    organizationId: string,
    productId: string,
    parts: BrandFilePart[],
    userId?: string
  ) =>
    controller().addProductAssets(
      org(organizationId),
      user(userId || (organizationId === ctx.a.id ? ctx.a.admin : ctx.b.admin)),
      productId,
      parts as Express.Multer.File[]
    );

  const files = (organizationId: string) =>
    ctx.prisma.brandFile.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_BACKEND_URL = BACKEND;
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
    storage = fakeStorage();
    (ctx.service as any).storage = storage;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('routes', () => {
    it('declares both routes with the guard and keeps the files in memory', () => {
      const routes: [keyof BrandHubController, RequestMethod, string][] = [
        ['addProductAssets', RequestMethod.POST, '/products/:id/assets'],
        [
          'removeProductAsset',
          RequestMethod.DELETE,
          '/products/:id/assets/:fileId',
        ],
      ];
      for (const [method, verb, path] of routes) {
        const handler = BrandHubController.prototype[method];
        expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
        expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
        expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
          LoadedOrgGuard,
        ]);
      }

      expect(
        Reflect.getMetadata(
          INTERCEPTORS_METADATA,
          BrandHubController.prototype.addProductAssets
        )
      ).toHaveLength(1);
      expect(ASSET_KINDS).toEqual(['reference', 'cutout']);
      expect(MAX_ASSETS).toBe(20);
      expect(ASSET_MAX_BYTES).toBe(10 * MB);
      expect(ASSET_PART_MAX_BYTES).toBe(16 * MB);
    });

    it('refuses a missing x-loaded-org on both routes with 409', async () => {
      for (const method of [
        'addProductAssets',
        'removeProductAsset',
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

    // Runs the route's real multer interceptor against a multipart body
    const intercept = async (
      parts: { field: string; filename: string; body: Buffer }[]
    ) => {
      const [Interceptor] = Reflect.getMetadata(
        INTERCEPTORS_METADATA,
        BrandHubController.prototype.addProductAssets
      );
      const boundary = 'brandhubboundary';
      const body = Buffer.concat([
        ...parts.flatMap(({ field, filename, body }) => [
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
            'utf8'
          ),
          body,
          Buffer.from('\r\n'),
        ]),
        Buffer.from(`--${boundary}--\r\n`),
      ]);
      const req: any = Readable.from([body]);
      req.headers = {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': String(body.length),
      };
      const context = {
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => ({}),
        }),
      } as any;

      await lastValueFrom(
        await new Interceptor().intercept(context, { handle: () => of(null) })
      );
      return req.files as Express.Multer.File[];
    };

    it('reads UTF-8 file names and refuses more than 20 files or a part over 16 MB', async () => {
      const [file] = await intercept([
        { field: 'reference', filename: 'café.png', body: PNG },
      ]);
      expect(file.originalname).toBe('café.png');
      expect(file.fieldname).toBe('reference');
      expect(file.buffer.equals(PNG)).toBe(true);

      expect(
        await intercept(
          Array.from({ length: 20 }, (_, index) => ({
            field: 'reference',
            filename: `${index}.png`,
            body: PNG,
          }))
        )
      ).toHaveLength(20);

      const tooMany = await status(
        intercept(
          Array.from({ length: 21 }, (_, index) => ({
            field: 'reference',
            filename: `${index}.png`,
            body: PNG,
          }))
        )
      );
      expect(tooMany.getStatus()).toBe(400);

      const tooBig = await status(
        intercept([
          {
            field: 'reference',
            filename: 'huge.png',
            body: sized(PNG, ASSET_PART_MAX_BYTES + 1),
          },
        ])
      );
      expect(tooBig.getStatus()).toBe(413);
    });
  });

  it('stores a mixed upload file by file, in request order', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    await ctx.prisma.product.update({
      where: { id: created.id },
      data: { updatedById: null },
    });

    const result = await upload(ctx.a.id, created.id, [
      part('reference', PNG, 'photo.png'),
      part('cutout', svg('cut'), 'cut.svg'),
      part('reference', MP4, 'clip.mp4'),
    ]);

    expect(result.files).toEqual([
      {
        name: 'photo.png',
        kind: 'reference',
        id: expect.any(String),
        url: storage.uploaded[0],
      },
      {
        name: 'cut.svg',
        kind: 'cutout',
        id: expect.any(String),
        url: expect.stringMatching(
          /^https:\/\/api\.example\.com\/public\/brand-files\/[A-Za-z0-9_-]{43}\.svg$/
        ),
      },
      { name: 'clip.mp4', kind: 'reference', error: MESSAGES.type },
    ]);
    expect(storage.uploadFile).toHaveBeenCalledTimes(1);

    const rows = await files(ctx.a.id);
    expect(
      rows.map((row) => [
        row.id,
        row.slot,
        row.productId,
        row.contentType,
        row.storagePath,
        row.publicUrl,
      ])
    ).toEqual([
      [
        result.files[0].id,
        BrandFileSlot.PRODUCT_REFERENCE,
        created.id,
        'image/png',
        storage.uploaded[0],
        storage.uploaded[0],
      ],
      [
        result.files[1].id,
        BrandFileSlot.PRODUCT_CUTOUT,
        created.id,
        'image/svg+xml',
        null,
        null,
      ],
    ]);
    expect(rows[1].svgToken).toHaveLength(43);

    const [listed] = await controller().getProducts(org(ctx.a.id));
    expect(listed.updatedBy).toBe('Admin Fixture');
    expect(listed.updatedAt.getTime()).toBeGreaterThan(
      created.updatedAt.getTime()
    );
    expect(listed.assets).toEqual([
      {
        id: result.files[0].id,
        kind: 'reference',
        name: 'photo.png',
        contentType: 'image/png',
        url: storage.uploaded[0],
      },
      {
        id: result.files[1].id,
        kind: 'cutout',
        name: 'cut.svg',
        contentType: 'image/svg+xml',
        url: (result.files[1] as { url: string }).url,
      },
    ]);

    const svgToken = rows[1].svgToken!;
    expect(await ctx.service.getSvgFile(svgToken)).toContain('<svg');
  });

  it('accepts JPG and WebP and refuses GIF with the generic message', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const result = await upload(ctx.a.id, created.id, [
      part('cutout', JPG, 'a.jpg'),
      part('reference', WEBP, 'b.webp'),
      part('reference', GIF, 'c.gif'),
    ]);

    expect(result.files.map((file) => 'error' in file && file.error)).toEqual([
      false,
      false,
      MESSAGES.type,
    ]);
    expect((await files(ctx.a.id)).map((row) => row.contentType)).toEqual([
      'image/jpeg',
      'image/webp',
    ]);
  });

  it('refuses a raster over 10 MB without uploading it', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const result = await upload(ctx.a.id, created.id, [
      part('reference', sized(PNG, 12 * MB), 'big.png'),
      part('reference', sized(PNG, Math.round(10.21 * MB)), 'bigger.png'),
      part('reference', sized(PNG, 10 * MB), 'limit.png'),
    ]);

    expect(result.files.map((file) => 'error' in file && file.error)).toEqual([
      'This file is 12 MB. The limit is 10 MB per file.',
      'This file is 10.3 MB. The limit is 10 MB per file.',
      false,
    ]);
    expect(storage.uploadFile).toHaveBeenCalledTimes(1);
    expect(await files(ctx.a.id)).toHaveLength(1);
  });

  it('refuses an unknown kind, an unsafe SVG and a failed upload, file by file', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const unsafe = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    );

    const result = await upload(ctx.a.id, created.id, [
      part('logo', svg('x'), 'x.svg'),
      part('cutout', unsafe, 'unsafe.svg'),
      part('reference', svg('ok'), 'ok.svg'),
    ]);
    expect(result.files).toEqual([
      { name: 'x.svg', kind: null, error: MESSAGES.kind },
      { name: 'unsafe.svg', kind: 'cutout', error: SVG_ERRORS.script },
      {
        name: 'ok.svg',
        kind: 'reference',
        id: expect.any(String),
        url: expect.any(String),
      },
    ]);

    storage.failUpload = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failed = await upload(ctx.a.id, created.id, [
      part('reference', PNG, 'down.png'),
    ]);
    expect(failed.files).toEqual([
      { name: 'down.png', kind: 'reference', error: MESSAGES.upload },
    ]);
    expect(await files(ctx.a.id)).toHaveLength(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain(ctx.a.id);
    expect(String(log.mock.calls[0][0])).toContain(created.id);
    expect(log.mock.calls[0][1]).toBe('provider down');
  });

  it('refuses raster bytes the provider would not read as that type, without uploading', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const result = await upload(ctx.a.id, created.id, [
      part('reference', APNG, 'moving.png'),
      part('cutout', TRUNCATED_PNG, 'cut.png'),
    ]);

    expect(result.files).toEqual([
      { name: 'moving.png', kind: 'reference', error: MESSAGES.type },
      { name: 'cut.png', kind: 'cutout', error: MESSAGES.type },
    ]);
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(await files(ctx.a.id)).toEqual([]);
  });

  it('refuses a request without files and an unknown product', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);

    const empty = await status(upload(ctx.a.id, created.id, []));
    expect(empty.getStatus()).toBe(400);
    expect(empty.getResponse()).toBe('Choose at least one file.');

    const missing = await status(
      upload(ctx.a.id, 'missing', [part('reference', PNG)])
    );
    expect(missing.getStatus()).toBe(404);
    expect(missing.getResponse()).toBe('Product not found');
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it('stores up to 20 assets and removes the raster of the 21st', async () => {
    const created = await create(ctx.a.id, ctx.a.admin, { active: false });
    await upload(
      ctx.a.id,
      created.id,
      Array.from({ length: 19 }, (_, index) =>
        part('reference', svg(`s${index}`), `s${index}.svg`)
      )
    );

    const result = await upload(ctx.a.id, created.id, [
      part('cutout', PNG, 'twentieth.png'),
      part('cutout', PNG, 'twenty-first.png'),
    ]);

    expect(result.files).toEqual([
      {
        name: 'twentieth.png',
        kind: 'cutout',
        id: expect.any(String),
        url: storage.uploaded[0],
      },
      { name: 'twenty-first.png', kind: 'cutout', error: MESSAGES.limit },
    ]);
    expect(storage.removed).toEqual([storage.uploaded[1]]);
    expect(await files(ctx.a.id)).toHaveLength(20);

    const full = await upload(ctx.a.id, created.id, [
      part('reference', svg('more'), 'more.svg'),
    ]);
    expect(full.files[0]).toEqual({
      name: 'more.svg',
      kind: 'reference',
      error: MESSAGES.limit,
    });
  });

  it('refuses the whole upload over the cap and removes its rasters', async () => {
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'a'.repeat(59700));
    const created = await create(ctx.a.id, ctx.a.admin, {
      valueProposition: '- x',
    });
    const { chars } = await ctx.context.getExportPayload(ctx.a.id);
    await ctx.service.saveBrandVoice(
      ctx.a.id,
      ctx.a.admin,
      'a'.repeat(59700 + 59990 - chars)
    );
    expect((await ctx.context.getExportPayload(ctx.a.id)).chars).toBe(59990);

    const err = await status(
      upload(ctx.a.id, created.id, [
        part('reference', PNG, 'a.png'),
        part('cutout', svg('b'), 'b.svg'),
      ])
    );
    expect(err.getStatus()).toBe(400);
    expect(err.getResponse()).toMatch(
      /^The context export would have [\d,]+ characters\. The limit is 60,000\.$/
    );
    expect(await files(ctx.a.id)).toEqual([]);
    expect(storage.removed).toEqual(storage.uploaded);
    expect(storage.uploaded).toHaveLength(1);

    // an inactive product is not in the export, so it takes the same files
    const inactive = await create(ctx.a.id, ctx.a.admin, {
      name: 'Inactive',
      active: false,
    });
    const stored = await upload(ctx.a.id, inactive.id, [
      part('reference', PNG, 'a.png'),
    ]);
    expect(stored.files[0]).toHaveProperty('id');
  });

  it('counts the existing assets when a product is turned on or edited', async () => {
    const capMessage =
      /^The context export would have [\d,]+ characters\. The limit is 60,000\.$/;
    const fill = async (target: number, measured: number) =>
      ctx.service.saveBrandVoice(
        ctx.a.id,
        ctx.a.admin,
        'a'.repeat(59000 + target - measured)
      );

    // turned on: the Assets block alone takes the export over the cap
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'a'.repeat(59000));
    const created = await create(ctx.a.id, ctx.a.admin, {
      valueProposition: '- x',
    });
    await upload(ctx.a.id, created.id, [part('reference', PNG, 'a.png')]);
    const active = (await ctx.context.getExportPayload(ctx.a.id)).chars;
    await ctx.service.setProductActive(
      ctx.a.id,
      ctx.a.admin,
      created.id,
      false
    );
    await fill(60001, active);

    const toggled = await status(
      ctx.service.setProductActive(ctx.a.id, ctx.a.admin, created.id, true)
    );
    expect(toggled.getStatus()).toBe(400);
    expect(toggled.getResponse()).toMatch(capMessage);

    // edited: an Active product with assets at the cap grows by one character
    await fill(60000, active);
    await ctx.service.setProductActive(ctx.a.id, ctx.a.admin, created.id, true);
    expect((await ctx.context.getExportPayload(ctx.a.id)).chars).toBe(60000);

    const edited = await status(
      ctx.service.updateProduct(ctx.a.id, ctx.a.admin, created.id, {
        name: 'Postiz Cloud',
        description: 'Hosted.',
        valueProposition: '- xy',
      })
    );
    expect(edited.getStatus()).toBe(400);
    expect(edited.getResponse()).toMatch(capMessage);
  });

  it('removes the uploaded rasters when the product is gone inside the lock', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    vi.spyOn(ctx.repository, 'findProduct').mockResolvedValueOnce(null);

    const err = await status(
      upload(ctx.a.id, created.id, [part('reference', PNG, 'a.png')])
    );
    expect(err.getStatus()).toBe(404);
    expect(storage.removed).toEqual(storage.uploaded);
    expect(await files(ctx.a.id)).toEqual([]);
  });

  it('exports the assets of an Active product in upload order', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    await upload(ctx.a.id, created.id, [part('reference', PNG, 'a.png')]);
    await upload(ctx.a.id, created.id, [part('cutout', svg('b'), 'b.svg')]);

    const markdown = await ctx.context.build(ctx.a.id);
    expect(markdown).toMatch(
      new RegExp(
        `- Posting by hand\\.\\n\\nAssets:\\n- reference: ${storage.uploaded[0].replace(
          /\./g,
          '\\.'
        )}\\n- cutout: https://api\\.example\\.com/public/brand-files/[A-Za-z0-9_-]{43}\\.svg\\n$`
      )
    );
    expect(markdown).toMatch(assetUrlRe('cutout'));

    await ctx.service.setProductActive(
      ctx.a.id,
      ctx.a.admin,
      created.id,
      false
    );
    expect(await ctx.context.build(ctx.a.id)).not.toContain('Assets:');
  });

  it('removes one asset: the row, the SVG URL and the raster', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const { files: uploaded } = await upload(ctx.a.id, created.id, [
      part('reference', PNG, 'a.png'),
      part('cutout', svg('b'), 'b.svg'),
    ]);
    const [raster, vector] = uploaded as { id: string; url: string }[];
    const token = (await files(ctx.a.id))[1].svgToken!;
    await ctx.prisma.product.update({
      where: { id: created.id },
      data: { updatedById: null },
    });

    expect(
      await controller().removeProductAsset(
        org(ctx.a.id),
        user(ctx.a.admin),
        created.id,
        vector.id
      )
    ).toEqual({ id: vector.id });
    expect(await ctx.service.getSvgFile(token)).toBeNull();
    expect(storage.removeFile).not.toHaveBeenCalled();
    const [listed] = await ctx.service.getProducts(ctx.a.id);
    expect(listed.updatedBy).toBe('Admin Fixture');

    await controller().removeProductAsset(
      org(ctx.a.id),
      user(ctx.a.admin),
      created.id,
      raster.id
    );
    expect(storage.removed).toEqual([raster.url]);
    expect(await files(ctx.a.id)).toEqual([]);
    expect(await ctx.context.build(ctx.a.id)).not.toContain('Assets:');

    const again = await status(
      ctx.service.removeProductAsset(
        ctx.a.id,
        ctx.a.admin,
        created.id,
        raster.id
      )
    );
    expect(again.getStatus()).toBe(404);
    expect(again.getResponse()).toBe('Asset not found');
  });

  it('deletes the files of a deleted product and removes its rasters after commit', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const kept = await create(ctx.a.id, ctx.a.admin, { name: 'Kept' });
    await upload(ctx.a.id, created.id, [
      part('reference', PNG, 'a.png'),
      part('cutout', svg('b'), 'b.svg'),
    ]);
    await upload(ctx.a.id, kept.id, [part('reference', PNG, 'k.png')]);
    const token = (await files(ctx.a.id))[1].svgToken!;

    storage.failRemove = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      await ctx.service.deleteProduct(ctx.a.id, ctx.a.admin, created.id)
    ).toEqual({ id: created.id });

    expect(storage.removeFile).toHaveBeenCalledWith(storage.uploaded[0]);
    expect(storage.removeFile).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain(ctx.a.id);
    expect(String(log.mock.calls[0][0])).toContain(created.id);
    expect(String(log.mock.calls[0][0])).toContain('delete product');

    expect(await ctx.service.getSvgFile(token)).toBeNull();
    const rows = await files(ctx.a.id);
    expect(rows.map((row) => row.productId)).toEqual([kept.id]);
    const product = await ctx.prisma.product.findUnique({
      where: { id: created.id },
    });
    expect(product!.deletedAt).not.toBeNull();
  });

  it('keeps the products and files of B away from A', async () => {
    const productA = await create(ctx.a.id, ctx.a.admin, { name: 'A' });
    const productB = await create(ctx.b.id, ctx.b.admin, { name: 'B' });
    const { files: uploadedB } = await upload(ctx.b.id, productB.id, [
      part('reference', PNG, 'b.png'),
      part('cutout', svg('b'), 'b.svg'),
    ]);
    const before = await files(ctx.b.id);
    storage.uploadFile.mockClear();

    const notFound = async (promise: Promise<unknown>, message: string) => {
      const err = await status(promise);
      expect(err.getStatus()).toBe(404);
      expect(err.getResponse()).toBe(message);
    };

    await notFound(
      upload(ctx.a.id, productB.id, [part('reference', PNG)]),
      'Product not found'
    );
    expect(storage.uploadFile).not.toHaveBeenCalled();

    for (const file of uploadedB as { id: string }[]) {
      await notFound(
        controller().removeProductAsset(
          org(ctx.a.id),
          user(ctx.a.admin),
          productB.id,
          file.id
        ),
        'Product not found'
      );
      await notFound(
        controller().removeProductAsset(
          org(ctx.a.id),
          user(ctx.a.admin),
          productA.id,
          file.id
        ),
        'Asset not found'
      );
    }

    expect(await files(ctx.b.id)).toEqual(before);
    expect(storage.removeFile).not.toHaveBeenCalled();

    const listA = JSON.stringify(await controller().getProducts(org(ctx.a.id)));
    const exportA = await ctx.context.build(ctx.a.id);
    for (const row of before) {
      expect(listA).not.toContain(row.id);
      for (const value of [row.svgToken, row.publicUrl]) {
        if (value) {
          expect(listA).not.toContain(value);
          expect(exportA).not.toContain(value);
        }
      }
    }
    expect(exportA).not.toContain('Assets:');
  });

  it('refuses a USER member, a disabled ADMIN and an ADMIN of another organization with 403', async () => {
    const created = await create(ctx.a.id, ctx.a.admin);
    const { files: uploaded } = await upload(ctx.a.id, created.id, [
      part('reference', svg('a'), 'a.svg'),
    ]);
    const before = await files(ctx.a.id);

    for (const userId of [ctx.a.user, ctx.a.disabledAdmin, ctx.b.admin]) {
      const forbidden = async (promise: Promise<unknown>) =>
        expect((await status(promise)).getStatus()).toBe(403);

      await forbidden(
        upload(ctx.a.id, created.id, [part('reference', PNG)], userId)
      );
      await forbidden(
        ctx.service.removeProductAsset(
          ctx.a.id,
          userId,
          created.id,
          (uploaded[0] as { id: string }).id
        )
      );
    }

    expect(await files(ctx.a.id)).toEqual(before);
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it('builds the export of 50 Active products with assets and full documents within 300 ms at p95', async () => {
    const paragraph =
      'We write for busy founders who schedule posts across many channels. ';
    const document = (title: string) =>
      Array.from(
        { length: 12 },
        (_, index) =>
          `## ${title} ${index}\n\n${paragraph.repeat(
            8
          )}\n\n- One point.\n- Another point.`
      ).join('\n\n');
    await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, document('Voice'));
    await ctx.service.savePositioning(
      ctx.a.id,
      ctx.a.admin,
      document('Positioning')
    );

    const start = Date.now();
    const products = Array.from({ length: 50 }, (_, index) => ({
      id: `perf-${ctx.a.id}-${String(index).padStart(2, '0')}`,
      organizationId: ctx.a.id,
      name: `Product ${index}`,
      description: 'A product with a description of one paragraph.',
      valuePropositionMd:
        '## Pains it solves\n\n- Posting by hand.\n- Late posts.',
      createdAt: new Date(start + index),
    }));
    await ctx.prisma.product.createMany({ data: products });
    await ctx.prisma.brandFile.createMany({
      data: products.flatMap((item, index) => [
        {
          organizationId: ctx.a.id,
          productId: item.id,
          slot: BrandFileSlot.PRODUCT_REFERENCE,
          name: 'r.png',
          contentType: 'image/png',
          storagePath: `${UPLOADS}/${index}r.png`,
          publicUrl: `${UPLOADS}/${index}r.png`,
        },
        {
          organizationId: ctx.a.id,
          productId: item.id,
          slot: BrandFileSlot.PRODUCT_CUTOUT,
          name: 'c.svg',
          contentType: 'image/svg+xml',
          svgToken: `${item.id}-c`.padEnd(43, 'x'),
          svgContent: svg('c').toString(),
        },
      ]),
    });

    const payload = await ctx.context.getExportPayload(ctx.a.id);
    expect(payload.included.products).toEqual({ count: 50 });
    expect(payload.markdown.match(/^Assets:$/gm)).toHaveLength(50);

    const timings: number[] = [];
    for (let run = 0; run < 50; run++) {
      const began = performance.now();
      await ctx.context.getExportPayload(ctx.a.id);
      timings.push(performance.now() - began);
    }
    timings.sort((x, y) => x - y);
    const p95 = timings[Math.ceil(timings.length * 0.95) - 1];
    console.log(
      `Brand Hub export with 50 Active products: p95 ${p95.toFixed(1)} ms (${
        payload.chars
      } characters)`
    );
    expect(p95).toBeLessThan(300);
  });
});

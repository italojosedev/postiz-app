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
import { HttpException, RequestMethod } from '@nestjs/common';
import {
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { BrandFileSlot, Organization, Prisma, User } from '@prisma/client';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import { BrandFilePart } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import {
  FONT_CATALOG,
  elementKey,
} from '@gitroom/nestjs-libraries/dtos/brand-hub/visual.identity.dto';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const BACKEND = 'https://api.example.com';

const svg = (label: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>${label}</title><path d="M0 0h10v10z"/></svg>`
  );

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF = Buffer.from('GIF89a\x01\x00', 'latin1');
const WEBP = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1');

const part = (
  fieldname: string,
  buffer: Buffer,
  originalname = 'file.svg'
): BrandFilePart => ({ fieldname, originalname, buffer });

const kitJson = (kit: Record<string, unknown> = {}) =>
  JSON.stringify({ colors: {}, fonts: {}, elements: [], ...kit });

const urlRe = (key: string) =>
  new RegExp(
    `^- ${key.replace(
      '.',
      '\\.'
    )}: https://api\\.example\\.com/public/brand-files/[A-Za-z0-9_-]{43}\\.svg$`,
    'm'
  );

describe('Visual Identity save', () => {
  let ctx: TwoOrgs;

  const save = (
    organizationId: string,
    userId: string,
    kit: Record<string, unknown> | string,
    parts: BrandFilePart[] = []
  ) =>
    ctx.service.saveVisualIdentity(
      organizationId,
      userId,
      typeof kit === 'string' ? kit : kitJson(kit),
      parts
    );

  const refusal = async (promise: Promise<unknown>, status = 400) => {
    const err = await promise.catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(status);
    return (err as HttpException).getResponse() as {
      message: string;
      errors: { path: string; message: string }[];
    };
  };

  const files = (organizationId: string) =>
    ctx.prisma.brandFile.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

  const dna = (organizationId: string) =>
    ctx.prisma.brandDna.findMany({ where: { organizationId } });

  const stored = async (organizationId: string) => ({
    files: await files(organizationId),
    dna: await dna(organizationId),
  });

  const exportLines = async (organizationId: string) =>
    (await ctx.context.build(organizationId))
      .split('\n')
      .filter((line) => line.startsWith('- '));

  // A: primary logo, two elements, colors and fonts
  const seed = async (organizationId: string, userId: string) =>
    save(
      organizationId,
      userId,
      {
        colors: { primary: '#612bd3' },
        fonts: { headings: { family: 'Inter', weight: 400 } },
        elements: [{ name: 'Card Stack' }, { name: 'Sparkle' }],
      },
      [
        part('logos.primary', svg('primary'), 'logo.svg'),
        part('elements.0', svg('card')),
        part('elements.1', svg('sparkle')),
      ]
    );

  beforeAll(async () => {
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', BACKEND);
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    const organizationId = { in: [ctx.a.id, ctx.b.id] };
    await ctx.prisma.brandFile.deleteMany({ where: { organizationId } });
    await ctx.prisma.brandDna.deleteMany({ where: { organizationId } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('font catalog', () => {
    it('has the required families with weights from 100 to 900', () => {
      const families = FONT_CATALOG.map((font) => font.family);
      for (const family of [
        'Inter',
        'Plus Jakarta Sans',
        'Roboto',
        'Open Sans',
        'Lato',
        'Montserrat',
        'Poppins',
        'Nunito',
        'Raleway',
        'Work Sans',
        'DM Sans',
        'Manrope',
        'Source Sans 3',
        'Playfair Display',
        'Merriweather',
        'Lora',
        'Space Grotesk',
        'IBM Plex Sans',
        'Rubik',
        'Outfit',
      ]) {
        expect(families).toContain(family);
      }
      expect(new Set(families).size).toBe(families.length);
      for (const font of FONT_CATALOG) {
        expect(font.weights.length).toBeGreaterThan(0);
        for (const weight of font.weights) {
          expect(weight % 100).toBe(0);
          expect(weight).toBeGreaterThanOrEqual(100);
          expect(weight).toBeLessThanOrEqual(900);
        }
      }
    });
  });

  describe('first kit', () => {
    it('stores the kit, two files and the export lines', async () => {
      const result = await save(
        ctx.a.id,
        ctx.a.admin,
        {
          colors: { primary: '#612bd3' },
          fonts: { headings: { family: 'Inter', weight: 400 } },
          elements: [{ name: 'Card Stack' }],
        },
        [
          part('logos.primary', svg('primary'), 'logo.svg'),
          part('elements.0', svg('card')),
        ]
      );

      const [row] = await dna(ctx.a.id);
      expect(row.visualIdentity).toEqual({
        v: 1,
        colors: {
          primary: '#612BD3',
          secondary: null,
          accent: null,
          background: null,
          surface: null,
          text: null,
        },
        fonts: { headings: { family: 'Inter', weight: 400 }, body: null },
      });
      expect(row.visualIdentityUpdatedAt).toBeInstanceOf(Date);
      expect(row.visualIdentityUpdatedById).toBe(ctx.a.admin);
      expect(row.brandVoiceMd).toBeNull();
      expect(row.brandVoiceUpdatedAt).toBeNull();
      expect(row.positioningUpdatedAt).toBeNull();

      const saved = await files(ctx.a.id);
      // a logo and an element created in the same millisecond have no fixed
      // order between them, and the export orders logos by slot anyway
      expect(saved.map((file) => [file.slot, file.name]).sort()).toEqual([
        [BrandFileSlot.ELEMENT, 'Card Stack'],
        [BrandFileSlot.LOGO_PRIMARY, 'logo.svg'],
      ]);
      const logo = saved.find((f) => f.slot === BrandFileSlot.LOGO_PRIMARY)!;
      const element = saved.find((f) => f.slot === BrandFileSlot.ELEMENT)!;
      for (const file of saved) {
        expect(file.svgToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(file.contentType).toBe('image/svg+xml');
        expect(await ctx.service.getSvgFile(file.svgToken!)).toBe(
          file.svgContent
        );
      }

      const lines = await exportLines(ctx.a.id);
      expect(lines).toEqual([
        '- colors.primary: #612BD3',
        '- fonts.headings: Inter 400',
        `- logos.primary: ${BACKEND}/public/brand-files/${logo.svgToken}.svg`,
        `- elements.card-stack: ${BACKEND}/public/brand-files/${element.svgToken}.svg`,
      ]);
      expect(lines[2]).toMatch(urlRe('logos.primary'));

      expect(result.visualIdentity).toEqual({
        colors: {
          primary: '#612BD3',
          secondary: null,
          accent: null,
          background: null,
          surface: null,
          text: null,
        },
        fonts: { headings: { family: 'Inter', weight: 400 }, body: null },
        logos: {
          primary: {
            id: logo.id,
            name: 'logo.svg',
            url: `${BACKEND}/public/brand-files/${logo.svgToken}.svg`,
            size: Buffer.byteLength(logo.svgContent!, 'utf8'),
          },
          icon: null,
          lightBackground: null,
          monochrome: null,
        },
        elements: [
          {
            id: element.id,
            name: 'Card Stack',
            url: `${BACKEND}/public/brand-files/${element.svgToken}.svg`,
            size: Buffer.byteLength(element.svgContent!, 'utf8'),
          },
        ],
        updatedAt: row.visualIdentityUpdatedAt,
        updatedBy: 'Admin Fixture',
      });
      expect(JSON.stringify(result)).not.toContain('<svg');

      const payload = await ctx.context.getExportPayload(ctx.a.id);
      expect(payload.included.visualIdentity).toEqual({ lines: 4 });
    });

    it('stores SQL NULL for a kit with no color and no font, and still records who saved it', async () => {
      await save(ctx.a.id, ctx.a.admin, {
        colors: { primary: '', accent: null },
        fonts: { body: null, headings: { family: '', weight: null } },
      });

      const [row] = await dna(ctx.a.id);
      expect(row.visualIdentity).toBeNull();
      expect(row.visualIdentityUpdatedById).toBe(ctx.a.admin);
      expect(row.visualIdentityUpdatedAt).toBeInstanceOf(Date);
      expect(
        await ctx.prisma.brandDna.count({
          where: {
            organizationId: ctx.a.id,
            visualIdentity: { equals: Prisma.DbNull },
          },
        })
      ).toBe(1);
      expect(await exportLines(ctx.a.id)).toEqual([]);
      expect(await ctx.context.build(ctx.a.id)).not.toContain(
        'Visual Identity'
      );
      expect(
        (await ctx.context.getExportPayload(ctx.a.id)).included.visualIdentity
      ).toBeNull();
    });
  });

  describe('logo file name', () => {
    it('is stored on one line and cut at 100 characters', async () => {
      await save(ctx.a.id, ctx.a.admin, {}, [
        part('logos.primary', svg('p'), `my\r\nlogo ${'x'.repeat(200)}.svg`),
        part('logos.icon', svg('i'), '   '),
      ]);

      const saved = await files(ctx.a.id);
      const primary = saved.find((f) => f.slot === BrandFileSlot.LOGO_PRIMARY)!;
      const icon = saved.find((f) => f.slot === BrandFileSlot.LOGO_ICON)!;
      expect(primary.name).toBe(`my logo ${'x'.repeat(92)}`);
      expect(icon.name).toBe('icon.svg');
    });
  });

  describe('later saves', () => {
    it('keeps the files and tokens when no part is sent, and updates the attribution', async () => {
      await seed(ctx.a.id, ctx.a.admin);
      const before = await files(ctx.a.id);
      const [dnaBefore] = await dna(ctx.a.id);
      const elements = before.filter((f) => f.slot === BrandFileSlot.ELEMENT);

      await ctx.prisma.userOrganization.update({
        where: {
          userId_organizationId: {
            userId: ctx.a.disabledAdmin,
            organizationId: ctx.a.id,
          },
        },
        data: { disabled: false },
      });
      try {
        await save(ctx.a.id, ctx.a.disabledAdmin, {
          colors: { primary: '#612BD3' },
          fonts: { headings: { family: 'Inter', weight: 400 } },
          elements: elements.map((e) => ({ id: e.id, name: e.name })),
        });
      } finally {
        await ctx.prisma.userOrganization.update({
          where: {
            userId_organizationId: {
              userId: ctx.a.disabledAdmin,
              organizationId: ctx.a.id,
            },
          },
          data: { disabled: true },
        });
      }

      expect(await files(ctx.a.id)).toEqual(before);
      const [dnaAfter] = await dna(ctx.a.id);
      expect(dnaAfter.visualIdentityUpdatedById).toBe(ctx.a.disabledAdmin);
      expect(
        dnaAfter.visualIdentityUpdatedAt!.getTime()
      ).toBeGreaterThanOrEqual(dnaBefore.visualIdentityUpdatedAt!.getTime());
      expect(dnaAfter.visualIdentity).toEqual(dnaBefore.visualIdentity);
    });

    it('replaces a logo and clears another, and the old tokens serve nothing', async () => {
      await save(ctx.a.id, ctx.a.admin, {}, [
        part('logos.primary', svg('p1')),
        part('logos.icon', svg('i1')),
        part('logos.monochrome', svg('m1')),
      ]);
      const before = await files(ctx.a.id);
      const token = (slot: BrandFileSlot) =>
        before.find((f) => f.slot === slot)!.svgToken!;

      await save(ctx.a.id, ctx.a.admin, { clear: ['icon'] }, [
        part('logos.primary', svg('p2'), 'new.svg'),
      ]);

      const after = await files(ctx.a.id);
      expect(after.map((f) => f.slot).sort()).toEqual(
        [BrandFileSlot.LOGO_MONO, BrandFileSlot.LOGO_PRIMARY].sort()
      );
      expect(
        after.find((f) => f.slot === BrandFileSlot.LOGO_MONO)!.svgToken
      ).toBe(token(BrandFileSlot.LOGO_MONO));
      const primary = after.find((f) => f.slot === BrandFileSlot.LOGO_PRIMARY)!;
      expect(primary.name).toBe('new.svg');
      expect(primary.svgContent).toContain('p2');
      expect(
        await ctx.service.getSvgFile(token(BrandFileSlot.LOGO_PRIMARY))
      ).toBeNull();
      expect(
        await ctx.service.getSvgFile(token(BrandFileSlot.LOGO_ICON))
      ).toBeNull();
      expect(await ctx.service.getSvgFile(primary.svgToken!)).toBe(
        primary.svgContent
      );
    });

    it('moves a replaced element to the end with a new token, renames and removes', async () => {
      await save(
        ctx.a.id,
        ctx.a.admin,
        { elements: [{ name: 'One' }, { name: 'Two' }, { name: 'Three' }] },
        [
          part('elements.0', svg('one')),
          part('elements.1', svg('two')),
          part('elements.2', svg('three')),
        ]
      );
      const [one, two, three] = await files(ctx.a.id);

      await save(
        ctx.a.id,
        ctx.a.admin,
        {
          elements: [
            { id: one.id, name: 'One' },
            { id: two.id, name: 'Two renamed' },
            { name: 'Four' },
          ],
        },
        [part('elements.0', svg('one-v2')), part('elements.2', svg('four'))]
      );

      const after = await files(ctx.a.id);
      expect(after.map((f) => f.name)).toEqual(['Two renamed', 'One', 'Four']);
      expect(after[0].id).toBe(two.id);
      expect(after[0].svgToken).toBe(two.svgToken);
      expect(after[1].id).not.toBe(one.id);
      expect(after[1].svgToken).not.toBe(one.svgToken);
      expect(await ctx.service.getSvgFile(one.svgToken!)).toBeNull();
      expect(await ctx.service.getSvgFile(three.svgToken!)).toBeNull();

      expect(
        (await exportLines(ctx.a.id)).map((line) => line.split(':')[0])
      ).toEqual([
        '- elements.two-renamed',
        '- elements.one',
        '- elements.four',
      ]);
    });

    it('saving the kit never writes the Brand Voice or Positioning, and the other way round', async () => {
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'Voice');
      await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'Position');
      const [before] = await dna(ctx.a.id);

      await seed(ctx.a.id, ctx.a.admin);
      const [afterKit] = await dna(ctx.a.id);
      expect(afterKit.brandVoiceMd).toBe(before.brandVoiceMd);
      expect(afterKit.brandVoiceUpdatedAt).toEqual(before.brandVoiceUpdatedAt);
      expect(afterKit.brandVoiceUpdatedById).toBe(before.brandVoiceUpdatedById);
      expect(afterKit.positioningMd).toBe(before.positioningMd);
      expect(afterKit.positioningUpdatedAt).toEqual(
        before.positioningUpdatedAt
      );

      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'Voice 2');
      const [afterVoice] = await dna(ctx.a.id);
      expect(afterVoice.visualIdentity).toEqual(afterKit.visualIdentity);
      expect(afterVoice.visualIdentityUpdatedAt).toEqual(
        afterKit.visualIdentityUpdatedAt
      );
      expect(afterVoice.visualIdentityUpdatedById).toBe(
        afterKit.visualIdentityUpdatedById
      );

      const markdown = await ctx.context.build(ctx.a.id);
      expect(markdown.indexOf('## Positioning')).toBeLessThan(
        markdown.indexOf('## Visual Identity')
      );
    });
  });

  describe('refusals', () => {
    it('reports two errors at once, never takes the lock and stores nothing', async () => {
      await seed(ctx.a.id, ctx.a.admin);
      const before = await stored(ctx.a.id);
      const lock = vi.spyOn(ctx.repository, 'withOrgWriteLock');

      const body = await refusal(
        save(ctx.a.id, ctx.a.admin, { colors: { primary: '#12345' } }, [
          part('logos.monochrome', PNG, 'mark.png'),
        ])
      );

      expect(body).toEqual({
        message: '2 things need fixing before you can save',
        errors: [
          {
            path: 'colors.primary',
            message: 'Use 6 characters, 0–9 and A–F. Example: #D82D7E',
          },
          {
            path: 'logos.monochrome',
            message: 'mark.png is a PNG. This slot only accepts SVG files.',
          },
        ],
      });
      expect(lock).not.toHaveBeenCalled();
      expect(await stored(ctx.a.id)).toEqual(before);
    });

    it('uses the singular for one problem', async () => {
      const body = await refusal(
        save(ctx.a.id, ctx.a.admin, { colors: { text: 'red' } })
      );
      expect(body.message).toBe('1 thing needs fixing before you can save');
      expect(body.errors).toEqual([
        {
          path: 'colors.text',
          message: 'Use 6 characters, 0–9 and A–F. Example: #D82D7E',
        },
      ]);
    });

    it('names every bitmap and refuses unsafe SVGs with the acceptSvg message', async () => {
      const body = await refusal(
        save(ctx.a.id, ctx.a.admin, {}, [
          part('logos.primary', JPG, 'a.jpg'),
          part('logos.icon', WEBP, 'b.webp'),
          part('logos.lightBackground', GIF, 'c.gif'),
          part(
            'logos.monochrome',
            Buffer.from(
              '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
            )
          ),
        ])
      );

      expect(body.errors).toEqual([
        {
          path: 'logos.primary',
          message: 'a.jpg is a JPG. This slot only accepts SVG files.',
        },
        {
          path: 'logos.icon',
          message: 'b.webp is a WebP. This slot only accepts SVG files.',
        },
        {
          path: 'logos.lightBackground',
          message: 'c.gif is a GIF. This slot only accepts SVG files.',
        },
        {
          path: 'logos.monochrome',
          message: 'This SVG contains a script or event handler.',
        },
      ]);
      expect(JSON.stringify(body)).not.toContain('alert');
    });

    it('checks font families and weights', async () => {
      const body = await refusal(
        save(ctx.a.id, ctx.a.admin, {
          fonts: {
            headings: { family: 'Inter' },
            body: { family: 'Lora', weight: 900 },
          },
        })
      );
      expect(body.errors).toEqual([
        {
          path: 'fonts.headings',
          message: 'Choose a weight for the Headings font.',
        },
        { path: 'fonts.body', message: 'Lora does not come in weight 900.' },
      ]);

      const other = await refusal(
        save(ctx.a.id, ctx.a.admin, {
          fonts: {
            headings: { family: 'Comic Sans', weight: 400 },
            body: { weight: 400 },
          },
        })
      );
      expect(other.errors).toEqual([
        { path: 'fonts.headings', message: 'Choose a font from the list.' },
        { path: 'fonts.body', message: 'Choose a font from the list.' },
      ]);
    });

    it('caps elements at 20 and refuses names that give the same key', async () => {
      const many = Array.from({ length: 21 }, (_, i) => ({
        name: `Element ${i}`,
      }));
      const body = await refusal(
        save(
          ctx.a.id,
          ctx.a.admin,
          { elements: many },
          many.map((_, i) => part(`elements.${i}`, svg(`e${i}`)))
        )
      );
      expect(body.errors).toEqual([
        {
          path: 'elements',
          message: 'You can add at most 20 Graphic Elements.',
        },
      ]);

      const duplicate = await refusal(
        save(
          ctx.a.id,
          ctx.a.admin,
          { elements: [{ name: 'Card Stack' }, { name: 'card-stack' }] },
          [part('elements.0', svg('a')), part('elements.1', svg('b'))]
        )
      );
      expect(elementKey('Card Stack')).toBe(elementKey('card-stack'));
      expect(duplicate.errors).toEqual([
        {
          path: 'elements.1',
          message: 'An element with this name already exists.',
        },
      ]);
    });

    it('checks element names, ids and files', async () => {
      await seed(ctx.a.id, ctx.a.admin);
      const [element] = (await files(ctx.a.id)).filter(
        (f) => f.slot === BrandFileSlot.ELEMENT
      );

      const body = await refusal(
        save(
          ctx.a.id,
          ctx.a.admin,
          {
            elements: [
              { name: '   ' },
              { name: 'x'.repeat(101) },
              { name: 'Two\nlines' },
              { name: 'No file' },
              { id: element.id, name: 'Kept' },
              { id: element.id, name: 'Kept again' },
            ],
          },
          [
            part('elements.0', svg('a')),
            part('elements.1', svg('b')),
            part('elements.2', svg('c')),
          ]
        )
      );
      expect(body.errors).toEqual([
        { path: 'elements.0', message: 'Give this element a name.' },
        { path: 'elements.1', message: 'Use at most 100 characters.' },
        { path: 'elements.2', message: 'Use one line for the name.' },
        {
          path: 'elements.3',
          message: 'Upload an SVG file for this element.',
        },
        { path: 'elements.5', message: 'This element is listed twice.' },
      ]);
    });

    it('refuses a clear with a file, foreign parts and a second part with the same name', async () => {
      const body = await refusal(
        save(ctx.a.id, ctx.a.admin, { clear: ['icon'], elements: [] }, [
          part('logos.icon', svg('icon')),
          part('logos.banner', svg('banner')),
          part('elements.0', svg('nothing at 0')),
          part('logos.primary', svg('one')),
          part('logos.primary', svg('two')),
          part('kit', svg('kit')),
        ])
      );
      expect(body.errors).toEqual([
        {
          path: 'logos.banner',
          message: 'This file does not belong to a logo slot or an element.',
        },
        {
          path: 'elements.0',
          message: 'This file does not belong to a logo slot or an element.',
        },
        {
          path: 'logos.primary',
          message: 'This file does not belong to a logo slot or an element.',
        },
        {
          path: 'kit',
          message: 'This file does not belong to a logo slot or an element.',
        },
        {
          path: 'logos.icon',
          message: 'Clear the slot or upload a file, not both.',
        },
      ]);
    });

    it('refuses a missing, non-JSON or malformed kit', async () => {
      for (const kit of [undefined, 'not json', '[]', '5']) {
        const body = await refusal(
          ctx.service.saveVisualIdentity(
            ctx.a.id,
            ctx.a.admin,
            kit as string,
            []
          )
        );
        expect(body.message).toBe('1 thing needs fixing before you can save');
        expect(body.errors.map((e) => e.path)).toEqual(['kit']);
      }

      const shapes = await refusal(
        save(
          ctx.a.id,
          ctx.a.admin,
          JSON.stringify({
            colors: { primary: 5 },
            fonts: { body: { family: 'Inter', weight: '400' } },
            clear: ['banner'],
            elements: [{ name: 7 }],
          })
        )
      );
      expect(shapes.errors.map((e) => e.path)).toEqual([
        'colors.primary',
        'fonts.body.weight',
        'clear',
        'elements.0.name',
      ]);
      expect(await stored(ctx.a.id)).toEqual({ files: [], dna: [] });
    });

    const expectCapRefusal = async (promise: Promise<unknown>) => {
      const err = await promise.catch((e) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(400);
      expect((err as HttpException).message).toMatch(
        /^The context export would have [\d,]+ characters\. The limit is 60,000\.$/
      );
    };

    it('refuses a kit that pushes the export over the cap, and stores nothing', async () => {
      await ctx.prisma.brandDna.create({
        data: { organizationId: ctx.a.id, brandVoiceMd: 'a'.repeat(59980) },
      });
      const before = await stored(ctx.a.id);

      await expectCapRefusal(
        save(ctx.a.id, ctx.a.admin, {}, [part('logos.primary', svg('primary'))])
      );
      const after = await stored(ctx.a.id);
      expect(after.files).toEqual([]);
      expect({ ...after.dna[0], revision: 0, updatedAt: null }).toEqual({
        ...before.dna[0],
        revision: 0,
        updatedAt: null,
      });
    });

    it('refuses a kit that only adds elements over the cap, and stores no rows', async () => {
      await ctx.prisma.brandDna.create({
        data: { organizationId: ctx.a.id, brandVoiceMd: 'a'.repeat(59980) },
      });

      await expectCapRefusal(
        save(ctx.a.id, ctx.a.admin, { elements: [{ name: 'Card Stack' }] }, [
          part('elements.0', svg('card')),
        ])
      );

      expect(await files(ctx.a.id)).toEqual([]);
    });

    it('refuses a kit that only sets colors and fonts over the cap, and keeps the stored kit', async () => {
      await ctx.prisma.brandDna.create({
        data: { organizationId: ctx.a.id, brandVoiceMd: 'a'.repeat(59980) },
      });
      const [before] = await dna(ctx.a.id);

      await expectCapRefusal(
        save(ctx.a.id, ctx.a.admin, {
          colors: { primary: '#612BD3', accent: '#D82D7E' },
          fonts: { headings: { family: 'Inter', weight: 400 } },
        })
      );

      const [after] = await dna(ctx.a.id);
      expect(after.visualIdentity).toEqual(before.visualIdentity);
      expect(after.visualIdentity).toBeNull();
      expect(after.visualIdentityUpdatedAt).toBeNull();
      expect(after.visualIdentityUpdatedById).toBeNull();
    });

    it('accepts a kit that removes an element when the export is already over the cap', async () => {
      await ctx.prisma.brandDna.create({
        data: { organizationId: ctx.a.id, brandVoiceMd: 'a'.repeat(60100) },
      });
      const element = await ctx.prisma.brandFile.create({
        data: {
          organizationId: ctx.a.id,
          slot: BrandFileSlot.ELEMENT,
          name: 'Card Stack',
          contentType: 'image/svg+xml',
          svgToken: 'c'.repeat(43),
          svgContent: svg('card').toString('utf8'),
        },
      });
      expect(
        (await ctx.context.getExportPayload(ctx.a.id)).chars
      ).toBeGreaterThan(60000);

      await save(ctx.a.id, ctx.a.admin, { elements: [] });

      expect(await files(ctx.a.id)).toEqual([]);
      expect(await ctx.service.getSvgFile(element.svgToken!)).toBeNull();
      const [row] = await dna(ctx.a.id);
      expect(row.visualIdentityUpdatedById).toBe(ctx.a.admin);
    });

    it('refuses a USER member and a disabled ADMIN with 403 before any check', async () => {
      const lock = vi.spyOn(ctx.repository, 'withOrgWriteLock');
      for (const userId of [ctx.a.user, ctx.a.disabledAdmin]) {
        await refusal(
          save(ctx.a.id, userId, 'not json', [part('logos.primary', PNG)]),
          403
        );
      }
      expect(lock).not.toHaveBeenCalled();
      expect(await stored(ctx.a.id)).toEqual({ files: [], dna: [] });
    });
  });

  describe('tenant isolation', () => {
    it('refuses the element id of another Organization with 404 and leaves both unchanged', async () => {
      await seed(ctx.a.id, ctx.a.admin);
      await seed(ctx.b.id, ctx.b.admin);
      const a = await stored(ctx.a.id);
      const b = await stored(ctx.b.id);
      const bElement = b.files.find((f) => f.slot === BrandFileSlot.ELEMENT)!;

      // rename and replace B's element through A
      for (const parts of [[], [part('elements.0', svg('hijack'))]]) {
        await refusal(
          save(
            ctx.a.id,
            ctx.a.admin,
            { elements: [{ id: bElement.id, name: 'Hijacked' }] },
            parts
          ),
          404
        );
      }

      expect(await stored(ctx.b.id)).toEqual(b);
      expect((await stored(ctx.a.id)).files).toEqual(a.files);
    });

    it('A replacing, clearing, removing and renaming never touches B', async () => {
      await seed(ctx.a.id, ctx.a.admin);
      await seed(ctx.b.id, ctx.b.admin);
      const b = await stored(ctx.b.id);
      const aElements = (await files(ctx.a.id)).filter(
        (f) => f.slot === BrandFileSlot.ELEMENT
      );

      await save(
        ctx.a.id,
        ctx.a.admin,
        {
          clear: ['primary'],
          elements: [{ id: aElements[0].id, name: 'Renamed' }],
        },
        [part('logos.icon', svg('icon'))]
      );
      await save(ctx.a.id, ctx.a.admin, {
        elements: [],
        clear: ['icon'],
      });

      expect(await files(ctx.a.id)).toEqual([]);
      expect(await stored(ctx.b.id)).toEqual(b);
      for (const file of b.files) {
        expect(await ctx.service.getSvgFile(file.svgToken!)).toBe(
          file.svgContent
        );
      }
    });

    it('GET /brand-hub of A lists none of the files of B', async () => {
      await seed(ctx.a.id, ctx.a.admin);
      await seed(ctx.b.id, ctx.b.admin);
      const b = await files(ctx.b.id);

      const controller = new BrandHubController(ctx.service, ctx.context);
      const brandDna = JSON.stringify(
        await controller.getBrandDna({ id: ctx.a.id } as Organization)
      );
      for (const file of b) {
        expect(brandDna).not.toContain(file.id);
        expect(brandDna).not.toContain(file.svgToken!);
      }
      expect(await ctx.context.build(ctx.a.id)).not.toContain(b[0].svgToken!);
    });
  });

  describe('controller', () => {
    it('PUT /visual-identity keeps the files in memory and passes the session Organization', async () => {
      expect(
        Reflect.getMetadata(
          PATH_METADATA,
          BrandHubController.prototype.saveVisualIdentity
        )
      ).toBe('/visual-identity');
      expect(
        Reflect.getMetadata(
          METHOD_METADATA,
          BrandHubController.prototype.saveVisualIdentity
        )
      ).toBe(RequestMethod.PUT);
      const interceptors = Reflect.getMetadata(
        INTERCEPTORS_METADATA,
        BrandHubController.prototype.saveVisualIdentity
      );
      expect(interceptors).toHaveLength(1);

      const controller = new BrandHubController(ctx.service, ctx.context);
      const result = await controller.saveVisualIdentity(
        { id: ctx.a.id } as Organization,
        { id: ctx.a.admin } as User,
        kitJson({ colors: { accent: '#d82d7e' } }),
        [
          {
            ...part('logos.icon', svg('icon'), 'icon.svg'),
          } as Express.Multer.File,
        ]
      );

      expect(result.visualIdentity.colors.accent).toBe('#D82D7E');
      expect(result.visualIdentity.logos.icon?.name).toBe('icon.svg');
      expect(await files(ctx.b.id)).toEqual([]);
    });
  });
});

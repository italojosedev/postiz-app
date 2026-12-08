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
import { RequestContext } from '@mastra/core/request-context';
import { toolList } from '@gitroom/nestjs-libraries/chat/tools/tool.list';
import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { BrandVoiceWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.voice.write.tool';
import { BrandPositioningWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.positioning.write.tool';
import { BrandAudienceWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.audience.write.tool';
import { BrandVisualIdentityWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.visual.identity.write.tool';
import { BrandProductWriteTool } from '@gitroom/nestjs-libraries/chat/tools/brand.product.write.tool';
import { BrandFilePart } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.service';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

const FRONTEND = 'https://app.example.com';
const BACKEND = 'https://api.example.com';

const NO_USER = `Writing the brand needs a Postiz user: connect with an OAuth connection (not an API key), or edit it in the Brand Hub at ${FRONTEND}/brand. A self-hosted Postiz connected through Postiz Cloud edits the brand in the app.`;

const NOT_EDITOR = `This Postiz user does not have the Brand Editor right in this organization. An admin can grant it in the Brand Hub (Brand Editors) at ${FRONTEND}/brand, or an admin can make the change.`;

const VALUE_PROPOSITION = '- Bakeries lose orders when the oven breaks';

const svg = (label: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>${label}</title><path d="M0 0h10v10z"/></svg>`
  );

const part = (fieldname: string, buffer: Buffer): BrandFilePart => ({
  fieldname,
  originalname: 'file.svg',
  buffer,
});

describe('brand writing tools', () => {
  let ctx: TwoOrgs;
  let instances: {
    voice: BrandVoiceWriteTool;
    positioning: BrandPositioningWriteTool;
    audience: BrandAudienceWriteTool;
    visualIdentity: BrandVisualIdentityWriteTool;
    product: BrandProductWriteTool;
  };
  let tools: Record<keyof typeof instances, any>;

  // what the MCP session hands the tool: the Organization, and the user of an
  // OAuth connection (an API key has none)
  const call = (
    tool: any,
    input: Record<string, unknown>,
    organizationId: string,
    userId?: string
  ) => {
    const requestContext = new RequestContext();
    requestContext.set('organization', JSON.stringify({ id: organizationId }));
    if (userId) {
      requestContext.set('user', userId);
    }
    return tool.execute(input, { requestContext });
  };

  const inputs = {
    voice: { markdown: 'We speak plainly.' },
    positioning: { markdown: 'The first choice for bakeries.' },
    audience: { ageMin: 25, ageMax: 45, interests: ['Baking'] },
    visualIdentity: { colors: { primary: '#112233' } },
    product: { name: 'Oven Care', valueProposition: VALUE_PROPOSITION },
  };

  const stored = async (organizationId: string) => ({
    dna: await ctx.prisma.brandDna.findMany({ where: { organizationId } }),
    files: await ctx.prisma.brandFile.findMany({
      where: { organizationId },
      orderBy: { id: 'asc' },
    }),
    products: await ctx.prisma.product.findMany({ where: { organizationId } }),
  });

  const expectNothingSaved = async (organizationId: string) => {
    const now = await stored(organizationId);
    expect(now.dna).toEqual([]);
    expect(now.files).toEqual([]);
    expect(now.products).toEqual([]);
  };

  // A: primary logo, two Graphic Elements, colors and fonts
  const seedKit = (organizationId: string, userId: string) =>
    ctx.service.saveVisualIdentity(
      organizationId,
      userId,
      JSON.stringify({
        colors: { primary: '#612BD3', secondary: '#ABCDEF' },
        fonts: { headings: { family: 'Inter', weight: 400 } },
        elements: [{ name: 'Card Stack' }, { name: 'Sparkle' }],
      }),
      [
        part('logos.primary', svg('primary')),
        part('elements.0', svg('card')),
        part('elements.1', svg('sparkle')),
      ]
    );

  beforeAll(async () => {
    vi.stubEnv('FRONTEND_URL', FRONTEND);
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', BACKEND);
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    const organizationId = { in: [ctx.a.id, ctx.b.id] };
    await ctx.prisma.brandEditorGrant.deleteMany({ where: { organizationId } });
    await ctx.prisma.brandFile.deleteMany({ where: { organizationId } });
    await ctx.prisma.product.deleteMany({ where: { organizationId } });
    await ctx.prisma.brandDna.deleteMany({ where: { organizationId } });

    instances = {
      voice: new BrandVoiceWriteTool(ctx.service),
      positioning: new BrandPositioningWriteTool(ctx.service),
      audience: new BrandAudienceWriteTool(ctx.service),
      visualIdentity: new BrandVisualIdentityWriteTool(ctx.service),
      product: new BrandProductWriteTool(ctx.service),
    };
    tools = Object.fromEntries(
      Object.entries(instances).map(([key, instance]) => [key, instance.run()])
    ) as any;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('the tools', () => {
    const NAMES = {
      voice: 'brandVoiceWriteTool',
      positioning: 'brandPositioningWriteTool',
      audience: 'brandAudienceWriteTool',
      visualIdentity: 'brandVisualIdentityWriteTool',
      product: 'brandProductWriteTool',
    };

    it('are registered, optional on self-hosted and destructive', () => {
      for (const [key, name] of Object.entries(NAMES)) {
        const instance = (instances as any)[key] as AgentToolInterface;
        expect(toolList).toContain(instance.constructor);
        expect(instance.name).toBe(name);
        expect(instance.optionalOnSelfHosted, name).toBe(true);
        expect(instance.destructive, name).toBe(true);
        expect(instance.mcpOnly, name).toBeFalsy();
        expect((tools as any)[key].id).toBe(name);
        expect((tools as any)[key].mcp.annotations).toMatchObject({
          readOnlyHint: false,
          destructiveHint: true,
          openWorldHint: false,
        });
      }
    });
  });

  describe('API key session (no user)', () => {
    it('every tool asks for an OAuth connection and saves nothing', async () => {
      for (const key of Object.keys(inputs) as (keyof typeof inputs)[]) {
        expect(await call(tools[key], inputs[key], ctx.a.id), key).toEqual({
          error: NO_USER,
        });
      }

      await expectNothingSaved(ctx.a.id);
    });
  });

  describe('Brand Editor right', () => {
    it('refuses a USER member without a grant, then saves after the grant', async () => {
      for (const key of Object.keys(inputs) as (keyof typeof inputs)[]) {
        expect(
          await call(tools[key], inputs[key], ctx.a.id, ctx.a.user),
          key
        ).toEqual({ error: NOT_EDITOR });
      }
      await expectNothingSaved(ctx.a.id);

      await ctx.service.setEditorGrant(ctx.a.id, ctx.a.admin, {
        userId: ctx.a.user,
        granted: true,
      });

      const out = await call(tools.voice, inputs.voice, ctx.a.id, ctx.a.user);
      expect(out.saved.markdown).toBe('We speak plainly.');
      expect(out.saved.updatedBy).toBe('User Fixture');
      expect(
        (await ctx.service.getBrandDna(ctx.a.id)).brandVoice.markdown
      ).toBe('We speak plainly.');
    });

    it('refuses an admin whose membership was disabled', async () => {
      for (const key of Object.keys(inputs) as (keyof typeof inputs)[]) {
        expect(
          await call(tools[key], inputs[key], ctx.a.id, ctx.a.disabledAdmin),
          key
        ).toEqual({ error: NOT_EDITOR });
      }
      await expectNothingSaved(ctx.a.id);
    });

    it('refuses an admin of another Organization', async () => {
      expect(
        await call(tools.voice, inputs.voice, ctx.a.id, ctx.b.admin)
      ).toEqual({ error: NOT_EDITOR });
      await expectNothingSaved(ctx.a.id);
    });
  });

  describe('voice, positioning and audience', () => {
    it('saves the whole Markdown and returns the section as it is read now', async () => {
      const voice = await call(
        tools.voice,
        inputs.voice,
        ctx.a.id,
        ctx.a.admin
      );
      const positioning = await call(
        tools.positioning,
        inputs.positioning,
        ctx.a.id,
        ctx.a.admin
      );
      const dna = await ctx.service.getBrandDna(ctx.a.id);

      expect(voice).toEqual({ saved: dna.brandVoice });
      expect(positioning).toEqual({ saved: dna.positioning });
      expect(dna.positioning.markdown).toBe('The first choice for bakeries.');
    });

    it('refuses a document over 20,000 characters', async () => {
      const out = await call(
        tools.voice,
        { markdown: 'x'.repeat(20001) },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.error).toContain(
        'markdown: The document can have at most 20,000 characters.'
      );
      await expectNothingSaved(ctx.a.id);
    });

    it('saves the audience, keeping a field left out', async () => {
      expect(
        await call(tools.audience, inputs.audience, ctx.a.id, ctx.a.admin)
      ).toEqual({
        saved: { ageMin: 25, ageMax: 45, interests: ['Baking'] },
      });

      expect(
        await call(
          tools.audience,
          { interests: ['Baking', 'Coffee'] },
          ctx.a.id,
          ctx.a.admin
        )
      ).toEqual({
        saved: { ageMin: 25, ageMax: 45, interests: ['Baking', 'Coffee'] },
      });
    });

    it('keeps interests saved while the tool was running', async () => {
      await ctx.service.saveAudience(ctx.a.id, ctx.a.admin, {
        ageMin: 25,
        ageMax: 45,
        interests: ['Baking'],
      });
      // someone changes the interests in the app right after the brand is
      // read: a tool that merged what it read outside the lock would bring
      // back the old interests
      const read = ctx.service.getBrandDna.bind(ctx.service);
      vi.spyOn(ctx.service, 'getBrandDna').mockImplementationOnce(
        async (organizationId: string) => {
          const dna = await read(organizationId);
          await ctx.service.saveAudience(ctx.a.id, ctx.a.admin, {
            ageMin: dna.audience.ageMin,
            ageMax: dna.audience.ageMax,
            interests: ['Coffee'],
          });
          return dna;
        }
      );

      await call(
        tools.audience,
        { ageMin: 30, ageMax: 50 },
        ctx.a.id,
        ctx.a.admin
      );

      expect((await ctx.service.getBrandDna(ctx.a.id)).audience).toEqual({
        ageMin: 30,
        ageMax: 50,
        interests: ['Coffee'],
      });
    });

    it('refuses an audience the DTO refuses', async () => {
      const out = await call(
        tools.audience,
        { ageMin: 40, ageMax: 30, interests: [] },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.error).toContain(
        'ageMax: The maximum age cannot be below the minimum age.'
      );
      await expectNothingSaved(ctx.a.id);
    });
  });

  describe('visual identity', () => {
    it('changes one color and keeps the logo, the elements and the rest of the kit', async () => {
      await seedKit(ctx.a.id, ctx.a.admin);
      const before = await ctx.service.getBrandDna(ctx.a.id);
      const filesBefore = (await stored(ctx.a.id)).files;
      expect(before.visualIdentity.logos.primary).not.toBeNull();
      expect(before.visualIdentity.elements).toHaveLength(2);

      const out = await call(
        tools.visualIdentity,
        inputs.visualIdentity,
        ctx.a.id,
        ctx.a.admin
      );

      const after = await ctx.service.getBrandDna(ctx.a.id);
      expect(after.visualIdentity.colors).toEqual({
        ...before.visualIdentity.colors,
        primary: '#112233',
      });
      expect(after.visualIdentity.colors.secondary).toBe('#ABCDEF');
      expect(after.visualIdentity.fonts).toEqual(before.visualIdentity.fonts);
      expect(after.visualIdentity.logos).toEqual(before.visualIdentity.logos);
      expect(after.visualIdentity.elements).toEqual(
        before.visualIdentity.elements
      );
      expect((await stored(ctx.a.id)).files).toEqual(filesBefore);

      expect(out).toEqual({
        saved: {
          colors: after.visualIdentity.colors,
          fonts: after.visualIdentity.fonts,
          updatedAt: after.visualIdentity.updatedAt,
          updatedBy: after.visualIdentity.updatedBy,
        },
      });
    });

    it('sets a font from the catalog and clears a color with null', async () => {
      await seedKit(ctx.a.id, ctx.a.admin);

      const out = await call(
        tools.visualIdentity,
        {
          colors: { secondary: null },
          fonts: { body: { family: 'Lato', weight: 700 } },
        },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.saved.colors.primary).toBe('#612BD3');
      expect(out.saved.colors.secondary).toBeNull();
      expect(out.saved.fonts).toEqual({
        headings: { family: 'Inter', weight: 400 },
        body: { family: 'Lato', weight: 700 },
      });
    });

    it('clears a font with null', async () => {
      await seedKit(ctx.a.id, ctx.a.admin);

      const out = await call(
        tools.visualIdentity,
        { fonts: { headings: null } },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.saved.fonts).toEqual({ headings: null, body: null });
      expect(out.saved.colors.primary).toBe('#612BD3');
      expect(
        (await ctx.service.getBrandDna(ctx.a.id)).visualIdentity.fonts.headings
      ).toBeNull();
    });

    it('keeps a Graphic Element added while the tool was running', async () => {
      await seedKit(ctx.a.id, ctx.a.admin);
      // someone adds an element in the app right after the brand is read
      const read = ctx.service.getBrandDna.bind(ctx.service);
      vi.spyOn(ctx.service, 'getBrandDna').mockImplementationOnce(
        async (organizationId: string) => {
          const dna = await read(organizationId);
          await ctx.service.saveVisualIdentity(
            ctx.a.id,
            ctx.a.admin,
            JSON.stringify({
              colors: dna.visualIdentity.colors,
              fonts: dna.visualIdentity.fonts,
              elements: [
                ...dna.visualIdentity.elements.map(({ id, name }) => ({
                  id,
                  name,
                })),
                { name: 'Wave' },
              ],
            }),
            [part('elements.2', svg('wave'))]
          );
          return dna;
        }
      );

      await call(
        tools.visualIdentity,
        inputs.visualIdentity,
        ctx.a.id,
        ctx.a.admin
      );

      const after = await read(ctx.a.id);
      expect(after.visualIdentity.colors.primary).toBe('#112233');
      expect(after.visualIdentity.elements.map((e) => e.name)).toEqual([
        'Card Stack',
        'Sparkle',
        'Wave',
      ]);
    });

    it('refuses a font that is not in the catalog and saves nothing', async () => {
      const out = await call(
        tools.visualIdentity,
        { fonts: { headings: { family: 'Comic Sans MS', weight: 400 } } },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.error).toContain(
        'fonts.headings: Choose a font from the list.'
      );
      await expectNothingSaved(ctx.a.id);
    });

    it('refuses a color that is not hex', async () => {
      const out = await call(
        tools.visualIdentity,
        { colors: { accent: 'red' } },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.error).toContain('colors.accent: Use 6 characters');
      await expectNothingSaved(ctx.a.id);
    });
  });

  describe('products', () => {
    it('creates an active product and returns it as the Products list reads it', async () => {
      const out = await call(
        tools.product,
        { ...inputs.product, description: '  For bakeries  ' },
        ctx.a.id,
        ctx.a.admin
      );

      const [listed] = await ctx.service.getProducts(ctx.a.id);
      expect(out).toEqual({ saved: listed });
      expect(out.saved.active).toBe(true);
      expect(out.saved.name).toBe('Oven Care');
      expect(out.saved.description).toBe('For bakeries');
    });

    it('updates a product by id and changes active when given', async () => {
      const created = await call(
        tools.product,
        inputs.product,
        ctx.a.id,
        ctx.a.admin
      );

      const out = await call(
        tools.product,
        {
          id: created.saved.id,
          name: 'Oven Care Plus',
          valueProposition: VALUE_PROPOSITION,
          active: false,
        },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.saved).toMatchObject({
        id: created.saved.id,
        name: 'Oven Care Plus',
        active: false,
      });
      const [listed] = await ctx.service.getProducts(ctx.a.id);
      expect(out).toEqual({ saved: listed });
    });

    it('refuses a name of 101 characters and saves nothing', async () => {
      const out = await call(
        tools.product,
        { ...inputs.product, name: 'x'.repeat(101) },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.error).toContain('name: Use at most 100 characters.');
      await expectNothingSaved(ctx.a.id);
    });

    it('says the fields were saved when only the active change is refused', async () => {
      // close to the export cap, so activating a big product goes over it
      await ctx.service.saveBrandVoice(
        ctx.a.id,
        ctx.a.admin,
        'a'.repeat(59700)
      );
      const inactive = await ctx.service.createProduct(ctx.a.id, ctx.a.admin, {
        name: 'Big',
        valueProposition: VALUE_PROPOSITION,
        active: false,
      });

      const out = await call(
        tools.product,
        {
          id: inactive.id,
          name: 'Big Renamed',
          valueProposition: '- ' + 'p'.repeat(400),
          active: true,
        },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out.error).toMatch(
        /^The name, description and value proposition of the product were saved, but it was not activated: The context export would have [\d,]+ characters\. The limit is 60,000\.$/
      );
      const [listed] = await ctx.service.getProducts(ctx.a.id);
      expect(listed).toMatchObject({ name: 'Big Renamed', active: false });
    });

    it('refuses to update a product of another Organization', async () => {
      const other = await ctx.service.createProduct(ctx.b.id, ctx.b.admin, {
        name: 'Bravo Secret',
        valueProposition: VALUE_PROPOSITION,
      });

      const out = await call(
        tools.product,
        {
          id: other.id,
          name: 'Taken over',
          valueProposition: VALUE_PROPOSITION,
          active: false,
        },
        ctx.a.id,
        ctx.a.admin
      );

      expect(out).toEqual({ error: 'Product not found' });
      const [stillB] = await ctx.service.getProducts(ctx.b.id);
      expect(stillB).toMatchObject({ name: 'Bravo Secret', active: true });
    });
  });

  describe('failures that are not HTTP errors', () => {
    it('are rethrown', async () => {
      const failure = new Error('database down');
      vi.spyOn(ctx.service, 'saveBrandVoice').mockRejectedValueOnce(failure);

      const err = await call(
        tools.voice,
        inputs.voice,
        ctx.a.id,
        ctx.a.admin
      ).catch((e: unknown) => e);

      expect(err).toBe(failure);
    });
  });
});

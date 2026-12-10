import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BadRequestException,
  HttpException,
  ValidationPipe,
} from '@nestjs/common';
import { Organization, Prisma, User } from '@prisma/client';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { BrandHubRepository } from '@gitroom/nestjs-libraries/database/prisma/brand-hub/brand-hub.repository';
import { BrandDocumentDto } from '@gitroom/nestjs-libraries/dtos/brand-hub/brand.document.dto';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

// CRLF, trailing spaces, tabs, emoji and a fenced block: stored byte-identical
const markdown =
  '# Voice  \r\n\r\nWe speak **plainly**.\t\n\n- café ☕ 🚀\n\n```\n# not a heading\n```\n';

const EMPTY_COMMENT_REPLIES = {
  autoReply: false,
  scope: 'all',
  instructionsMd: '',
  blockedHandles: [],
  blockedEmails: [],
  skipTones: ['offensive', 'spam'],
  updatedAt: null,
  updatedBy: null,
};

const EMPTY_VISUAL_IDENTITY = {
  colors: {
    primary: null,
    secondary: null,
    accent: null,
    background: null,
    surface: null,
    text: null,
  },
  fonts: { headings: null, body: null },
  logos: { primary: null, icon: null, lightBackground: null, monochrome: null },
  elements: [],
  updatedAt: null,
  updatedBy: null,
};

describe('BrandHubService', () => {
  let ctx: TwoOrgs;

  const rows = (organizationId: string) =>
    ctx.prisma.brandDna.findMany({ where: { organizationId } });

  const expectForbidden = async (promise: Promise<unknown>) => {
    const err = await promise.catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(403);
  };

  beforeAll(async () => {
    ctx = await createTwoOrgs();
  });

  afterAll(async () => {
    await ctx?.cleanup();
  });

  beforeEach(async () => {
    await ctx.prisma.brandDna.deleteMany({
      where: { organizationId: { in: [ctx.a.id, ctx.b.id] } },
    });
  });

  describe('first save', () => {
    it('creates one row with the Brand Voice and leaves the Positioning null', async () => {
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, markdown);

      const saved = await rows(ctx.a.id);
      expect(saved).toHaveLength(1);
      expect(saved[0].brandVoiceMd).toBe(markdown);
      expect(saved[0].brandVoiceUpdatedAt).toBeInstanceOf(Date);
      expect(saved[0].brandVoiceUpdatedById).toBe(ctx.a.admin);
      expect(saved[0].positioningMd).toBeNull();
      expect(saved[0].positioningUpdatedAt).toBeNull();
      expect(saved[0].positioningUpdatedById).toBeNull();
      expect(saved[0].revision).toBe(1);
    });

    it('saving the Positioning never writes the Brand Voice columns', async () => {
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, markdown);
      const [before] = await rows(ctx.a.id);

      await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'We are **X**.');

      const [after] = await rows(ctx.a.id);
      expect(after.positioningMd).toBe('We are **X**.');
      expect(after.positioningUpdatedById).toBe(ctx.a.admin);
      expect(after.brandVoiceMd).toBe(before.brandVoiceMd);
      expect(after.brandVoiceUpdatedAt).toEqual(before.brandVoiceUpdatedAt);
      expect(after.brandVoiceUpdatedById).toBe(before.brandVoiceUpdatedById);
      expect(after.revision).toBe(2);
    });
  });

  describe('concurrent first saves', () => {
    it('yield exactly one row', async () => {
      await Promise.all([
        ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'one'),
        ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'two'),
        ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'three'),
        ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'four'),
      ]);

      const saved = await rows(ctx.a.id);
      expect(saved).toHaveLength(1);
      expect(saved[0].revision).toBe(4);
      expect(['one', 'three']).toContain(saved[0].brandVoiceMd);
      expect(['two', 'four']).toContain(saved[0].positioningMd);
    });

    it('retries the write lock once on P2002', async () => {
      let calls = 0;
      const transaction = new PrismaTransaction(ctx.prisma);
      transaction.model = {
        $transaction: ((fn: any) => {
          calls++;
          if (calls === 1) {
            return Promise.reject(
              new Prisma.PrismaClientKnownRequestError('Unique constraint', {
                code: 'P2002',
                clientVersion: Prisma.prismaVersion.client,
              })
            );
          }
          return ctx.prisma.$transaction(fn);
        }) as any,
      };
      const repository = new BrandHubRepository(
        new PrismaRepository<'brandDna'>(ctx.prisma),
        new PrismaRepository<'brandEditorGrant'>(ctx.prisma),
        new PrismaRepository<'brandFile'>(ctx.prisma),
        new PrismaRepository<'organization'>(ctx.prisma),
        new PrismaRepository<'product'>(ctx.prisma),
        new PrismaRepository<'userOrganization'>(ctx.prisma),
        transaction
      );

      await repository.withOrgWriteLock(ctx.a.id, (tx) =>
        repository.saveBrandVoice(ctx.a.id, ctx.a.admin, 'retried', tx)
      );

      expect(calls).toBe(2);
      const saved = await rows(ctx.a.id);
      expect(saved).toHaveLength(1);
      expect(saved[0].brandVoiceMd).toBe('retried');
    });
  });

  describe('controller', () => {
    const org = (id: string) => ({ id } as Organization);
    const user = (id: string) => ({ id } as User);
    const controller = () => new BrandHubController(ctx.service, ctx.context);

    // The DTO the global ValidationPipe validates is the one the compiled
    // controller declares, so a body typed as any would make these fail
    const pipeFor = (method: 'saveBrandVoice' | 'savePositioning') => {
      const metatype = Reflect.getMetadata(
        'design:paramtypes',
        BrandHubController.prototype,
        method
      )[2];
      const pipe = new ValidationPipe({ transform: true });
      return (value: unknown) =>
        pipe.transform(value, { type: 'body', metatype });
    };

    it('declares BrandDocumentDto as the body of both writes', () => {
      for (const method of ['saveBrandVoice', 'savePositioning'] as const) {
        expect(
          Reflect.getMetadata(
            'design:paramtypes',
            BrandHubController.prototype,
            method
          )[2]
        ).toBe(BrandDocumentDto);
      }
    });

    it('PUT /brand-voice writes only the Brand Voice', async () => {
      const body = await pipeFor('saveBrandVoice')({ markdown });
      await controller().saveBrandVoice(org(ctx.a.id), user(ctx.a.admin), body);

      const [stored] = await rows(ctx.a.id);
      expect(stored.brandVoiceMd).toBe(markdown);
      expect(stored.brandVoiceUpdatedById).toBe(ctx.a.admin);
      expect(stored.positioningMd).toBeNull();
      expect(stored.positioningUpdatedAt).toBeNull();
      expect(stored.positioningUpdatedById).toBeNull();
    });

    it('PUT /positioning writes only the Positioning', async () => {
      const body = await pipeFor('savePositioning')({ markdown });
      await controller().savePositioning(
        org(ctx.a.id),
        user(ctx.a.admin),
        body
      );

      const [stored] = await rows(ctx.a.id);
      expect(stored.positioningMd).toBe(markdown);
      expect(stored.positioningUpdatedById).toBe(ctx.a.admin);
      expect(stored.brandVoiceMd).toBeNull();
      expect(stored.brandVoiceUpdatedAt).toBeNull();
      expect(stored.brandVoiceUpdatedById).toBeNull();
    });

    for (const method of ['saveBrandVoice', 'savePositioning'] as const) {
      it(`${method} refuses 20,001 characters with 400 and leaves the stored row unchanged`, async () => {
        await controller()[method](org(ctx.a.id), user(ctx.a.admin), {
          markdown: 'kept',
        });
        const [before] = await rows(ctx.a.id);

        const validate = pipeFor(method);
        const err = await validate({ markdown: 'a'.repeat(20001) })
          .then((body) =>
            controller()[method](org(ctx.a.id), user(ctx.a.admin), body)
          )
          .catch((e) => e);

        expect(err).toBeInstanceOf(BadRequestException);
        expect((err as BadRequestException).getStatus()).toBe(400);
        expect(
          ((err as BadRequestException).getResponse() as { message: string[] })
            .message
        ).toContain('The document can have at most 20,000 characters.');
        expect(await rows(ctx.a.id)).toEqual([before]);

        const accepted = await validate({ markdown: 'a'.repeat(20000) });
        expect(accepted.markdown).toHaveLength(20000);
        await expect(validate({})).rejects.toBeInstanceOf(BadRequestException);
        await expect(validate({ markdown: 5 })).rejects.toBeInstanceOf(
          BadRequestException
        );
      });
    }
  });

  describe('blank document', () => {
    it('stores a blank Brand Voice as null and still records who saved it', async () => {
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, markdown);
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, '  \r\n\t ');

      const [stored] = await rows(ctx.a.id);
      expect(stored.brandVoiceMd).toBeNull();
      expect(stored.brandVoiceUpdatedAt).toBeInstanceOf(Date);
      expect(stored.brandVoiceUpdatedById).toBe(ctx.a.admin);
      expect(
        (await ctx.service.getBrandDna(ctx.a.id)).brandVoice.markdown
      ).toBeNull();
    });

    it('stores a blank Positioning as null and still records who saved it', async () => {
      await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, markdown);
      await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, '');

      const [stored] = await rows(ctx.a.id);
      expect(stored.positioningMd).toBeNull();
      expect(stored.positioningUpdatedAt).toBeInstanceOf(Date);
      expect(stored.positioningUpdatedById).toBe(ctx.a.admin);
      expect(
        (await ctx.service.getBrandDna(ctx.a.id)).positioning.markdown
      ).toBeNull();
    });
  });

  describe('non-editor', () => {
    it('refuses a USER member with 403 and changes nothing', async () => {
      await expectForbidden(
        ctx.service.saveBrandVoice(ctx.a.id, ctx.a.user, markdown)
      );
      await expectForbidden(
        ctx.service.savePositioning(ctx.a.id, ctx.a.user, markdown)
      );
      expect(await rows(ctx.a.id)).toHaveLength(0);
    });

    it('refuses a disabled ADMIN with 403 and changes nothing', async () => {
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'kept');

      await expectForbidden(
        ctx.service.saveBrandVoice(ctx.a.id, ctx.a.disabledAdmin, 'changed')
      );

      const [stored] = await rows(ctx.a.id);
      expect(stored.brandVoiceMd).toBe('kept');
      expect(stored.revision).toBe(1);
    });

    it('refuses an ADMIN of another organization', async () => {
      await expectForbidden(ctx.service.assertCanEdit(ctx.a.id, ctx.b.admin));
    });
  });

  describe('read', () => {
    it('returns empty parts when nothing is saved', async () => {
      expect(await ctx.service.getBrandDna(ctx.a.id)).toEqual({
        brandVoice: { markdown: null, updatedAt: null, updatedBy: null },
        positioning: { markdown: null, updatedAt: null, updatedBy: null },
        audience: { ageMin: null, ageMax: null, interests: [] },
        visualIdentity: EMPTY_VISUAL_IDENTITY,
        commentReplies: EMPTY_COMMENT_REPLIES,
      });
    });

    it('returns the parts with the display name of the saver, never an email', async () => {
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, markdown);

      const brandDna = await ctx.service.getBrandDna(ctx.a.id);
      expect(brandDna.brandVoice.markdown).toBe(markdown);
      expect(brandDna.brandVoice.updatedAt).toBeInstanceOf(Date);
      expect(brandDna.brandVoice.updatedBy).toBe('Admin Fixture');
      expect(brandDna.positioning).toEqual({
        markdown: null,
        updatedAt: null,
        updatedBy: null,
      });
      expect(JSON.stringify(brandDna)).not.toContain('@fixture.test');
      expect(Object.keys(brandDna)).toEqual([
        'brandVoice',
        'positioning',
        'audience',
        'visualIdentity',
        'commentReplies',
      ]);
    });
  });

  describe('permissions', () => {
    it('are true only for an active ADMIN or SUPERADMIN', async () => {
      expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.admin)).toEqual({
        canEdit: true,
        canManageEditors: true,
      });
      expect(await ctx.service.getPermissions(ctx.a.id, ctx.a.user)).toEqual({
        canEdit: false,
        canManageEditors: false,
      });
      expect(
        await ctx.service.getPermissions(ctx.a.id, ctx.a.disabledAdmin)
      ).toEqual({ canEdit: false, canManageEditors: false });
    });

    it('accept a SUPERADMIN', async () => {
      await ctx.prisma.userOrganization.update({
        where: {
          userId_organizationId: {
            userId: ctx.b.admin,
            organizationId: ctx.b.id,
          },
        },
        data: { role: 'SUPERADMIN' },
      });

      try {
        expect(await ctx.service.getPermissions(ctx.b.id, ctx.b.admin)).toEqual(
          { canEdit: true, canManageEditors: true }
        );
      } finally {
        await ctx.prisma.userOrganization.update({
          where: {
            userId_organizationId: {
              userId: ctx.b.admin,
              organizationId: ctx.b.id,
            },
          },
          data: { role: 'ADMIN' },
        });
      }
    });
  });

  describe('tenant isolation', () => {
    it('keeps the data of A away from B, and the writes of B on B', async () => {
      await ctx.service.saveBrandVoice(ctx.a.id, ctx.a.admin, 'A voice');
      await ctx.service.savePositioning(ctx.a.id, ctx.a.admin, 'A positioning');

      expect(await ctx.service.getBrandDna(ctx.b.id)).toEqual({
        brandVoice: { markdown: null, updatedAt: null, updatedBy: null },
        positioning: { markdown: null, updatedAt: null, updatedBy: null },
        audience: { ageMin: null, ageMax: null, interests: [] },
        visualIdentity: EMPTY_VISUAL_IDENTITY,
        commentReplies: EMPTY_COMMENT_REPLIES,
      });

      await ctx.service.saveBrandVoice(ctx.b.id, ctx.b.admin, 'B voice');

      const [a] = await rows(ctx.a.id);
      const [b] = await rows(ctx.b.id);
      expect(a.brandVoiceMd).toBe('A voice');
      expect(a.positioningMd).toBe('A positioning');
      expect(a.revision).toBe(2);
      expect(b.brandVoiceMd).toBe('B voice');
      expect(b.positioningMd).toBeNull();
      expect(b.brandVoiceUpdatedById).toBe(ctx.b.admin);
      expect(
        (await ctx.service.getBrandDna(ctx.b.id)).brandVoice.markdown
      ).toBe('B voice');
    });
  });
});

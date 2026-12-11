import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HttpException, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { BrandHubController } from '@gitroom/backend/api/routes/brand-hub.controller';
import { LoadedOrgGuard } from '@gitroom/backend/services/auth/loaded.org.guard';
import { DEFAULT_COMMENT_REPLY_RULES } from '@gitroom/nestjs-libraries/dtos/brand-hub/comment.replies.dto';
import {
  createTwoOrgs,
  TwoOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/brand-hub/test/two-orgs.fixture';

describe('Brand comment reply rules', () => {
  let ctx: TwoOrgs;

  const save = (patch: Record<string, unknown>, userId = ctx.a.admin) =>
    ctx.service.saveCommentReplies(ctx.a.id, userId, patch);

  const refused = async (patch: Record<string, unknown>) => {
    const err = await save(patch).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(400);
    return err as HttpException;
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

  it('declares PUT /comment-replies with the loaded org guard', () => {
    const handler = BrandHubController.prototype.saveCommentReplies;
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.PUT
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(
      '/comment-replies'
    );
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
      LoadedOrgGuard,
    ]);
  });

  it('an organization without rules gets the defaults', async () => {
    expect(await ctx.service.getCommentReplies(ctx.a.id)).toEqual(
      DEFAULT_COMMENT_REPLY_RULES
    );
    const dna = await ctx.service.getBrandDna(ctx.a.id);
    expect(dna.commentReplies).toEqual({
      ...DEFAULT_COMMENT_REPLY_RULES,
      updatedAt: null,
      updatedBy: null,
    });
  });

  it('saves the rules and returns them in getBrandDna', async () => {
    const saved = await save({
      autoReply: true,
      scope: 'questions',
      instructionsMd: 'Be kind.',
      skipTones: ['spam'],
    });
    expect(saved.commentReplies).toMatchObject({
      autoReply: true,
      scope: 'questions',
      instructionsMd: 'Be kind.',
      skipTones: ['spam'],
      blockedHandles: [],
      blockedEmails: [],
    });
    expect(saved.commentReplies.updatedAt).toBeInstanceOf(Date);
    expect(saved.commentReplies.updatedBy).toBeTruthy();
    expect(await ctx.service.getCommentReplies(ctx.a.id)).toEqual({
      autoReply: true,
      scope: 'questions',
      instructionsMd: 'Be kind.',
      skipTones: ['spam'],
      blockedHandles: [],
      blockedEmails: [],
    });
  });

  it('a patch keeps the fields it does not send', async () => {
    await save({ autoReply: true, instructionsMd: 'Hello', skipTones: [] });
    await save({ scope: 'questions' });
    expect(await ctx.service.getCommentReplies(ctx.a.id)).toMatchObject({
      autoReply: true,
      scope: 'questions',
      instructionsMd: 'Hello',
      skipTones: [],
    });
  });

  it('handles are stored lower-case without @', async () => {
    await save({ blockedHandles: [' @Fulano ', 'FULANO'] });
    expect(
      (await ctx.service.getCommentReplies(ctx.a.id)).blockedHandles
    ).toEqual(['fulano']);
  });

  it('e-mails are stored lower-case and de-duplicated', async () => {
    await save({ blockedEmails: [' Ana@Example.com', 'ana@example.com'] });
    expect(
      (await ctx.service.getCommentReplies(ctx.a.id)).blockedEmails
    ).toEqual(['ana@example.com']);
  });

  it('add and remove edit the lists without replacing them', async () => {
    await save({ blockedHandles: ['a', 'b'], blockedEmails: ['x@y.com'] });
    await save({
      addBlockedHandles: ['@C', 'a'],
      removeBlockedHandles: ['B'],
      addBlockedEmails: ['Z@y.com'],
      removeBlockedEmails: ['x@y.com'],
    });
    expect(await ctx.service.getCommentReplies(ctx.a.id)).toMatchObject({
      blockedHandles: ['a', 'c'],
      blockedEmails: ['z@y.com'],
    });
  });

  it('more than 500 handles is refused with 400', async () => {
    const handles = Array.from({ length: 501 }, (_, i) => `user${i}`);
    await refused({ blockedHandles: handles });
    await save({ blockedHandles: handles.slice(0, 500) });
    await refused({ addBlockedHandles: ['one-more'] });
    expect(
      (await ctx.service.getCommentReplies(ctx.a.id)).blockedHandles
    ).toHaveLength(500);
  });

  it('block-list entries and edits have size limits', async () => {
    const many = Array.from({ length: 501 }, (_, i) => `user${i}`);
    for (const key of [
      'addBlockedHandles',
      'removeBlockedHandles',
      'addBlockedEmails',
      'removeBlockedEmails',
    ]) {
      await refused({ [key]: many });
    }

    const handle = 'h'.repeat(100);
    const email = `${'e'.repeat(245)}@shop.com`;
    for (const key of [
      'blockedHandles',
      'addBlockedHandles',
      'removeBlockedHandles',
    ]) {
      await refused({ [key]: [`${handle}x`] });
    }
    for (const key of [
      'blockedEmails',
      'addBlockedEmails',
      'removeBlockedEmails',
    ]) {
      await refused({ [key]: [`x${email}`] });
    }

    await save({ blockedHandles: [handle], blockedEmails: [email] });
    expect(await ctx.service.getCommentReplies(ctx.a.id)).toMatchObject({
      blockedHandles: [handle],
      blockedEmails: [email],
    });
  });

  it('instructions over 5000 characters is refused', async () => {
    await refused({ instructionsMd: 'a'.repeat(5001) });
    await save({ instructionsMd: 'a'.repeat(5000) });
  });

  it('a skipTones value outside the skippable five is refused', async () => {
    await refused({ skipTones: ['positive'] });
    await refused({ scope: 'nobody' });
  });

  it('a member without the Brand Editor right gets 403', async () => {
    const err = await save({ autoReply: true }, ctx.a.user).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(403);
    expect(
      await ctx.prisma.brandDna.count({ where: { organizationId: ctx.a.id } })
    ).toBe(0);
  });

  it('the brand context shows tone, scope and skipped tones but never the block lists', async () => {
    expect(await ctx.context.build(ctx.a.id)).not.toContain('Comment replies');

    await save({
      autoReply: true,
      scope: 'questions',
      instructionsMd: '# Rules\n\nAnswer in Portuguese.',
      skipTones: ['spam', 'sarcasm'],
      blockedHandles: ['@Fulano'],
      blockedEmails: ['ana@example.com'],
    });
    const markdown = await ctx.context.build(ctx.a.id);
    expect(markdown).toContain('## Comment replies');
    expect(markdown).toContain('- Automatic replies: on');
    expect(markdown).toContain('- Answer: only questions and requests');
    expect(markdown).toContain(
      '- Do not answer comments whose tone is: spam, sarcasm'
    );
    expect(markdown).toContain('Answer in Portuguese.');
    expect(markdown).not.toContain('fulano');
    expect(markdown).not.toContain('ana@example.com');

    const payload = await ctx.context.getExportPayload(ctx.a.id);
    expect(payload.included.commentReplies).toBe(true);
    expect(JSON.stringify(payload)).not.toContain('fulano');
  });
});

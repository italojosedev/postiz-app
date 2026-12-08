import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdsOrgs,
  createAdsOrgs,
} from '@gitroom/nestjs-libraries/database/prisma/ads/test/ads.fixture';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AdsTelegramRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/telegram/ads.telegram.repository';
import { makeId } from '@gitroom/nestjs-libraries/services/make.is';

describe('AdsTelegramRepository', () => {
  let ctx: AdsOrgs;
  let repository: AdsTelegramRepository;

  beforeAll(async () => {
    ctx = await createAdsOrgs();
    repository = new AdsTelegramRepository(
      new PrismaRepository<'adTelegramLink'>(ctx.prisma),
      new PrismaTransaction(ctx.prisma)
    );
  });

  afterAll(async () => {
    // links go with their user (cascade)
    await ctx.cleanup();
  });

  it('a code works once and expires after 15 minutes', async () => {
    const code = makeId(32);
    const soon = new Date(Date.now() + 15 * 60 * 1000);
    await repository.newCode(ctx.a.admin, code, soon);
    expect(await repository.byCode(code)).toEqual({ userId: ctx.a.admin });

    await repository.link(ctx.a.admin, `chat-${makeId(8)}`, 'Ana');
    expect(await repository.byCode(code)).toBeNull();

    const late = makeId(32);
    await repository.newCode(ctx.a.admin, late, new Date(Date.now() - 1000));
    expect(await repository.byCode(late)).toBeNull();
    expect(await repository.byCode('unknown')).toBeNull();
  });

  it('a new code replaces the old one', async () => {
    const first = makeId(32);
    const second = makeId(32);
    const expiresAt = new Date(Date.now() + 60 * 1000);
    await repository.newCode(ctx.b.admin, first, expiresAt);
    await repository.newCode(ctx.b.admin, second, expiresAt);

    expect(await repository.byCode(first)).toBeNull();
    expect(await repository.byCode(second)).toEqual({ userId: ctx.b.admin });
  });

  it('linking a chat takes it from another user', async () => {
    const chat = `chat-${makeId(8)}`;
    await repository.link(ctx.a.user, chat, 'Ana');
    await repository.link(ctx.b.user, chat, 'Bia');

    const found = await repository.byChat(chat);
    expect(found?.userId).toBe(ctx.b.user);
    expect(Object.keys(found!.user)).toEqual(['name']);
    expect(await repository.status(ctx.a.user)).toEqual({
      linked: false,
      name: null,
    });
    expect(await repository.status(ctx.b.user)).toEqual({
      linked: true,
      name: 'Bia',
    });
  });

  it('unlink and unlinkChat forget the chat', async () => {
    const chat = `chat-${makeId(8)}`;
    await repository.link(ctx.a.disabledAdmin, chat, 'Caio');
    await repository.unlink(ctx.a.disabledAdmin);
    expect(await repository.byChat(chat)).toBeNull();
    expect(await repository.status(ctx.a.disabledAdmin)).toEqual({
      linked: false,
      name: null,
    });

    await repository.link(ctx.a.disabledAdmin, chat, 'Caio');
    await repository.unlinkChat(chat);
    expect(await repository.byChat(chat)).toBeNull();
  });
});

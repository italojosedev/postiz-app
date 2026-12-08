import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { HttpException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { AdsTelegramController } from '@gitroom/backend/api/routes/ads.telegram.controller';
import { AdsTelegramService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.service';

const user = { id: 'user-1' } as never;

const build = (link: unknown) => {
  const service = {
    status: vi.fn().mockResolvedValue({
      enabled: true,
      linked: true,
      name: 'Ana',
    }),
    link: vi.fn().mockResolvedValue(link),
    unlink: vi.fn().mockResolvedValue({ ok: true }),
  };
  return {
    service,
    controller: new AdsTelegramController(
      service as unknown as AdsTelegramService
    ),
  };
};

describe('AdsTelegramController', () => {
  it('routes and methods', () => {
    expect(Reflect.getMetadata(PATH_METADATA, AdsTelegramController)).toBe(
      '/ads/telegram'
    );
    const routes: [keyof AdsTelegramController, RequestMethod, string][] = [
      ['status', RequestMethod.GET, '/'],
      ['link', RequestMethod.POST, '/link'],
      ['unlink', RequestMethod.DELETE, '/'],
    ];
    for (const [method, verb, path] of routes) {
      const handler = AdsTelegramController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    }
  });

  it('works for the user of the session', async () => {
    const { controller, service } = build({ url: 'https://t.me/bot?start=x' });

    expect(await controller.status(user)).toEqual({
      enabled: true,
      linked: true,
      name: 'Ana',
    });
    expect(await controller.link(user)).toEqual({
      url: 'https://t.me/bot?start=x',
    });
    expect(await controller.unlink(user)).toEqual({ ok: true });
    for (const method of [service.status, service.link, service.unlink]) {
      expect(method).toHaveBeenCalledWith('user-1');
    }
  });

  it('link is 400 DISABLED when the bot is not configured', async () => {
    const { controller } = build({ reason: 'DISABLED' });

    const err = await controller.link(user).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(400);
    expect(err.getResponse()).toEqual({ reason: 'DISABLED' });
  });
});

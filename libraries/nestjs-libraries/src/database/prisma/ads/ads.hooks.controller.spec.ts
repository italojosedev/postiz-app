import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { Logger, RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { AdsHooksController } from '@gitroom/backend/api/routes/ads.hooks.controller';
import { AdsOrdersService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.orders.service';
import { AdsHookRequest } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';
import { AdsTelegramService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.service';
import { AdsTelegramClient } from '@gitroom/nestjs-libraries/ads/telegram/ads.telegram.client';
import { AdsTelegramRepository } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.telegram.repository';

const build = () => {
  const orders = {
    receiveSales: vi.fn().mockResolvedValue(true),
    receiveLead: vi.fn().mockResolvedValue(false),
  };

  const telegram = {
    update: vi.fn().mockResolvedValue({ received: true }),
  };

  return {
    orders,
    telegram,
    controller: new AdsHooksController(
      orders as unknown as AdsOrdersService,
      telegram as unknown as AdsTelegramService
    ),
  };
};

// What Express hands over: a repeated header or parameter is an array
const incoming = {
  rawBody: Buffer.from('{"type":"payment"}'),
  body: { type: 'payment' },
  headers: {
    'x-signature': ['ts=1,v1=first', 'ts=1,v1=second'],
    'x-request-id': 'req-1',
  },
};
const query = {
  'data.id': ['123', '456'],
  type: 'payment',
  nested: { a: 'b' },
};

describe('AdsHooksController', () => {
  it('answers 200 on its routes', () => {
    expect(Reflect.getMetadata(PATH_METADATA, AdsHooksController)).toBe(
      '/ads-hooks'
    );
    const routes: [keyof AdsHooksController, string][] = [
      ['sales', '/sales/:token'],
      ['leads', '/leads/:token'],
      ['telegram', '/telegram'],
    ];
    for (const [method, path] of routes) {
      const handler = AdsHooksController.prototype[method];
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
        RequestMethod.POST
      );
      expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(200);
    }
  });

  it('a repeated header or parameter reaches the provider as one string', async () => {
    const { controller, orders } = build();

    expect(
      await controller.sales('tok', incoming as never, query as never)
    ).toEqual({ received: true });

    const [token, sent] = orders.receiveSales.mock.calls[0] as [
      string,
      AdsHookRequest
    ];
    expect(token).toBe('tok');
    expect(sent.rawBody).toBe(incoming.rawBody);
    expect(sent.body).toBe(incoming.body);
    expect(sent.headers).toEqual({
      'x-signature': 'ts=1,v1=first',
      'x-request-id': 'req-1',
    });
    expect(sent.query).toEqual({
      'data.id': '123',
      type: 'payment',
      nested: undefined,
    });
  });

  it('a lead gets the same request', async () => {
    const { controller, orders } = build();

    expect(
      await controller.leads('tok', incoming as never, query as never)
    ).toEqual({ received: false });

    const [, sent] = orders.receiveLead.mock.calls[0] as [
      string,
      AdsHookRequest
    ];
    expect(sent.headers['x-signature']).toBe('ts=1,v1=first');
    expect(sent.query['data.id']).toBe('123');
  });

  it('the telegram secret reaches the service as one string', async () => {
    const { controller, telegram } = build();
    const body = { update_id: 1 };

    expect(
      await controller.telegram({
        body,
        headers: { 'x-telegram-bot-api-secret-token': ['first', 'second'] },
      } as never)
    ).toEqual({ received: true });
    expect(telegram.update).toHaveBeenCalledWith(body, 'first');

    await controller.telegram({ body, headers: {} } as never);
    expect(telegram.update).toHaveBeenLastCalledWith(body, undefined);
  });

  it('the controller never throws on a malformed body', async () => {
    process.env.TELEGRAM_ADS_TOKEN = '123456:SECRET-token';
    process.env.TELEGRAM_ADS_BOT_NAME = 'postiz_ads_bot';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const client = new AdsTelegramClient();
    // the database is down too
    const failing = new Proxy(
      {},
      { get: () => vi.fn().mockRejectedValue(new Error('db down')) }
    ) as AdsTelegramRepository;
    const controller = new AdsHooksController(
      {} as AdsOrdersService,
      new AdsTelegramService(
        failing,
        client,
        failing as never,
        failing as never,
        failing as never,
        failing as never,
        failing as never
      )
    );
    const headers = {
      'x-telegram-bot-api-secret-token': client.webhookSecret(),
    };

    try {
      for (const body of [
        undefined,
        null,
        'text',
        42,
        [],
        { message: 'x' },
        { message: { chat: null } },
        { message: { chat: { id: { a: 1 }, type: 'private' }, text: 42 } },
        { message: { chat: { id: 1, type: 'private' }, text: '/start abc' } },
        { message: { chat: { id: 1, type: 'private' }, text: 'hello' } },
        { callback_query: null },
        { callback_query: { id: 42 } },
        { callback_query: { id: 'cb' } },
        { callback_query: { id: 'cb', data: 'ad:x:K', message: 'x' } },
        {
          callback_query: {
            id: 'cb',
            data: 'ad:x:K',
            message: { message_id: 1, chat: { id: 1 } },
          },
        },
      ]) {
        const result = await controller.telegram({ body, headers } as never);
        expect(typeof result.received).toBe('boolean');
      }
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      delete process.env.TELEGRAM_ADS_TOKEN;
      delete process.env.TELEGRAM_ADS_BOT_NAME;
    }
  });
});

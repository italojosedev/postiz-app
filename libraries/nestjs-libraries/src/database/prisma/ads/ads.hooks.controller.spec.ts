import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { RequestMethod } from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { AdsHooksController } from '@gitroom/backend/api/routes/ads.hooks.controller';
import { AdsOrdersService } from '@gitroom/nestjs-libraries/database/prisma/ads/ads.orders.service';
import { AdsHookRequest } from '@gitroom/nestjs-libraries/ads/sales/ads.sales.provider.interface';

const build = () => {
  const orders = {
    receiveSales: vi.fn().mockResolvedValue(true),
    receiveLead: vi.fn().mockResolvedValue(false),
  };

  return {
    orders,
    controller: new AdsHooksController(orders as unknown as AdsOrdersService),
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
  it('answers 200 on its two routes', () => {
    expect(Reflect.getMetadata(PATH_METADATA, AdsHooksController)).toBe(
      '/ads-hooks'
    );
    const routes: [keyof AdsHooksController, string][] = [
      ['sales', '/sales/:token'],
      ['leads', '/leads/:token'],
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
});

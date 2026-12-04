import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import {
  BadRequestException,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { AdsController } from '@gitroom/backend/api/routes/ads.controller';

const pipeFor = (
  method: keyof AdsController,
  index: number,
  type: 'body' | 'query'
) => {
  const metatype = Reflect.getMetadata(
    'design:paramtypes',
    AdsController.prototype,
    method
  )[index];
  const pipe = new ValidationPipe({ transform: true });
  return (value: unknown) => pipe.transform(value, { type, metatype });
};

const messagesOf = async (promise: Promise<unknown>) => {
  const err = await promise.catch((e) => e);
  expect(err).toBeInstanceOf(BadRequestException);
  return (err.getResponse() as { message: string[] }).message;
};

describe('AdsController', () => {
  const routes: [keyof AdsController, RequestMethod, string][] = [
    ['organizations', RequestMethod.GET, '/organizations'],
    ['counts', RequestMethod.GET, '/counts'],
    ['limits', RequestMethod.GET, '/limits'],
    ['saveLimits', RequestMethod.PUT, '/limits'],
    ['media', RequestMethod.GET, '/media'],
    ['checkLanding', RequestMethod.POST, '/check-landing'],
    ['list', RequestMethod.GET, '/'],
    ['create', RequestMethod.POST, '/'],
    ['get', RequestMethod.GET, '/:id'],
    ['checks', RequestMethod.GET, '/:id/checks'],
    ['update', RequestMethod.PUT, '/:id'],
    ['saveRunning', RequestMethod.PUT, '/:id/running'],
    ['send', RequestMethod.POST, '/:id/send'],
    ['approve', RequestMethod.POST, '/:id/approve'],
    ['backToDraft', RequestMethod.POST, '/:id/back-to-draft'],
    ['pause', RequestMethod.POST, '/:id/pause'],
    ['resume', RequestMethod.POST, '/:id/resume'],
    ['end', RequestMethod.POST, '/:id/end'],
    ['approveChanges', RequestMethod.POST, '/:id/changes/approve'],
    ['discardChanges', RequestMethod.POST, '/:id/changes/discard'],
  ];

  it('routes and methods match the table above', () => {
    for (const [method, verb, path] of routes) {
      const handler = AdsController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    }
    expect(Reflect.getMetadata(PATH_METADATA, AdsController)).toBe('/ads');
  });

  it('static routes are declared before :id', () => {
    const paths = Object.getOwnPropertyNames(AdsController.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) =>
        Reflect.getMetadata(
          PATH_METADATA,
          AdsController.prototype[name as keyof AdsController]
        )
      );
    const firstParam = paths.findIndex((path) => path.startsWith('/:id'));
    for (const fixed of [
      '/organizations',
      '/counts',
      '/limits',
      '/media',
      '/check-landing',
    ]) {
      const indexes = paths
        .map((path, index) => (path === fixed ? index : -1))
        .filter((index) => index !== -1);
      expect(indexes.length).toBeGreaterThan(0);
      expect(Math.max(...indexes)).toBeLessThan(firstParam);
    }
  });

  it('list rejects an unknown status', async () => {
    const message = await messagesOf(
      pipeFor('list', 1, 'query')({ status: 'DRAFT,NOPE' })
    );
    expect(message).toContain(
      'Use a comma separated list of campaign statuses.'
    );
  });

  it('saveLimits rejects warnPercent 75', async () => {
    const message = await messagesOf(
      pipeFor(
        'saveLimits',
        1,
        'body'
      )({
        rows: [
          {
            organizationId: 'org',
            limitCents: 1000,
            warnPercent: 75,
            currency: 'USD',
          },
        ],
      })
    );
    expect(message.length).toBeGreaterThan(0);
  });
});

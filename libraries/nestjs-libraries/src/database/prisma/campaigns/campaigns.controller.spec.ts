import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import {
  BadRequestException,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { CampaignsController } from '@gitroom/backend/api/routes/campaigns.controller';
import { LoadedOrgGuard } from '@gitroom/backend/services/auth/loaded.org.guard';

const pipeFor = (
  method: keyof CampaignsController,
  index: number,
  type: 'body' | 'query'
) => {
  const metatype = Reflect.getMetadata(
    'design:paramtypes',
    CampaignsController.prototype,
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

describe('CampaignsController', () => {
  const routes: [keyof CampaignsController, RequestMethod, string][] = [
    ['organizations', RequestMethod.GET, '/organizations'],
    ['list', RequestMethod.GET, '/'],
    ['counts', RequestMethod.GET, '/counts'],
    ['summary', RequestMethod.GET, '/summary'],
    ['create', RequestMethod.POST, '/'],
    ['addVersion', RequestMethod.POST, '/:id/versions'],
    ['approve', RequestMethod.POST, '/:id/approve'],
    ['boost', RequestMethod.POST, '/:id/boost'],
    ['pass', RequestMethod.POST, '/:id/pass'],
    ['rework', RequestMethod.POST, '/:id/rework'],
    ['drafts', RequestMethod.GET, '/drafts'],
    ['approveDraft', RequestMethod.POST, '/drafts/:id/approve'],
    ['passDraft', RequestMethod.POST, '/drafts/:id/pass'],
  ];

  it('routes and methods match the table above', () => {
    for (const [method, verb, path] of routes) {
      const handler = CampaignsController.prototype[method];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verb);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
    }
    expect(Reflect.getMetadata(PATH_METADATA, CampaignsController)).toBe(
      '/campaigns'
    );
  });

  it('create and versions carry the loaded-org guard, decisions do not', () => {
    for (const [method] of routes) {
      expect(
        Reflect.getMetadata(
          GUARDS_METADATA,
          CampaignsController.prototype[method]
        )
      ).toEqual(
        method === 'create' || method === 'addVersion'
          ? [LoadedOrgGuard]
          : undefined
      );
    }
  });

  it('pass rejects an unknown reason', async () => {
    const message = await messagesOf(
      pipeFor('pass', 2, 'body')({ reason: 'BORED' })
    );
    expect(message.length).toBeGreaterThan(0);
  });

  it('list rejects an unknown status', async () => {
    const message = await messagesOf(
      pipeFor('list', 1, 'query')({ status: 'AWAITING,NOPE' })
    );
    expect(message).toContain(
      'Use a comma separated list of campaign statuses.'
    );
  });
});

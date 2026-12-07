import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  SalesChannelAbstract,
  SalesChannelParams,
} from '@gitroom/nestjs-libraries/sales-channels/sales.channel.interface';

type RegisteredChannel = SalesChannelParams & { target: any };

@Injectable()
export class SalesChannelManager {
  constructor(private _moduleRef: ModuleRef) {}

  private _all(): RegisteredChannel[] {
    return Reflect.getMetadata('sales:channel', SalesChannelAbstract) || [];
  }

  list() {
    return this._all().map((p) => ({
      identifier: p.identifier,
      title: p.title,
      kinds: p.kinds,
    }));
  }

  get(
    identifier: string
  ): (SalesChannelParams & { instance: SalesChannelAbstract }) | undefined {
    const channel = this._all().find((p) => p.identifier === identifier);
    if (!channel) {
      return undefined;
    }

    const { target, ...params } = channel;
    return { ...params, instance: this._moduleRef.get(target) };
  }
}

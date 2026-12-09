import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  ProspectSourceAbstract,
  ProspectSourceParams,
  ProspectSourceRole,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

type RegisteredSource = ProspectSourceParams & { target: any };

@Injectable()
export class ProspectSourceManager {
  constructor(private _moduleRef: ModuleRef) {}

  private _all(): RegisteredSource[] {
    return Reflect.getMetadata('prospect:source', ProspectSourceAbstract) || [];
  }

  list() {
    return this._all().map((p) => ({
      identifier: p.identifier,
      title: p.title,
      needsKey: p.needsKey,
      roles: p.roles,
      skus: p.skus,
      plans: p.plans,
      signupUrl: p.signupUrl,
      companySource: p.companySource,
    }));
  }

  private _withInstance(
    source?: RegisteredSource
  ): (ProspectSourceParams & { instance: ProspectSourceAbstract }) | undefined {
    if (!source) {
      return undefined;
    }

    const { target, ...params } = source;
    return { ...params, instance: this._moduleRef.get(target) };
  }

  byRole(role: ProspectSourceRole) {
    return this._withInstance(this._all().find((p) => p.roles.includes(role)));
  }

  get(identifier: string) {
    return this._withInstance(
      this._all().find((p) => p.identifier === identifier)
    );
  }
}

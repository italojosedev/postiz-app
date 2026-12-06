import { Injectable } from '@nestjs/common';
import dayjs from 'dayjs';
import { SalesLostReason, SalesStage } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { ProspectRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/prospect.repository';
import { SalesRepository } from '@gitroom/nestjs-libraries/database/prisma/sales/sales.repository';
import { ProspectSourceManager } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.manager';
import { PLACES_SKUS } from '@gitroom/nestjs-libraries/prospect-sources/google/google.places.provider';
import type { SalesSettingsDto } from '@gitroom/nestjs-libraries/dtos/sales/sales.settings.dto';

// One definition of the free caps, kept next to the provider that bills them
export { PLACES_SKUS };

export const WEBSITE_TIMEOUT_MS = 5000;
export const WEBSITE_MAX_BYTES = 512_000;
export const SEARCH_LIMIT_MAX = 60;
export const SEARCH_STALE_MINUTES = 30;

export const FIT_POINTS = {
  no_website: 20,
  site_down: 10,
  low_rating: 15,
  icp_category: 20,
  in_radius: 10,
  new_company: 10,
  has_phone: 5,
  has_email: 10,
};

// Defaults of the settings, an organization overrides them one by one.
// They live here (not in sales.service.ts) because that service injects this one
export const STALE_DAYS: Partial<Record<SalesStage, number>> = {
  NEW: 7,
  IN_SEQUENCE: 21,
  REPLIED: 3,
  MEETING: 7,
  QUALIFIED: 7,
  PROPOSAL: 10,
  NEGOTIATION: 14,
};

export const WIN_BACK_DAYS: Record<SalesLostReason, number | null> = {
  PRICE: 60,
  TIMING: 90,
  NO_ANSWER: 120,
  COMPETITOR: 180,
  NOT_ICP: null,
  OTHER: null,
};

// How many billable calls a search for `limit` businesses makes, per SKU:
// 20 places per text search page, one details call per place
const CALLS_NEEDED: Record<string, (limit: number) => number> = {
  TEXT_SEARCH_PRO: (limit) => Math.ceil(limit / 20),
  PLACE_DETAILS_ENTERPRISE: (limit) => limit,
};

const NEAR_RATIO = 0.8;
const KEY_ROLE = 'search';

export type UsageMeterView = {
  sku: string;
  label: string;
  used: number;
  freeCap: number;
  hardLimit: number;
  state: 'ok' | 'near' | 'full';
};

export type SalesSourcesView = {
  google: {
    connected: boolean;
    status: 'CONNECTED' | 'INVALID' | null;
    updatedAt: string | null;
  };
  usage: UsageMeterView[];
};

export type ProspectEstimate = {
  lines: {
    sku: string;
    needed: number;
    used: number;
    freeCap: number;
    hardLimit: number;
  }[];
  passesFree: boolean;
  passesHard: boolean;
  noKey: boolean;
};

// TEXT_SEARCH_PRO -> Text Search Pro
const labelOf = (sku: string) =>
  sku
    .toLowerCase()
    .split('_')
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');

@Injectable()
export class ProspectService {
  constructor(
    private _prospectRepository: ProspectRepository,
    private _salesRepository: SalesRepository,
    private _prospectSourceManager: ProspectSourceManager
  ) {}

  private _month() {
    return dayjs().format('YYYY-MM');
  }

  // The provider that searches with the organization's own key
  private _searchSource() {
    return this._prospectSourceManager.byRole(KEY_ROLE)!;
  }

  async sources(orgId: string): Promise<SalesSourcesView> {
    const { identifier } = this._searchSource();
    const account = (await this._prospectRepository.accounts(orgId)).find(
      (a) => a.provider === identifier
    );

    return {
      google: {
        connected: !!account,
        status: account?.status ?? null,
        updatedAt: account?.updatedAt.toISOString() ?? null,
      },
      usage: await this._meters(orgId),
    };
  }

  async saveGoogleKey(orgId: string, apiKey: string) {
    const { identifier, instance } = this._searchSource();
    const check = await instance.checkConnection(apiKey);
    if (!check.ok) {
      return check;
    }

    await this._prospectRepository.saveAccount(
      orgId,
      identifier,
      AuthService.fixedEncryption(apiKey),
      'CONNECTED'
    );

    return { ok: true as const };
  }

  removeGoogleKey(orgId: string) {
    return this._prospectRepository.deleteAccount(
      orgId,
      this._searchSource().identifier
    );
  }

  async settings(orgId: string) {
    const stored = await this._salesRepository.getSettings(orgId);
    const caps = this._caps();

    return {
      currency: stored.currency as 'BRL' | 'USD',
      readyFit: stored.readyFit,
      readyEngagement: stored.readyEngagement,
      staleDays: { ...STALE_DAYS, ...(stored.staleDays as object) },
      winBackDays: { ...WIN_BACK_DAYS, ...(stored.winBackDays as object) },
      skuLimits: { ...caps, ...(stored.skuLimits as object) } as Record<
        string,
        number
      >,
    };
  }

  async saveSettings(orgId: string, body: SalesSettingsDto) {
    await this._salesRepository.saveSettings(orgId, {
      currency: body.currency,
      readyFit: body.readyFit,
      readyEngagement: body.readyEngagement,
      staleDays: body.staleDays,
      winBackDays: body.winBackDays,
      skuLimits: body.skuLimits,
    });

    return this.settings(orgId);
  }

  async estimate(orgId: string, limit: number): Promise<ProspectEstimate> {
    const { identifier } = this._searchSource();
    const [account, meters] = await Promise.all([
      this._prospectRepository.getAccount(orgId, identifier),
      this._meters(orgId),
    ]);

    const lines = meters
      .filter(({ sku }) => CALLS_NEEDED[sku])
      .map(({ sku, used, freeCap, hardLimit }) => ({
        sku,
        needed: CALLS_NEEDED[sku](limit),
        used,
        freeCap,
        hardLimit,
      }));

    return {
      lines,
      passesFree: lines.some((l) => l.used + l.needed > l.freeCap),
      passesHard: lines.some((l) => l.used + l.needed > l.hardLimit),
      noKey: !account,
    };
  }

  // How many of `count` calls may still be made this month before the
  // organization's hard limit for the SKU, 0 when there is no room left
  async assertWithinHard(
    orgId: string,
    provider: string,
    sku: string,
    count: number
  ) {
    const freeCap = this._prospectSourceManager.get(provider)?.skus[sku] ?? 0;
    const { skuLimits } = await this._salesRepository.getSettings(orgId);
    const hardLimit = (skuLimits as Record<string, number>)[sku] ?? freeCap;
    const used = (await this._prospectRepository.usage(orgId, this._month()))
      .filter((u) => u.provider === provider && u.sku === sku)
      .reduce((sum, u) => sum + u.count, 0);

    return Math.max(0, Math.min(count, hardLimit - used));
  }

  // The free monthly cap of every SKU of the providers that have one
  private _caps() {
    return Object.assign(
      {},
      ...this._prospectSourceManager.list().map((source) => source.skus)
    ) as Record<string, number>;
  }

  private async _meters(orgId: string): Promise<UsageMeterView[]> {
    const [usage, settings] = await Promise.all([
      this._prospectRepository.usage(orgId, this._month()),
      this.settings(orgId),
    ]);

    return Object.entries(this._caps()).map(([sku, freeCap]) => {
      const used = usage
        .filter((u) => u.sku === sku)
        .reduce((sum, u) => sum + u.count, 0);
      const hardLimit = settings.skuLimits[sku] ?? freeCap;
      const state =
        used >= hardLimit
          ? 'full'
          : used >= NEAR_RATIO * Math.min(freeCap, hardLimit)
          ? 'near'
          : 'ok';

      return { sku, label: labelOf(sku), used, freeCap, hardLimit, state };
    });
  }
}

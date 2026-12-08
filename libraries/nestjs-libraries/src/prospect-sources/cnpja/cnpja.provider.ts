import {
  ProspectQuery,
  ProspectSource,
  ProspectSourceAbstract,
  ProspectSourceError,
  RawCandidate,
  UsageLine,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';
import { getSsrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';

// The free plan's monthly quota of cached queries; a search is always
// cached and counts one query per record returned (cnpja.com/pricing and
// cnpja.com/legal/metering)
export const CNPJA_FREE_RECORDS = 1000;

const SEARCH_URL = 'https://api.cnpja.com/v2/establishments';
const PAGE_MAX = 1000;
const TIMEOUT_MS = 10_000;
const SKU = 'cnpja-search';

// The documented refusals: a retry cannot change them
const STOPS: Record<number, string> = {
  401: 'CNPJá refused the key',
  402: 'Your CNPJá quota for this month is used up',
};

// The key is the whole header value, with no prefix
const headers = (apiKey: string) => ({ Authorization: apiKey });

type CnpjaRecord = {
  taxId: string;
  tradeName?: string | null;
  incorporationDate?: string;
  address?: {
    street?: string | null;
    number?: string | null;
    district?: string | null;
    city?: string;
  };
  phones?: { number?: string }[];
  emails?: { address?: string }[];
  primaryActivity?: { code?: string; label?: string };
  company?: { legalName?: string; size?: { label?: string } };
};

@ProspectSource({
  identifier: 'cnpja',
  title: 'CNPJá',
  needsKey: true,
  roles: ['cnpj-search'],
  skus: { [SKU]: CNPJA_FREE_RECORDS },
  plans: ['free', 'paid'],
  signupUrl: 'https://cnpja.com',
  companySource: 'cnpj',
})
export class CnpjaProvider extends ProspectSourceAbstract {
  // A fixed public host, through the SSRF guard; specs stub this method
  fetch(url: string, init: RequestInit = {}): Promise<Response> {
    return getSsrfSafeFetch()(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  async checkConnection(apiKey: string) {
    try {
      const res = await this.fetch(
        `${SEARCH_URL}?status.code.in=ACTIVE&limit=1`,
        { headers: headers(apiKey) }
      );
      return res.ok
        ? { ok: true as const }
        : {
            ok: false as const,
            reason: STOPS[res.status] || `CNPJá answered ${res.status}`,
          };
    } catch (err: any) {
      return { ok: false as const, reason: err?.message || 'Request failed' };
    }
  }

  // CNPJá meters a search by the records it returns
  callsNeeded(limit: number) {
    return [{ sku: SKU, count: limit }];
  }

  async search(apiKey: string, query: ProspectQuery) {
    const candidates: RawCandidate[] = [];
    let records = 0;
    const usage = (): UsageLine[] =>
      records ? [{ sku: SKU, count: records }] : [];

    const first = new URLSearchParams({
      'primaryActivity.code.in': (query.cnaes || []).join(','),
      'address.municipality.in': query.municipalityCode || '',
      'status.code.in': 'ACTIVE',
      limit: String(Math.min(query.limit, PAGE_MAX)),
    });
    let url = `${SEARCH_URL}?${first}`;

    while (candidates.length < query.limit) {
      const res = await this.fetch(url, { headers: headers(apiKey) });
      // a busy or failing CNPJá is retried; any other refusal stops
      if (res.status === 429 || res.status >= 500) {
        throw new Error(`CNPJá answered ${res.status}`);
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ProspectSourceError(
          STOPS[res.status] || body?.message || `CNPJá answered ${res.status}`,
          usage()
        );
      }

      const body: { records?: CnpjaRecord[]; nextCursor?: string | null } =
        await res.json();
      // at least one query per page, even an empty one
      records += Math.max(1, body.records?.length ?? 0);
      candidates.push(...(body.records || []).map((r) => this._candidate(r)));

      if (!body.nextCursor) {
        break;
      }
      // the cursor keeps the filters and must be the only parameter
      url = `${SEARCH_URL}?${new URLSearchParams({ cursor: body.nextCursor })}`;
    }

    return { candidates: candidates.slice(0, query.limit), usage: usage() };
  }

  private _candidate(record: CnpjaRecord): RawCandidate {
    const { address, company, primaryActivity } = record;
    return {
      sourceRef: record.taxId,
      cnpj: record.taxId,
      name: record.tradeName || company?.legalName || '',
      address: [address?.street, address?.number, address?.district]
        .filter(Boolean)
        .join(', '),
      city: address?.city || '',
      lat: null,
      lng: null,
      phone: record.phones?.[0]?.number || undefined,
      categories: [primaryActivity?.code, primaryActivity?.label].filter(
        (value): value is string => !!value
      ),
      extra: {
        legalName: company?.legalName,
        email: record.emails?.[0]?.address,
        size: company?.size?.label,
        openedAt: record.incorporationDate,
      },
    };
  }
}

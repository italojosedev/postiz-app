import {
  ProspectQuery,
  ProspectSource,
  ProspectSourceAbstract,
  ProspectSourceError,
  RawCandidate,
  UsageLine,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';
import { getSsrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';

const SEARCH_URL = 'https://comercial.cnpj.ws/v2/pesquisa';
const PAGE_SIZE = 100;
const TIMEOUT_MS = 10_000;
const SKU = 'cnpjws-search';
// The "Ativa" of docs.cnpj.ws's list of registration statuses
const ACTIVE = 'Ativa';

// The documented refusals: a retry cannot change them. A 403 is the free
// plan's "Recurso não disponível para plano gratuito"
const STOPS: Record<number, string> = {
  401: 'CNPJ.ws refused the key',
  403: 'This CNPJ.ws plan has no company search (Premium only)',
};

@ProspectSource({
  identifier: 'cnpjws',
  title: 'CNPJ.ws',
  needsKey: true,
  roles: ['cnpj-search'],
  skus: { [SKU]: 0 },
  plans: ['paid'],
  signupUrl: 'https://www.cnpj.ws',
  companySource: 'cnpj',
})
export class CnpjWsProvider extends ProspectSourceAbstract {
  // A fixed public host, through the SSRF guard; specs stub this method
  fetch(url: string, init: RequestInit = {}): Promise<Response> {
    return getSsrfSafeFetch()(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  async checkConnection(apiKey: string) {
    try {
      const res = await this.fetch(`${SEARCH_URL}?estado_id=35&limite=1`, {
        headers: { x_api_token: apiKey },
      });
      return res.ok
        ? { ok: true as const }
        : {
            ok: false as const,
            reason: STOPS[res.status] || `CNPJ.ws answered ${res.status}`,
          };
    } catch (err: any) {
      return { ok: false as const, reason: err?.message || 'Request failed' };
    }
  }

  // Counted by the records a search returns, as Postiz meters it
  callsNeeded(limit: number) {
    return [{ sku: SKU, count: limit }];
  }

  // The answer holds CNPJs only: the public lookup fills the name and the
  // contacts during the enrichment
  async search(apiKey: string, query: ProspectQuery) {
    const candidates: RawCandidate[] = [];
    const usage = (): UsageLine[] =>
      candidates.length ? [{ sku: SKU, count: candidates.length }] : [];

    // one run per CNAE, each followed page by page
    for (const cnae of query.cnaes || []) {
      let cursor: string | null = null;
      do {
        const params = new URLSearchParams({
          atividade_principal_id: cnae,
          cidade_id: query.municipalityCode || '',
          situacao_cadastral: ACTIVE,
          limite: String(PAGE_SIZE),
          // the first page is asked without a cursor
          ...(cursor ? { cursor } : {}),
        });
        const res = await this.fetch(`${SEARCH_URL}?${params}`, {
          headers: { x_api_token: apiKey },
        });
        // a busy or failing CNPJ.ws is retried; any other refusal stops
        if (res.status === 429 || res.status >= 500) {
          throw new Error(`CNPJ.ws answered ${res.status}`);
        }
        if (!res.ok) {
          throw new ProspectSourceError(
            STOPS[res.status] || `CNPJ.ws answered ${res.status}`,
            usage()
          );
        }

        const body: {
          data?: string[];
          paginacao?: { proximo_cursor?: string | null };
        } = await res.json();
        candidates.push(
          ...(body.data || []).map(
            (cnpj): RawCandidate => ({
              sourceRef: cnpj,
              cnpj,
              name: '',
              address: '',
              city: query.municipalityName || '',
              lat: null,
              lng: null,
              categories: [cnae],
              extra: {},
            })
          )
        );
        cursor = body.paginacao?.proximo_cursor || null;
      } while (cursor && candidates.length < query.limit);

      if (candidates.length >= query.limit) {
        break;
      }
    }

    return { candidates: candidates.slice(0, query.limit), usage: usage() };
  }
}

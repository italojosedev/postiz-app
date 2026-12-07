import {
  ProspectQuery,
  ProspectSource,
  ProspectSourceAbstract,
  ProspectSourceError,
  RawCandidate,
  UsageLine,
  withoutAccents,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';
import { getSsrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';

const API_URL = 'https://api.casadosdados.com.br/v5';
const TIMEOUT_MS = 10_000;
const SKU = 'casadosdados-search';

// The documented refusals: a retry cannot change them
const STOPS: Record<number, string> = {
  401: 'Casa dos Dados refused the key',
  403: 'Your Casa dos Dados balance is used up',
};

type CasaCompany = {
  cnpj: string;
  razao_social?: string;
  nome_fantasia?: string;
  data_abertura?: string;
  porte_empresa?: { descricao?: string } | string;
  endereco?: {
    logradouro?: string;
    numero?: string;
    bairro?: string;
    municipio?: string;
  };
  atividade_principal?: { codigo?: string; descricao?: string };
};

@ProspectSource({
  identifier: 'casadosdados',
  title: 'Casa dos Dados',
  needsKey: true,
  roles: ['cnpj-search'],
  skus: { [SKU]: 0 },
  plans: ['paid'],
  signupUrl: 'https://casadosdados.com.br',
  companySource: 'cnpj',
})
export class CasaDosDadosProvider extends ProspectSourceAbstract {
  // A fixed public host, through the SSRF guard; specs stub this method
  fetch(url: string, init: RequestInit = {}): Promise<Response> {
    return getSsrfSafeFetch()(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  // The balance costs nothing
  async checkConnection(apiKey: string) {
    try {
      const res = await this.fetch(`${API_URL}/saldo`, {
        headers: { 'api-key': apiKey },
      });
      return res.ok
        ? { ok: true as const }
        : {
            ok: false as const,
            reason:
              STOPS[res.status] || `Casa dos Dados answered ${res.status}`,
          };
    } catch (err: any) {
      return { ok: false as const, reason: err?.message || 'Request failed' };
    }
  }

  // Counted by the records a search returns, as Postiz meters it
  callsNeeded(limit: number) {
    return [{ sku: SKU, count: limit }];
  }

  // Contacts are not in the response: the public lookup adds them during
  // the enrichment
  async search(apiKey: string, query: ProspectQuery) {
    const candidates: RawCandidate[] = [];
    let page = 1;
    const usage = (): UsageLine[] =>
      candidates.length ? [{ sku: SKU, count: candidates.length }] : [];

    while (candidates.length < query.limit) {
      const res = await this.fetch(`${API_URL}/cnpj/pesquisa`, {
        method: 'POST',
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo_atividade_principal: query.cnaes || [],
          incluir_atividade_secundaria: false,
          // as Casa dos Dados writes its cities: sao paulo
          municipio: [withoutAccents(query.municipalityName)],
          uf: [withoutAccents(query.state)],
          situacao_cadastral: ['ATIVA'],
          mais_filtros: { excluir_email_contab: true },
          limite: query.limit,
          pagina: page,
        }),
      });
      // a busy or failing Casa dos Dados is retried; any other refusal stops
      if (res.status === 429 || res.status >= 500) {
        throw new Error(`Casa dos Dados answered ${res.status}`);
      }
      if (!res.ok) {
        throw new ProspectSourceError(
          STOPS[res.status] || `Casa dos Dados answered ${res.status}`,
          usage()
        );
      }

      const body: { total?: number; cnpjs?: CasaCompany[] } = await res.json();
      const found = body.cnpjs || [];
      candidates.push(...found.map((company) => this._candidate(company)));
      if (!found.length || candidates.length >= (body.total ?? 0)) {
        break;
      }
      page++;
    }

    return {
      candidates: candidates.slice(0, query.limit),
      usage: usage(),
    };
  }

  private _candidate(company: CasaCompany): RawCandidate {
    const { endereco, atividade_principal } = company;
    const size =
      typeof company.porte_empresa === 'string'
        ? company.porte_empresa
        : company.porte_empresa?.descricao;
    return {
      sourceRef: company.cnpj,
      cnpj: company.cnpj,
      name: company.nome_fantasia || company.razao_social || '',
      address: [endereco?.logradouro, endereco?.numero, endereco?.bairro]
        .filter(Boolean)
        .join(', '),
      city: endereco?.municipio || '',
      lat: null,
      lng: null,
      categories: [
        atividade_principal?.codigo,
        atividade_principal?.descricao,
      ].filter((value): value is string => !!value),
      extra: {
        legalName: company.razao_social,
        size,
        openedAt: company.data_abertura,
      },
    };
  }
}

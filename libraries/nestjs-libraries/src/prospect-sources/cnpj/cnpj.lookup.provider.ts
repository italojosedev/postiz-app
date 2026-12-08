import {
  CnpjLookupResult,
  ProspectSource,
  ProspectSourceAbstract,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';
import { getSsrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';

const BRASIL_API_URL = 'https://brasilapi.com.br/api/cnpj/v1';
const MINHA_RECEITA_URL = 'https://minhareceita.org';
const TIMEOUT_MS = 5000;

// Punctuated (12.ABC.345/01DE-35) or plain (12ABC34501DE35)
const CNPJ_PATTERN =
  /(?<![0-9A-Za-z])(?:[0-9A-Za-z]{2}\.[0-9A-Za-z]{3}\.[0-9A-Za-z]{3}\/[0-9A-Za-z]{4}-\d{2}|[0-9A-Za-z]{12}\d{2})(?![0-9A-Za-z])/g;

@ProspectSource({
  identifier: 'cnpj',
  title: 'CNPJ lookup (BrasilAPI)',
  needsKey: false,
  roles: ['cnpj'],
  skus: {},
})
export class CnpjLookupProvider extends ProspectSourceAbstract {
  // Receita check digit, valid for numeric and alphanumeric CNPJs: value is
  // the ASCII code minus 48, weights 2..9 from the right, cycling
  private static digit(chars: string) {
    let sum = 0;
    let weight = 2;
    for (let i = chars.length - 1; i >= 0; i--) {
      sum += (chars.charCodeAt(i) - 48) * weight;
      weight = weight === 9 ? 2 : weight + 1;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  }

  static normalize(text: string): string | null {
    const value = (text || '').toUpperCase().replace(/[./-]/g, '');
    if (!/^[0-9A-Z]{12}\d{2}$/.test(value)) {
      return null;
    }

    const first = CnpjLookupProvider.digit(value.slice(0, 12));
    const second = CnpjLookupProvider.digit(value.slice(0, 12) + first);
    return value.slice(12) === `${first}${second}` ? value : null;
  }

  static extract(html: string): string | null {
    for (const match of (html || '').match(CNPJ_PATTERN) || []) {
      const cnpj = CnpjLookupProvider.normalize(match);
      if (cnpj) {
        return cnpj;
      }
    }
    return null;
  }

  async checkConnection() {
    return { ok: true as const };
  }

  // Fixed public hosts, through the SSRF guard; specs stub this method
  fetch(url: string): Promise<Response> {
    return getSsrfSafeFetch()(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  async lookupCnpj(cnpj: string): Promise<CnpjLookupResult | null> {
    const value = CnpjLookupProvider.normalize(cnpj);
    if (!value) {
      return null;
    }

    // BrasilAPI first; minhareceita.org, with the same fields, when BrasilAPI
    // is busy (429), failing (5xx) or does not answer in time
    const first = await this.fetch(`${BRASIL_API_URL}/${value}`).catch(
      (): null => null
    );
    const res =
      !first || first.status === 429 || first.status >= 500
        ? await this.fetch(`${MINHA_RECEITA_URL}/${value}`)
        : first;
    if (res.status === 404 || res.status === 400) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`CNPJ lookup answered ${res.status}`);
    }

    // Partner data (qsa) is deliberately never read
    const body = await res.json();
    const address = [body.logradouro, body.numero, body.bairro]
      .filter(Boolean)
      .join(', ');
    return {
      name: body.nome_fantasia || undefined,
      legalName: body.razao_social,
      cnae: body.cnae_fiscal != null ? String(body.cnae_fiscal) : undefined,
      openedAt: body.data_inicio_atividade,
      phone: body.ddd_telefone_1 || undefined,
      email: body.email || undefined,
      address: address || undefined,
      city: body.municipio,
    };
  }
}

import { HttpException, Injectable } from '@nestjs/common';
import { getSsrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { withoutAccents } from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

const MUNICIPALITIES_URL =
  'https://servicodados.ibge.gov.br/api/v1/localidades/municipios';
const CNAES_URL = 'https://servicodados.ibge.gov.br/api/v2/cnae/subclasses';
const CACHE_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const MAX_RESULTS = 20;

export type IbgeMunicipality = { code: string; name: string; state: string };
export type IbgeCnae = { code: string; label: string };

type IbgeMunicipalityRow = {
  id: number;
  nome: string;
  // missing on a few new cities, which only have the newer regions
  microrregiao?: { mesorregiao?: { UF?: { sigla?: string } } } | null;
  'regiao-imediata'?: {
    'regiao-intermediaria'?: { UF?: { sigla?: string } };
  } | null;
};

// The public IBGE lists of cities and CNAEs, for the search by CNAE and city.
// Each list is read once and kept for a day
@Injectable()
export class IbgeDirectory {
  private _lists: Record<string, { at: number; rows: any[] }> = {};

  // A fixed public host, through the SSRF guard; specs stub this method
  fetch(url: string): Promise<Response> {
    return getSsrfSafeFetch()(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  async municipalities(q: string): Promise<IbgeMunicipality[]> {
    const text = withoutAccents(q);
    return (await this._municipalities())
      .filter((city) => withoutAccents(city.name).includes(text))
      .slice(0, MAX_RESULTS);
  }

  async municipality(code: string): Promise<IbgeMunicipality | null> {
    return (
      (await this._municipalities()).find((city) => city.code === code) ?? null
    );
  }

  // By the code (with or without punctuation) or the text
  async cnaes(q: string): Promise<IbgeCnae[]> {
    const text = withoutAccents(q);
    const digits = text.replace(/[^0-9]/g, '');
    const isCode = !!digits && /^[\d\s./-]+$/.test(text);
    return (await this._cnaes())
      .filter((cnae) =>
        isCode
          ? cnae.code.startsWith(digits)
          : withoutAccents(cnae.label).includes(text)
      )
      .slice(0, MAX_RESULTS);
  }

  private _municipalities() {
    return this._list(MUNICIPALITIES_URL, (row: IbgeMunicipalityRow) => ({
      code: String(row.id),
      name: row.nome,
      state:
        row['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla ||
        row.microrregiao?.mesorregiao?.UF?.sigla ||
        '',
    }));
  }

  private _cnaes() {
    return this._list(
      CNAES_URL,
      (row: { id: string; descricao: string }): IbgeCnae => ({
        code: String(row.id).padStart(7, '0'),
        label: row.descricao,
      })
    );
  }

  private async _list<Row, T>(url: string, map: (row: Row) => T): Promise<T[]> {
    const cached = this._lists[url];
    if (cached && Date.now() - cached.at < CACHE_MS) {
      return cached.rows;
    }

    try {
      const res = await this.fetch(url);
      if (!res.ok) {
        throw new Error(`IBGE answered ${res.status}`);
      }
      const rows = ((await res.json()) as Row[]).map(map);
      this._lists[url] = { at: Date.now(), rows };
      return rows;
    } catch (err) {
      console.error('The IBGE list could not be read', url, err);
      throw new HttpException('The IBGE list is not available right now', 503);
    }
  }
}

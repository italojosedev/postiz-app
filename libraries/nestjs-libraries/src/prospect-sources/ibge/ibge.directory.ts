import { HttpException, Injectable } from '@nestjs/common';
import { getSsrfSafeFetch } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import {
  distanceKm,
  kmFromCentre,
  ProspectBounds,
  withoutAccents,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

const MUNICIPALITIES_URL =
  'https://servicodados.ibge.gov.br/api/v1/localidades/municipios';
// The centroid and the box of every city, in one call
const AREAS_URL =
  'https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR/metadados?intrarregiao=municipio';
const CNAES_URL = 'https://servicodados.ibge.gov.br/api/v2/cnae/subclasses';
const CACHE_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const MAX_RESULTS = 20;
const MAX_OPTIONS = 5;

export type IbgeMunicipality = { code: string; name: string; state: string };
export type IbgeCnae = { code: string; label: string };
export type IbgePoint = { lat: number; lng: number };
// The centroid can be kilometres away from the town itself: the box keeps
// the whole city inside any radius
export type IbgeArea = IbgePoint & { bounds: ProspectBounds };
// Where a typed city is: one city with its area, several with that name
// (the UF tells them apart) or none
export type IbgeCentre =
  | ({ status: 'found'; municipality: IbgeMunicipality } & IbgeArea)
  | { status: 'ambiguous'; options: IbgeMunicipality[] }
  | { status: 'not_found' };

type IbgeAreaRow = {
  id: string;
  centroide?: { latitude?: number; longitude?: number };
  'regiao-limitrofe'?: { latitude?: number; longitude?: number }[];
};

// A city name to compare: no accents, and any apostrophe as in "d'Água"
const nameKey = (text: string) => withoutAccents(text).replace(/[’‘`´]/g, "'");

// "Caratinga, MG", "Caratinga - MG" or "Caratinga/MG" -> name and UF
const nameAndState = (q: string) => {
  const match = q.trim().match(/^(.+?)\s*(?:,|-|\/)\s*([a-zA-Z]{2})$/);
  return match
    ? { name: nameKey(match[1]), state: match[2].toUpperCase() }
    : { name: nameKey(q), state: '' };
};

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

  // The city a person typed ("Caratinga" or "Caratinga, MG"), by its exact
  // name, and its area
  async centre(q: string): Promise<IbgeCentre> {
    const { name, state } = nameAndState(q);
    const matches = (await this._municipalities()).filter(
      (city) => nameKey(city.name) === name && (!state || city.state === state)
    );
    if (matches.length > 1) {
      return { status: 'ambiguous', options: matches.slice(0, MAX_OPTIONS) };
    }

    const [municipality] = matches;
    const area =
      municipality &&
      (await this._areas()).find((row) => row.code === municipality.code);
    return area
      ? {
          status: 'found',
          municipality,
          lat: area.lat,
          lng: area.lng,
          bounds: area.bounds,
        }
      : { status: 'not_found' };
  }

  // The cities whose centroid is within the radius, nearest first; with the
  // centre city's bounds, the radius counts from its edge
  async nearby(
    centre: IbgePoint & { bounds?: ProspectBounds },
    radiusKm: number
  ): Promise<(IbgeMunicipality & { distanceKm: number })[]> {
    const [cities, areas] = await Promise.all([
      this._municipalities(),
      this._areas(),
    ]);
    const byCode = new Map(cities.map((city) => [city.code, city]));
    return areas
      .map((area) => ({ area, distance: kmFromCentre(area, centre) }))
      .filter(
        ({ area, distance }) => distance <= radiusKm && byCode.has(area.code)
      )
      .sort(
        (a, b) =>
          a.distance - b.distance ||
          distanceKm(centre, a.area) - distanceKm(centre, b.area)
      )
      .map(({ area, distance }) => ({
        ...byCode.get(area.code)!,
        distanceKm: distance,
      }));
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

  private async _areas() {
    return (
      await this._list(AREAS_URL, (row: IbgeAreaRow) => {
        const corners = row['regiao-limitrofe'] || [];
        const lats = corners.map((corner) => corner.latitude);
        const lngs = corners.map((corner) => corner.longitude);
        return {
          code: String(row.id),
          lat: row.centroide?.latitude,
          lng: row.centroide?.longitude,
          bounds: {
            south: Math.min(...(lats as number[])),
            west: Math.min(...(lngs as number[])),
            north: Math.max(...(lats as number[])),
            east: Math.max(...(lngs as number[])),
          },
        };
      })
    ).filter(
      (row): row is { code: string } & IbgeArea =>
        typeof row.lat === 'number' &&
        typeof row.lng === 'number' &&
        Object.values(row.bounds).every(Number.isFinite)
    );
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

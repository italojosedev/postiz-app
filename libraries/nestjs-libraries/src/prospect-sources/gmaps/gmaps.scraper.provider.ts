import { parse } from 'csv-parse/sync';
import {
  ProspectQuery,
  ProspectSource,
  ProspectSourceAbstract,
  ProspectSourceError,
  RawCandidate,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

const TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
// A search of 25 cities, e-mails included, needs more than 10 minutes; the
// workflow checks the job for up to 40 x 30 seconds
const MAX_JOB_SECONDS = 1080;
const MAX_CITIES = 25;

type CsvRow = Record<string, string | undefined>;

const toNumber = (value?: string) => {
  const parsed = parseFloat(value || '');
  return Number.isFinite(parsed) ? parsed : undefined;
};

// A self-hosted gosom google-maps-scraper (its web API), which the instance
// admin points to with GMAPS_SCRAPER_URL. A search is a job: start it, wait
// for it, read its CSV
@ProspectSource({
  identifier: 'gmaps-scraper',
  title: 'Scraper',
  needsKey: false,
  roles: ['scraper'],
  skus: {},
  companySource: 'scraper',
  maxRadiusKm: 100,
})
export class GmapsScraperProvider extends ProspectSourceAbstract {
  // Read at call time: the admin may set it after the server started
  private _url() {
    return (process.env.GMAPS_SCRAPER_URL || '').replace(/\/+$/, '');
  }

  isAvailable() {
    return !!this._url();
  }

  // A plain fetch, not getSsrfSafeFetch: the host comes only from the
  // operator's GMAPS_SCRAPER_URL (never from an organization or a user) and a
  // scraper on a private address must work; the SSRF guard is for user hosts
  fetch(
    path: string,
    init: RequestInit = {},
    timeout = TIMEOUT_MS
  ): Promise<Response> {
    return fetch(`${this._url()}${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeout),
    });
  }

  async checkConnection() {
    if (!this.isAvailable()) {
      return { ok: false as const, reason: 'GMAPS_SCRAPER_URL is not set' };
    }

    try {
      const res = await this.fetch('/api/v1/jobs');
      return res.ok
        ? { ok: true as const }
        : { ok: false as const, reason: `The scraper answered ${res.status}` };
    } catch (err: any) {
      return { ok: false as const, reason: err?.message || 'Request failed' };
    }
  }

  async startJob(_apiKey: string, query: ProspectQuery) {
    if (!this.isAvailable()) {
      throw new ProspectSourceError('The scraper is not available', []);
    }

    const keyword = query.city ? `${query.text} em ${query.city}` : query.text;
    // A radius is covered city by city: one map zoomed out to the whole
    // radius only shows its biggest cluster of businesses
    const cities = (query.municipalities || []).slice(0, MAX_CITIES);
    const res = await this.fetch('/api/v1/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Name: keyword,
        keywords: cities.length
          ? cities.map((city) => `${query.text} em ${city.name}, ${city.state}`)
          : [keyword],
        lang: 'pt',
        zoom: 15,
        depth: 1,
        email: true,
        max_time: MAX_JOB_SECONDS,
        ...(!cities.length &&
        query.lat != null &&
        query.lng != null &&
        query.radiusKm
          ? {
              lat: String(query.lat),
              lon: String(query.lng),
              radius: query.radiusKm * 1000,
            }
          : {}),
      }),
    }).catch(() => null);
    const body: { id?: string } | null = res?.ok
      ? await res.json().catch((): null => null)
      : null;
    if (!body?.id) {
      throw new ProspectSourceError(
        res
          ? `The scraper answered ${res.status}`
          : 'The scraper did not answer',
        []
      );
    }

    return { jobId: String(body.id) };
  }

  async jobStatus(_apiKey: string, jobId: string) {
    const res = await this.fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`);
    if (!res.ok) {
      throw new Error(`The scraper answered ${res.status}`);
    }

    const { Status } = await res.json();
    return Status === 'ok'
      ? ('done' as const)
      : Status === 'pending' || Status === 'working'
      ? ('running' as const)
      : ('failed' as const);
  }

  async jobResults(_apiKey: string, jobId: string) {
    const path = `/api/v1/jobs/${encodeURIComponent(jobId)}`;
    const res = await this.fetch(`${path}/download`, {}, DOWNLOAD_TIMEOUT_MS);
    if (!res.ok) {
      throw new ProspectSourceError(`The scraper answered ${res.status}`, []);
    }

    const rows: CsvRow[] = parse(await res.text(), {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      bom: true,
    });
    // the job is no longer needed once its rows are read
    await this.fetch(path, { method: 'DELETE' }).catch(() => null);

    return rows
      .filter((row) => row.place_id)
      .map(
        (row): RawCandidate => ({
          sourceRef: row.place_id!,
          name: row.title || '',
          address: row.address || '',
          city: '',
          lat: toNumber(row.latitude) ?? null,
          lng: toNumber(row.longitude) ?? null,
          phone: row.phone || undefined,
          website: row.website || undefined,
          rating: toNumber(row.review_rating),
          reviewsCount: toNumber(row.review_count),
          categories: row.category ? [row.category] : [],
          businessStatus: row.status || undefined,
          extra: {
            emails: (row.emails || '')
              .split(',')
              .map((email) => email.trim())
              .filter(Boolean),
          },
        })
      );
  }
}

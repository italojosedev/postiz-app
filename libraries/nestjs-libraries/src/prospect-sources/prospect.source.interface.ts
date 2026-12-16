import { Injectable } from '@nestjs/common';

export interface RawCandidate {
  sourceRef: string;
  name: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  phone?: string;
  website?: string;
  rating?: number;
  reviewsCount?: number;
  categories: string[];
  businessStatus?: string;
  cnpj?: string;
  extra: Record<string, any>;
}

export interface UsageLine {
  sku: string;
  count: number;
}

export interface ProspectQuery {
  text: string;
  city?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  // When the centre is a city: its area, so the radius counts from the
  // city's edge and the whole city is always inside it
  bounds?: ProspectBounds;
  limit: number;
  // A search by CNAE and city: 7-digit CNAEs and the 7-digit IBGE city code
  cnaes?: string[];
  municipalityCode?: string;
  municipalityName?: string;
  // The UF, as in SP
  state?: string;
  // A search with a centre and a radius: the cities inside the radius,
  // nearest first, for a source that searches city by city
  municipalities?: { name: string; state: string }[];
}

// The box around a city's area, in degrees
export type ProspectBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

// "São Paulo " -> "sao paulo", to compare and send names without accents
export const withoutAccents = (text?: string | null) =>
  (text || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();

const EARTH_KM = 6371;

// The great-circle distance between two points, in km
export const distanceKm = (
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
) => {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) *
      Math.cos(rad(b.lat)) *
      Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
};

// How far a place is from the centre of a search, in km: from the edge of
// the city's area when there is one (0 inside it), else from the point
export const kmFromCentre = (
  place: { lat: number; lng: number },
  centre: { lat: number; lng: number; bounds?: ProspectBounds }
) => {
  const box = centre.bounds;
  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), max);
  return distanceKm(
    place,
    box
      ? {
          lat: clamp(place.lat, box.south, box.north),
          lng: clamp(place.lng, box.west, box.east),
        }
      : centre
  );
};

export type ProspectSourceRole = 'search' | 'cnpj' | 'scraper' | 'cnpj-search';

// A source call that failed after billable calls were already made: `usage`
// is what was spent, so the caller can still record it, and `message` is the
// source's own reason
export class ProspectSourceError extends Error {
  constructor(message: string, public usage: UsageLine[]) {
    super(message);
  }
}

export type CnpjLookupResult = Partial<RawCandidate> & {
  legalName?: string;
  cnae?: string;
  openedAt?: string;
  email?: string;
};

export abstract class ProspectSourceAbstract {
  abstract checkConnection(
    apiKey: string
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  // Throws a ProspectSourceError when a call fails
  search?(
    apiKey: string,
    query: ProspectQuery
  ): Promise<{ candidates: RawCandidate[]; usage: UsageLine[] }>;
  details?(
    apiKey: string,
    refs: string[]
  ): Promise<{ candidates: RawCandidate[]; usage: UsageLine[] }>;
  // A source that answers with a job: start it, poll it, read its rows
  startJob?(apiKey: string, query: ProspectQuery): Promise<{ jobId: string }>;
  jobStatus?(
    apiKey: string,
    jobId: string
  ): Promise<'running' | 'done' | 'failed'>;
  jobResults?(apiKey: string, jobId: string): Promise<RawCandidate[]>;
  // False when the instance lacks what the source needs (default: available)
  isAvailable?(): boolean;
  // The billable calls a search for `limit` businesses makes, per SKU
  callsNeeded?(limit: number): UsageLine[];
  // The billable calls `details` makes for `count` refs, per SKU
  detailsCalls?(count: number): UsageLine[];
  // The names a person may use for the categories this source returns, by
  // the source's own id: beauty_salon -> ['Beauty salon', 'Salão de beleza']
  categoryNames?(): Record<string, string[]>;
  lookupCnpj?(cnpj: string): Promise<CnpjLookupResult | null>;
}

export interface ProspectSourceParams {
  identifier: string;
  title: string;
  needsKey: boolean;
  roles: ProspectSourceRole[];
  // SKU -> free monthly cap
  skus: Record<string, number>;
  plans?: ('free' | 'paid')[];
  signupUrl?: string;
  // The source of a company accepted from this provider (default: google)
  companySource?: 'google' | 'cnpj' | 'scraper';
  // The widest radius around a city this source searches, in km
  maxRadiusKm?: number;
}

export function ProspectSource(params: ProspectSourceParams) {
  return function (target: any) {
    // Apply @Injectable decorator to the target class
    Injectable()(target);

    // Retrieve existing metadata or initialize an empty array
    const existingMetadata =
      Reflect.getMetadata('prospect:source', ProspectSourceAbstract) || [];

    // Add the metadata information for this provider
    existingMetadata.push({ target, ...params });

    // Define metadata on the abstract class (so it can be retrieved from it)
    Reflect.defineMetadata(
      'prospect:source',
      existingMetadata,
      ProspectSourceAbstract
    );
  };
}

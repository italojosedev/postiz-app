import {
  ProspectQuery,
  ProspectSource,
  ProspectSourceAbstract,
  ProspectSourceError,
  RawCandidate,
  UsageLine,
} from '@gitroom/nestjs-libraries/prospect-sources/prospect.source.interface';

// Free monthly caps per SKU. Field -> SKU mapping checked against
// https://developers.google.com/maps/documentation/places/web-service/data-fields:
// the search mask is Text Search Pro (nextPageToken is IDs Only), the details
// mask is Place Details Enterprise (phones, website, rating, rating count)
export const PLACES_SKUS = {
  TEXT_SEARCH_PRO: 5000,
  PLACE_DETAILS_ENTERPRISE: 1000,
};

const PLACES_URL = 'https://places.googleapis.com/v1';
const SEARCH_MASK =
  'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.businessStatus,nextPageToken';
const DETAILS_MASK =
  'id,nationalPhoneNumber,internationalPhoneNumber,websiteUri,rating,userRatingCount';
const MAX_PAGES = 3;
const TIMEOUT_MS = 10_000;

const headers = (apiKey: string, mask: string) => ({
  'Content-Type': 'application/json',
  'X-Goog-Api-Key': apiKey,
  'X-Goog-FieldMask': mask,
});

@ProspectSource({
  identifier: 'google',
  title: 'Google Places',
  needsKey: true,
  roles: ['search'],
  skus: PLACES_SKUS,
})
export class GooglePlacesProvider extends ProspectSourceAbstract {
  async checkConnection(apiKey: string) {
    try {
      const res = await fetch(`${PLACES_URL}/places:searchText`, {
        method: 'POST',
        headers: headers(apiKey, 'places.id'),
        body: JSON.stringify({ textQuery: 'padaria', pageSize: 1 }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        return { ok: true as const };
      }

      const body = await res.json().catch(() => ({}));
      return {
        ok: false as const,
        reason: body?.error?.message || `Google answered ${res.status}`,
      };
    } catch (err: any) {
      return { ok: false as const, reason: err?.message || 'Request failed' };
    }
  }

  // 20 places per text search page, one details call per place
  callsNeeded(limit: number) {
    return [
      { sku: 'TEXT_SEARCH_PRO', count: Math.ceil(limit / 20) },
      ...this.detailsCalls(limit),
    ];
  }

  detailsCalls(count: number) {
    return [{ sku: 'PLACE_DETAILS_ENTERPRISE', count }];
  }

  async search(apiKey: string, query: ProspectQuery) {
    const candidates: RawCandidate[] = [];
    let requests = 0;
    let pageToken: string | undefined;
    // Every page Google answered is billed, even when a later one fails
    const usage = (): UsageLine[] =>
      requests ? [{ sku: 'TEXT_SEARCH_PRO', count: requests }] : [];

    try {
      while (requests < MAX_PAGES && candidates.length < query.limit) {
        const res = await fetch(`${PLACES_URL}/places:searchText`, {
          method: 'POST',
          headers: headers(apiKey, SEARCH_MASK),
          body: JSON.stringify({
            textQuery: query.city ? `${query.text} ${query.city}` : query.text,
            pageSize: Math.min(20, query.limit - candidates.length),
            ...(pageToken ? { pageToken } : {}),
            ...(query.lat != null && query.lng != null && query.radiusKm
              ? {
                  locationBias: {
                    circle: {
                      center: { latitude: query.lat, longitude: query.lng },
                      radius: query.radiusKm * 1000,
                    },
                  },
                }
              : {}),
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(
            body?.error?.message || `Google answered ${res.status}`
          );
        }

        requests++;
        const body = await res.json();
        for (const place of body.places || []) {
          candidates.push({
            sourceRef: place.id,
            name: place.displayName?.text || '',
            address: place.formattedAddress || '',
            city: query.city || '',
            lat: place.location?.latitude ?? null,
            lng: place.location?.longitude ?? null,
            categories: place.types || [],
            businessStatus: place.businessStatus,
            extra: {},
          });
        }

        pageToken = body.nextPageToken;
        if (!pageToken) {
          break;
        }
      }
    } catch (err: any) {
      throw new ProspectSourceError(
        err?.message || 'Google search failed',
        usage()
      );
    }

    return { candidates: candidates.slice(0, query.limit), usage: usage() };
  }

  async details(apiKey: string, refs: string[]) {
    const candidates: RawCandidate[] = [];
    let calls = 0;

    for (const ref of refs) {
      const res = await fetch(
        `${PLACES_URL}/places/${encodeURIComponent(ref)}`,
        {
          headers: headers(apiKey, DETAILS_MASK),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }
      ).catch(() => null);
      // Stop at the first failure so a bad key or quota never over-counts
      if (!res?.ok) {
        break;
      }

      calls++;
      const place = await res.json();
      candidates.push({
        sourceRef: ref,
        name: '',
        address: '',
        city: '',
        lat: null,
        lng: null,
        phone: place.nationalPhoneNumber || place.internationalPhoneNumber,
        website: place.websiteUri,
        rating: place.rating,
        // no rating count means no reviews, which Fit scores as a low rating
        reviewsCount: place.userRatingCount ?? 0,
        categories: [],
        extra: {},
      });
    }

    return {
      candidates,
      usage: calls ? [{ sku: 'PLACE_DETAILS_ENTERPRISE', count: calls }] : [],
    };
  }
}

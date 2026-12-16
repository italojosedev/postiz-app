import {
  distanceKm,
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
// The widest location-bias circle Places accepts
const MAX_BIAS_KM = 50;

// A city's centroid can be kilometres from the town: the circle reaches the
// farthest corner of the city's box, plus the radius
const biasKm = (query: ProspectQuery) => {
  const box = query.bounds;
  const centre = { lat: query.lat!, lng: query.lng! };
  const reach = box
    ? Math.max(
        ...[box.south, box.north].flatMap((lat) =>
          [box.west, box.east].map((lng) => distanceKm(centre, { lat, lng }))
        )
      )
    : 0;
  return Math.min(query.radiusKm! + reach, MAX_BIAS_KM);
};

// The place types of a local business (Places API (New), table A), with the
// English and Brazilian Portuguese names a plan's ICP is written in
const CATEGORY_NAMES: Record<string, string[]> = {
  accounting: ['Accounting', 'Accountant', 'Contabilidade', 'Contador'],
  auto_parts_store: ['Auto parts store', 'Autopeças'],
  bakery: ['Bakery', 'Padaria'],
  bar: ['Bar'],
  barber_shop: ['Barber shop', 'Barbearia'],
  beauty_salon: ['Beauty salon', 'Salão de beleza'],
  bicycle_store: ['Bicycle store', 'Bicicletaria'],
  book_store: ['Book store', 'Livraria'],
  butcher_shop: ['Butcher shop', 'Açougue'],
  cafe: ['Cafe', 'Café', 'Cafeteria'],
  car_dealer: ['Car dealer', 'Concessionária'],
  car_rental: ['Car rental', 'Locadora de veículos'],
  car_repair: ['Car repair', 'Workshop', 'Oficina mecânica'],
  car_wash: ['Car wash', 'Lava-rápido'],
  cell_phone_store: ['Cell phone store', 'Loja de celulares'],
  child_care_agency: ['Child care', 'Creche'],
  clothing_store: ['Clothing store', 'Loja de roupas'],
  coffee_shop: ['Coffee shop', 'Cafeteria'],
  consultant: ['Consultant', 'Consultoria'],
  convenience_store: ['Convenience store', 'Loja de conveniência'],
  corporate_office: ['Corporate office', 'Escritório corporativo'],
  dental_clinic: ['Dental clinic', 'Clínica odontológica'],
  dentist: ['Dentist', 'Dentista'],
  doctor: ['Doctor', 'Médico', 'Consultório médico'],
  drugstore: ['Drugstore', 'Drogaria'],
  electrician: ['Electrician', 'Eletricista'],
  electronics_store: ['Electronics store', 'Loja de eletrônicos'],
  fitness_center: ['Fitness center', 'Gym', 'Academia'],
  florist: ['Florist', 'Floricultura'],
  furniture_store: ['Furniture store', 'Loja de móveis'],
  gift_shop: ['Gift shop', 'Loja de presentes'],
  grocery_store: ['Grocery store', 'Mercearia'],
  gym: ['Gym', 'Academia'],
  hair_care: ['Hair care', 'Cabeleireiro'],
  hair_salon: ['Hair salon', 'Salão de cabeleireiro'],
  hardware_store: ['Hardware store', 'Loja de ferragens'],
  home_goods_store: ['Home goods store', 'Loja de utilidades domésticas'],
  hospital: ['Hospital'],
  hotel: ['Hotel'],
  ice_cream_shop: ['Ice cream shop', 'Sorveteria'],
  insurance_agency: ['Insurance agency', 'Corretora de seguros'],
  jewelry_store: ['Jewelry store', 'Joalheria'],
  laundry: ['Laundry', 'Lavanderia'],
  lawyer: ['Lawyer', 'Advogado', 'Escritório de advocacia'],
  liquor_store: ['Liquor store', 'Adega'],
  locksmith: ['Locksmith', 'Chaveiro'],
  market: ['Market', 'Mercado'],
  medical_lab: ['Medical lab', 'Laboratório'],
  nail_salon: ['Nail salon', 'Manicure'],
  painter: ['Painter', 'Pintor'],
  pet_store: ['Pet store', 'Pet shop'],
  pharmacy: ['Pharmacy', 'Farmácia'],
  physiotherapist: ['Physiotherapist', 'Fisioterapeuta', 'Fisioterapia'],
  pizza_restaurant: ['Pizza restaurant', 'Pizzaria'],
  plumber: ['Plumber', 'Encanador'],
  preschool: ['Preschool', 'Escola infantil'],
  real_estate_agency: ['Real estate agency', 'Imobiliária'],
  restaurant: ['Restaurant', 'Restaurante'],
  school: ['School', 'Escola'],
  shoe_store: ['Shoe store', 'Loja de calçados'],
  shopping_mall: ['Shopping mall', 'Shopping'],
  spa: ['Spa'],
  sporting_goods_store: ['Sporting goods store', 'Loja de esportes'],
  store: ['Store', 'Loja'],
  supermarket: ['Supermarket', 'Supermercado'],
  tailor: ['Tailor', 'Costureira', 'Alfaiate'],
  travel_agency: ['Travel agency', 'Agência de viagens'],
  veterinary_care: ['Veterinary care', 'Veterinário', 'Clínica veterinária'],
};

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
  maxRadiusKm: MAX_BIAS_KM,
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

  categoryNames() {
    return CATEGORY_NAMES;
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
                      radius: biasKm(query) * 1000,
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

  // Throws a ProspectSourceError when Google refuses the key (billing off,
  // API not enabled, quota exceeded): every other place would be refused too
  async details(apiKey: string, refs: string[]) {
    const candidates: RawCandidate[] = [];
    let calls = 0;
    const usage = (): UsageLine[] =>
      calls ? [{ sku: 'PLACE_DETAILS_ENTERPRISE', count: calls }] : [];

    for (const ref of refs) {
      const res = await fetch(
        `${PLACES_URL}/places/${encodeURIComponent(ref)}`,
        {
          headers: headers(apiKey, DETAILS_MASK),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }
      ).catch(() => null);
      // A refusal (4xx) is about the key and stops; a place Google no longer
      // knows (404), a timeout or a 5xx only loses this place
      if (res && res.status >= 400 && res.status < 500 && res.status !== 404) {
        const body = await res.json().catch(() => ({}));
        throw new ProspectSourceError(
          body?.error?.message || `Google answered ${res.status}`,
          usage()
        );
      }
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

    return { candidates, usage: usage() };
  }
}

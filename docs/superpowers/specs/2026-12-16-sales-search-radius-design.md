# Sales search radius: a real centre, and up to 100 km with the free scraper

Approved in chat on 2026-12-16 ("pode seguir com a proposta do passo 2"). Branch `feat/sales-scraper-fly`.

## Why

A person asked for "óticas within 100 km of Bom Jesus do Galho". Two facts block that today:

- **The radius never applies to a search from the form.** The form sends `city` and `radiusKm` but no coordinates. `GooglePlacesProvider` adds the location bias only with `lat` and `lng`, and so does `GmapsScraperProvider`, so the radius picked on screen is silently ignored.
- **The radius tops out at 50 km.** `ProspectSearchDto.radiusKm` is `@Max(50)`, which is also Google's own cap for a location-bias circle.

Measured on the production scraper (`impulsa-gmaps`, gosom v1.30.1), centre of Bom Jesus do Galho:

- "óticas em Bom Jesus do Galho": 2 places, both in the town itself.
- "óticas" at zoom 9 around the centre: 36 places, 29 within 100 km, almost all in one cluster (Ipatinga, Timóteo, Coronel Fabriciano). Caratinga and the town's own two were missed.
- "óticas em <town>, MG" for the 25 nearest towns: 77 places, 61 within 100 km (20 up to 25 km, 36 from 25 to 50 km, 5 from 50 to 100 km). 16 were far away (up to 1,611 km), because Google answers a town with no optician with places elsewhere. The job used its whole 600 s.

## Goals

- **A centre for the typed city.** A city typed in "Onde" ("Bom Jesus do Galho" or "Bom Jesus do Galho, MG") gets a centre from IBGE, the source the app already uses. With a centre the radius applies.
- **Radius per source.** The radius goes up to 100 km when the search runs on the free scraper. On Google it stays at 50 km.
- **Radius from the city's edge.** Results farther than the radius from the city's area are dropped, and the rest come nearest first. The whole city is always inside.
- **Visible centre.** The form shows which centre it found before the search starts.

## Non-goals

- **No change to plans, the MCP or the CNPJ search.** Plans keep the 50 km cap and the CNPJ search does not change. The MCP tool keeps describing 1 to 50 km, because it never runs the scraper.
- **No change to any workflow or activity.** That includes their parameters.
- **No new third-party service.** IBGE only.

## Anti-goals

- **A search that works today must not start failing.**
  - A city IBGE does not know, or a name shared by several cities, runs exactly as today: a text search with no centre.
  - IBGE being down also runs the search as today.

## Approaches

- **A, chosen:** keep "Onde" as free text and resolve it on the server against IBGE. It does not change the screen for existing users or for plans, which store the city as text.
- **B:** replace "Onde" with the IBGE city picker of the CNPJ search. It is more precise, but it changes the screen for everyone and does not match plans.

For the scraper, a zoomed-out map around the centre was tried first; town by town (above) covers the area far better.

## Design

**Measured after review: the IBGE centroid is not the town.** IBGE's `centroide` is the middle of the municipality's area. It can be far from the town itself:

| City | Centroid to the town |
|---|---|
| Bom Jesus do Galho | 10 km |
| São Paulo | 11 km from Sé |
| Rio de Janeiro | 29 km from Centro |
| Manaus | 61 km |

A radius counted from the centroid would drop the town itself at the form's default 5 km. So the radius counts from the edge of the city's box (`regiao-limitrofe`, from the same IBGE call): the whole city is always inside, plus the radius around it.

**`IbgeDirectory`** (`prospect-sources/ibge/ibge.directory.ts`):
- **Areas.** It reads every municipality's centroid and box in one call, `https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR/metadados?intrarregiao=municipio` (about 1.7 MB). The result is cached for a day through the same `_list` as the other IBGE lists. All 5,570 rows have both.
- **`centre(q)`** resolves the typed text and returns one of three results:
  - `{ status: 'found', municipality, lat, lng, bounds }`;
  - `{ status: 'ambiguous', options }` (at most 5 options);
  - `{ status: 'not_found' }`.

  `q` is `Name` or `Name, UF`; `Name - UF` and `Name/UF` are also accepted. Names are compared without accents or case, with curly apostrophes read as straight ones. The match must be exact, and unique once the UF is applied.
- **`nearby({ lat, lng, bounds? }, radiusKm)`** returns the municipalities whose centroid is within the radius, nearest first. With `bounds`, the distance is measured from the edge of that box.

**Shared distance.** `prospect.source.interface.ts` holds the distance helpers, next to `withoutAccents`:
- `distanceKm` moves there from `prospect.service.ts`;
- the new `kmFromCentre(place, { lat, lng, bounds? })` gives the distance to the box (0 inside it), or to the point when there is no box.

**Query shape.**
- `ProspectQuery` and the stored `ProspectSearchQuery` get `bounds?: { south, west, north, east }`. It is the box of the city, present only when the centre came from IBGE.
- Only `ProspectQuery` (what a source receives) gets `municipalities?: { name: string; state: string }[]`: the municipalities inside the radius, nearest first. A source that searches town by town uses it, and the others ignore it. It is not stored, so the searches list, the MCP and the in-app assistant do not get dozens of town names on every search.

**Radius cap per source.**
- **Params.** `ProspectSourceParams` gets `maxRadiusKm?: number`: 50 for `google` (the widest bias circle Places accepts) and 100 for `gmaps-scraper`.
- **Sources view.** `sources()` returns each source's `maxRadiusKm`, the way it returns `signupUrl`. The form reads it from there.

**DTO.** `ProspectSearchDto.radiusKm` becomes `@Max(100)`.

**`ProspectService.startSearch`** (Google Maps mode):
1. **Cap check, first.** When `radiusKm` is above the running source's `maxRadiusKm`, the search answers 400 with `This source searches at most {max} km around the city`. The check runs before any IBGE call, with or without a centre.
2. **Centre.** It uses `lat` and `lng` when the body has them, kept even with no radius as before. Otherwise, with `city` and `radiusKm`, it uses the IBGE area when the city is found. When the city is ambiguous or unknown, or IBGE fails, there is no centre, as today.

**`ProspectService.estimateSearch`** (only the assistant and MCP tool call it) runs the same cap check for Google Maps mode. A radius the tool's source cannot use is refused at the preview, before any confirmation token is issued.

**`ProspectService.startScraper`** (the activity that starts the job; its parameters do not change, it loads the query by search id) works in two cases:
- **With a centre and a radius:** it asks `nearby` for the towns and passes them all as `municipalities` to `startJob`.
- **If IBGE fails here:** the job is built as before (one keyword for the city, with the centre and the radius), and the results are still filtered to the radius.

**Filtering.** `runSearch` (Google) and `collectScraper` (scraper) handle results the same way, and only when the query has a centre and a radius:
- they drop places farther than `radiusKm` from the city's box (or from the caller's point);
- they keep places with no coordinates;
- they sort by distance before saving.

**`GooglePlacesProvider.search`** keeps a circle bias centred on the centroid. With `bounds`, its radius is the distance to the box's farthest corner plus `radiusKm`, at most 50 km, so the bias covers the whole town.

**`GmapsScraperProvider.startJob`:**
- **With `municipalities`:** one keyword per town, `"<text> em <name>, <state>"`, with no coordinates, for the nearest 25 (`MAX_CITIES`, which fits its job time). Otherwise the job is built as today.
- **Job time.** `MAX_JOB_SECONDS` goes from 600 to 1080, which stays inside the workflow's 40 checks 30 seconds apart (unchanged).

**New route.** `GET /sales/ibge/centre?q=` follows the shape of the other IBGE routes: `SalesIbgeQueryDto` → controller → `ProspectService.centre` → `IbgeDirectory.centre`. It returns the municipality without coordinates.

**Frontend** (`search.form.tsx`):
- **Radius options.** The options are 1, 5, 15, 30, 50 and 100 km, up to the `maxRadiusKm` of the source the search runs on: the scraper with no Google key and the scraper on, Google otherwise. A larger radius falls back to the widest allowed one when that changes.
- **Centre line.** Under "Onde", one line from the new `useIbgeCentre` hook, debounced like the other IBGE lookups. It shows only once the typed text has settled, and says one of:
  - the centre found;
  - "more than one city: type City, UF";
  - "city not found: the search uses the name only, with no radius".
- **Translations.** New keys go to the 15 locales that already carry the Sales keys.

## Known limits

- **Neighbourhood names.** A neighbourhood typed in "Onde" can be the name of a town elsewhere: "Moema" and "Ipanema" are towns in MG, "Pinheiros" in ES, "Lapa" in PR. The search then centres on that town. The centre line shows its UF ("Moema (MG)"), so the person sees it before searching.
- **"Caratinga MG"** (with a space, no comma) is not read as name and UF. The line says the city was not found, and the search runs by name as before.
- **One scraper job at a time.** gosom's web runner works through its jobs one by one. A search started while a 25-town job is running waits for it, and may run out of the workflow's checks and end as failed. With the scraper opt-in and few organizations on it, this is rare. If it grows, run more than one scraper machine or shorten the jobs.
- **IBGE down.** When IBGE does not answer, a search with a city waits up to the IBGE timeout before it runs by name.

## Left to the builder

- Wording of the error and help lines.
- Test names.
- Hook debounce reuse.

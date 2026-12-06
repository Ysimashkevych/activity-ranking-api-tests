/**
 * A deliberately small implementation of the contract, used only to check the suite itself:
 * the suite should pass against this, and fail when MUTATION switches on a known bug.
 * It is not the product and the scoring rules are placeholders.
 *
 *   MUTATION=no-cap npx tsx tools/reference-api/server.ts
 */
import { createServer, ServerResponse } from 'node:http';

const GEOCODING = process.env.GEOCODING_BASE_URL ?? 'http://127.0.0.1:4010';
const FORECAST = process.env.FORECAST_BASE_URL ?? 'http://127.0.0.1:4010';
const PORT = Number(process.env.PORT ?? 3000);
const MUTATION = process.env.MUTATION ?? '';
const bug = (name: string) => MUTATION === name;

const DAILY = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_sum',
  'snowfall_sum',
  'wind_speed_10m_max',
  'wind_gusts_10m_max',
];

interface Place {
  id: number;
  name: string;
  admin1?: string;
  country: string;
  country_code: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

interface Day {
  code: number;
  maxTemp: number;
  rain: number;
  snow: number | null;
  wind: number;
  gusts: number;
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: object = {},
  ) {
    super(message);
  }
}

const upstreamError = (detail = '') =>
  new ApiError(
    502,
    'UPSTREAM_ERROR',
    'The weather service is unavailable, try again later',
    (bug('leak-details') && detail.includes('/v1/forecast')) ||
      (bug('geo-leak') && detail.includes('/v1/search'))
      ? { details: detail }
      : {},
  );

async function fetchJson(url: string): Promise<{ status: number; body: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(url, bug('no-timeout') ? {} : { signal: AbortSignal.timeout(10_000) });
  } catch (err) {
    if ((err as Error).name === 'TimeoutError') {
      throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'The weather service took too long to respond');
    }
    throw upstreamError();
  }
  try {
    return { status: res.status, body: JSON.parse(await res.text()) };
  } catch {
    throw upstreamError();
  }
}

/** case- and accent-insensitive form, so "saint-etienne" matches "Saint-Étienne" */
const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

const toLocation = (p: Place) => ({
  id: p.id,
  name: p.name,
  region: p.admin1,
  country: p.country,
  countryCode: p.country_code,
  latitude: p.latitude,
  longitude: p.longitude,
  timezone: bug('tz-utc') ? 'UTC' : p.timezone,
});

async function searchPlaces(name: string): Promise<Place[]> {
  const { status, body } = await fetchJson(
    `${GEOCODING}/v1/search?name=${encodeURIComponent(name)}&count=10`,
  );
  if (status !== 200) {
    if (bug('city-outage-404')) return [];
    throw upstreamError(`GET ${GEOCODING}/v1/search failed with ${status}`);
  }
  const places = ((body.results as Place[]) ?? []).slice(0, bug('no-cap') ? 10 : 5);
  return bug('sort-by-name') ? places.sort((a, b) => a.name.localeCompare(b.name)) : places;
}

async function placeById(id: string): Promise<Place> {
  const { status, body } = await fetchJson(`${GEOCODING}/v1/get?id=${id}`);
  if (status === 400 || (bug('outage-as-not-found') && status !== 200)) {
    throw new ApiError(404, 'LOCATION_NOT_FOUND', 'We could not find that place');
  }
  if (status !== 200) throw upstreamError();
  return body as unknown as Place;
}

async function placeByName(city: string): Promise<{ place: Place; alternatives: Place[] }> {
  const found = await searchPlaces(city);
  if (!found.length) throw new ApiError(404, 'LOCATION_NOT_FOUND', `We could not find "${city}"`);
  const sameName = (name: string) => (bug('case-sensitive') ? name === city : fold(name) === fold(city));
  const exact = found.filter((p) => sameName(p.name));
  if (!exact.length && !bug('guess-partial')) {
    throw new ApiError(409, 'AMBIGUOUS_LOCATION', `More than one place matches "${city}"`, {
      candidates: found.map(toLocation),
    });
  }
  const [place, ...alternatives] = exact.length ? exact : found;
  return { place: place!, alternatives };
}

async function forecast(place: Place): Promise<{ dates: string[]; days: Day[] }> {
  const params = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    daily: DAILY.join(','),
    timezone: bug('utc-days') ? 'GMT' : place.timezone,
    forecast_days: '7',
    ...(bug('units') ? { wind_speed_unit: 'mph', temperature_unit: 'fahrenheit' } : {}),
    ...(bug('units-alias') ? { windspeed_unit: 'mph' } : {}),
  });
  const { status, body } = await fetchJson(`${FORECAST}/v1/forecast?${params}`);
  if (status !== 200) {
    if (bug('pass-through-400') && status === 400) throw new ApiError(400, 'BAD_REQUEST', 'Bad request');
    throw upstreamError(`GET ${FORECAST}/v1/forecast failed: ${JSON.stringify(body)}`);
  }
  const daily = body.daily as Record<string, (number | null)[]> & { time: string[] };
  if (!daily?.time || (daily.time.length < 7 && !bug('accept-short'))) throw upstreamError();

  const dates = daily.time.slice(0, 7);
  const days = dates.map((_, i) => ({
    code: daily.weather_code![i]!,
    maxTemp: daily.temperature_2m_max![i]!,
    rain: daily.precipitation_sum![i]!,
    snow: daily.snowfall_sum![i] ?? (bug('fill-gaps') ? (daily.snowfall_sum![i - 1] ?? null) : null),
    wind: daily.wind_speed_10m_max![i]!,
    gusts: daily.wind_gusts_10m_max![i]!,
  }));
  return { dates, days };
}

// Placeholder scoring: just enough for the clear-cut weather in the feature files.
function score(d: Day): Record<string, [number, string]> {
  const snow = d.snow ?? 0;
  const storm = d.code >= 95;
  const wet = storm || d.rain >= 10;
  const sky = d.code === 0 ? 'Clear skies' : d.code <= 3 ? 'Partly cloudy' : 'Cloudy';

  const skiing: [number, string] =
    snow >= 5 && d.maxTemp <= 2
      ? [90, bug('vague-reasons') ? 'High snowfall expected' : `High snowfall expected, ${snow}cm`]
      : snow > 0
        ? [40, `Light snow, ${snow}cm`]
        : [5, bug('null-unsafe') ? `No snow expected (${d.snow}cm)` : 'No snow expected'];

  const surfing: [number, string] =
    storm || d.gusts >= 70
      ? [10, `Dangerous gusts up to ${d.gusts}km/h`]
      : d.wind >= 25 && d.maxTemp >= 10
        ? [85, `Good surfing wind, ${d.wind}km/h`]
        : [d.maxTemp < 5 ? 10 : 30, `Light wind, ${d.wind}km/h`];

  const outdoor: [number, string] = wet
    ? [8, `${storm ? 'Thunderstorms' : 'Heavy rain'}, ${d.rain}mm expected`]
    : snow > 5
      ? [20, `Heavy snow, ${snow}cm`]
      : [
          Math.max(0, 80 - Math.abs(22 - d.maxTemp) * 3 - (d.wind > 25 ? 25 : 0)),
          `${sky} and ${d.maxTemp}°C`,
        ];

  const indoor: [number, string] = wet
    ? [88, `Stay dry: ${d.rain}mm of rain expected`]
    : [45, 'Always an option'];
  if (storm && bug('storm-raw-reason')) indoor[1] = `precipitation_sum=${d.rain}`;

  return { SKIING: skiing, SURFING: surfing, OUTDOOR_SIGHTSEEING: outdoor, INDOOR_SIGHTSEEING: indoor };
}

function suitability(score: number): string {
  if (score >= (bug('band-off') ? 85 : 75)) return 'EXCELLENT';
  if (score >= 50) return 'GOOD';
  if (score >= 25) return 'FAIR';
  return 'POOR';
}

async function rankings(place: Place, alternatives: Place[]) {
  const { dates, days } = await forecast(place);
  return {
    location: toLocation(place),
    alternatives: alternatives.map(toLocation),
    generatedAt: bug('bad-generated-at') ? new Date().toString() : new Date().toISOString(),
    forecastDays: 7,
    days: dates.map((date, i) => ({
      date,
      rankings: Object.entries(score(days[bug('reasons-day0') ? 0 : i]!))
        .filter(([activity]) => !(bug('three-activities') && activity === 'INDOOR_SIGHTSEEING'))
        .map(([activity, [value, reason]]) => {
          const points = bug('score-overflow') ? Math.round(value) + 20 : Math.round(value);
          return { activity, score: points, suitability: suitability(points), reasons: [reason] };
        })
        .sort((a, b) => (bug('rank-order') ? 0 : b.score - a.score))
        .map((r, rank) => ({ rank: rank + 1, ...r })),
    })),
  };
}

async function route(url: URL): Promise<[number, unknown]> {
  if (url.pathname === '/api/v1/locations') {
    const raw = url.searchParams.get('query') ?? '';
    const query = bug('no-trim') ? raw : raw.trim();
    if (query.trim().length < 2) throw new ApiError(400, 'INVALID_QUERY', 'Type at least 2 characters');
    return [200, { query, results: (await searchPlaces(query)).map(toLocation) }];
  }

  if (url.pathname === '/api/v1/activity-rankings') {
    const id = url.searchParams.get('locationId');
    const city = url.searchParams.get('city')?.trim();
    if (id !== null && !(bug('city-first') && city)) {
      if (!/^\d+$/.test(id))
        throw new ApiError(400, 'INVALID_LOCATION_ID', 'locationId must be a positive number');
      return [200, await rankings(await placeById(id), [])];
    }
    if (city !== undefined) {
      if (city.length < 2 || city.length > 200 || /[<>]/.test(city)) {
        throw new ApiError(400, 'INVALID_CITY', 'Enter a city or town name');
      }
      const { place, alternatives } = await placeByName(city);
      return [200, await rankings(place, alternatives)];
    }
    throw new ApiError(400, 'MISSING_LOCATION', 'Send a locationId or a city');
  }

  throw new ApiError(404, 'NOT_FOUND', 'No such endpoint');
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const contentType = bug('text-plain') ? 'text/plain' : 'application/json; charset=utf-8';
  res.writeHead(status, { 'content-type': contentType });
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  route(new URL(req.url ?? '/', 'http://localhost'))
    .then(([status, body]) => send(res, status, body))
    .catch((err: unknown) => {
      if (err instanceof ApiError) {
        return send(res, err.status, { error: { code: err.code, message: err.message, ...err.extra } });
      }
      send(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
    });
}).listen(PORT, () => console.log(`reference API on :${PORT}${MUTATION ? ` with bug "${MUTATION}"` : ''}`));

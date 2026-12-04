import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { DayWeather, MILD_DRY_DAY } from './weather';

/**
 * Minimal stand-in for the two Open-Meteo APIs the service depends on:
 *   - geocoding:  GET /v1/search?name=..  and  GET /v1/get?id=..
 *   - forecast:   GET /v1/forecast?latitude=..&longitude=..&daily=..
 *
 * Response shapes follow the real API (field names, units block, missing `results`
 * when nothing matches) so the service can't pass against the stub and then break
 * against production.
 */

export interface GeoPlace {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country: string;
  country_code: string;
  admin1?: string;
  timezone: string;
  population?: number;
}

export type Fault =
  | { kind: 'status'; status: number; reason?: string }
  | { kind: 'delay'; ms: number }
  | { kind: 'malformed' }
  | { kind: 'shortForecast'; days: number };

export interface RecordedRequest {
  path: string;
  params: URLSearchParams;
}

const DAILY_VARIABLES: Record<string, { unit: string; pick: (d: DayWeather) => number | null }> = {
  weather_code: { unit: 'wmo code', pick: (d) => d.weatherCode },
  temperature_2m_max: { unit: '°C', pick: (d) => d.maxTemp },
  temperature_2m_min: { unit: '°C', pick: (d) => d.minTemp },
  precipitation_sum: { unit: 'mm', pick: (d) => d.precipitation },
  rain_sum: { unit: 'mm', pick: (d) => (d.snowfall ? 0 : d.precipitation) },
  snowfall_sum: { unit: 'cm', pick: (d) => d.snowfall },
  wind_speed_10m_max: { unit: 'km/h', pick: (d) => d.wind },
  wind_gusts_10m_max: { unit: 'km/h', pick: (d) => d.gusts },
};

export class OpenMeteoStub {
  readonly requests: RecordedRequest[] = [];
  /** dates returned by the last forecast response, used to check the API's dates line up */
  lastForecastDates: string[] = [];

  private server?: Server;
  private places: GeoPlace[] = [];
  private forecasts = new Map<number, DayWeather[]>();
  private defaultDay: DayWeather = MILD_DRY_DAY;
  private faults: { geocoding?: Fault; forecast?: Fault } = {};
  private gaps: { day: number; variable: string }[] = [];
  private pending = new Set<NodeJS.Timeout>();

  async start(port: number): Promise<void> {
    this.server = createServer((req, res) => this.handle(req, res));
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '127.0.0.1', resolve);
    });
  }

  async stop(): Promise<void> {
    this.reset();
    if (!this.server) return;
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server!.close(resolve));
  }

  get url(): string {
    const { port } = this.server!.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  reset(): void {
    this.requests.length = 0;
    this.lastForecastDates = [];
    this.places = [];
    this.forecasts.clear();
    this.defaultDay = MILD_DRY_DAY;
    this.faults = {};
    this.gaps = [];
    this.pending.forEach(clearTimeout);
    this.pending.clear();
  }

  addPlaces(places: GeoPlace[]): void {
    this.places.push(...places);
  }

  findPlace(name: string): GeoPlace {
    const place = this.places.find((p) => p.name === name);
    if (!place) throw new Error(`Test setup: "${name}" was not added to the geocoding stub`);
    return place;
  }

  setForecast(placeId: number, days: DayWeather[]): void {
    this.forecasts.set(placeId, days);
  }

  setDefaultWeather(day: DayWeather): void {
    this.defaultDay = day;
  }

  failGeocoding(fault: Fault): void {
    this.faults.geocoding = fault;
  }

  failForecast(fault: Fault): void {
    this.faults.forecast = fault;
  }

  /** Open-Meteo sends `null` for values it doesn't have; day is 1-based */
  dropValue(day: number, variable: string): void {
    if (!(variable in DAILY_VARIABLES)) throw new Error(`Unknown daily variable ${variable}`);
    this.gaps.push({ day, variable });
  }

  requestsTo(path: string): RecordedRequest[] {
    return this.requests.filter((r) => r.path === path);
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://stub');
    this.requests.push({ path: url.pathname, params: url.searchParams });

    const isForecast = url.pathname === '/v1/forecast';
    const fault = isForecast ? this.faults.forecast : this.faults.geocoding;

    const respond = () => {
      if (fault?.kind === 'status') {
        return send(res, fault.status, { error: true, reason: fault.reason ?? 'Internal Server Error' });
      }
      if (fault?.kind === 'malformed') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end('{"latitude":45.9,"daily":{"time":["2026-');
      }
      switch (url.pathname) {
        case '/v1/search':
          return this.search(url.searchParams, res);
        case '/v1/get':
          return this.getById(url.searchParams, res);
        case '/v1/forecast':
          return this.forecast(url.searchParams, res, fault);
        default:
          return send(res, 404, { error: true, reason: `No route for ${url.pathname}` });
      }
    };

    if (fault?.kind === 'delay') {
      const timer = setTimeout(() => {
        this.pending.delete(timer);
        if (!res.destroyed) respond();
      }, fault.ms);
      this.pending.add(timer);
    } else {
      respond();
    }
  }

  private search(params: URLSearchParams, res: ServerResponse): void {
    const name = fold(params.get('name') ?? '');
    const count = Number(params.get('count') ?? 10);
    // the real API returns nothing for names shorter than 2 characters
    const results =
      name.length < 2
        ? []
        : this.places
            .filter((p) => fold(p.name).startsWith(name))
            .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))
            .slice(0, count);

    // note: no `results` key at all when there are no matches, same as Open-Meteo
    send(res, 200, results.length ? { results, generationtime_ms: 0.5 } : { generationtime_ms: 0.5 });
  }

  private getById(params: URLSearchParams, res: ServerResponse): void {
    const place = this.places.find((p) => p.id === Number(params.get('id')));
    if (!place) return send(res, 400, { error: true, reason: 'Requested ID was not found' });
    send(res, 200, place);
  }

  private forecast(params: URLSearchParams, res: ServerResponse, fault?: Fault): void {
    const latitude = Number(params.get('latitude'));
    const longitude = Number(params.get('longitude'));
    if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
      return send(res, 400, { error: true, reason: 'Latitude and longitude must be numbers' });
    }

    const variables = (params.get('daily') ?? '').split(',').filter(Boolean);
    const unknown = variables.find((v) => !(v in DAILY_VARIABLES));
    if (unknown) {
      return send(res, 400, {
        error: true,
        reason: `Cannot initialize WeatherVariable from invalid String value ${unknown}`,
      });
    }

    const place = this.places.find(
      (p) => Math.abs(p.latitude - latitude) < 0.01 && Math.abs(p.longitude - longitude) < 0.01,
    );
    const requestedTz = params.get('timezone') ?? 'GMT';
    const timezone = requestedTz === 'auto' ? (place?.timezone ?? 'GMT') : requestedTz;

    let days = Number(params.get('forecast_days') ?? 7);
    if (fault?.kind === 'shortForecast') days = fault.days;

    const configured = (place && this.forecasts.get(place.id)) ?? [];
    const week = Array.from(
      { length: days },
      (_, i) => configured[i] ?? configured.at(-1) ?? this.defaultDay,
    );
    const dates = consecutiveDates(todayIn(timezone), days);
    this.lastForecastDates = dates;

    const daily: Record<string, unknown[]> = { time: dates };
    const dailyUnits: Record<string, string> = { time: 'iso8601' };
    for (const v of variables) {
      daily[v] = week.map((day, i) =>
        this.gaps.some((g) => g.variable === v && g.day === i + 1) ? null : DAILY_VARIABLES[v]!.pick(day),
      );
      dailyUnits[v] = DAILY_VARIABLES[v]!.unit;
    }

    send(res, 200, {
      latitude,
      longitude,
      generationtime_ms: 0.2,
      utc_offset_seconds: 0,
      timezone,
      timezone_abbreviation: timezone,
      elevation: 35,
      daily_units: dailyUnits,
      daily,
    });
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/** lower-case and strip accents so "zurich" finds "Zürich" */
function fold(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

export function todayIn(timeZone: string): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}

function consecutiveDates(start: string, count: number): string[] {
  const first = new Date(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(first);
    d.setUTCDate(first.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

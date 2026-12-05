import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { addDays, DayWeather, MILD_DRY_DAY, todayIn } from './weather';

/**
 * Stand-in for the Open-Meteo endpoints the API uses:
 *   geocoding  GET /v1/search?name=..   GET /v1/get?id=..
 *   forecast   GET /v1/forecast?latitude=..&longitude=..&daily=..
 *
 * Field names and the quirks worth copying (no `results` key on zero matches, `null`
 * for missing values, 400 + reason for bad requests) were checked against the live API.
 * It is not a full model of it - the @live scenario covers the drift risk.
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
  { kind: 'status'; status: number; reason?: string } | { kind: 'delay'; ms: number } | { kind: 'malformed' };

export interface RecordedRequest {
  path: string;
  params: URLSearchParams;
}

const DAILY_VARIABLES: Record<string, { unit: string; pick: (d: DayWeather) => number }> = {
  weather_code: { unit: 'wmo code', pick: (d) => d.weatherCode },
  temperature_2m_max: { unit: '°C', pick: (d) => d.maxTemp },
  temperature_2m_min: { unit: '°C', pick: (d) => d.minTemp },
  precipitation_sum: { unit: 'mm', pick: (d) => d.precipitation },
  snowfall_sum: { unit: 'cm', pick: (d) => d.snowfall },
  wind_speed_10m_max: { unit: 'km/h', pick: (d) => d.wind },
  wind_gusts_10m_max: { unit: 'km/h', pick: (d) => d.gusts },
};

export class OpenMeteoStub {
  readonly requests: RecordedRequest[] = [];

  private server?: Server;
  private places: GeoPlace[] = [];
  private forecasts = new Map<number, DayWeather[]>();
  private faults: { geocoding?: Fault; forecast?: Fault } = {};
  private forecastDaysCap?: number;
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
    this.places = [];
    this.forecasts.clear();
    this.faults = {};
    this.forecastDaysCap = undefined;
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

  placeWithId(id: number): GeoPlace | undefined {
    return this.places.find((p) => p.id === id);
  }

  /** a shorter list than 7 repeats its last day; places without a forecast get a mild, dry week */
  setForecast(placeId: number, days: DayWeather[]): void {
    this.forecasts.set(placeId, days);
  }

  failGeocoding(fault: Fault): void {
    this.faults.geocoding = fault;
  }

  failForecast(fault: Fault): void {
    this.faults.forecast = fault;
  }

  /** return fewer days than were asked for */
  truncateForecast(days: number): void {
    this.forecastDaysCap = days;
  }

  /** send `null` for one variable on one day (1-based), as Open-Meteo does for missing data */
  dropValue(day: number, variable: string): void {
    if (!(variable in DAILY_VARIABLES)) throw new Error(`Unknown daily variable ${variable}`);
    this.gaps.push({ day, variable });
  }

  requestsTo(...paths: string[]): RecordedRequest[] {
    return this.requests.filter((r) => paths.includes(r.path));
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://stub');
    this.requests.push({ path: url.pathname, params: url.searchParams });

    const fault = url.pathname === '/v1/forecast' ? this.faults.forecast : this.faults.geocoding;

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
          return this.forecast(url.searchParams, res);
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
    const results =
      name.length < 2
        ? []
        : this.places
            .filter((p) => fold(p.name).startsWith(name))
            .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))
            .slice(0, count);

    send(res, 200, results.length ? { results, generationtime_ms: 0.5 } : { generationtime_ms: 0.5 });
  }

  private getById(params: URLSearchParams, res: ServerResponse): void {
    const place = this.places.find((p) => p.id === Number(params.get('id')));
    if (!place) return send(res, 400, { reason: 'Location ID not found.', error: true });
    send(res, 200, place);
  }

  private forecast(params: URLSearchParams, res: ServerResponse): void {
    const latitude = Number(params.get('latitude'));
    const longitude = Number(params.get('longitude'));
    if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
      return send(res, 400, { error: true, reason: 'Latitude and longitude must be numbers' });
    }

    // The stub only models metric daily data. Refuse anything else rather than quietly
    // answering in the wrong units, which the real API would honour.
    const unmodelled = [...params.keys()].find(
      (k) => k.endsWith('_unit') || ['past_days', 'models', 'hourly', 'current'].includes(k),
    );
    if (unmodelled) {
      return send(res, 400, { error: true, reason: `Stub does not model "${unmodelled}"` });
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

    const dates = requestedDates(params, timezone).slice(0, this.forecastDaysCap);
    const configured = (place && this.forecasts.get(place.id)) ?? [MILD_DRY_DAY];
    const week = dates.map((_, i) => configured[i] ?? configured.at(-1)!);

    const daily: Record<string, unknown[]> = { time: dates };
    const dailyUnits: Record<string, string> = { time: 'iso8601' };
    for (const v of variables) {
      const isGap = (i: number) => this.gaps.some((g) => g.variable === v && g.day === i + 1);
      daily[v] = week.map((day, i) => (isGap(i) ? null : DAILY_VARIABLES[v]!.pick(day)));
      dailyUnits[v] = DAILY_VARIABLES[v]!.unit;
    }

    send(res, 200, {
      latitude,
      longitude,
      generationtime_ms: 0.2,
      utc_offset_seconds: utcOffsetSeconds(timezone),
      timezone,
      timezone_abbreviation: tzAbbreviation(timezone),
      elevation: 35,
      daily_units: dailyUnits,
      daily,
    });
  }
}

/** either forecast_days (default 7, from today) or an explicit start_date/end_date range */
function requestedDates(params: URLSearchParams, timezone: string): string[] {
  const start = params.get('start_date');
  const end = params.get('end_date');
  if (start && end) {
    const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
    return Array.from({ length: days }, (_, i) => addDays(start, i));
  }
  const today = todayIn(timezone);
  return Array.from({ length: Number(params.get('forecast_days') ?? 7) }, (_, i) => addDays(today, i));
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/** lower-case and strip accents, so "zurich" finds "Zürich" like the real API */
function fold(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

function tzAbbreviation(timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' }).formatToParts();
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
}

function utcOffsetSeconds(timeZone: string): number {
  const now = new Date();
  const local = new Date(now.toLocaleString('en-US', { timeZone }));
  const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));
  return Math.round((local.getTime() - utc.getTime()) / 1000);
}

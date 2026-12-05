import Ajv, { JSONSchemaType } from 'ajv';
import addFormats from 'ajv-formats';

// Response contract for the Activity Ranking API v1. README.md has the prose version.

export const ACTIVITIES = ['SKIING', 'SURFING', 'OUTDOOR_SIGHTSEEING', 'INDOOR_SIGHTSEEING'] as const;
export const SUITABILITY = ['EXCELLENT', 'GOOD', 'FAIR', 'POOR'] as const;

export type Activity = (typeof ACTIVITIES)[number];
export type Suitability = (typeof SUITABILITY)[number];

export const MAX_SUGGESTIONS = 5;

/** score (integer 0-100) to label, lower bound inclusive */
export function suitabilityFor(score: number): Suitability {
  if (score >= 75) return 'EXCELLENT';
  if (score >= 50) return 'GOOD';
  if (score >= 25) return 'FAIR';
  return 'POOR';
}

export interface Location {
  id: number;
  name: string;
  region?: string;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

export const locationLabel = (l: Pick<Location, 'name' | 'country'>) => `${l.name}, ${l.country}`;

export interface LocationSearchResponse {
  query: string;
  results: Location[];
}

export interface Ranking {
  rank: number;
  activity: Activity;
  score: number;
  suitability: Suitability;
  reasons: string[];
}

export interface DayRankings {
  date: string;
  rankings: Ranking[];
}

export interface ActivityRankingsResponse {
  location: Location;
  alternatives: Location[];
  generatedAt: string;
  forecastDays: number;
  days: DayRankings[];
}

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    candidates?: Location[];
  };
}

const location: JSONSchemaType<Location> = {
  type: 'object',
  required: ['id', 'name', 'country', 'countryCode', 'latitude', 'longitude', 'timezone'],
  properties: {
    id: { type: 'integer' },
    name: { type: 'string', minLength: 1 },
    region: { type: 'string', nullable: true },
    country: { type: 'string', minLength: 1 },
    countryCode: { type: 'string', pattern: '^[A-Z]{2}$' },
    latitude: { type: 'number', minimum: -90, maximum: 90 },
    longitude: { type: 'number', minimum: -180, maximum: 180 },
    timezone: { type: 'string', minLength: 1 },
  },
};

const locationSearch: JSONSchemaType<LocationSearchResponse> = {
  type: 'object',
  required: ['query', 'results'],
  properties: {
    query: { type: 'string' },
    results: { type: 'array', items: location, maxItems: MAX_SUGGESTIONS },
  },
};

const activityRankings: JSONSchemaType<ActivityRankingsResponse> = {
  type: 'object',
  required: ['location', 'alternatives', 'generatedAt', 'forecastDays', 'days'],
  properties: {
    location,
    alternatives: { type: 'array', items: location },
    generatedAt: { type: 'string', format: 'date-time' },
    forecastDays: { type: 'integer', const: 7 },
    days: {
      type: 'array',
      minItems: 7,
      maxItems: 7,
      items: {
        type: 'object',
        required: ['date', 'rankings'],
        properties: {
          date: { type: 'string', format: 'date' },
          rankings: {
            type: 'array',
            minItems: 4,
            maxItems: 4,
            items: {
              type: 'object',
              required: ['rank', 'activity', 'score', 'suitability', 'reasons'],
              properties: {
                rank: { type: 'integer', minimum: 1, maximum: 4 },
                activity: { type: 'string', enum: [...ACTIVITIES] },
                score: { type: 'integer', minimum: 0, maximum: 100 },
                suitability: { type: 'string', enum: [...SUITABILITY] },
                reasons: { type: 'array', minItems: 1, items: { type: 'string', minLength: 3 } },
              },
            },
          },
        },
      },
    },
  },
};

const error: JSONSchemaType<ErrorResponse> = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string', pattern: '^[A-Z_]+$' },
        message: { type: 'string', minLength: 1 },
        candidates: { type: 'array', items: location, nullable: true },
      },
    },
  },
};

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

// keyed by the names the Gherkin uses
const validators = {
  'location search': ajv.compile(locationSearch),
  'activity rankings': ajv.compile(activityRankings),
  error: ajv.compile(error),
};

/** returns a readable list of violations, empty when the body is valid */
export function validate(name: string, body: unknown): string[] {
  const validator = validators[name as keyof typeof validators];
  if (!validator) throw new Error(`No schema called "${name}". Known: ${Object.keys(validators).join(', ')}`);
  if (validator(body)) return [];
  return (validator.errors ?? []).map((e) => `${e.instancePath || '(root)'} ${e.message}`);
}

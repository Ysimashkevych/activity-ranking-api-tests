import Ajv, { JSONSchemaType } from 'ajv';
import addFormats from 'ajv-formats';

// Response contract for the Activity Ranking API v1. README.md has the prose version.

export const ACTIVITIES = ['SKIING', 'SURFING', 'OUTDOOR_SIGHTSEEING', 'INDOOR_SIGHTSEEING'] as const;
export const SUITABILITY = ['EXCELLENT', 'GOOD', 'FAIR', 'POOR'] as const;

export type Activity = (typeof ACTIVITIES)[number];
export type Suitability = (typeof SUITABILITY)[number];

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
    results: { type: 'array', items: location, maxItems: 10 },
  },
};

const activityRankings: JSONSchemaType<ActivityRankingsResponse> = {
  type: 'object',
  required: ['location', 'generatedAt', 'forecastDays', 'days'],
  properties: {
    location,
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
                score: { type: 'number', minimum: 0, maximum: 100 },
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

const validators = {
  locationSearch: ajv.compile(locationSearch),
  activityRankings: ajv.compile(activityRankings),
  error: ajv.compile(error),
};

export type SchemaName = keyof typeof validators;

/** returns a readable list of violations, empty when the body is valid */
export function validate(name: string, body: unknown): string[] {
  const validator = validators[name as SchemaName];
  if (!validator) throw new Error(`No schema called "${name}". Known: ${Object.keys(validators).join(', ')}`);
  if (validator(body)) return [];
  return (validator.errors ?? []).map((e) => `${e.instancePath || '(root)'} ${e.message}`);
}

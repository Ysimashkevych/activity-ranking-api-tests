import { existsSync } from 'node:fs';

// optional local settings (see .env.example); variables already set in the shell win
if (existsSync('.env')) process.loadEnvFile('.env');

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

export const config = {
  apiBaseUrl: process.env.API_BASE_URL ?? 'http://localhost:3000',
  stubPort: numberFromEnv('OPEN_METEO_STUB_PORT', 4010),
  // must be longer than the API's own upstream timeout (assumed 10s)
  requestTimeoutMs: numberFromEnv('REQUEST_TIMEOUT_MS', 20_000),
  useRealOpenMeteo: process.env.SUT_USES_REAL_OPEN_METEO === 'true',
  liveGeocodingUrl: 'https://geocoding-api.open-meteo.com',
};

export const config = {
  apiBaseUrl: process.env.API_BASE_URL ?? 'http://localhost:3000',
  stubPort: Number(process.env.OPEN_METEO_STUB_PORT ?? 4010),
  // must be longer than the API's own upstream timeout (assumed 10s)
  requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS ?? 20_000),
  useRealOpenMeteo: process.env.SUT_USES_REAL_OPEN_METEO === 'true',
};

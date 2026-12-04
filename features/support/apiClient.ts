import { config } from './config';

export interface ApiResponse {
  status: number;
  headers: Headers;
  body: unknown;
  rawBody: string;
  elapsedMs: number;
}

export class SutUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SutUnavailableError';
    // the stack trace adds nothing here and buries the message 52 times over
    this.stack = `${this.name}: ${message}`;
  }
}

export async function apiGet(path: string, query: Record<string, string> = {}): Promise<ApiResponse> {
  const url = new URL(path, config.apiBaseUrl);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);

  const started = performance.now();
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(config.requestTimeoutMs),
    });
  } catch (err) {
    throw explain(err, url);
  }
  const rawBody = await res.text();
  const elapsedMs = performance.now() - started;

  let body: unknown = undefined;
  try {
    body = rawBody ? JSON.parse(rawBody) : undefined;
  } catch {
    // leave body undefined; the schema / content-type steps will report it
  }
  return { status: res.status, headers: res.headers, body, rawBody, elapsedMs };
}

// fetch() errors are notoriously unhelpful ("fetch failed"), so say what actually went wrong
function explain(err: unknown, url: URL): Error {
  const cause = (err as { cause?: { code?: string } }).cause;
  if (cause?.code === 'ECONNREFUSED') {
    return new SutUnavailableError(
      `Activity Ranking API is not running at ${config.apiBaseUrl} (GET ${url.pathname}${url.search}).\n` +
        `This suite is written ahead of the implementation, so this is the expected red state.\n` +
        `Start the API with GEOCODING_BASE_URL and FORECAST_BASE_URL pointing at the Open-Meteo stub, ` +
        `or set API_BASE_URL.`,
    );
  }
  if ((err as Error).name === 'TimeoutError') {
    return new Error(`No response from ${url} within ${config.requestTimeoutMs}ms`);
  }
  return err as Error;
}

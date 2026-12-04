# Activity Ranking API: spec-first BDD suite

Acceptance tests for the Activity Ranking API, written before the API exists. A user picks a city or
town and gets Skiing, Surfing, Outdoor sightseeing and Indoor sightseeing ranked for each of the next
7 days, based on the Open-Meteo forecast.

Stack: Cucumber.js 13, TypeScript, `node:assert`, Ajv for the JSON contract, Node's built-in `fetch`
and `http` for the client and the Open-Meteo stub. No test framework beyond Cucumber; I didn't need one.

```
npm ci
npm test            # full suite, red until the API exists
npm run test:smoke  # @smoke only
npm run test:dry    # checks every Gherkin step is bound to code (passes)
npm run typecheck && npm run lint
```

HTML/JSON reports go to `reports/`.

## Approach

- **Behaviour first, from the user's point of view.** The feature files describe what a front end
  needs: suggestions while typing, telling two Londons apart, a ranked list it can render as is,
  and errors it can act on (show candidates, say "try again later").
- **Own the dependency.** Open-Meteo is replaced by a local stub during the run. That way scenarios
  choose the weather ("heavy snow, -4°C") and can inject failures, and I can check what the API
  actually asked Open-Meteo for. See [Open-Meteo](#how-open-meteo-is-handled).
- **Assert behaviour, not the algorithm.** Nobody has decided on a scoring formula yet, so the
  weather scenarios check _which activity comes out on top_ and that the obviously bad option is
  rated `POOR`. They don't check exact scores or the order of the middle of the table.
- **A useful red state.** With no API running, every scenario fails at the first `When` with:

  ```
  SutUnavailableError: Activity Ranking API is not running at http://localhost:3000 (GET /api/v1/locations?query=Paris).
  This suite is written ahead of the implementation, so this is the expected red state.
  ```

  Once an API is running, failures point at the broken part of the contract (wrong status, schema
  violations listed per field, or the actual ranking table for the day that failed).

Before submitting, I ran the suite against a quick throwaway implementation (not in this repo) to
make sure the steps go green when the behaviour is right and red when it isn't. That's how I found
that "X should be ranked last" was too strict, see the commit history.

## Layout

```
features/
  location_search.feature        partial/fuzzy search, validation, result cap
  activity_ranking.feature       response shape, ordering, weather-driven outcomes, reasons
  input_validation.feature       choosing the place: id vs city, ambiguous/unknown names, bad input
  forecast_integration.feature   what we send to Open-Meteo, how its failures are surfaced
  step_definitions/              one file per area
  support/
    openMeteoStub.ts             the Open-Meteo stand-in (geocoding + forecast)
    schemas.ts                   the response contract as JSON Schema + TS types
    apiClient.ts, world.ts, hooks.ts, config.ts, weather.ts
fixtures/open-meteo/             larger geocoding fixtures (the small ones live in the Gherkin tables)
```

Tags: `@smoke`, `@locations`, `@rankings`, `@validation`, `@open-meteo`, `@nfr`, `@live`
(excluded by default).

## The API contract I tested against

JSON over HTTP, versioned under `/api/v1`. All errors look like
`{ "error": { "code": "UPPER_SNAKE", "message": "human readable" } }`.

### `GET /api/v1/locations?query={text}`

Type-ahead search. Case-insensitive, accent-insensitive (`zurich` finds `Zürich`), trims whitespace,
matches on prefix, puts more populous places first, returns at most 10.

```json
{
  "query": "Lond",
  "results": [
    {
      "id": 2643743,
      "name": "London",
      "region": "England",
      "country": "United Kingdom",
      "countryCode": "GB",
      "latitude": 51.50853,
      "longitude": -0.12574,
      "timezone": "Europe/London"
    }
  ]
}
```

| Case                        | Response                                         |
| --------------------------- | ------------------------------------------------ |
| no matches                  | `200` with `results: []` (not an error for a UI) |
| missing, blank or < 2 chars | `400 INVALID_QUERY`, Open-Meteo not called       |
| geocoding provider failing  | `502 UPSTREAM_ERROR`                             |

`id` is the Open-Meteo (GeoNames) id, so it's stable and can be passed straight to the rankings
endpoint.

### `GET /api/v1/activity-rankings?locationId={id}` or `?city={name}`

`locationId` is what the UI sends after the user picks a suggestion. `city` is there for deep links
and other clients. If both are sent, `locationId` wins.

```json
{
  "location": { "id": 2643743, "name": "London", "country": "United Kingdom", "...": "..." },
  "generatedAt": "2026-12-04T09:15:00Z",
  "forecastDays": 7,
  "days": [
    {
      "date": "2026-12-04",
      "rankings": [
        {
          "rank": 1,
          "activity": "OUTDOOR_SIGHTSEEING",
          "score": 82,
          "suitability": "EXCELLENT",
          "reasons": ["Clear skies and 22°C", "Light wind"]
        },
        { "rank": 2, "activity": "INDOOR_SIGHTSEEING", "...": "..." },
        { "rank": 3, "activity": "SURFING", "...": "..." },
        {
          "rank": 4,
          "activity": "SKIING",
          "score": 3,
          "suitability": "POOR",
          "reasons": ["No snow expected"]
        }
      ]
    }
  ]
}
```

- Exactly 7 consecutive days, starting from today **in the location's timezone**, matching the
  dates Open-Meteo returned.
- Each day has all four activities exactly once, ranks 1 to 4 with no ties, sorted by rank, so the
  UI can render the array as is.
- `score` is 0 to 100. `suitability` is a band derived from it: `EXCELLENT` 75+, `GOOD` 50-74, `FAIR`
  25-49, `POOR` 0-24. A front end can show the label without knowing the scale.
- `reasons` has at least one plain-English string that quotes real figures ("22°C", "25cm of
  snow"), with no raw WMO codes or Open-Meteo field names.

| Case                                               | Response                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------- |
| neither param                                      | `400 MISSING_LOCATION`                                                |
| `city` < 2 chars, > 200 chars, or markup           | `400 INVALID_CITY`                                                    |
| `locationId` not a positive integer                | `400 INVALID_LOCATION_ID`                                             |
| unknown city / id                                  | `404 LOCATION_NOT_FOUND`                                              |
| `city` matches more than one place (incl. partial) | `409 AMBIGUOUS_LOCATION` with `error.candidates[]` (location objects) |
| Open-Meteo error, bad JSON, fewer than 7 days      | `502 UPSTREAM_ERROR`                                                  |
| Open-Meteo slower than 10s                         | `504 UPSTREAM_TIMEOUT`                                                |

The 409 is the main UX decision here. Showing London, Ontario's weather to someone in London, UK is
worse than asking them which one they mean, so a city name that isn't unique is never guessed.

### Ranking rules assumed by the scenarios

These are deliberately coarse:

| Weather                            | Ranked first        | Must be `POOR`               |
| ---------------------------------- | ------------------- | ---------------------------- |
| heavy snow, sub-zero               | Skiing              | Surfing                      |
| clear sky, ~22°C, light wind       | Outdoor sightseeing | Skiing                       |
| heavy rain, strong gusts           | Indoor sightseeing  | Outdoor sightseeing          |
| dry, 17°C, 30+ km/h wind (coastal) | Surfing             | Skiing                       |
| thunderstorm                       | Indoor sightseeing  | Surfing, Outdoor sightseeing |
| any day with no snow               | -                   | Skiing                       |

Plus: each day is ranked on its own weather, so a mixed week gives a different winner per day.

## How Open-Meteo is handled

The API is assumed to take its upstream URLs from config (`GEOCODING_BASE_URL`,
`FORECAST_BASE_URL`). For this suite they point at `http://127.0.0.1:4010`, which is a small
`node:http` server started in `BeforeAll` and reset before every scenario.

The stub mirrors the real endpoints and response shapes: `/v1/search`, `/v1/get`, `/v1/forecast`.
That includes details an implementation might trip over. When nothing matches, there is no `results`
key at all. Missing values come back as `null`. An unknown `daily` variable gets a `400`. Dates are
generated relative to "today" in the requested timezone, the same way the real API does it.

So scenarios can:

- set the weather per place, either one row for the whole week or a row per day, straight from a
  Gherkin table
- inject faults: HTTP 4xx/5xx, a 15s delay, truncated JSON, only 5 days, a `null` value on a given day
- assert on the outgoing request: coordinates, `forecast_days=7`, the timezone, the daily variables
  needed for ranking, and that units aren't switched away from metric

Why not hit the real Open-Meteo? Live weather can't be controlled, so "heavy snow → skiing first"
couldn't be tested, failure handling couldn't be exercised, and runs would be flaky and
rate-limited. There's one `@live` smoke scenario (`npm run test:live`) for when the API is
pointed at the real service (`SUT_USES_REAL_OPEN_METEO=true`). It's skipped otherwise.

Why a hand-rolled stub and not WireMock/Mockttp/nock? nock only works in-process, and this API will
run as a separate process. WireMock means Docker or Java. Mockttp would have been fine, but the
stub is under 300 lines, has no dependencies, and generating responses from a weather row was
easier to express in code than as a pile of mapping files.

## Configuration

| Variable                   | Default                 | Purpose                                      |
| -------------------------- | ----------------------- | -------------------------------------------- |
| `API_BASE_URL`             | `http://localhost:3000` | where the API under test runs                |
| `OPEN_METEO_STUB_PORT`     | `4010`                  | port for the stub                            |
| `REQUEST_TIMEOUT_MS`       | `20000`                 | client-side timeout (> the API's 10s)        |
| `SUT_USES_REAL_OPEN_METEO` | unset                   | set to `true` to enable the `@live` scenario |

## Trade-offs and omissions

- **Surfing without wave data.** The forecast API has no swell. I used wind speed as a stand-in so the
  scenarios stay within the ticket's "uses Open-Meteo forecast" scope. The obvious next step is the
  Open-Meteo Marine API (wave height and period) plus a "this place isn't near the coast" rule.
  Right now a landlocked town can rank surfing highly on a windy day. Same idea for skiing: no
  elevation or snow-depth check, only snowfall and temperature.
- **No exact scores**, on purpose (see Approach). Once the product team agrees thresholds, a small
  table-driven `@scoring` feature could pin them down.
- **Contract lives in the tests.** `support/schemas.ts` is the single source of truth here. On a real
  team I'd write it as an OpenAPI spec, generate types/validators from it, and add provider-side
  contract tests (e.g. Pact) for the front end.
- **Not covered:** auth, rate limiting, caching (forecasts change hourly, so a short cache with
  `Cache-Control` makes sense), localisation of reasons, units preference (°F/mph), CORS, and
  performance beyond one `@nfr` "under 2 seconds" check. A k6 run would be the right tool for
  load.
- **Stub drift.** The stub copies Open-Meteo's shapes as of when I wrote it. The `@live` smoke
  scenario, run on a schedule, is what catches drift. A recorded-response check against the real
  API would be better.
- **Single process, serial run.** The stub is shared, so scenarios can't run in parallel as they
  stand. Making the stub per-worker (port per worker) would allow `--parallel`.
- **The timeout scenario takes about 10s** by design (waits for the API's own upstream timeout). It's
  the slowest test by far. If that hurts, the API could make the upstream timeout configurable.

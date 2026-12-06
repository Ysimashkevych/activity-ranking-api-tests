# Activity Ranking API: BDD acceptance tests

Spec-first acceptance tests for an API that doesn't exist yet. A user picks a city or town and gets
Skiing, Surfing, Outdoor sightseeing and Indoor sightseeing ranked for each of the next 7 days, based
on the Open-Meteo forecast.

Cucumber.js + TypeScript, Ajv for the response contract, and a local stub in place of Open-Meteo.

## Setup

1. Install Node 24 (`.nvmrc` pins it, so `nvm use` works).
2. `npm ci`
3. Optional: `cp .env.example .env` and change what you need. No config file is required, because
   every setting has a default. Variables set in the shell override `.env`.

| Setting                    | Default                 | What it's for                                   |
| -------------------------- | ----------------------- | ----------------------------------------------- |
| `API_BASE_URL`             | `http://localhost:3000` | Where the API under test runs                   |
| `OPEN_METEO_STUB_PORT`     | `4010`                  | Port of the Open-Meteo stub the suite starts    |
| `REQUEST_TIMEOUT_MS`       | `20000`                 | How long to wait per request; keep it above 10s |
| `SUT_USES_REAL_OPEN_METEO` | `false`                 | Set to `true` for `npm run test:live` only      |

The API under test is configured on its side, not here. Start it with `GEOCODING_BASE_URL` and
`FORECAST_BASE_URL` both set to `http://127.0.0.1:4010` (the stub) and forecast caching off, because
scenarios give the same place different weather.

## Running the tests

```
npm test                 # red: there's no API yet
npm run test:smoke       # just the @smoke scenarios
npm run test:dry         # every Gherkin step is bound to code
npm run typecheck && npm run lint
```

Without an API, every scenario fails on its first request with
`SutUnavailableError: Activity Ranking API is not running at http://localhost:3000`. That's the
expected red state. It stays red by default on purpose: the API it specifies doesn't exist yet, and
defaulting to the reference API below would hide that. HTML and JSON reports go to `reports/`.

To see it green, start the reference API in a second terminal and run `npm test` again:

```
npm run reference-api
npm run mutants          # switches on one known bug at a time and checks each one is caught
```

To run the one live scenario against the real Open-Meteo, start the API pointed at the real
service, then:

```
SUT_USES_REAL_OPEN_METEO=true npm run test:live
```

## Approach

The brief doesn't name a client, so I assumed a web UI and started from what it calls and where
the integration could break. It needs suggestions
while the user types, a way to tell two Londons apart, rankings it can show without re-sorting, and
errors it can act on. Every scenario guards one of those. Where something is already covered
elsewhere and a failure would show up clearly, I didn't add another scenario for it.

The weather scenarios check which activity wins, which is clearly unsuitable, and that the winner's
reason quotes the number behind it. They don't pin exact scores, because nobody has agreed a scoring
formula yet. The rules every response must follow (7 days in the place's timezone, all four
activities ranked by score, labels matching the score bands, plain-language reasons) live in one
step, "the rankings should be well-formed".

**The contract.** The exact version is in `features/support/schemas.ts`.

- `GET /api/v1/locations?query=Lond` gives up to 5 suggestions in the provider's order. Under 2
  characters is `400`.
- `GET /api/v1/activity-rankings?locationId=2643743` is what the UI sends after a pick. `?city=London`
  also works, for deep links. If both are sent, `locationId` wins.
- 7 days, 4 activities a day, each with `rank`, `score` (0 to 100), `suitability` (`EXCELLENT` 75+,
  `GOOD` 50+, `FAIR` 25+, `POOR` below) and `reasons`.
- A city name with exact matches (ignoring case and accents) uses the most prominent place and
  returns the others as `alternatives`. Only partial matches is `409` with the candidates. No match
  is `404`.
- Errors are `{ "error": { "code", "message" } }`. Open-Meteo failures are `502`, a wait over 10
  seconds is `504`, and no provider detail leaks through.

**Open-Meteo.** I used a stub that emulates the service, plus one live scenario that checks the
normal case against the real service. That won't catch drift in error responses; a nightly run would
help. The stub copies quirks found by
checking the live service (no `results` key when nothing matches, `null` for missing values, `400`
for an unknown id). Scenarios use it to set any weather, inject failures (errors, timeouts, broken JSON,
short forecasts) and check what the API asked for. It refuses non-metric units, so an API can't pass
here and then get Fahrenheit in production.

**Testing the tests.** A red suite proves nothing on its own. `tools/reference-api` is a small
throwaway implementation of the contract, not the product. CI runs the suite against it, and
`npm run mutants` switches on 28 known bugs one at a time (wrong timezone, leaked provider URLs,
`null` in reasons, ranks out of score order and so on) and fails if any of them gets through. The
last run is in [RESULTS.md](RESULTS.md). The reference API and the bugs come from the same side as
the tests, so this shows the suite catches the bugs I thought of, not that it's complete. With a
real team I'd replace it with contract tests against the real implementation.

## Trade-offs and what I left out

- Skiing is judged on snowfall. Temperature and snow depth aren't tested.
- Search matching and ordering belong to Open-Meteo, so I only check that we pass them through.
- Out of scope: auth, caching, rate limits, localisation and load (k6, not Cucumber).

With more time I'd add more unit-level tests around the weather-to-score mapping, to cover many more
combinations than Gherkin should. I'd also add an OpenAPI spec both sides generate from, Pact with the
front end, and the live scenario on a nightly schedule.

## Open questions for the product owner

I'd ask these before building. Each one says what the suite assumes for now.

1. **What does "ranking" mean?** I rank the four activities for each of the 7 days. It could also
   mean one ranking for the whole week, or the best day for each activity ("when should I ski?").
   The per-day data serves both; the other reading would add a weekly summary to the response.
2. **Does "the next 7 days" include today?** I assume it does, in the place's local time.
3. **Who owns the scoring formula and the score bands?** The suite pins only clear winners and the
   75/50/25 bands, so the formula can change without rewriting the spec.
4. **Should surfing be realistic?** Without wave data, an inland town can rank well for surfing on a
   windy day. The Open-Meteo Marine API plus a coast check would fix it.
5. **What if a city name only partially matches one place?** `?city=Chamon` returns `409` rather
   than guessing Chamonix. Safer, but less friendly.
6. **What if a `locationId` is invalid but a `city` is also sent?** I'd return `400` rather than fall
   back to the city, but it isn't tested yet.
7. **What should a missing value do?** I treat it as unknown: without a snowfall figure, skiing can't
   be rated `EXCELLENT`. Filling the gap or failing the day are the alternatives.
8. **Are my numbers right?** The 5-suggestion cap, the 2-character minimum and the 10-second timeout
   are mine. The 2-character minimum blocks a few real places, such as "Å" in Norway.

## How I used AI

I used AI pretty much everywhere, the way I expect to use it day to day. My part was deciding what
the suite should check and judging each scenario and decision by the value it adds. Some of what I
changed or rejected:

- "X is ranked last" became "X is rated POOR". The worst activity in heavy snow is a matter of
  opinion, so the old check was testing an algorithm, not behaviour.
- Reason checks looked for keywords, and "snow" matched "No snow expected". They now check figures.
- The first city-name rule broke `?city=Paris` against the live API, so it was redesigned.
- The suite went from 52 scenarios to 38. Every planted bug added afterwards is still caught.

Claude Code, an AI coding agent, drafted most of the code from the brief and my direction: the
scenarios, the step definitions, the stub, the reference API and earlier versions of this README.
Most commits were made by the agent.

I didn't take the agent's word that the tests work. I set up separate AI review rounds, chose what
each one looked for (assertions that really fail, short Gherkin, scope chosen by risk), and decided
which findings to act on. In later rounds the reviewers tried to slip their own bugs past the suite.
Left alone, the drafting agent wrote more scenarios than needed and some assertions that passed
against the stub rather than the API; the review passes caught those. CI and `npm run mutants` are
the evidence, not anyone's say-so.

# Activity Ranking API: spec-first BDD suite

Acceptance tests for an API that doesn't exist yet. A user picks a city or town and gets Skiing,
Surfing, Outdoor sightseeing and Indoor sightseeing ranked for each of the next 7 days, based on the
Open-Meteo forecast.

Cucumber.js + TypeScript, `node:assert`, Ajv for the response contract, and a local stub in place of
Open-Meteo.

```
npm ci
npm test               # red: no API yet
npm run test:dry       # every Gherkin step is bound to code
npm run typecheck && npm run lint

npm run reference-api  # in a second terminal, then `npm test` again: all green
npm run mutants        # checks the suite itself, see "How I know the suite works"
```

Without an API, every scenario fails at its first request with
`SutUnavailableError: Activity Ranking API is not running at http://localhost:3000`. Against an API
that gets something wrong, the failure names the rule. For example, here an implementation ranks
every day on day 1's weather:

```
Each day is ranked on its own weather
  AssertionError: Day 2 (2026-12-06): 1. SKIING (90), 2. INDOOR_SIGHTSEEING (88), 3. SURFING (10),
  4. OUTDOOR_SIGHTSEEING (8)
```

To run against a real implementation, start it on port 3000 (or set `API_BASE_URL`), with
`GEOCODING_BASE_URL` and `FORECAST_BASE_URL` both set to `http://127.0.0.1:4010`. That's the stub,
which the suite starts itself. Forecast caching has to be off in that mode, because scenarios give
the same place different weather.

## Approach

I started from what the front end needs: suggestions while the user types, a way to tell two
Londons apart, rankings it can render without re-sorting, and errors it can act on.

The weather scenarios assert which activity wins and which is clearly unsuitable, not exact scores.
Nobody has agreed a scoring formula, and a spec that pins one gets rewritten every time it's tuned.
The rules every response has to follow, whatever the weather, sit in one step ("the rankings should
be well-formed"), which runs after every weather scenario.

Open-Meteo is replaced by a stub. Live weather can't produce "heavy snow" on demand, and it can't be
made to fail.

## API contract

JSON under `/api/v1`. Errors are always `{ "error": { "code": "UPPER_SNAKE", "message": "..." } }`.
`features/support/schemas.ts` is the exact version of this section.

**`GET /locations?query=Lond`** returns
`{ query, results: [{ id, name, region, country, countryCode, latitude, longitude, timezone }] }`.

- At most 5 suggestions, in the provider's order.
- No match is `200` with an empty list.
- Fewer than 2 characters is `400 INVALID_QUERY`.

**`GET /activity-rankings?locationId=2643743`** is what the UI sends after a pick. `?city=London` is
for deep links and other clients. If both are sent, `locationId` wins.

```json
{
  "location": { "id": 2643743, "name": "London", "country": "United Kingdom", "timezone": "Europe/London" },
  "alternatives": [{ "id": 6058560, "name": "London", "country": "Canada" }],
  "generatedAt": "2026-12-05T09:15:00Z",
  "forecastDays": 7,
  "days": [
    {
      "date": "2026-12-05",
      "rankings": [
        {
          "rank": 1,
          "activity": "INDOOR_SIGHTSEEING",
          "score": 81,
          "suitability": "EXCELLENT",
          "reasons": ["Heavy rain, 32mm"]
        },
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

(Location objects are trimmed here.)

Rules for every response:

- 7 days, starting today in the location's timezone.
- All four activities each day, ranked 1 to 4 by score.
- `score` is an integer from 0 to 100. `suitability` comes from the score: `EXCELLENT` 75+, `GOOD`
  50+, `FAIR` 25+, `POOR` below.
- Reasons are plain language, with no `null` and no raw field names.
- The winner's reason quotes the figure that decided it ("25cm", "22°C").

How `city` is resolved:

- If places have that exact name, ignoring case and accents, the most prominent one is used and the
  rest come back as `alternatives`.
- If there are only partial matches, the response is `409 AMBIGUOUS_LOCATION` with
  `error.candidates`.
- If nothing matches, the response is `404 LOCATION_NOT_FOUND`.

I first had "any non-unique name is a 409". Live Open-Meteo returns several places for "Paris" (Paris,
Texas among them), so that rule would have broken `?city=Paris` in production.

Other errors:

- `400`: `MISSING_LOCATION`, `INVALID_CITY` or `INVALID_LOCATION_ID`.
- `502 UPSTREAM_ERROR`: any Open-Meteo failure, including a malformed body or a short forecast. These
  are never passed through as the client's fault, and never leak provider detail.
- `504 UPSTREAM_TIMEOUT`: Open-Meteo is slower than 10 seconds.

## Open-Meteo

The stub (`features/support/openMeteoStub.ts`) serves `/v1/search`, `/v1/get` and `/v1/forecast`.
It's started once per run and reset before each scenario.

It copies the live API's quirks, which I checked against the real thing:

- no `results` key when nothing matches
- `400 "Location ID not found."` for an unknown id
- `null` for missing values

It refuses non-metric units, so an API can't pass here and then get Fahrenheit from production. If
the API asks for real Open-Meteo data the stub doesn't serve yet (hourly, current, past days, other
daily variables), the scenario also reports a test setup gap, so it's clear the stub needs extending.

Scenarios set the weather from Gherkin tables, inject failures (error status, delay, truncated JSON,
too few days, a `null` value), and assert on what the API asked for.

I chose this over WireMock or nock. nock only works in-process, and the API will be its own process.
WireMock would mean Docker or Java for one stub.

A `@live` scenario (`npm run test:live`, with `SUT_USES_REAL_OPEN_METEO=true`) runs Paris end to end
against the real service. That partly covers drift between the stub and the real API.

## Assumptions I'd take to the product owner

- **Surfing** is judged on wind, because the forecast API has no wave data. A landlocked town can
  rank surfing well on a windy day. The fix is the Marine API plus a coast check.
- **Skiing** is judged on snowfall. Temperature, thaw, snow depth and elevation aren't tested.
- **A single partial match** (`?city=Chamon`) still returns 409 rather than guessing. That's
  arguable, and it's a product call.
- **My numbers:** the score bands, the 5-suggestion cap and the 10-second timeout are mine. The
  2-character minimum blocks a few real places ("Å", Norway).

## What I tested and what I left alone

I went after the ways a plausible implementation goes wrong while looking fine in a demo:

- the wrong place
- days cut at UTC midnight
- reasons that don't match the numbers
- `null` leaking into text
- provider errors blamed on the client, or exposed to it
- a hung request

Search matching, accent folding and ordering belong to Open-Meteo, so I only test that we pass them
through. Out of scope: exact scores, the middle of each day's ranking, auth, caching, rate limits,
localisation and load (k6, not Cucumber).

## How I know the suite works

A red suite proves nothing on its own. `tools/reference-api` is a deliberately minimal
implementation of the contract. It isn't the product, and its scoring is a placeholder. CI runs the
suite against it, and it has to pass.

`npm run mutants` then switches on one known bug at a time (24 of them) and fails if any bug gets
through. Each one is caught by the scenario written for it. Examples:

- suggestions re-sorted by name
- an outage reported as "not found"
- dates in the wrong timezone
- Fahrenheit sent to the provider
- provider URLs leaking into errors
- a missing value printed as "nullcm"

The bugs are mine, which is the obvious weakness: I won't think of the bugs I don't think of. That's
why the last two review rounds below were adversarial.

Two known gaps I accepted:

- Only the winner's reasons are checked for figures.
- Skiing's temperature rule is untested.

## How this was built, and the role AI played

The brief asks candidates to use AI, and this role is about judging AI output, so here is exactly
how this was made.

**Who wrote what.** Most of this repository was written by Claude Code, an AI coding agent, working
from the brief and my instructions:

- the feature files
- the step definitions
- the Open-Meteo stub
- the reference API and mutation runner
- this README

The commits are under my name, but the agent made most of them. Where this README says "I checked"
or "I chose", the agent usually did the checking or proposed the choice, and I accepted it.

**My part.** I set the goal and the constraints. I pointed the reviews at what the role cares about:
code to production standards, assertions that actually fail, Gherkin kept short, and scope chosen by
risk. The agent applied the review findings, and I signed off on the result.

**How the output was checked.** I didn't take the agent's word that the suite works:

- Three rounds of review by separate AI agents, each starting fresh with only the brief and the
  hiring criteria.
- In rounds 2 and 3, the reviewers wrote their own bugs into the reference API to try to get them
  past the suite.
- CI runs the suite against the reference API.
- `npm run mutants` checks that every known bug is caught.

The evidence is the CI run and the mutation results, not anyone's say-so, mine included.

**What the reviews changed:**

- "X should be ranked last" became "X should be rated POOR". The worst activity in heavy snow is a
  matter of opinion, so the old check was testing an algorithm, not behaviour.
- Reason checks looked for keywords, and "snow" matched "No snow expected". They now check figures.
- Search scenarios that were only exercising the stub's own matching were cut. The suite went from
  52 scenarios to 38, with more coverage than before.
- The first city-name rule turned out, against the live API, to break `?city=Paris`, so it was
  redesigned.
- The reviewers' own bugs found ten gaps in the suite, and found a bug in the reference API itself:
  a geocoding outage reported as "not found". Each now has a check and a row in `npm run mutants`.
- The first version of this README claimed the commit history showed a check had been done. It
  didn't, and a reviewer caught it. That claim is gone.

**What I'd watch for.** Agents are good at volume and bad at knowing what matters. Left alone, this
one wrote 52 scenarios when 38 cover more. It also wrote assertions that passed against the stub
rather than the API, and made one claim the history didn't support. Each of those was caught by
review, not by the agent itself.

## With more time

- An OpenAPI spec that both the API and these tests generate from, plus Pact for the front end.
- A stub per worker, so the suite can run with `--parallel`.
- The `@live` scenario on a nightly schedule.
- `npm run mutants` in CI when feature files change.

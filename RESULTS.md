# Planted-bug results

`npm run mutants` runs the suite once against the clean reference API (all 38 scenarios pass), then
once per planted bug. Each bug below is a plausible mistake an implementation could make. The run
fails if any bug gets through.

Last run: all 28 caught. Reproduce with `npm run mutants` (a few minutes, mostly the 15-second
timeout scenario).

| Bug                   | What it does                                                   | Caught by                                                                                                                     |
| --------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `no-trim`             | Search query sent to the provider with surrounding spaces      | Surrounding whitespace is trimmed before the provider is asked                                                                |
| `no-cap`              | More than 5 suggestions returned                               | The suggestion list is capped at 5 to keep the dropdown usable                                                                |
| `sort-by-name`        | Suggestions re-sorted alphabetically instead of provider order | A partial name returns every possible match, in the provider's order, with enough detail to tell them apart                   |
| `guess-partial`       | A partial city name guesses a place instead of returning 409   | A partial city name returns the candidates instead of guessing                                                                |
| `case-sensitive`      | City names matched case- and accent-sensitively                | City names are accepted however they're typed, including punctuation and accents                                              |
| `outage-as-not-found` | Geocoding outage on a location id reported as 404              | A geocoding outage is an upstream error, not "place not found"                                                                |
| `city-outage-404`     | Geocoding outage on a city name reported as 404                | A geocoding outage is an upstream error, not "place not found"; A failing geocoding provider is reported as an upstream error |
| `tz-utc`              | Location timezone reported as UTC                              | 5 scenarios                                                                                                                   |
| `utc-days`            | Forecast days cut at UTC midnight                              | The forecast is requested for the chosen place, for 7 days, in its local time                                                 |
| `units`               | Fahrenheit and mph requested from the provider                 | 9 scenarios                                                                                                                   |
| `units-alias`         | mph requested through the legacy windspeed_unit parameter      | 9 scenarios                                                                                                                   |
| `pass-through-400`    | Provider's 400 passed to the client as a 400                   | Open-Meteo errors are reported as upstream errors, without its internals                                                      |
| `leak-details`        | Forecast provider URL leaked in the error body                 | Open-Meteo errors are reported as upstream errors, without its internals                                                      |
| `geo-leak`            | Geocoding provider URL leaked in the error body                | A geocoding outage is an upstream error, not "place not found"; A failing geocoding provider is reported as an upstream error |
| `accept-short`        | A forecast with fewer than 7 days accepted                     | A forecast with fewer than 7 days is rejected rather than silently truncated                                                  |
| `no-timeout`          | No timeout on a slow provider                                  | A slow forecast provider times out instead of hanging the client                                                              |
| `vague-reasons`       | Winner's reason doesn't quote the figure behind it             | The best activity follows the weather; Each day is ranked on its own weather                                                  |
| `reasons-day0`        | Every day ranked on day 1's weather                            | Each day is ranked on its own weather; A missing value is treated as unknown, not filled in from another day                  |
| `null-unsafe`         | A missing value printed as "null" in a reason                  | A missing value is treated as unknown, not filled in from another day                                                         |
| `band-off`            | Suitability label doesn't match the score band                 | The best activity follows the weather; Each day is ranked on its own weather                                                  |
| `storm-raw-reason`    | Raw Open-Meteo field name in a reason                          | Thunderstorms make every outdoor activity poor                                                                                |
| `text-plain`          | JSON served as text/plain                                      | 23 scenarios                                                                                                                  |
| `fill-gaps`           | A missing value filled in from the previous day                | A missing value is treated as unknown, not filled in from another day                                                         |
| `city-first`          | City name used when a location id is also sent                 | A location id takes precedence over a city name                                                                               |
| `rank-order`          | Ranks not in score order                                       | 5 scenarios                                                                                                                   |
| `three-activities`    | A day with three activities instead of four                    | 5 scenarios                                                                                                                   |
| `score-overflow`      | Scores above 100                                               | 4 scenarios                                                                                                                   |
| `bad-generated-at`    | generatedAt not an ISO date-time                               | 5 scenarios                                                                                                                   |

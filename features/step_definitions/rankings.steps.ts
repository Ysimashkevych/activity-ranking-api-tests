import assert from 'node:assert/strict';
import { DataTable, Given, Then, When } from '@cucumber/cucumber';
import { apiGet } from '../support/apiClient';
import { config } from '../support/config';
import {
  Activity,
  ACTIVITIES,
  ActivityRankingsResponse,
  DayRankings,
  ErrorResponse,
  locationLabel,
  Ranking,
  suitabilityFor,
  validate,
} from '../support/schemas';
import { assertMatchesTable } from '../support/tableMatch';
import { addDays, dayFromRow, todayIn } from '../support/weather';
import { ApiWorld } from '../support/world';

const RANKINGS_PATH = '/api/v1/activity-rankings';

function rankingsOf(world: ApiWorld): DayRankings[] {
  const { status, rawBody } = world.response;
  assert.equal(status, 200, `Expected rankings but got HTTP ${status}: ${rawBody.slice(0, 300)}`);
  const { days } = world.json<ActivityRankingsResponse>();
  assert.ok(Array.isArray(days) && days.length > 0, `No "days" in response: ${rawBody.slice(0, 300)}`);
  return days;
}

function entryFor(day: DayRankings, activity: Activity): Ranking {
  const entry = day.rankings.find((r) => r.activity === activity);
  assert.ok(entry, `${day.date}: ${activity} missing from rankings`);
  return entry;
}

const summary = (day: DayRankings) =>
  day.rankings.map((r) => `${r.rank}. ${r.activity} (${r.score})`).join(', ');

// --- weather ------------------------------------------------------------------

Given('every day in {string} has this forecast:', function (this: ApiWorld, place: string, table: DataTable) {
  const [row] = table.hashes();
  this.openMeteo.setForecast(this.openMeteo.findPlace(place).id, [dayFromRow(row!)]);
});

Given('the forecast for {string} is:', function (this: ApiWorld, place: string, table: DataTable) {
  const rows = table.hashes();
  assert.equal(rows.length, 7, 'A weekly forecast table needs 7 rows');
  this.openMeteo.setForecast(this.openMeteo.findPlace(place).id, rows.map(dayFromRow));
});

// --- requests -----------------------------------------------------------------

// sends the location id, the way the UI does after the user picks a suggestion
When('I pick {string} and request its rankings', async function (this: ApiWorld, place: string) {
  const { id } = this.openMeteo.findPlace(place);
  this.response = await apiGet(RANKINGS_PATH, { locationId: String(id) });
});

When('I request the rankings by city name {string}', async function (this: ApiWorld, city: string) {
  this.response = await apiGet(RANKINGS_PATH, { city });
});

When('I request activity rankings with:', async function (this: ApiWorld, table: DataTable) {
  this.response = await apiGet(RANKINGS_PATH, table.rowsHash());
});

When('I request activity rankings with no parameters', async function (this: ApiWorld) {
  this.response = await apiGet(RANKINGS_PATH);
});

// --- the response as a whole ----------------------------------------------------

// live only: proves the API really used Open-Meteo, by asking it directly for the same place
Then(
  'the rankings should be for the place Open-Meteo lists first for {string}',
  async function (this: ApiWorld, name: string) {
    rankingsOf(this);
    const url = `${config.liveGeocodingUrl}/v1/search?name=${encodeURIComponent(name)}&count=1`;
    const res = await fetch(url);
    assert.ok(res.ok, `Open-Meteo geocoding answered ${res.status}, can't check the place`);
    const { results } = (await res.json()) as { results?: { id: number; name: string; country: string }[] };
    const first = results?.[0];
    assert.ok(first, `Open-Meteo returned no place for "${name}"`);
    const { location } = this.json<ActivityRankingsResponse>();
    assert.equal(
      location.id,
      first.id,
      `API picked ${location.name}, ${location.country}; Open-Meteo lists ${first.name}, ${first.country} first`,
    );
  },
);

Then('the rankings should be for {string}', function (this: ApiWorld, expected: string) {
  rankingsOf(this);
  const { location } = this.json<ActivityRankingsResponse>();
  assert.equal(locationLabel(location), expected);
  const known = this.openMeteo.placeWithId(location.id);
  if (known)
    assert.equal(location.timezone, known.timezone, 'Timezone should come from the geocoding result');
});

// Rules every rankings response must satisfy, whatever the weather. Past the schema and
// date checks it collects every problem, so one run shows the whole picture.
Then('the rankings should be well-formed', function (this: ApiWorld) {
  rankingsOf(this);
  const body = this.json<ActivityRankingsResponse>();
  const schemaProblems = validate('activity rankings', body);
  if (schemaProblems.length) assert.fail(`Schema violations:\n  ${schemaProblems.join('\n  ')}`);
  const problems: string[] = [];

  // use the place's real timezone, not the one the response claims (live runs have only the latter)
  const timezone = this.openMeteo.placeWithId(body.location.id)?.timezone ?? body.location.timezone;
  // "today" as of when the request was sent or now, so a run across local midnight doesn't flake
  const sentAt = new Date(Date.now() - this.response.elapsedMs);
  const week = (from: string) => Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const dates = body.days.map((d) => d.date);
  const today = todayIn(timezone);
  const candidates = [week(todayIn(timezone, sentAt)), week(today)];
  assert.ok(
    candidates.some((expected) => String(expected) === String(dates)),
    `Days should be the 7 days from today in ${timezone} (${today}), got ${dates.join(', ')}`,
  );

  // case-sensitive on purpose: "NaN" yes, "Nantes" no
  const rawText = /\b(null|undefined|NaN)|\b(weather_code|\w+_2m_\w+|\w+_sum)\b|\b(wmo|WMO)\b|\[object/;
  for (const day of body.days) {
    const activities = day.rankings.map((r) => r.activity).sort();
    if (String(activities) !== String([...ACTIVITIES].sort()))
      problems.push(`${day.date}: activities ${activities}`);

    if (String(day.rankings.map((r) => r.rank)) !== '1,2,3,4')
      problems.push(`${day.date}: not in rank order`);

    day.rankings.forEach((r, i) => {
      const previous = day.rankings[i - 1];
      if (previous && previous.score < r.score)
        problems.push(`${day.date}: ${summary(day)} is not sorted by score`);
      if (r.suitability !== suitabilityFor(r.score)) {
        problems.push(`${day.date}: ${r.activity} scored ${r.score} but is labelled ${r.suitability}`);
      }
      const leaky = r.reasons.find((reason) => rawText.test(reason));
      if (leaky) problems.push(`${day.date}: ${r.activity} reason not plain language: "${leaky}"`);
    });
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

// --- weather-driven outcomes ------------------------------------------------------

Then('on every day {activity} should be ranked first', function (this: ApiWorld, activity: Activity) {
  for (const day of rankingsOf(this)) {
    assert.equal(entryFor(day, activity).rank, 1, `${day.date}: ${summary(day)}`);
  }
});

Then(
  'on every day {activity} should be rated {string}',
  function (this: ApiWorld, activity: Activity, suitability: string) {
    for (const day of rankingsOf(this)) {
      const entry = entryFor(day, activity);
      assert.equal(entry.suitability, suitability, `${day.date} ${activity} scored ${entry.score}`);
    }
  },
);

function dayNumber(world: ApiWorld, day: number): DayRankings {
  const ranked = rankingsOf(world)[day - 1];
  assert.ok(ranked, `No rankings for day ${day}`);
  return ranked;
}

Then(
  'on day {int} {activity} should not be rated {string}',
  function (this: ApiWorld, day: number, activity: Activity, suitability: string) {
    const ranked = dayNumber(this, day);
    assert.notEqual(entryFor(ranked, activity).suitability, suitability, `Day ${day}: ${summary(ranked)}`);
  },
);

// "25cm" matches "25 cm of snow" but not "125cm" or "-25cm"
function quotes(day: DayRankings, activity: Activity, figure: string): { found: boolean; text: string } {
  const escaped = figure.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\d.-])${escaped}(?!\\d)`);
  const text = entryFor(day, activity).reasons.join(' | ');
  return { found: pattern.test(text.replace(/(\d)\s+(cm|mm|°C|km\/h)/g, '$1$2')), text };
}

function assertQuotes(day: DayRankings, activity: Activity, figure: string): void {
  const { found, text } = quotes(day, activity, figure);
  assert.ok(found, `${day.date} ${activity} reasons don't quote ${figure}: ${text}`);
}

Then(
  'the {activity} reasons should quote {string}',
  function (this: ApiWorld, activity: Activity, figure: string) {
    for (const day of rankingsOf(this)) assertQuotes(day, activity, figure);
  },
);

Then(
  'on day {int} the {activity} reasons should not quote {string}',
  function (this: ApiWorld, day: number, activity: Activity, figure: string) {
    const ranked = dayNumber(this, day);
    const { found, text } = quotes(ranked, activity, figure);
    assert.ok(!found, `Day ${day} ${activity} quotes ${figure}, a value it doesn't have: ${text}`);
  },
);

Then(
  "each day's top activity and the figure its reasons quote should be:",
  function (this: ApiWorld, table: DataTable) {
    for (const { day, activity, figure } of table.hashes()) {
      assert.ok(ACTIVITIES.includes(activity as Activity), `Unknown activity "${activity}" in the table`);
      const ranked = dayNumber(this, Number(day));
      assert.equal(
        entryFor(ranked, activity as Activity).rank,
        1,
        `Day ${day} (${ranked.date}): ${summary(ranked)}`,
      );
      assertQuotes(ranked, activity as Activity, figure!);
    }
  },
);

// --- resolving a city name ------------------------------------------------------

Then('the alternatives should be:', function (this: ApiWorld, table: DataTable) {
  rankingsOf(this);
  assertMatchesTable(this.json<ActivityRankingsResponse>().alternatives ?? [], table.hashes());
});

Then('the candidates should be:', function (this: ApiWorld, table: DataTable) {
  assertMatchesTable(this.json<ErrorResponse>().error?.candidates ?? [], table.hashes());
});

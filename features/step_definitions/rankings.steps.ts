import assert from 'node:assert/strict';
import { DataTable, Given, Then, When } from '@cucumber/cucumber';
import { apiGet } from '../support/apiClient';
import { Activity, ActivityRankingsResponse, DayRankings, ErrorResponse, Ranking } from '../support/schemas';
import { dayFromRow, MILD_DRY_DAY } from '../support/weather';
import { ApiWorld } from '../support/world';

const RANKINGS_PATH = '/api/v1/activity-rankings';

function rankingsOf(world: ApiWorld): DayRankings[] {
  const { status, rawBody } = world.response;
  assert.equal(status, 200, `Expected rankings but got HTTP ${status}: ${rawBody.slice(0, 300)}`);
  const { days } = world.json<ActivityRankingsResponse>();
  assert.ok(Array.isArray(days) && days.length > 0, `No "days" in response: ${rawBody.slice(0, 300)}`);
  return days;
}

function entryFor(day: DayRankings, activity: string): Ranking {
  const entry = day.rankings.find((r) => r.activity === activity);
  assert.ok(entry, `${day.date}: ${activity} missing from rankings`);
  return entry;
}

const summary = (day: DayRankings) =>
  day.rankings.map((r) => `${r.rank}. ${r.activity} (${r.score})`).join(', ');

// --- weather set-up -------------------------------------------------------

Given('the weather in {string} is mild and dry all week', function (this: ApiWorld, place: string) {
  this.openMeteo.setForecast(this.openMeteo.findPlace(place).id, [MILD_DRY_DAY]);
});

Given('the weather everywhere is mild and dry all week', function (this: ApiWorld) {
  this.openMeteo.setDefaultWeather(MILD_DRY_DAY);
});

Given('every day in {string} has this forecast:', function (this: ApiWorld, place: string, table: DataTable) {
  const [row] = table.hashes();
  this.openMeteo.setForecast(this.openMeteo.findPlace(place).id, Array(7).fill(dayFromRow(row!)));
});

Given('the forecast for {string} is:', function (this: ApiWorld, place: string, table: DataTable) {
  const rows = table.hashes();
  assert.equal(rows.length, 7, 'A weekly forecast table needs 7 rows');
  this.openMeteo.setForecast(this.openMeteo.findPlace(place).id, rows.map(dayFromRow));
});

// --- requests ---------------------------------------------------------------

When('I request activity rankings for location {int}', async function (this: ApiWorld, id: number) {
  this.response = await apiGet(RANKINGS_PATH, { locationId: String(id) });
});

When('I request activity rankings for {string}', async function (this: ApiWorld, city: string) {
  this.response = await apiGet(RANKINGS_PATH, { city });
});

When('I request activity rankings with:', async function (this: ApiWorld, table: DataTable) {
  this.response = await apiGet(RANKINGS_PATH, table.rowsHash());
});

When('I request activity rankings with no parameters', async function (this: ApiWorld) {
  this.response = await apiGet(RANKINGS_PATH);
});

When(
  'I request activity rankings for a city name {int} characters long',
  async function (this: ApiWorld, length: number) {
    this.response = await apiGet(RANKINGS_PATH, { city: 'Llanfair'.repeat(30).slice(0, length) });
  },
);

// --- response shape ---------------------------------------------------------

Then(
  'the rankings should cover {int} consecutive days starting from the first forecast day',
  function (this: ApiWorld, count: number) {
    const dates = rankingsOf(this).map((d) => d.date);
    const served = this.openMeteo.lastForecastDates;
    assert.ok(served.length > 0, 'The forecast provider was never called');
    assert.equal(dates.length, count);
    assert.deepEqual(dates, served.slice(0, count), 'Ranking dates should line up with the forecast dates');
  },
);

Then('every day should rank exactly these activities:', function (this: ApiWorld, table: DataTable) {
  const expected = table
    .raw()
    .map(([a]) => a)
    .sort();
  for (const day of rankingsOf(this)) {
    const actual = day.rankings.map((r) => r.activity).sort();
    assert.deepEqual(actual, expected, `${day.date} has the wrong set of activities`);
  }
});

Then('the ranked location should be {string}', function (this: ApiWorld, expected: string) {
  const { location } = this.json<ActivityRankingsResponse>();
  assert.equal(`${location?.name}, ${location?.country}`, expected);
});

Then('the ranked location timezone should be {string}', function (this: ApiWorld, tz: string) {
  assert.equal(this.json<ActivityRankingsResponse>().location?.timezone, tz);
});

Then('on every day the ranks should run 1 to 4 with no gaps or ties', function (this: ApiWorld) {
  for (const day of rankingsOf(this)) {
    const ranks = day.rankings.map((r) => r.rank).sort();
    assert.deepEqual(ranks, [1, 2, 3, 4], `${day.date}: ${summary(day)}`);
  }
});

Then('on every day the activities should be ordered by score, highest first', function (this: ApiWorld) {
  for (const day of rankingsOf(this)) {
    const byRank = [...day.rankings].sort((a, b) => a.rank - b.rank);
    // the array itself should already be in rank order - that's what a UI will render
    assert.deepEqual(day.rankings, byRank, `${day.date}: rankings not returned in rank order`);
    for (let i = 1; i < byRank.length; i++) {
      assert.ok(byRank[i - 1]!.score >= byRank[i]!.score, `${day.date}: ${summary(day)}`);
    }
  }
});

Then('every score should be between 0 and 100', function (this: ApiWorld) {
  for (const day of rankingsOf(this)) {
    for (const r of day.rankings) {
      assert.ok(r.score >= 0 && r.score <= 100, `${day.date} ${r.activity} score ${r.score}`);
    }
  }
});

Then('every suitability label should match its score band:', function (this: ApiWorld, table: DataTable) {
  const bands = table.hashes().map((b) => ({ label: b.label, min: Number(b.min), max: Number(b.max) }));
  for (const day of rankingsOf(this)) {
    for (const r of day.rankings) {
      const band = bands.find((b) => r.score >= b.min && r.score <= b.max + 0.99);
      assert.equal(r.suitability, band?.label, `${day.date} ${r.activity} scored ${r.score}`);
    }
  }
});

Then('every ranking should give at least one reason', function (this: ApiWorld) {
  for (const day of rankingsOf(this)) {
    for (const r of day.rankings) {
      assert.ok(
        Array.isArray(r.reasons) && r.reasons.some((reason) => reason.trim().length > 0),
        `${day.date} ${r.activity} has no reasons`,
      );
    }
  }
});

Then('no reason should expose raw weather codes or field names', function (this: ApiWorld) {
  const raw = /weather_code|_2m_|_sum\b|_max\b|\bwmo\b|\bcode \d+|undefined|null|NaN|\[object/i;
  for (const day of rankingsOf(this)) {
    for (const r of day.rankings) {
      for (const reason of r.reasons) assert.doesNotMatch(reason, raw, `${day.date} ${r.activity}`);
    }
  }
});

// --- weather-driven ordering ------------------------------------------------

Then('on every day {string} should be ranked first', function (this: ApiWorld, activity: Activity) {
  for (const day of rankingsOf(this)) {
    assert.equal(entryFor(day, activity).rank, 1, `${day.date}: ${summary(day)}`);
  }
});

Then(
  'on every day {string} should be rated {string}',
  function (this: ApiWorld, activity: Activity, suitability: string) {
    for (const day of rankingsOf(this)) {
      const entry = entryFor(day, activity);
      assert.equal(entry.suitability, suitability, `${day.date} ${activity} scored ${entry.score}`);
    }
  },
);

Then(
  'the {string} reasons should mention {string}',
  function (this: ApiWorld, activity: Activity, text: string) {
    for (const day of rankingsOf(this)) {
      const { reasons } = entryFor(day, activity);
      const joined = reasons.join(' | ');
      assert.ok(
        joined.toLowerCase().includes(text.toLowerCase()),
        `${day.date} ${activity} reasons don't mention "${text}": ${joined}`,
      );
    }
  },
);

Then('the top ranked activity for each day should be:', function (this: ApiWorld, table: DataTable) {
  const days = rankingsOf(this);
  for (const { day, activity } of table.hashes()) {
    const ranked = days[Number(day) - 1];
    assert.ok(ranked, `No rankings for day ${day}`);
    assert.equal(entryFor(ranked, activity!).rank, 1, `Day ${day} (${ranked.date}): ${summary(ranked)}`);
  }
});

// --- location resolution ----------------------------------------------------

Then('the candidates should include:', function (this: ApiWorld, table: DataTable) {
  const candidates = this.json<ErrorResponse>().error?.candidates ?? [];
  for (const row of table.hashes()) {
    const found = candidates.some(
      (c) => String(c.id) === row.id && c.name === row.name && c.country === row.country,
    );
    assert.ok(found, `Candidate ${JSON.stringify(row)} missing from ${JSON.stringify(candidates)}`);
  }
});

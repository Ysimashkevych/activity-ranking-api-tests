import assert from 'node:assert/strict';
import { DataTable, Given, Then } from '@cucumber/cucumber';
import { RecordedRequest } from '../support/openMeteoStub';
import { addDays, todayIn } from '../support/weather';
import { ApiWorld } from '../support/world';

// A retry is fine, so these checks look at the last forecast request rather than demanding exactly one.
function lastForecastRequest(world: ApiWorld): URLSearchParams {
  const calls: RecordedRequest[] = world.openMeteo.requestsTo('/v1/forecast');
  assert.ok(calls.length > 0, 'The forecast provider was never called');
  return calls.at(-1)!.params;
}

Given(
  'the forecast provider responds with status {int} and reason {string}',
  function (this: ApiWorld, status: number, reason: string) {
    this.openMeteo.failForecast({ kind: 'status', status, reason });
  },
);

Given('the geocoding provider responds with status {int}', function (this: ApiWorld, status: number) {
  this.openMeteo.failGeocoding({ kind: 'status', status });
});

Given('the forecast provider takes {int} seconds to respond', function (this: ApiWorld, seconds: number) {
  this.openMeteo.failForecast({ kind: 'delay', ms: seconds * 1000 });
});

Given('the forecast provider returns a body that is not valid JSON', function (this: ApiWorld) {
  this.openMeteo.failForecast({ kind: 'malformed' });
});

Given('the forecast provider only returns {int} days', function (this: ApiWorld, days: number) {
  this.openMeteo.truncateForecast(days);
});

Given(
  'the forecast provider returns no snowfall value for day {int}',
  function (this: ApiWorld, day: number) {
    this.openMeteo.dropValue(day, 'snowfall_sum');
  },
);

Then('the forecast provider should not have been called', function (this: ApiWorld) {
  assert.equal(this.openMeteo.requestsTo('/v1/forecast').length, 0);
});

Then(
  'the forecast should have been fetched for latitude {float} and longitude {float}',
  function (this: ApiWorld, lat: number, lon: number) {
    const params = lastForecastRequest(this);
    // rounding is fine, Open-Meteo's grid is far coarser than 0.01°
    assert.ok(Math.abs(Number(params.get('latitude')) - lat) < 0.01, `latitude=${params.get('latitude')}`);
    assert.ok(Math.abs(Number(params.get('longitude')) - lon) < 0.01, `longitude=${params.get('longitude')}`);
  },
);

Then(
  'the forecast request should cover {int} days in the timezone {string}',
  function (this: ApiWorld, days: number, timezone: string) {
    const params = lastForecastRequest(this);
    // "auto" resolves the same zone from the coordinates; what matters is days aren't cut at UTC midnight
    assert.ok(
      [timezone, 'auto'].includes(params.get('timezone') ?? ''),
      `timezone=${params.get('timezone')}, expected ${timezone} or auto`,
    );
    // either forecast_days=7 or an explicit date range is fine
    const start = params.get('start_date');
    if (start) {
      assert.equal(start, todayIn(timezone));
      assert.equal(params.get('end_date'), addDays(start, days - 1));
    } else {
      assert.equal(
        params.get('forecast_days'),
        String(days),
        'forecast_days not set; the default could change',
      );
    }
  },
);

Then('the forecast request should include the daily variables:', function (this: ApiWorld, table: DataTable) {
  const params = lastForecastRequest(this);
  const requested = (params.get('daily') ?? '').split(',');
  const missing = table
    .raw()
    .map(([v]) => v!)
    .filter((v) => !requested.includes(v));
  assert.deepEqual(missing, [], `daily=${params.get('daily')}`);
});

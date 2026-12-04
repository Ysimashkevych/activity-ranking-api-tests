import assert from 'node:assert/strict';
import { DataTable, Given, Then } from '@cucumber/cucumber';
import { RecordedRequest } from '../support/openMeteoStub';
import { ApiWorld } from '../support/world';

function onlyForecastRequest(world: ApiWorld): RecordedRequest {
  const calls = world.openMeteo.requestsTo('/v1/forecast');
  assert.equal(calls.length, 1, `Expected one forecast request, saw ${calls.length}`);
  return calls[0]!;
}

Given('the forecast provider responds with status {int}', function (this: ApiWorld, status: number) {
  this.openMeteo.failForecast({ kind: 'status', status });
});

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
  this.openMeteo.failForecast({ kind: 'shortForecast', days });
});

Given(
  'the forecast provider returns no snowfall value for day {int}',
  function (this: ApiWorld, day: number) {
    this.openMeteo.dropValue(day, 'snowfall_sum');
  },
);

Then('the forecast provider should have been called once', function (this: ApiWorld) {
  onlyForecastRequest(this);
});

Then('the forecast provider should not have been called', function (this: ApiWorld) {
  assert.equal(this.openMeteo.requestsTo('/v1/forecast').length, 0);
});

Then(
  'the forecast request should be for latitude {float} and longitude {float}',
  function (this: ApiWorld, lat: number, lon: number) {
    const { params } = onlyForecastRequest(this);
    // the API may round coordinates; Open-Meteo's grid is ~1-11km so 2dp is plenty
    assert.ok(Math.abs(Number(params.get('latitude')) - lat) < 0.01, `latitude=${params.get('latitude')}`);
    assert.ok(Math.abs(Number(params.get('longitude')) - lon) < 0.01, `longitude=${params.get('longitude')}`);
  },
);

Then('the forecast request should ask for {int} days of daily data', function (this: ApiWorld, days: number) {
  const { params } = onlyForecastRequest(this);
  // Open-Meteo defaults to 7, but relying on a provider default is fragile so we want it explicit
  assert.equal(params.get('forecast_days'), String(days));
  assert.ok(params.get('daily'), 'No daily variables requested');
});

Then('the forecast request should use the timezone {string}', function (this: ApiWorld, timezone: string) {
  const { params } = onlyForecastRequest(this);
  // "auto" resolves to the same zone from the coordinates, so either is fine;
  // what matters is that days aren't cut at GMT midnight
  assert.ok(
    [timezone, 'auto'].includes(params.get('timezone') ?? ''),
    `timezone=${params.get('timezone')} (expected ${timezone} or auto)`,
  );
});

Then('the forecast request should include the daily variables:', function (this: ApiWorld, table: DataTable) {
  const { params } = onlyForecastRequest(this);
  const requested = (params.get('daily') ?? '').split(',');
  const missing = table
    .raw()
    .map(([v]) => v!)
    .filter((v) => !requested.includes(v));
  assert.deepEqual(missing, [], `daily=${params.get('daily')}`);
});

Then('the forecast request should not override the default metric units', function (this: ApiWorld) {
  const { params } = onlyForecastRequest(this);
  assert.ok([null, 'celsius'].includes(params.get('temperature_unit')), 'temperature_unit changed');
  assert.ok([null, 'kmh'].includes(params.get('wind_speed_unit')), 'wind_speed_unit changed');
  assert.ok([null, 'mm'].includes(params.get('precipitation_unit')), 'precipitation_unit changed');
});

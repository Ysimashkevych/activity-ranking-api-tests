import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DataTable, Given, Then, When } from '@cucumber/cucumber';
import { apiGet } from '../support/apiClient';
import { GeoPlace } from '../support/openMeteoStub';
import { Location, LocationSearchResponse } from '../support/schemas';
import { assertMatchesTable } from '../support/tableMatch';
import { ApiWorld } from '../support/world';

function results(world: ApiWorld): Location[] {
  const { results } = world.json<LocationSearchResponse>();
  assert.ok(
    Array.isArray(results),
    `Expected a "results" array, got: ${world.response.rawBody.slice(0, 300)}`,
  );
  return results;
}

Given('the geocoding provider knows about these places:', function (this: ApiWorld, table: DataTable) {
  const places: GeoPlace[] = table.hashes().map((row) => ({
    id: Number(row.id),
    name: row.name!,
    admin1: row.admin1,
    country: row.country!,
    country_code: row.country_code!,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    timezone: row.timezone!,
    population: Number(row.population ?? 0),
  }));
  this.openMeteo.addPlaces(places);
});

Given(
  'the geocoding provider knows {int} places starting with {string}',
  function (this: ApiWorld, count: number, prefix: string) {
    const file = `fixtures/open-meteo/places-starting-with-${prefix.toLowerCase()}.json`;
    const places = JSON.parse(readFileSync(file, 'utf8')) as GeoPlace[];
    assert.equal(places.length, count, `${file} has ${places.length} places, scenario expects ${count}`);
    this.openMeteo.addPlaces(places);
  },
);

When('I search for locations matching {string}', async function (this: ApiWorld, query: string) {
  this.response = await apiGet('/api/v1/locations', { query });
});

When('I call the location search without a query', async function (this: ApiWorld) {
  this.response = await apiGet('/api/v1/locations');
});

Then('the location results should be, in order:', function (this: ApiWorld, table: DataTable) {
  assertMatchesTable(results(this), table.hashes(), { ordered: true });
});

Then('the location results should be empty', function (this: ApiWorld) {
  assert.deepEqual(results(this), []);
});

Then('there should be {int} location results', function (this: ApiWorld, count: number) {
  assert.equal(results(this).length, count);
});

Then('the geocoding provider should have been asked for {string}', function (this: ApiWorld, name: string) {
  const asked = this.openMeteo.requestsTo('/v1/search').map((r) => r.params.get('name'));
  assert.ok(
    asked.length > 0 && asked.every((n) => n === name),
    `Geocoding searches made: ${JSON.stringify(asked)}`,
  );
});

Then('the geocoding provider should not have been called', function (this: ApiWorld) {
  const calls = this.openMeteo.requestsTo('/v1/search', '/v1/get');
  assert.equal(calls.length, 0, `Geocoding was called ${calls.length} time(s)`);
});

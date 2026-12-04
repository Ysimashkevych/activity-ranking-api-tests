import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DataTable, Given, Then, When } from '@cucumber/cucumber';
import { apiGet } from '../support/apiClient';
import { GeoPlace } from '../support/openMeteoStub';
import { Location, LocationSearchResponse } from '../support/schemas';
import { ApiWorld } from '../support/world';

const label = (l: Pick<Location, 'name' | 'country'>) => `${l.name}, ${l.country}`;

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

Given('the geocoding provider has no match for {string}', function (this: ApiWorld, name: string) {
  // nothing to set up - this step documents the precondition and guards against
  // someone later adding a place to the Background that would make it match
  assert.throws(() => this.openMeteo.findPlace(name), `"${name}" should not be known to the geocoding stub`);
});

Given(
  'the geocoding provider returns {int} places matching {string}',
  function (this: ApiWorld, count: number, prefix: string) {
    const file = path.resolve('fixtures/open-meteo', `places-starting-with-${prefix.toLowerCase()}.json`);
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

Then('the first location result should be {string}', function (this: ApiWorld, expected: string) {
  const [first] = results(this);
  assert.ok(first, 'No location results returned');
  assert.equal(label(first), expected);
});

Then('the location results should include {string}', function (this: ApiWorld, expected: string) {
  const labels = results(this).map(label);
  assert.ok(labels.includes(expected), `"${expected}" not in [${labels.join(' | ')}]`);
});

Then('the location results should include:', function (this: ApiWorld, table: DataTable) {
  const actual = results(this);
  for (const row of table.hashes()) {
    const found = actual.some((loc) =>
      Object.entries(row).every(([key, value]) => String(loc[key as keyof Location]) === value),
    );
    assert.ok(found, `No result matching ${JSON.stringify(row)} in ${JSON.stringify(actual.map(label))}`);
  }
});

Then(
  'every location result should have a name, country, country code, coordinates and timezone',
  function (this: ApiWorld) {
    const actual = results(this);
    assert.ok(actual.length > 0, 'Expected at least one result');
    for (const loc of actual) {
      assert.ok(loc.name && loc.country && loc.timezone, `Incomplete location: ${JSON.stringify(loc)}`);
      assert.match(loc.countryCode ?? '', /^[A-Z]{2}$/);
      assert.equal(typeof loc.latitude, 'number');
      assert.equal(typeof loc.longitude, 'number');
    }
  },
);

Then('the location results should be empty', function (this: ApiWorld) {
  assert.deepEqual(results(this), []);
});

Then('there should be at most {int} location results', function (this: ApiWorld, max: number) {
  const count = results(this).length;
  assert.ok(count > 0, 'Expected some results');
  assert.ok(count <= max, `Got ${count} results, max is ${max}`);
});

Then('the geocoding provider should have been asked for {string}', function (this: ApiWorld, name: string) {
  const asked = this.openMeteo.requestsTo('/v1/search').map((r) => r.params.get('name'));
  assert.ok(asked.includes(name), `Geocoding searches made: ${JSON.stringify(asked)}`);
});

Then('the geocoding provider should not have been called', function (this: ApiWorld) {
  const calls = this.openMeteo.requests.filter((r) => r.path === '/v1/search' || r.path === '/v1/get');
  assert.equal(calls.length, 0, `Geocoding was called ${calls.length} time(s)`);
});

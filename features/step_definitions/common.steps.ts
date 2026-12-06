import assert from 'node:assert/strict';
import { defineParameterType, Given, Then } from '@cucumber/cucumber';
import { config } from '../support/config';
import { ACTIVITIES, ErrorResponse, validate } from '../support/schemas';
import { ApiWorld } from '../support/world';

// lets steps say `SKIING should be ranked first`; a typo fails at step matching, not at runtime.
// The regexp is written out because editor tooling (the Cucumber VS Code extension) only reads
// literal regexps; the check below keeps it in line with ACTIVITIES.
const ACTIVITY = /SKIING|SURFING|OUTDOOR_SIGHTSEEING|INDOOR_SIGHTSEEING/;
if (ACTIVITY.source !== ACTIVITIES.join('|')) {
  throw new Error(`The {activity} parameter type is out of date, expected /${ACTIVITIES.join('|')}/`);
}
defineParameterType({ name: 'activity', regexp: ACTIVITY });

Then('the response status should be {int}', function (this: ApiWorld, expected: number) {
  const { status, rawBody } = this.response;
  assert.equal(
    status,
    expected,
    `Expected HTTP ${expected} but got ${status}. Body: ${rawBody.slice(0, 500)}`,
  );
});

Then('the response should match the location search contract', function (this: ApiWorld) {
  const problems = validate('location search', this.json());
  assert.deepEqual(problems, [], `Response breaks the contract:\n  ${problems.join('\n  ')}`);
});

Then('the response should arrive within {int} seconds', function (this: ApiWorld, seconds: number) {
  const { elapsedMs } = this.response;
  assert.ok(elapsedMs <= seconds * 1000, `Took ${Math.round(elapsedMs)}ms, limit is ${seconds}s`);
});

// every error has to follow the envelope, so it's checked wherever an error code is
Then('the error code should be {string}', function (this: ApiWorld, code: string) {
  const body = this.json<ErrorResponse>();
  const problems = validate('error', body);
  assert.deepEqual(problems, [], `Error body breaks the contract: ${this.response.rawBody}`);
  assert.equal(body.error.code, code, `Unexpected error body: ${this.response.rawBody}`);
});

Then('the error response should not leak provider internals', function (this: ApiWorld) {
  const { rawBody } = this.response;
  const leaks = [
    /127\.0\.0\.1|localhost|open-meteo/i,
    /\/v1\/(forecast|search|get)/,
    /:\d{4,5}\b/,
    /WeatherVariable/,
    /\n\s+at /,
  ];
  for (const leak of leaks) {
    assert.doesNotMatch(rawBody, leak, `Error response exposes internals: ${rawBody}`);
  }
});

Given('the API is wired to the real Open-Meteo', function () {
  assert.ok(
    config.useRealOpenMeteo,
    'Live scenarios need the API pointed at the real Open-Meteo and SUT_USES_REAL_OPEN_METEO=true',
  );
});

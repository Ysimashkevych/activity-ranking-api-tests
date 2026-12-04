import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import { config } from '../support/config';
import { ErrorResponse, validate } from '../support/schemas';
import { ApiWorld } from '../support/world';

Then('the response status should be {int}', function (this: ApiWorld, expected: number) {
  const { status, rawBody } = this.response;
  assert.equal(
    status,
    expected,
    `Expected HTTP ${expected} but got ${status}. Body: ${rawBody.slice(0, 500)}`,
  );
});

Then('the response should match the {string} schema', function (this: ApiWorld, schema: string) {
  const problems = validate(schema, this.json());
  assert.deepEqual(problems, [], `Response does not match "${schema}" schema:\n  ${problems.join('\n  ')}`);
});

Then('the response content type should be JSON', function (this: ApiWorld) {
  assert.match(this.response.headers.get('content-type') ?? '', /^application\/json/);
});

Then('the response should arrive within {int} seconds', function (this: ApiWorld, seconds: number) {
  const { elapsedMs } = this.response;
  assert.ok(elapsedMs <= seconds * 1000, `Took ${Math.round(elapsedMs)}ms, limit is ${seconds}s`);
});

Then('the error code should be {string}', function (this: ApiWorld, code: string) {
  const body = this.json<ErrorResponse>();
  assert.equal(body.error?.code, code, `Unexpected error body: ${this.response.rawBody}`);
});

Then('the error message should not leak provider internals', function (this: ApiWorld) {
  const { message } = this.json<ErrorResponse>().error;
  // stub hostname/port, Open-Meteo's own error text, stack traces
  for (const leak of [/127\.0\.0\.1|localhost/, /:\d{4,5}\b/, /WeatherVariable/, /\n\s+at /]) {
    assert.doesNotMatch(message, leak, `Error message exposes internals: "${message}"`);
  }
});

Given('the API is wired to the real Open-Meteo', function () {
  if (!config.useRealOpenMeteo) return 'skipped';
});

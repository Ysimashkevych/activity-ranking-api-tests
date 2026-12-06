import { After, AfterAll, Before, BeforeAll, setDefaultTimeout } from '@cucumber/cucumber';
import { config } from './config';
import { openMeteo } from './world';

// the upstream-timeout scenario needs room for the API's own 10s timeout
setDefaultTimeout(config.requestTimeoutMs + 5_000);

BeforeAll(async function () {
  await openMeteo.start(config.stubPort);
  console.log(`Open-Meteo stub listening on ${openMeteo.url}, API under test: ${config.apiBaseUrl}`);
});

Before(function () {
  openMeteo.reset();
});

// a failure caused by the stub's limits should say so, not look like an API bug
After(function () {
  if (openMeteo.gapsInStub.length) {
    throw new Error(`Test setup gap: ${[...new Set(openMeteo.gapsInStub)].join('; ')}`);
  }
});

AfterAll(async function () {
  await openMeteo.stop();
});

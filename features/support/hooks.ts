import { AfterAll, Before, BeforeAll, setDefaultTimeout } from '@cucumber/cucumber';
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

AfterAll(async function () {
  await openMeteo.stop();
});

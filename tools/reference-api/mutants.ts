/**
 * Runs the suite against the reference API once clean and once per known bug, and prints
 * which scenarios caught each bug. A bug nothing catches means a gap in the suite.
 *
 *   npm run mutants             all of them, a few minutes (the timeout bug alone takes 15s)
 *   npm run mutants -- no-cap   just one
 */
import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, rmSync } from 'node:fs';

const MUTATIONS = [
  'no-trim',
  'no-cap',
  'sort-by-name',
  'guess-partial',
  'case-sensitive',
  'outage-as-not-found',
  'city-outage-404',
  'tz-utc',
  'utc-days',
  'units',
  'units-alias',
  'pass-through-400',
  'leak-details',
  'geo-leak',
  'accept-short',
  'no-timeout',
  'vague-reasons',
  'reasons-day0',
  'null-unsafe',
  'band-off',
  'storm-raw-reason',
  'text-plain',
  'fill-gaps',
  'city-first',
  'rank-order',
  'three-activities',
  'score-overflow',
  'bad-generated-at',
];
const REPORT = 'reports/mutants.json';

interface CucumberFeature {
  elements: { name: string; steps: { result: { status: string } }[] }[];
}

async function startApi(mutation: string): Promise<ChildProcess> {
  // node directly rather than npx, so kill() stops the server and frees the port
  const api = spawn(process.execPath, ['--import', 'tsx', 'tools/reference-api/server.ts'], {
    env: { ...process.env, MUTATION: mutation },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    api.stdout!.once('data', () => resolve());
    api.once('exit', (code) => reject(new Error(`Reference API exited (code ${code}) before it was ready`)));
  });
  return api;
}

function failedScenarios(): string[] {
  rmSync(REPORT, { force: true });
  const run = spawnSync(
    'npx',
    ['cucumber-js', '--format', `json:${REPORT}`, '--format', 'summary:/dev/null'],
    {
      stdio: 'ignore',
    },
  );
  // cucumber exits 1 when scenarios fail, which is the point here; anything else is a broken run
  if (run.status === null || run.status > 1 || !existsSync(REPORT)) {
    throw new Error(`cucumber-js did not run cleanly (status ${run.status})`);
  }
  const features = JSON.parse(readFileSync(REPORT, 'utf8')) as CucumberFeature[];
  return features
    .flatMap((f) => f.elements)
    .filter((s) => s.steps.some((step) => step.result.status === 'failed'))
    .map((s) => s.name);
}

async function run(mutation: string): Promise<string[]> {
  const api = await startApi(mutation);
  try {
    return failedScenarios();
  } finally {
    api.kill();
    await once(api, 'exit');
  }
}

function describe(scenarios: string[]): string {
  const unique = [...new Set(scenarios)];
  if (!unique.length) return '**not caught**';
  return unique.length > 3 ? `${unique.length} scenarios` : unique.join('; ');
}

async function main() {
  const selected = process.argv.slice(2);
  const baseline = await run('');
  if (baseline.length) {
    throw new Error(`The clean reference API should pass, but these failed:\n  ${baseline.join('\n  ')}`);
  }

  let survivors = 0;
  console.log('| Bug | Caught by |\n| --- | --- |');
  for (const mutation of selected.length ? selected : MUTATIONS) {
    const caughtBy = await run(mutation);
    if (!caughtBy.length) survivors++;
    console.log(`| ${mutation} | ${describe(caughtBy)} |`);
  }
  if (survivors) throw new Error(`${survivors} bug(s) not caught`);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});

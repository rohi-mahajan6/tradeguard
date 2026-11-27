// Proves every bug toggle is caught: for each one, restart the app with only that toggle on, run
// the tests tagged for it, and require at least one failure. Usage:
//   npm run bug-hunt            tagged tests only (fast)
//   npm run bug-hunt -- --full  the whole suite per toggle, to see everything each bug breaks
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

try {
  process.loadEnvFile('.env');
} catch {
  // CI passes env directly
}

const TOGGLES = [
  'BUG_DOUBLE_DEBIT',
  'BUG_NO_ROW_LOCK',
  'BUG_STALE_PRICE',
  'BUG_OUT_OF_ORDER_TICKS',
  'BUG_PNL_ROUNDING',
  'BUG_TOKEN_NO_EXPIRY',
  'BUG_CANCEL_NO_RELEASE',
];
const appUrl = process.env.APP_URL ?? 'http://localhost:3000';
const full = process.argv.includes('--full');

type Failure = { title: string; error: string };
type Result = { toggle: string; ran: number; failures: Failure[] };

// BUG_DOUBLE_DEBIT -> @bug-double-debit
function tagFor(toggle: string): string {
  return '@' + toggle.toLowerCase().replaceAll('_', '-');
}

function run(command: string, env: NodeJS.ProcessEnv = {}) {
  return spawnSync(command, {
    shell: true,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
}

async function restartApp(toggle: string | undefined): Promise<void> {
  const env = Object.fromEntries(TOGGLES.map((t) => [t, t === toggle ? 'true' : 'false']));
  const up = run('docker compose up -d --wait app', env);
  if (up.status !== 0) throw new Error(`docker compose failed:\n${up.stderr}`);

  const { bugs } = (await (await fetch(`${appUrl}/health`)).json()) as { bugs: string[] };
  const expected = toggle ? [toggle] : [];
  if (JSON.stringify(bugs) !== JSON.stringify(expected)) {
    throw new Error(
      `app reports bugs ${JSON.stringify(bugs)}, expected ${JSON.stringify(expected)}`,
    );
  }
}

type JsonSuite = {
  title: string;
  specs: {
    title: string;
    file: string;
    line: number;
    ok: boolean;
    tests: { results: { error?: { message?: string } }[] }[];
  }[];
  suites?: JsonSuite[];
};

function collect(suites: JsonSuite[], into: { ran: number; failures: Failure[] }): void {
  for (const suite of suites) {
    for (const spec of suite.specs) {
      into.ran++;
      if (spec.ok) continue;
      const message = spec.tests[0]?.results[0]?.error?.message ?? 'no error message';
      // The error line plus Expected / Received, which is usually enough to see what broke.
      const lines = message.split('\n').map((l) => l.trim());
      const useful = lines.filter((l, i) => i === 0 || /^(Expected|Received)/.test(l)).slice(0, 3);
      into.failures.push({
        title: `${spec.file}:${spec.line} ${spec.title}`,
        error: useful.join(' | '),
      });
    }
    collect(suite.suites ?? [], into);
  }
}

async function hunt(toggle: string): Promise<Result> {
  await restartApp(toggle);
  const grep = full ? '' : `--grep "${tagFor(toggle)}\\b"`;
  // FORCE_COLOR=0 keeps terminal colour codes out of the error messages in the JSON report.
  const pw = run(`npx playwright test ${grep} --reporter=json`, {
    BUG_HUNT: '1',
    FORCE_COLOR: '0',
  });
  const report = JSON.parse(pw.stdout) as { suites: JsonSuite[] };
  const result = { toggle, ran: 0, failures: [] as Failure[] };
  collect(report.suites, result);
  return result;
}

function summary(results: Result[]): string {
  const lines = [
    `# Bug hunt (${full ? 'full suite' : 'tagged tests'})`,
    '',
    '| Toggle | Tests run | Failed | Caught |',
    '| --- | --- | --- | --- |',
    ...results.map(
      (r) =>
        `| ${r.toggle} | ${r.ran} | ${r.failures.length} | ${r.failures.length ? 'yes' : 'NO'} |`,
    ),
  ];
  for (const r of results) {
    lines.push('', `## ${r.toggle}`, '');
    if (!r.failures.length) lines.push('Not caught by any test.');
    for (const f of r.failures) lines.push(`- ${f.title}`, `  - ${f.error}`);
  }
  return lines.join('\n') + '\n';
}

const results: Result[] = [];
try {
  for (const toggle of TOGGLES) {
    console.log(`hunting ${toggle} ...`);
    const result = await hunt(toggle);
    console.log(`  ${result.failures.length} of ${result.ran} tests failed`);
    results.push(result);
  }
} finally {
  console.log('restarting the app with every toggle off');
  await restartApp(undefined);
}

const report = summary(results);
mkdirSync('test-results', { recursive: true });
writeFileSync('test-results/bug-hunt.md', report);
console.log('\n' + report);

const missed = results.filter((r) => r.failures.length === 0).map((r) => r.toggle);
if (missed.length) {
  console.error(`not caught: ${missed.join(', ')}`);
  process.exit(1);
}

// Reads Playwright's JSON report into a flat list of failed tests.

export type Failure = {
  title: string;
  file: string;
  line: number;
  project: string;
  status: string;
  // The first error of the failed attempt, cleaned (see cleanMessage). Rules match this one: it is
  // the test's own failure. Later errors (the after-test invariant check, a timeout's call log)
  // are kept for the summary.
  message: string;
  moreErrors: string[];
};

export type Extracted = { failures: Failure[]; flaky: Failure[] };

type JsonResult = { status: string; errors?: { message?: string }[] };
type JsonTest = { projectName: string; status: string; results: JsonResult[] };
type JsonSuite = {
  specs: { title: string; file: string; line: number; tests: JsonTest[] }[];
  suites?: JsonSuite[];
};
export type JsonReport = { suites: JsonSuite[] };

const ESC = String.fromCharCode(27);
const COLOUR_CODE = new RegExp(`${ESC}\\[[0-9;]*m`, 'g');
// Code frame lines such as "> 17 |   expect(x).toBe(1);" and the "|   ^" marker under them.
const CODE_FRAME_LINE = /^\s*>?\s*\d+\s*\||^\s*\|\s*\^/;

// Removes terminal colour codes and the source code frame. The frame quotes test code, and
// without this a TypeError on a line that happens to call toBe() would look like a value mismatch.
export function cleanMessage(raw: string): string {
  return raw
    .replace(COLOUR_CODE, '')
    .split('\n')
    .filter((line) => !CODE_FRAME_LINE.test(line))
    .join('\n')
    .trim();
}

function toFailure(spec: JsonSuite['specs'][number], test: JsonTest): Failure {
  // The last attempt is the one that decided the outcome.
  const result = test.results.at(-1);
  const [message = '', ...moreErrors] = (result?.errors ?? [])
    .map((e) => cleanMessage(e.message ?? ''))
    .filter(Boolean);
  return {
    title: spec.title,
    file: spec.file.replaceAll('\\', '/'),
    line: spec.line,
    project: test.projectName,
    status: result?.status ?? 'unknown',
    message,
    moreErrors,
  };
}

export function extractFailures(report: JsonReport): Extracted {
  const extracted: Extracted = { failures: [], flaky: [] };
  const walk = (suites: JsonSuite[]) => {
    for (const suite of suites) {
      for (const spec of suite.specs) {
        for (const test of spec.tests) {
          if (test.status === 'unexpected') extracted.failures.push(toFailure(spec, test));
          if (test.status === 'flaky') extracted.flaky.push(toFailure(spec, test));
        }
      }
      walk(suite.suites ?? []);
    }
  };
  walk(report.suites);
  return extracted;
}

// The first line plus any Expected / Received lines: usually enough to see what broke.
export function keyLines(message: string): string {
  const lines = message
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const useful = lines.filter((l, i) => i === 0 || /^(Expected|Received)\b/.test(l));
  return useful.slice(0, 3).join(' / ');
}

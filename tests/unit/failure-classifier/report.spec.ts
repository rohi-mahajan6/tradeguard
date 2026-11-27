import { expect, test } from '@playwright/test';
import {
  cleanMessage,
  extractFailures,
  keyLines,
  type JsonReport,
} from '../../../tools/failure-classifier/report';

const ESC = String.fromCharCode(27);

function result(status: string, ...messages: string[]) {
  return { status, errors: messages.map((message) => ({ message })) };
}

// Shaped like Playwright's JSON reporter output: suites nest, each spec has one test per
// project, and each test keeps every attempt in results.
const report: JsonReport = {
  suites: [
    {
      specs: [
        {
          title: 'passes',
          file: 'api\\a.spec.ts',
          line: 3,
          tests: [{ projectName: 'api', status: 'expected', results: [result('passed')] }],
        },
      ],
      suites: [
        {
          specs: [
            {
              title: 'fails',
              file: 'api\\b.spec.ts',
              line: 10,
              tests: [
                {
                  projectName: 'api',
                  status: 'unexpected',
                  results: [
                    result(
                      'failed',
                      `Error: ${ESC}[31mavailable${ESC}[39m wrong\n\n> 12 |   expect(x).toBe(1);\n     |             ^\nExpected: 1\nReceived: 2`,
                      'Error: database invariants after this test',
                    ),
                  ],
                },
              ],
            },
            {
              title: 'flaky one',
              file: 'ui/c.spec.ts',
              line: 5,
              tests: [
                {
                  projectName: 'ui',
                  status: 'flaky',
                  results: [result('failed', 'Error: first try'), result('passed')],
                },
              ],
            },
            {
              title: 'skipped one',
              file: 'ui/d.spec.ts',
              line: 7,
              tests: [{ projectName: 'ui', status: 'skipped', results: [] }],
            },
          ],
        },
      ],
    },
  ],
};

test.describe('extractFailures', { tag: '@unit' }, () => {
  test('returns only failed tests, from nested suites, with clean fields', () => {
    const { failures } = extractFailures(report);
    expect(failures).toEqual([
      {
        title: 'fails',
        file: 'api/b.spec.ts',
        line: 10,
        project: 'api',
        status: 'failed',
        message: 'Error: available wrong\n\nExpected: 1\nReceived: 2',
        moreErrors: ['Error: database invariants after this test'],
      },
    ]);
  });

  test('lists flaky tests separately and ignores passed and skipped ones', () => {
    const { flaky } = extractFailures(report);
    expect(flaky.map((f) => f.title)).toEqual(['flaky one']);
  });

  test('a report with no suites has no failures', () => {
    expect(extractFailures({ suites: [] })).toEqual({ failures: [], flaky: [] });
  });
});

test.describe('cleanMessage', { tag: '@unit' }, () => {
  test('strips colour codes', () => {
    expect(cleanMessage(`${ESC}[2mexpect(${ESC}[22m${ESC}[31mreceived${ESC}[39m)`)).toBe(
      'expect(received)',
    );
  });

  test('drops the code frame so quoted test code cannot match a rule', () => {
    const raw =
      'TypeError: x is undefined\n\n  16 |   const a = 1;\n> 17 |   expect(a).toBe(2);\n     |   ^';
    expect(cleanMessage(raw)).toBe('TypeError: x is undefined');
  });
});

test.describe('keyLines', { tag: '@unit' }, () => {
  test('keeps the first line and the Expected and Received lines', () => {
    const message =
      'Error: available = 100000.00\n\nexpect(received).toBe(expected)\n\nExpected: 9879000\nReceived: 9250000';
    expect(keyLines(message)).toBe(
      'Error: available = 100000.00 / Expected: 9879000 / Received: 9250000',
    );
  });
});

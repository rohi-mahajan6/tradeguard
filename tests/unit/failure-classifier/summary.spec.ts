import { expect, test } from '@playwright/test';
import { classify } from '../../../tools/failure-classifier/classify';
import type { Failure } from '../../../tools/failure-classifier/report';
import { renderSummary } from '../../../tools/failure-classifier/summary';

function failure(overrides: Partial<Failure>): Failure {
  return {
    title: 'a test',
    file: 'api/x.spec.ts',
    line: 1,
    project: 'api',
    status: 'failed',
    message: '',
    moreErrors: [],
    ...overrides,
  };
}

test.describe('renderSummary', { tag: '@unit' }, () => {
  test('groups failures by category, biggest group first, with hints and key lines', () => {
    const failures = [
      failure({
        title: 'cancel releases funds',
        file: 'api/orders/cancel.spec.ts',
        line: 12,
        message: 'Error: funds after cancel\n\nexpect(received).toEqual(expected)',
      }),
      failure({
        title: 'parallel buys',
        file: 'concurrency/orders.spec.ts',
        line: 12,
        message: 'Error: statuses: 201,500\n\nExpected: 4\nReceived: 0',
      }),
      failure({
        title: 'ui cancel',
        file: 'ui/orders.spec.ts',
        line: 15,
        project: 'ui',
        message:
          'Error: expect(locator).toHaveText(expected) failed\nExpected: "0.00"\nReceived: "12300.00"',
        moreErrors: ['Error: database invariants after this test'],
      }),
    ].map(classify);

    expect(renderSummary(failures, [])).toBe(
      [
        '## Test failure summary',
        '',
        '3 failed tests.',
        '',
        '| Category | Failures | What to check first |',
        '| --- | --- | --- |',
        '| data-mismatch | 2 | A value is wrong: compare Expected and Received (money, status, price). |',
        '| server-error | 1 | The app threw an error. docker compose logs app has the stack trace. |',
        '',
        '### data-mismatch (2)',
        '',
        '- `api/orders/cancel.spec.ts:12` cancel releases funds (api)',
        '  `Error: funds after cancel`',
        '- `ui/orders.spec.ts:15` ui cancel (ui)',
        '  `Error: expect(locator).toHaveText(expected) failed / Expected: "0.00" / Received: "12300.00"`',
        '  then: `Error: database invariants after this test`',
        '',
        '### server-error (1)',
        '',
        '- `concurrency/orders.spec.ts:12` parallel buys (api)',
        '  `Error: statuses: 201,500 / Expected: 4 / Received: 0`',
        '',
      ].join('\n'),
    );
  });

  test('says so when nothing failed', () => {
    expect(renderSummary([], [])).toBe('## Test failure summary\n\nNo failed tests.\n');
  });

  test('lists flaky tests in their own section', () => {
    const summary = renderSummary([], [failure({ title: 'sometimes slow', project: 'ui' })]);
    expect(summary).toContain('### Flaky (1): failed first, passed on retry');
    expect(summary).toContain('- `api/x.spec.ts:1` sometimes slow (ui)');
  });

  test('replaces backticks so an error cannot break the markdown', () => {
    const summary = renderSummary([classify(failure({ message: 'Error: bad `value`' }))], []);
    expect(summary).toContain("`Error: bad 'value'`");
  });
});

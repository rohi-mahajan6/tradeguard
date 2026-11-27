import { expect, test } from '@playwright/test';
import { classify } from '../../../tools/failure-classifier/classify';
import type { Failure } from '../../../tools/failure-classifier/report';
import { samples } from '../../test-data/failure-samples';

function failure(message: string): Failure {
  return {
    title: 'a test',
    file: 'api/x.spec.ts',
    line: 1,
    project: 'api',
    status: 'failed',
    message,
    moreErrors: [],
  };
}

test.describe('classify: real failures from this suite', { tag: '@unit' }, () => {
  const cases: [keyof typeof samples, string][] = [
    ['appDown', 'environment'],
    ['parallelBuys500', 'server-error'],
    ['invariantsOnly', 'data-integrity'],
    ['wsSchema', 'contract'],
    ['seqBackwards', 'websocket'],
    ['uiElementMissing', 'ui-timeout'],
    ['uiClickTimeout', 'ui-timeout'],
    ['fundsMismatch', 'data-mismatch'],
    ['uiWrongText', 'data-mismatch'],
    ['toContainFailed', 'assertion'],
    ['testCodeTypeError', 'test-code'],
  ];
  for (const [name, category] of cases) {
    test(`${name} is ${category}`, () => {
      expect(classify(failure(samples[name])).category).toBe(category);
    });
  }
});

// Written by hand in Playwright's format, for cases the broken runs did not happen to produce.
test.describe('classify: hand-written cases', { tag: '@unit' }, () => {
  const cases: [string, string, string][] = [
    [
      'a 500 where a status was expected',
      'Error: POST /orders\n\nexpect(received).toBe(expected)\n\nExpected: 201\nReceived: 500',
      'server-error',
    ],
    [
      'an expired token that was accepted',
      'expect(received).toBe(expected) // Object.is equality\n\nExpected: 401\nReceived: 200',
      'auth',
    ],
    [
      'a login that failed in a helper',
      'Error: login as trader1: {"error":"account locked after 5 failed login attempts"}',
      'auth',
    ],
    [
      'a response that broke its schema',
      'Error: GET /orders/3 should match the order schema\n\n+   "(root) must NOT have additional properties"',
      'contract',
    ],
    [
      'a refused connection',
      'Error: apiRequestContext.get: connect ECONNREFUSED ::1:3000',
      'environment',
    ],
    ['a message no rule knows', 'Error: something new happened', 'unknown'],
  ];
  for (const [name, message, category] of cases) {
    test(`${name} is ${category}`, () => {
      expect(classify(failure(message)).category).toBe(category);
    });
  }
});

test.describe('classify: rule order', { tag: '@unit' }, () => {
  test('a 500 inside a status assertion is a server error, not a value mismatch', () => {
    expect(samples.parallelBuys500).toContain('.toBe(');
    expect(classify(failure(samples.parallelBuys500)).category).toBe('server-error');
  });

  test('a wrong value in a UI assertion is a mismatch even though it waited', () => {
    expect(samples.uiWrongText).toContain('Timeout:');
    expect(classify(failure(samples.uiWrongText)).category).toBe('data-mismatch');
  });

  test('invariant and schema failures win over the toEqual they are built on', () => {
    expect(classify(failure(samples.invariantsOnly)).category).toBe('data-integrity');
    expect(classify(failure(samples.wsSchema)).category).toBe('contract');
  });

  test('every category comes with a hint', () => {
    for (const message of [...Object.values(samples), 'Error: something new happened']) {
      expect(classify(failure(message)).hint.length).toBeGreaterThan(0);
    }
  });
});

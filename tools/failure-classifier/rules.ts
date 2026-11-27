import type { Failure } from './report';

export type Category =
  | 'environment'
  | 'server-error'
  | 'auth'
  | 'data-integrity'
  | 'contract'
  | 'websocket'
  | 'ui-timeout'
  | 'data-mismatch'
  | 'assertion'
  | 'test-code'
  | 'unknown';

export type Rule = {
  category: Category;
  hint: string;
  matches: (failure: Failure) => boolean;
};

const AUTH_STATUS = /\b(Expected|Received):\s*(401|403|423)\b/;

// Order matters: the first rule that matches wins. More specific causes come first, so a 500
// inside a status assertion is reported as a server error and not as a plain value mismatch.
export const rules: Rule[] = [
  {
    category: 'environment',
    hint: 'Check docker compose ps and the app logs before reading any test code.',
    matches: (f) =>
      /ECONNREFUSED|ECONNRESET|ENOTFOUND|socket hang up|app is not reachable|test hooks are off|bug toggles on|Connection terminated|password authentication failed/i.test(
        f.message,
      ),
  },
  {
    category: 'server-error',
    hint: 'The app threw an error. docker compose logs app has the stack trace.',
    matches: (f) =>
      /statuses?:[^\n]*\b5\d\d\b/.test(f.message) ||
      /Expected:\s*\d{3}\s*\n\s*Received:\s*5\d\d\b/.test(f.message),
  },
  {
    category: 'auth',
    hint: 'Token or lockout problem. Check the user is not locked by an earlier step.',
    matches: (f) =>
      AUTH_STATUS.test(f.message) ||
      /token rejected|invalid username or password|account locked|login as \w+|login\\?\.html/i.test(
        f.message,
      ),
  },
  {
    category: 'data-integrity',
    hint: 'Stored data no longer agrees with itself, even if the response looked right.',
    matches: (f) => f.message.includes('database invariants after this test'),
  },
  {
    category: 'contract',
    hint: 'A response or message gained, lost or changed a field.',
    matches: (f) =>
      /should match the \w+ schema|must NOT have additional properties|WebSocket messages that break the schema/.test(
        f.message,
      ),
  },
  {
    category: 'websocket',
    hint: 'Feed or subscription problem. Check the feed is running and seq order.',
    matches: (f) =>
      /timed out after \d+ms waiting for|seq -?\d+ should follow -?\d+/.test(f.message),
  },
  {
    category: 'ui-timeout',
    hint: 'An element was missing or never became ready. Open the trace for this test.',
    matches: (f) =>
      /element\(s\) not found|Test timeout of \d+ms exceeded|locator\.\w+: (Test )?[Tt]imeout/.test(
        f.message,
      ),
  },
  {
    category: 'data-mismatch',
    hint: 'A value is wrong: compare Expected and Received (money, status, price).',
    matches: (f) =>
      /\.(toEqual|toBe|toStrictEqual|toMatchObject|toHaveText|toHaveValue|toHaveURL|toHaveClass)\(/.test(
        f.message,
      ),
  },
  {
    category: 'assertion',
    hint: 'A check other than a plain value comparison failed. Read the assertion message.',
    matches: (f) => /expect\(/.test(f.message),
  },
  {
    category: 'test-code',
    hint: 'The test itself crashed. This is a bug in the test, not the app.',
    matches: (f) => /^(TypeError|ReferenceError|SyntaxError|RangeError)\b/m.test(f.message),
  },
];

export const UNKNOWN_HINT = 'No rule matched. Add a rule to tools/failure-classifier/rules.ts.';

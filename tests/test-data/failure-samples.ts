// Real first-error messages from Playwright JSON reports of this suite, cleaned by cleanMessage
// and cut to their first lines. Collected by running the suite with bug toggles on, with the app
// stopped, and with a throwaway spec for the UI timeout and test-code cases.
export const samples = {
  // app container stopped: api/market.spec.ts:16
  appDown:
    'Error: app is not reachable at http://localhost:3000. Start it with: docker compose up -d --build --wait\n\n   at fixtures\\index.ts:69\n\n    at Object.base.extend.appReady.scope (tests\\fixtures\\index.ts:69:15)',
  // BUG_NO_ROW_LOCK: concurrency/orders.spec.ts:12
  parallelBuys500:
    'Error: statuses: 201,500,500,201,500,201,201,201,201,500,201,201\n\nexpect(received).toBe(expected) // Object.is equality\n\nExpected: 4\nReceived: 0\n\n    at tests\\concurrency\\orders.spec.ts:24:81',
  // BUG_DOUBLE_DEBIT, test body passed: api/orders/market-orders.spec.ts:36
  invariantsOnly:
    'Error: database invariants after this test\n\nexpect(received).toEqual(expected) // deep equality\n\n- Expected  - 1\n+ Received  + 3\n\n- Array []',
  // BUG_DOUBLE_DEBIT: api/orders/market-orders.spec.ts:10
  fundsMismatch:
    'Error: available = 100000.00 - 10 x 1240.00\n\nexpect(received).toEqual(expected) // deep equality\n\n- Expected  - 1\n+ Received  + 1\n\n  Object {',
  // BUG_DOUBLE_DEBIT: api/db-invariants.spec.ts:52
  toContainFailed:
    'Error: expect(received).toContain(expected) // indexOf\n\nExpected value: "available + blocked equals the seeded funds plus sells minus buys: user trader1: available + blocked is 9750000, trades say 10000000"\nReceived array: ["EXECUTED orders have exactly one trade and no other order has any: order 1 is EXECUTED with 0 trades", "available + blocked equals the seeded funds plus sells minus buys: user trader1: available + blocked is 9500000, trades say 10000000", "holdings equal the seeded qty plus buys minus sells: user trader1 NOVX: holds 2, seed + trades say 0"]\n\n    at tests\\api\\db-invariants.spec.ts:61:24',
  // BUG_OUT_OF_ORDER_TICKS: websocket/ticks.spec.ts:78
  seqBackwards:
    'Error: NOVX tick 2: seq 0 should follow 1\n\nexpect(received).toBe(expected) // Object.is equality\n\nExpected: 2\nReceived: 0\n\n    at expectConsecutiveSeq (tests\\websocket\\ticks.spec.ts:12:7)',
  // BUG_OUT_OF_ORDER_TICKS: websocket/ticks.spec.ts:130
  wsSchema:
    'Error: WebSocket messages that break the schema\n\nexpect(received).toEqual(expected) // deep equality\n\n- Expected  - 1\n+ Received  + 4\n\n- Array []',
  // BUG_PNL_ROUNDING: ui/portfolio.spec.ts:11
  uiWrongText:
    'Error: expect(locator).toHaveText(expected) failed\n\nLocator:  getByTestId(\'position-unrealized-ZENT\')\nExpected: "1525.00"\nReceived: "1550.00"\nTimeout:  5000ms\n\nCall log:',
  // throwaway spec: ui/sample.spec.ts:3
  uiElementMissing:
    'Error: expect(locator).toHaveText(expected) failed\n\nLocator: getByTestId(\'no-such-element\')\nExpected: "x"\nTimeout: 1000ms\nError: element(s) not found\n\nCall log:',
  // throwaway spec: ui/sample.spec.ts:8
  uiClickTimeout: 'Test timeout of 4000ms exceeded.',
  // throwaway spec: ui/sample.spec.ts:14
  testCodeTypeError:
    "TypeError: Cannot read properties of undefined (reading 'id')\n\n    at tests\\ui\\zz-failure-samples.spec.ts:17:21",
};

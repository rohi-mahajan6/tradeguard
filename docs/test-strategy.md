# Test strategy

## Scope

In scope: everything a user can do in the app (login, market watch, placing and cancelling
orders, funds, portfolio) and the things a user cannot see but depends on: money correctness,
order lifecycle, price feed integrity, and behaviour under concurrent requests.

## Test levels

| Level       | Tool                       | What it proves                                                     | Where               |
| ----------- | -------------------------- | ------------------------------------------------------------------ | ------------------- |
| Unit        | Playwright test runner     | Pure rules: tick, circuit, matching, average price, money format   | `tests/unit`        |
| UI          | Playwright + page objects  | Screens work and show the right values                             | `tests/ui`          |
| API         | Playwright `request`       | Every endpoint: status codes, response schema, auth, validation    | `tests/api`         |
| DB          | `pg` helper inside tests   | The stored state is right, not just the response                   | used across suites  |
| Invariants  | SQL checks after each test | Funds, blocks, events, trades and holdings agree with each other   | `tests/helpers`     |
| Contract    | JSON Schema (ajv)          | Every response and WebSocket message has exactly the agreed fields | `tests/test-data`   |
| Integration | Playwright + API + DB      | UI value == API value == DB value after an action                  | `tests/integration` |
| WebSocket   | `ws` client                | Subscriptions, seq ordering, no stale symbols                      | `tests/websocket`   |
| Concurrency | parallel API calls         | No lost updates or overspending under row locks                    | `tests/concurrency` |
| Performance | k6                         | Latency and error rate under load for login, quote, place order    | `perf/`             |

Most coverage sits at the API and DB levels because they are fast and stable. UI tests cover the
main user journeys and anything that only exists in the UI (rendering, live updates, validation
messages).

## Risk-based priority

I rate risk by impact (money or trust lost) times likelihood (how easy it is to break).

| Scenario                                           | Impact | Likelihood | Tag           | Why                                                                       |
| -------------------------------------------------- | ------ | ---------- | ------------- | ------------------------------------------------------------------------- |
| Funds block, release and debit are exact           | High   | Medium     | `@critical`   | Wrong money is the worst failure a trading app can have                   |
| Parallel orders cannot overspend                   | High   | Medium     | `@critical`   | Race conditions are easy to introduce and hard to spot in manual testing  |
| Cancel releases blocked funds; cancel twice is 409 | High   | Medium     | `@critical`   | Stuck funds and double releases both corrupt balances                     |
| Order status follows the allowed lifecycle         | High   | Medium     | `@critical`   | Invalid transitions mean orders execute or cancel when they should not    |
| LIMIT and SL execute at the right price and moment | High   | Medium     | `@critical`   | Boundary conditions (price exactly at limit or trigger) are common bugs   |
| Expired or foreign tokens are rejected             | High   | Low        | `@critical`   | One user seeing or cancelling another user's orders is a security failure |
| Order validation (qty, tick, circuit, SL rules)    | Medium | High       | `@regression` | Many rules, easy to break one when editing another                        |
| Tick seq strictly increases; no stale symbols      | Medium | Medium     | `@regression` | Out-of-order or frozen prices lead to bad trading decisions               |
| P&L and average price are correct                  | Medium | Medium     | `@regression` | Rounding errors in money show up in user statements                       |
| Login, market watch, place and cancel from the UI  | Medium | Low        | `@smoke`      | Fast signal that the app is up and the main path works                    |

`@smoke` runs in under a minute. `@smoke` and `@critical` run on every pull request. The full
suite runs nightly.

Each bug toggle in `docs/bug-toggles.md` maps to one or more of these risks. A toggle that no test
catches is a gap in this strategy.

## Entry criteria

- `docker compose up` brings up the app and the database healthy.
- Migrations and seed data apply cleanly.
- Lint and typecheck pass.

## Exit criteria

- All `@smoke` and `@critical` tests pass.
- New or changed tests pass 3 runs in a row.
- Every bug toggle is caught by at least one test.
- k6 thresholds (p95 latency, error rate) pass on the smoke profile.

## Test data and isolation

Every test starts from a known state: an auto fixture calls `/test/reset` before each test, and
after each test it checks the database invariants in one consistent snapshot.
Prices are set through `/test/price` with the feed paused when a test needs exact values. Test
data lives in `tests/test-data/`.

## Out of scope

- Real market data, real brokers, real payments.
- Partial fills, order modification, multiple exchanges, margin and short selling.
- Cross-browser coverage beyond Chromium (Firefox is optional).
- Security testing beyond auth and authorization checks (no penetration testing).
- Mobile layouts and accessibility audits.

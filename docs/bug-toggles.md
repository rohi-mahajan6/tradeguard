# Bug toggles

Each toggle injects one known defect into the app. They exist to prove the tests catch real bugs:
a toggle that no test catches is a gap in the test suite, not a feature.

All toggles are off unless the env var is exactly `true`. When any toggle is on, the app logs a
warning at startup and lists it in `GET /health` under `bugs`. A normal test run refuses to start
against an app that reports bugs; only the bug hunt (`BUG_HUNT=1`) runs tests against a broken app.

Every injected bug is deterministic (a fixed symbol, a fixed every-3rd-tick pattern), so the hunt
gives the same answer every run.

## Running the hunt

```bash
docker compose up -d --build --wait
npm run bug-hunt            # tagged tests per toggle, about 1 minute
npm run bug-hunt -- --full  # whole suite per toggle, about 12 minutes
```

For each toggle the script restarts the app container with only that toggle on, checks `/health`
reports it, runs the tests, and requires at least one failure. It restarts the app with every
toggle off at the end and writes the result to `test-results/bug-hunt.md`. It exits non-zero if any
toggle is not caught.

To try one by hand:

```bash
BUG_CANCEL_NO_RELEASE=true docker compose up -d --wait app
BUG_HUNT=1 npx playwright test --grep @bug-cancel-no-release
docker compose up -d --wait app   # back to normal
```

## The toggles

Each section lists the defect, where it lives, and the tests tagged to catch it. "Also caught by"
comes from the full-suite hunt and shows how far each bug spreads beyond the tests written for it.

### BUG_DOUBLE_DEBIT

- Defect: a BUY execution takes the cost from the user's funds twice.
- Code: `settleBuy` in `app/src/services/fundsService.ts`.
- Tag: `@bug-double-debit`
  - `api/orders/market-orders.spec.ts` MARKET BUY fills at the current price and debits qty x price
  - `api/orders/limit-orders.spec.ts` BUY LIMIT executes when the price reaches the limit
- Also caught by: 16 more tests in the full run, almost every test that executes a BUY. Most of
  them never assert on funds; the funds ledger invariant after the test catches it.

### BUG_NO_ROW_LOCK

- Defect: `lockFunds` reads the funds row without `FOR UPDATE`, so parallel requests for one user
  read the same balance and both act on it.
- Code: `lockFunds` in `app/src/services/fundsService.ts`.
- Tag: `@bug-no-row-lock`
  - `concurrency/orders.spec.ts` parallel buys never spend more than the available funds
  - `concurrency/orders.spec.ts` parallel sells never sell more shares than held
- What it looks like: some of the parallel requests fail with 500 (a funds or holdings update hits
  a database constraint) instead of a clean 422 rejection.

### BUG_STALE_PRICE

- Defect: the feed silently stops moving TRIQ. No database update and no tick, while every other
  symbol keeps going. `/test/price` still works for TRIQ.
- Code: `moveAllPrices` in `app/src/services/priceFeed.ts`.
- Tag: `@bug-stale-price`
  - `api/market.spec.ts` running feed moves prices and keeps them on tick and inside the circuit
  - `websocket/ticks.spec.ts` every symbol keeps ticking (no stale symbol)

### BUG_OUT_OF_ORDER_TICKS

- Defect: every 3rd feed tick of a symbol is broadcast with a seq 2 lower than the one saved. The
  database is right; only what WebSocket clients receive is wrong.
- Code: `withBrokenSeq` in `app/src/services/priceFeed.ts`.
- Tag: `@bug-out-of-order-ticks`
  - `websocket/ticks.spec.ts` ticks for a symbol arrive with seq increasing by exactly one
- Also caught by: `every symbol keeps ticking` and `resume starts ticks again with no gap in seq`.

### BUG_PNL_ROUNDING

- Defect: unrealized P&L rounds the per-share gain to whole rupees before multiplying by qty. A
  gain of 30.50 per share on 50 shares shows 1550.00 instead of 1525.00.
- Code: `unrealizedPnl` in `app/src/services/portfolioService.ts`.
- Tag: `@bug-pnl-rounding`
  - `api/portfolio.spec.ts` seeded holdings show average price, LTP and unrealized P&L
  - `ui/portfolio.spec.ts` shows seeded positions and P&L in rupees

### BUG_TOKEN_NO_EXPIRY

- Defect: JWT verification ignores `exp`, so an expired token is still accepted.
- Code: `verifyToken` in `app/src/auth/token.ts`.
- Tag: `@bug-token-no-expiry`
  - `api/auth.spec.ts` expired token is rejected
  - `ui/auth.spec.ts` an expired token sends the user back to login with a message

### BUG_CANCEL_NO_RELEASE

- Defect: cancel marks the order CANCELLED but leaves its money blocked.
- Code: `cancelOrder` in `app/src/services/orderService.ts`.
- Tag: `@bug-cancel-no-release`
  - `api/orders/cancel.spec.ts` cancelling an OPEN BUY LIMIT releases exactly the blocked amount
  - `ui/orders.spec.ts` cancelling an open order from the table releases the funds
- Also caught by: 7 more tests in the full run (double cancel, SL cancel, the parallel cancel and
  cancel-versus-execute races, the UI-to-DB flow), through their own funds checks and the
  blocked-funds invariant.

## Last full-suite hunt

`npm run bug-hunt -- --full`, 227 tests per toggle:

| Toggle                 | Tests failed | Caught |
| ---------------------- | ------------ | ------ |
| BUG_DOUBLE_DEBIT       | 18           | yes    |
| BUG_NO_ROW_LOCK        | 2            | yes    |
| BUG_STALE_PRICE        | 2            | yes    |
| BUG_OUT_OF_ORDER_TICKS | 3            | yes    |
| BUG_PNL_ROUNDING       | 2            | yes    |
| BUG_TOKEN_NO_EXPIRY    | 2            | yes    |
| BUG_CANCEL_NO_RELEASE  | 9            | yes    |

The narrow ones (2 tests each) are the defects that only one kind of test can see: a race needs
parallel requests, a stale symbol needs a long enough watch of the feed, an expired token needs a
token that is actually expired. Those are the tests to protect when trimming the suite.

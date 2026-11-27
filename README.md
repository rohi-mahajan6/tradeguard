# TradeGuard

A small simulated stock trading app and the test automation I built around it. The symbols are
fictional, prices come from a random walk and there is no real money. The app exists so the tests
have something real to check: an HTTP API, a WebSocket price feed, money held in PostgreSQL under
row locks, and a browser UI.

## What is in here

| Part                                                                         | Where                                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| App: Express + TypeScript API, WebSocket feed, order matching                | `app/src`                                                            |
| UI: plain HTML and JavaScript, every control has a `data-testid`             | `app/public`                                                         |
| Tests: Playwright for unit, API, WebSocket, DB, concurrency, UI and UI-to-DB | `tests`                                                              |
| Design notes                                                                 | `docs/architecture.md`, `docs/test-strategy.md`, `docs/decisions.md` |

## Running it

You need Node 22 or later and Docker.

```bash
cp .env.example .env
npm ci
npx playwright install chromium
docker compose up -d --build --wait     # postgres + app on http://localhost:3000
curl -X POST localhost:3000/test/reset  # seed users, instruments and prices
```

Open http://localhost:3000 and log in as `trader1`, `trader2`, `lowfunds` or `holder1`. The password
is `SEED_PASSWORD` from `.env`.

To watch live ticks in the terminal: `npm run watch-ticks -- NOVX ZENT`.

## Running the tests

The app must be running (see above). Tests reset the database before each test.

```bash
npm test                 # everything
npm run test:unit        # pure functions, no app needed
npm run test:api         # API, WebSocket and concurrency tests, no browser
npm run test:ui          # UI and UI-to-DB tests in Chromium
npm run test:smoke       # tests tagged @smoke
npm run test:critical    # tests tagged @critical
npx playwright show-report
```

Lint, formatting and type checks:

```bash
npm run lint && npm run format:check && npm run typecheck
```

## How the tests stay deterministic

- `POST /test/reset` re-seeds the database before every test, and tests run one at a time.
- `POST /test/feed/pause` stops the random price feed. `POST /test/price` sets an exact price, and
  by the time it returns every order that price affects has already executed or triggered.
- WebSocket waits resolve on the message itself. There are no fixed sleeps.
- Expected values (circuit limits, P&L, average prices) are worked out by hand in
  `tests/test-data`, not computed with the app's own code.
- After every test, SQL checks confirm the database still agrees with itself (funds, blocks,
  order events, trades, holdings). Every API response and WebSocket message is checked against a
  JSON Schema.

These test hooks exist only when `TEST_HOOKS=true`. Each run also writes `allure-results/` for an
Allure report.

## CI

| Workflow                         | When                                  | What it runs                                                                                     |
| -------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `.github/workflows/pr.yml`       | every pull request and push to `main` | lint, format, types, unit tests, then `@smoke` and `@critical` against the app in docker compose |
| `.github/workflows/nightly.yml`  | every night, or by hand               | the whole suite, then the Allure report published to GitHub Pages                                |
| `.github/workflows/bug-hunt.yml` | every Monday, or by hand              | `npm run bug-hunt`, with the result table in the job summary                                     |

Every workflow uses standard GitHub runners and starts the app the same way as locally,
with `docker compose up -d --build --wait`. GitHub Pages must be set to deploy from GitHub Actions
(Settings, Pages, Source) before the nightly report can publish.

## Performance

k6 runs from a compose service, so it needs nothing installed beyond Docker. Start the app first.

```bash
npm run perf:smoke   # 1 user, 30 s, tight latency thresholds
npm run perf:ws      # 50 WebSocket clients for 20 s, no client may see seq go backwards
npm run perf:load    # market readers, traders sharing funds rows, and logins, for 70 s
```

Each script fails (exit code 99) when a threshold is crossed. The load test also checks after the run
that every trader's funds came back to where they started, because a lost update is invisible in
latency numbers.

## Failure classifier

After a failed run, `npm run classify-failures` reads `reports/playwright.json` and sorts each
failure into a category (environment, server-error, auth, data-integrity, contract, websocket,
ui-timeout, data-mismatch, assertion, test-code, unknown) with a hint on where to look first. It
writes `reports/failure-summary.md`, and in CI it adds the same markdown to the job summary. The
bug hunt labels its failures the same way.

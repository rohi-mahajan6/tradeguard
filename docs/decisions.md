# Decisions

Short notes on choices I made and why. Newest at the bottom.

## 1. Simulated price feed instead of a real broker API

I generate prices myself: a random walk every second, rounded to the tick size and kept inside
the circuit limits.

Why: tests need to control prices. With a real feed I cannot make a LIMIT order execute exactly
at its limit price, and tests would fail whenever the market is closed or the API is down. Real
broker APIs also need accounts and keys, and this project uses free tools only.

Trade-off: the feed does not behave like a real market (no volume, no order book). That is fine
because I am testing my own order and funds logic, not market behaviour.

## 2. Money stored as integer paise

All money in the database and the API is a `BIGINT` count of paise. The UI divides by 100 for
display.

Why: floating point cannot represent most decimal values exactly. `0.1 + 0.2` is
`0.30000000000000004` in JavaScript. Over many trades these errors add up and balances stop
matching. Integers add and subtract exactly. Tick size 0.05 becomes 5 paise, so the tick check is
`price % 5 === 0`.

Trade-off: average buy price can need rounding (for example 3 buys at different prices). I round
in one place, with one documented rule, so tests know exactly what to expect.

## 3. Plain SQL and the `pg` driver, no ORM

Migrations are `.sql` files and queries are written by hand.

Why: the concurrency rules depend on exact SQL, mainly `SELECT ... FOR UPDATE` inside a
transaction. With raw SQL I can see and explain exactly which statement takes the lock. Tests also
query the DB directly, so the app and the tests use the same SQL. An ORM would add a layer I would
have to explain without gaining much in an app this size.

Trade-off: no automatic types from the schema. I write small TypeScript types for the rows I use.

## 4. bcryptjs instead of bcrypt

I hash passwords with `bcryptjs`, the pure JavaScript version.

Why: `bcrypt` is a native module. It needs a compiler toolchain on Windows and a matching build
in the Docker image and in CI. `bcryptjs` installs everywhere with no build step and produces the
same hashes.

Trade-off: it is slower than the native version. That only matters for login, and the seed
hashes the shared test password once, not once per user.

## 5. Account lockout after 5 failed logins

The 5th wrong password locks the account and returns 423. A locked account returns 423 even with
the right password. A successful login resets the counter. Only `/test/reset` unlocks.

Why: lockout is a common requirement in trading apps and gives the auth tests a real rule to
check, including a concurrency case. The login reads the user row with `SELECT ... FOR UPDATE`,
so parallel wrong attempts are counted one at a time and the counter cannot skip past 5.

An unknown username returns the same 401 as a wrong password, and still runs a bcrypt compare, so
neither the response nor its timing shows which usernames exist.

Trade-off: there is no automatic unlock after a timeout. That would need clock control in tests,
and nothing else needs it yet.

## 6. Test hooks are not mounted when TEST_HOOKS is off

The `/test/*` router is only added to Express when `TEST_HOOKS=true`. With it off, the routes do
not exist and return the normal 404.

Why: a check inside each handler is easy to forget in a new hook. Not mounting the router at all
means a missing check cannot expose a reset endpoint.

## 7. TypeScript runs through tsx, with no build step

The app runs with `tsx` locally and in Docker. There is no compiled `dist` folder.

Why: this is a test target, not a production service. Skipping the build keeps the Dockerfile
short and removes a whole class of "the build is stale" problems while I change the app.

Trade-off: startup is a little slower because files are compiled on load. For an app this size it
is under a second.

## 8. The database is the source of truth for prices

Every feed tick reads the current prices from the `prices` table and writes the new ones back in
one transaction. `seq` is increased in SQL (`seq = seq + 1 ... RETURNING`), not in a JavaScript
counter.

Why: the order engine (next phase) and the tests read prices from the database, so they must see
exactly what was broadcast. `/test/reset` also resets prices and seq without any extra code,
because there is no in-memory copy to forget.

Trade-off: 8 small updates per second hit the database. That is nothing for Postgres, and if
there were thousands of symbols I would batch them into one statement.

## 9. Price writes run one at a time through an in-process queue

Feed ticks, `/test/price` and the WebSocket subscribe snapshot all go through one promise chain.
Each step commits, then broadcasts, before the next step starts.

Why: without it, a feed tick and a `/test/price` call for the same symbol could commit in one
order and broadcast in the other, and clients would see seq go backwards. That is exactly the
defect `BUG_OUT_OF_ORDER_TICKS` simulates, so the real app must never do it by accident.

Trade-off: this only works because there is one app process. With several instances I would need
the ordering to come from the database, for example by publishing through Postgres
`LISTEN/NOTIFY`.

## 10. Tests run one at a time and reset before each test

Playwright runs with one worker. An auto fixture calls `/test/reset` before every test, which
re-seeds the database and restarts the price feed.

Why: all tests share one database and one price feed. A reset in one worker would wipe data that a
test in another worker is in the middle of using. One worker plus a reset per test means every test
starts from the same state and no test depends on another. The whole suite takes under 30 seconds,
so parallel runs would not buy much yet.

Trade-off: the suite gets slower as it grows. When it does, I would give each worker its own users
and symbols and only reset what that worker owns.

## 11. Expected values in tests are written by hand

The circuit limits in `tests/test-data/instruments.ts` are worked out by hand, not computed with
the app's `circuitLimits` function.

Why: if a test computes the expected value with the code under test, a bug in that code produces
the same wrong answer on both sides and the test still passes.

## 12. Order matching runs inside the price queue, and once more at placement

After every price write (a feed tick or `/test/price`) the matching engine checks that symbol's
live orders before the write is considered finished. A new LIMIT or SL order is also checked
against the current price as soon as it is placed.

Why: when `/test/price` returns, every order that price affects has already triggered or
executed, so tests can assert straight away with no polling. Matching at placement means a BUY
LIMIT at or above the market fills at once, as on a real exchange, instead of waiting for the
next tick.

Trade-off: a slow matching pass delays the next tick. With a few orders per symbol that is a few
milliseconds.

## 13. One lock order: funds row first, then the order row

Placing, matching and cancelling all start by locking the user's `funds` row with
`SELECT ... FOR UPDATE`, then lock the order row. The order status is re-read under the lock
before anything changes.

Why: the funds lock makes all of one user's order actions run one at a time, which is what keeps
balances right under parallel requests. Taking the locks in the same order everywhere means two
transactions can never wait on each other in a cycle, so there are no deadlocks. Re-reading the
status under the lock is what stops a cancel and an execution from both succeeding.

## 14. Sellable quantity counts open SELL orders

A SELL is checked against held qty minus the qty already in OPEN or TRIGGER_PENDING SELL orders.
No shares are moved or blocked until the sell executes.

Why: without this, a user holding 10 could place two SELL orders of 10 and the second would fail
only at execution time, with no clean rejection.

## 15. SL trigger on the wrong side of the price is a 400, not a saved rejection

A BUY SL with trigger above its price, or a SELL SL with trigger below its price, is answered with
400 and not saved.

Why: the order rules split failures into malformed input (400, not saved) and business-rule failures
that depend on the account (422, saved as REJECTED). The trigger rule only looks at the request's
own fields, like the tick and circuit checks, so it belongs with them.

## 16. Plain HTML and vanilla JavaScript for the UI, with no build step

The UI is four HTML pages and small ES modules in `app/public`, served by Express.

Why: the UI is the thing under test, not the product. Plain modules load straight in the browser,
so there is no bundler to configure and nothing to rebuild. Every interactive element has a
`data-testid`, so the page objects never depend on layout or CSS classes.

## 17. The token lives in localStorage, and UI tests inject it

After login the UI stores the JWT in `localStorage`. UI tests log in through the API and pass the
token to the browser with Playwright's `storageState`. Only `tests/ui/auth.spec.ts` uses the login
form.

Why: logging in through the form in every test is slow and makes every test fail when the login
page breaks. One focused set of login tests is enough.

Trade-off: `localStorage` can be read by any script on the page, so a real app would use an
`HttpOnly` cookie. This app has no third-party scripts, and the simpler setup is easier to test.

## 18. Pages poll the API every second and only redraw when the data changed

The orders and portfolio pages refresh every second, because order status and P&L change when
prices tick. They compare the new response with the last one and skip the redraw when nothing
changed.

Why: redrawing the table every second would detach a Cancel button while someone is clicking it,
which shows up as flaky UI tests. Polling is simpler than pushing order updates over the
WebSocket, and once a second is fast enough for a person reading the screen.

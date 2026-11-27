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

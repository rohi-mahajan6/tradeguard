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

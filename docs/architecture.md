# Architecture

TradeGuard is one Node.js process (Express + a `ws` WebSocket server) in front of one PostgreSQL
database. The app is deliberately small. The test system around it is the real subject of the repo.

## Components

```mermaid
flowchart LR
  subgraph Clients
    UI[Browser UI<br/>app/public]
    T[Playwright tests<br/>UI / API / DB / WS]
    K[k6 scripts]
  end

  subgraph App[Node.js app]
    R[Express routes<br/>auth, market, orders,<br/>portfolio, test-hooks]
    OS[orderService]
    FS[fundsService]
    ME[matchingEngine]
    PF[priceFeed]
    WS[WebSocket server]
  end

  DB[(PostgreSQL 16)]

  UI -- HTTP + JWT --> R
  UI -- ticks --- WS
  T --> R
  T --- WS
  T -- direct SQL checks --> DB
  K --> R

  R --> OS --> FS
  OS --> DB
  FS --> DB
  PF -- every 1s --> ME
  PF --> WS
  PF --> DB
  ME --> OS
```

| Component        | Job                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| Express routes   | HTTP API. Validates input, checks the JWT, calls services.                                     |
| orderService     | Validates orders against domain rules, writes orders and order_events.                         |
| fundsService     | Blocks, releases and debits money. Always inside the caller's transaction.                     |
| priceFeed        | Moves each symbol's price every second (random walk, tick size, circuit limits).               |
| matchingEngine   | On every tick, checks live orders for that symbol and executes or triggers them.               |
| WebSocket server | Pushes ticks to clients that subscribed to a symbol.                                           |
| Test hooks       | `/test/*` routes to reset data, set prices and pause the feed. Only on when `TEST_HOOKS=true`. |

## HTTP API

All money and prices are integer paise. Routes marked "token" need `Authorization: Bearer <jwt>`.

| Method and path             | Auth  | What it does                                                                   |
| --------------------------- | ----- | ------------------------------------------------------------------------------ |
| `POST /auth/login`          |       | `{username, password}` returns `{token}`. 401 wrong credentials, 423 locked.   |
| `GET /me`                   | token | User and funds (`availablePaise`, `blockedPaise`).                             |
| `GET /market/instruments`   |       | Every symbol with circuit limits and current price.                            |
| `GET /market/quote/:symbol` |       | One symbol. 404 if unknown.                                                    |
| `POST /orders`              | token | Place an order. 201 accepted, 400 malformed (not saved), 422 rejected (saved). |
| `GET /orders`               | token | My last 100 orders, newest first.                                              |
| `GET /orders/:id`           | token | One of my orders. 404 for someone else's.                                      |
| `POST /orders/:id/cancel`   | token | Cancel an OPEN or TRIGGER_PENDING order. 409 otherwise.                        |
| `GET /portfolio`            | token | Positions with average price, LTP and P&L, plus totals.                        |
| `POST /test/*`              |       | Test hooks, only when `TEST_HOOKS=true`. See below.                            |

## Placing an order (BUY LIMIT)

```mermaid
sequenceDiagram
  participant C as Client
  participant R as POST /orders
  participant O as orderService
  participant DB as PostgreSQL

  C->>R: { symbol, side: BUY, type: LIMIT, qty, price } + JWT
  R->>R: verify JWT, validate shape (400 on bad input)
  R->>O: placeOrder(userId, input)
  O->>DB: BEGIN
  O->>DB: SELECT ... FROM funds WHERE user_id = $1 FOR UPDATE
  alt not enough available funds
    O->>DB: INSERT orders (REJECTED), INSERT order_events
    O->>DB: COMMIT
    O-->>C: 422 insufficient funds
  else enough funds
    O->>DB: UPDATE funds: available -= qty*price, blocked += qty*price
    O->>DB: INSERT orders (OPEN), INSERT order_events (NULL -> OPEN)
    O->>DB: COMMIT
    O-->>C: 201 { orderId, status: OPEN }
  end
```

Later, when a tick arrives with LTP at or below the limit price, the matching engine runs a second
transaction: lock the funds row, move the blocked amount to a debit, set the order to EXECUTED,
insert a trade, update holdings and write the order event.

The `FOR UPDATE` lock is the important part. Two requests from the same user cannot both read the
same balance and both spend it. `BUG_NO_ROW_LOCK` removes this lock so the concurrency tests can
show the difference.

## Price ticks over WebSocket

```mermaid
sequenceDiagram
  participant PF as priceFeed
  participant DB as PostgreSQL
  participant ME as matchingEngine
  participant WS as WebSocket server
  participant C as Subscribed client

  C->>WS: { type: subscribe, symbols: [NOVX] }
  WS-->>C: { type: subscribed, symbols: [NOVX] }
  WS-->>C: current tick for NOVX (snapshot)
  loop every 1s (unless paused)
    PF->>PF: new ltp = round to tick(ltp * (1 + small random %)), clamp to circuit
    PF->>DB: UPDATE prices SET ltp_paise, seq = seq + 1 (one transaction for all symbols)
    PF->>ME: onTick(symbol, ltp)
    PF->>WS: broadcast { type: tick, symbol, ltp, seq, ts }
    WS->>C: only to clients subscribed to that symbol
  end
```

`POST /test/price` goes through the same path as a normal tick, so a test that sets a price sees
the same broadcast and matching behaviour as a real tick. It works while the feed is paused, which
is how tests get exact prices. `POST /test/reset` re-seeds prices (seq back to 0) and resumes the
feed.

### Message format

Endpoint: `ws://localhost:3000/ws`. No token needed; market data is public.

| Direction        | Message                                                                                | Notes                                                                |
| ---------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| client to server | `{"type":"subscribe","symbols":["NOVX","ZENT"]}`                                       | Symbols are case-insensitive.                                        |
| client to server | `{"type":"unsubscribe","symbols":["NOVX"]}`                                            |                                                                      |
| server to client | `{"type":"subscribed","symbols":["NOVX","ZENT"]}`                                      | Lists only known symbols.                                            |
| server to client | `{"type":"unsubscribed","symbols":["NOVX"]}`                                           |                                                                      |
| server to client | `{"type":"tick","symbol":"NOVX","ltp":125615,"seq":2,"ts":"2026-11-27T04:26:10.172Z"}` | `ltp` in paise. The first tick after subscribe is the current price. |
| server to client | `{"type":"error","message":"unknown symbol FAKE"}`                                     | Also sent for invalid JSON or a wrong message shape.                 |

### Ordering guarantee

For each symbol, `seq` goes up by exactly 1 on every price change, and a subscribed client receives
the ticks in seq order with no repeats. Feed ticks, `/test/price` and the subscribe snapshot all
run through one in-process queue, one at a time, and each broadcast happens after its commit. So
the order clients see is the order the database committed. A test can assert that seq is strictly
increasing, and `BUG_OUT_OF_ORDER_TICKS` will break exactly that.

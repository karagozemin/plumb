# Safety model

## What a repair can do

The supported hedge is spot BTC assigned to a normal one-way short on the BTCUSDT linear perpetual. Only a reduce-only market buy can repair a short excess. The amount is floored to the venue quantity step and must improve net exposure without crossing zero. The preflight checks the instrument state, minimums, market maximum, cap, relevant orders, liabilities, position mode and permitted price drift. Spot excess is monitored only.

A market buy can fill at a different price or partially. Bybit receives a 0.5% market slippage tolerance. The cap uses a conservative price estimate at preflight. Exchange prices and account activity can still change between the check and execution.

## Approval and outcomes

- A preview expires after 20 seconds. **Cancel** starts selected. A stale connection, a material change or a conflicting open order invalidates approval. Submit parameters come from the server ticket.
- The application records one durable intent and one client order identity before sending. Duplicate confirmation returns the original execution. No create-order retry occurs after timeout.
- Acknowledgement leads to verification. A verified restoration requires a known terminal order, corroborating execution records, and a fresh account snapshot. Partial fills expose the actual residual and do not create another order.
- An unknown outcome holds the write lock and causes continued order reads, including after a restart. Preserve `.plumb/demo.sqlite` and check the Bybit Demo UI using the client order identity on the receipt. If evidence cannot be retrieved within Bybit's Demo retention, the app has no automatic override.

## Credential and paper boundaries

The API listens on loopback. It checks the host, rejects unexpected origins, requires an authorized session, and accepts a Demo unlock code independent of the Bybit credentials. Credentials remain in local server configuration. The authenticated host is fixed and redirects are rejected. Never copy the key or secret into the browser companion.

Paper sessions, paper orders and Demo account storage use independent namespaces. The offline Even Hub build contains the paper adapter and does not request network permissions. Screens and receipts include the environment. Use the published package or keyless local mode for judging.

The Vercel build runs entirely in a browser session. It contains no account routes or Bybit credentials. Hedge Lab changes apply to isolated scenario inputs. A shared scenario link contains the selected paper quantities and price.

The optional private Bybit Demo stream only schedules fresh reads. Signed REST data, current approval, and durable execution records remain necessary for trading and verification.

The demo covers quantity alignment and an approximate directional sensitivity. Basis, funding, margin health and liquidation require different checks.

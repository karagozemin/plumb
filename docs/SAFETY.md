# Safety model

## What a repair can do

The supported assignments are BTC, ETH and SOL spot against their USDT linear perpetual shorts. A short excess is repaired with a reduce-only IOC limit buy. A spot excess is repaired only by selling owned, unfrozen assigned inventory with borrowing disabled and the configured reserve left untouched. Quantity is floored to the venue step and must improve the target mismatch without crossing through it. Preflight checks instrument state, minimums, limit-order maximum, cap, relevant orders, liabilities, account/position mode and the approved absolute price boundary.

An IOC limit can fill partially or not at all. PLUMB derives an absolute buy ceiling or sell floor from the approved fresh book, rounds it only in the safer direction to the current tick, and validates every reported fill against it. Exchange prices and account activity can still change between preflight and submission, so confirmation repeats account, instrument, order and book checks.

## Approval and outcomes

- A preview expires after 20 seconds. **Cancel** starts selected. A stale connection, a material change or a conflicting open order invalidates approval. Submit parameters come from the server ticket.
- The application records one durable intent and one client order identity before sending. Duplicate confirmation returns the original execution. No create-order retry occurs after timeout.
- Acknowledgement leads to verification. A verified restoration requires a known terminal order, corroborating execution records, and a fresh account snapshot. Partial fills expose the actual residual and do not create another order.
- An unknown outcome holds the write lock and causes continued order reads, including after a restart. Preserve `.plumb/demo.sqlite` and check the Bybit Demo UI using the client order identity on the receipt. If evidence cannot be retrieved within Bybit's Demo retention, the app has no automatic override.

## Credential and paper boundaries

The API listens on loopback. It checks the host, rejects unexpected origins, requires an authorized session, and accepts a Demo unlock code independent of exchange credentials. Credentials remain in local server configuration. Authenticated hosts are fixed, redirects are rejected, and Bybit and OKX have independent closed write switches and one-use grants. Never copy a key, secret or passphrase into the browser companion.

Paper sessions, paper orders and Demo account storage use independent namespaces. The offline Even Hub build contains the paper adapter and does not request network permissions. Screens and receipts include the environment. Use the published package or keyless local mode for judging.

The Vercel build runs entirely in a browser session. It contains no account routes or Bybit credentials. Hedge Lab changes apply to isolated scenario inputs. A shared scenario link contains the selected paper quantities and price.

The optional private Bybit Demo stream only schedules fresh reads. Signed REST data, current approval, and durable execution records remain necessary for trading and verification.

The demo covers quantity alignment and an approximate directional sensitivity. Basis, funding, margin health and liquidation require different checks.

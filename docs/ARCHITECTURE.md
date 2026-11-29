# Architecture

## Data and environment

- `shared/hedge.ts` uses bounded decimal strings and decimal arithmetic for signed BTC and USDT exposure, gross exposure, match, mismatch and adverse-move sensitivity.
- `server/bybit.ts` pins authenticated requests to Bybit Demo. It reads Unified account information and wallet coins, the one-way short, relevant open orders, the common-price index and ask, and live instrument filters. It compares symbol-specific and settlement-scope position reads.
- `shared/paper.ts` stores simulated inventory and fills under a paper-only session. The optional server-side price read uses a public endpoint with no credentials. The offline Even Hub package uses the fixed illustrative price.
- `server/ledger.ts` provides exclusive, synchronous SQLite ownership. Paper sessions and the demo account use distinct database files. A specific Demo key is bound to its registration and journal. Switching keys with an unresolved intent fails closed.
- `src/lens.ts` drives both the companion controls and glasses. The official bridge in `src/glasses.ts` creates five text containers with one event-capture container and serializes updates. Its input gate waits for the selected screen to finish rendering before accepting a tap. The SDK provides the same event types for temple and R1 input.

## Repair flow

1. A supported fresh account and a registered pair permit a preview only for short excess.
2. The server calculates and saves an immutable, session-scoped preview with a 20-second lifetime.
3. A deliberate confirm selection and tap send only the ticket ID and approval flag. The server re-reads account and instrument data, revalidates the terms, and persists the submission intent before issuing one request.
4. Order lookup and execution history are separate reads. Terminal state and deduplicated fill quantity must agree.
5. A fresh account read must show the short reduced by that quantity, the spot unchanged, and no relevant open orders. The financial engine determines whether the hedge is restored or retains directional exposure.

Completed receipts are durable. An uncertain intent remains locked across a restart. The app resumes order and fill lookup by client order link ID and never resubmits an unresolved intent.

## Interfaces

Application requests use `/api/paper/*` or `/api/demo/*`. Reads are available at `/status`, `/hedge`, and `/execution/:id`. Writes include pair registration in Demo, scenario management in Paper Demo, and `/repair/preview`, `/repair/confirm`, and `/repair/cancel`. Request bodies accept only documented fields. Authorization uses a paper session capability or the separate Demo unlock code plus origin and loopback host checks.

Observations use local response receipt times. Large Bybit response timestamp differences, a spread of over three seconds between reads, and an observation older than ten seconds block writes. Monitoring requires two coherent observations before notifying on a changed hedge. Independent exchange reads can race with external activity, so the fresh preflight and post-fill checks both matter.

## Platform references

- [Even G2 display and container constraints](https://hub.evenrealities.com/docs/build/display)
- [Even Hub template source](https://github.com/even-realities/evenhub-templates)
- [Even Hub simulator and automation](https://hub.evenrealities.com/docs/test/simulator)
- [Bybit Demo Trading service](https://bybit-exchange.github.io/docs/v5/demo)
- [Wallet field semantics](https://bybit-exchange.github.io/docs/v5/account/wallet-balance)
- [Order request](https://bybit-exchange.github.io/docs/v5/order/create-order)
- [Execution return fields](https://bybit-exchange.github.io/docs/v5/order/execution)

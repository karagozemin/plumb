<p align="center">
  <img src="../public/plumb-emblem.png" alt="PLUMB precision balance emblem" width="112">
</p>

# PLUMB 2.0 architecture

PLUMB 2.0 extends the verified v1 execution core into an explicitly assigned multi-hedge risk system. This document describes post-submission work on `v2-development`; the [`v1.1.0`](https://github.com/karagozemin/plumb/releases/tag/v1.1.0) release and its evidence remain the competition baseline.

[← README](../README.md) · [V2 audit](V2-AUDIT.md) · [V2 tracker](../V2-TASKS.md) · [v1 architecture](ARCHITECTURE.md)

## Design invariant

Every financial conclusion belongs to one exact tuple:

```text
environment + venue + account identity + assigned wallet asset + assigned short symbol
```

PLUMB rejects two registrations that claim the same wallet asset or derivative position. It never fills an authenticated-data gap with Paper data, and it never calls an account change “verified” without matching execution evidence.

## Runtime flow

```mermaid
flowchart LR
  Registry["Typed hedge registry<br/>BTC · ETH · SOL"] --> Reader["Bybit Demo<br/>signed read adapter"]
  Reader --> Normalize["Schema + instrument<br/>normalization"]
  Normalize --> Risk["Per-pair freshness<br/>exposure + stress"]
  Risk --> Portfolio["Risk-ranked portfolio"]
  Normalize --> Correlator["Execution evidence<br/>correlator"]
  Risk --> Correlator
  Correlator --> Journal[("Risk-event journal")]
  Portfolio --> Radar["G2 Risk Radar<br/>planned"]
  Journal --> Radar
  Portfolio --> Repair["Pair-scoped repair<br/>planned"]
  Repair --> V1["v1 durable execution<br/>proven, isolated"]
```

The generalized reader is read-only. The proven v1 BTC repair state machine remains isolated until pair-scoped preview, bounds, persistence and reconciliation meet the same guarantees.

## Typed ownership model

`shared/registry.ts` contains the only supported V2 relationship definitions:

| Pair ID | Assigned wallet | Assigned derivative | Required structure |
|---|---|---|---|
| `btc-spot-btcusdt-short` | BTC | BTCUSDT | Linear perpetual, one-way short |
| `eth-spot-ethusdt-short` | ETH | ETHUSDT | Linear perpetual, one-way short |
| `sol-spot-solusdt-short` | SOL | SOLUSDT | Linear perpetual, one-way short |

An assignment stores target ratio, tolerance, drift threshold and reserved spot inventory. Environment, venue and account identity are server-owned on authenticated registration. Persisted records are revalidated when loaded.

## Observation and portfolio model

Each pair has independent wallet, position, price and instrument timestamps. The observation is usable only when every required source is fresh and the read skew remains within the accepted window. A venue or environment mismatch throws instead of degrading into a different source.

For spot quantity `S`, absolute short quantity `H`, target ratio `R` and common reference price `P`:

```text
target short        = S × R
target mismatch     = H − (S × R)
directional quantity = S − H
directional USDT     = (S − H) × P
shock estimate       = directional USDT × shock %
```

Target mismatch determines hedge alignment. Signed directional quantity describes the observed economic exposure. They are intentionally separate when a target ratio differs from 1:1. Shock output is a directional estimate—not liquidation, margin, funding, basis or total portfolio risk.

## Evidence-correlated events

```mermaid
sequenceDiagram
  participant B as Before observation
  participant A as After observation
  participant E as Authenticated executions
  participant C as Correlator
  participant J as Durable journal

  B->>C: Previous quantities
  A->>C: Fresh account quantities
  E->>C: Market, symbol, side, fill, time, account
  C->>C: Match exact context and quantity
  alt complete evidence match
    C->>J: VERIFIED_* cause
  else partial execution match
    C->>J: PARTIAL_EXECUTION
  else stale, offline or unsupported
    C->>J: DATA_QUALITY
  else change without proof
    C->>J: UNKNOWN_CAUSE
  end
```

Matching requires the same environment, venue, account, market, symbol and expected side; filled quantity must match the observed delta within the assignment tolerance and execution time must fall inside the correlation window. Incomplete matching evidence is not attached as proof. Event IDs are duplicate-safe, and history exports deterministically to JSON or CSV.

The local portfolio poll persists the last coherent observation per assignment. Only a changed spot or short quantity triggers signed execution-history reads for that pair. Multiple fills are summed before comparison; incomplete fill sets remain `UNKNOWN_CAUSE`. The companion exposes the durable timeline and downloads CSV through the authenticated request boundary, never through a credential-bearing URL.

## Risk Radar experience

The local Demo companion ranks registered pairs by unavailable data, directional drift and absolute exposure. Each card shows the assigned spot and short quantities, match and signed USDT exposure. Registration for BTC, ETH and SOL is available in the companion and changes local assignment ownership only.

On the 576×288 display, the home screen becomes `RISK RADAR n/N`. Swipe cycles risk-ranked pairs; tap opens quantities and a directional shock estimate; double-tap returns. A portfolio-reader failure is isolated from the proven v1 BTC status path, so an unavailable V2 view cannot mislabel that independent flow as offline.

## Local authenticated API

All V2 routes inherit the existing loopback origin checks and Demo bearer-token boundary.

| Method and route | Purpose | Write to exchange |
|---|---|---|
| `GET /api/demo/v2/hedges` | List explicit assignments | No |
| `POST /api/demo/v2/hedges` | Register owned legs with server-bound account context | No |
| `POST /api/demo/v2/hedges/remove` | Remove a local assignment | No |
| `GET /api/demo/v2/portfolio` | Read signed wallet/position data and public instrument/price metadata | No |
| `GET /api/demo/v2/events` | Read durable evidence-correlated risk events | No |
| `GET /api/demo/v2/events.csv` | Export the same journal as CSV | No |
| `POST /api/demo/v2/repair/preview` | Create an immutable, bounded, book-aware pair quote | No |
| `GET /api/demo/v2/repair/preview/{id}` | Read the persisted preview | No |

No V2 exchange-write route exists in this slice. `BYBIT_DEMO_WRITES_ENABLED` continues to govern only the separately proven v1 flow.

## Book-aware repair quotes

`shared/liquidity.ts` walks a fresh, correctly sorted ask book for a reduce-short buy. It validates the current instrument step and minimums, rejects crossed or shallow books, and reports average/worst fill price, spread, depth slippage, estimated fee and expected remaining directional quantity. Explicit bounds cover book age, reference divergence, fee rate, visible-depth slippage and total notional. The quote refuses a quantity that could cross through zero.

The companion sends explicit book-age, slippage, fee and notional limits to a read-only preview route. The server re-reads the signed account, instrument metadata and public Bybit linear book, then persists an immutable 20-second pair-scoped ticket containing the observation, risk, bounds and complete book walk. It is not connected to a V2 submit route yet. Confirmation must re-read the account and book, reproduce safe terms, and map the approved bounds to venue-supported bounded semantics before execution can be enabled.

The Bybit adapter now has pair-generic BTC/ETH/SOL primitives for reduce-only market submission with an approved percentage slippage bound and for independent order/fill reconciliation. They are fixture-verified but intentionally unreachable from HTTP until the V2 durable intent state machine and explicit authorization grant are complete.

The V2 execution service serializes confirmations, persists `SUBMITTING` and consumes an exact one-use assignment/quantity grant before calling the venue. Duplicate confirmation returns the same journal record. Lost responses become `UNKNOWN_OUTCOME`; restart reconciliation searches by the original client ID and never resubmits. Terminal fills must equal venue cumulative quantity and the resulting signed wallet/position observation before `VERIFIED`; partial terminal fills become `RESIDUAL_EXPOSURE` without a follow-up order. The HTTP gate defaults closed and requires both Demo writes enabled and `PLUMB_V2_DEMO_GRANT=id:assignment:REDUCE_SHORT:qty`.

Spot-excess reduction has a separate model that walks bids and enforces owned inventory, current spot `basePrecision`, `minOrderAmt`, `maxMarketOrderQty` and `reservedSpotQty`. It is labeled `inventoryOnly`, never `reduceOnly`. Bybit orders explicitly set `isLeverage=0`, `marketUnit=baseCoin` and `orderFilter=Order`. Execution requires a distinct `REDUCE_SPOT` grant; verification requires the wallet to decrease by the unique filled quantity while the assigned short remains unchanged.

Both actions use the same G2 discipline: pair preview, default Cancel, deliberate swipe to arm, tap to submit once, pending verification, and a terminal verified/residual/unresolved receipt. A server without the exact action/assignment/quantity grant rejects confirmation before durable intent or venue submission.

## Delivery status

Implemented and tested now: typed registry, persistent assignment ownership, BTC/ETH/SOL normalization, signed multi-pair Bybit Demo reads, risk-ranked aggregation, configurable directional stress, evidence-correlated event journaling/export, and a pure bounded order-book quote engine.

Still required before calling V2 complete: companion and 576×288 Risk Radar, live journal wiring, book-aware bounded repair previews, pair-scoped durable execution, browser/simulator regression, and a newly authorized authenticated Demo recording. See the [implementation tracker](../V2-TASKS.md) for the honest status.

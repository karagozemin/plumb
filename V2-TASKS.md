# PLUMB 2.0 implementation tracker

All work in this file is post-submission and belongs on `v2-development`. Do not rewrite `v1.1.0` evidence.

## Phase 0 — audit and preservation

- [x] Preserve and fetch the `v1.1.0` baseline tag.
- [x] Create `v2-development` from the clean submitted main branch.
- [x] Run baseline tests, strict type checking, production build and hosted build.
- [x] Check disk availability and avoid heavyweight dependencies.
- [x] Audit Sōba, Glask and Eyeline from their public repositories.
- [ ] Confirm previously exposed credentials have been rotated before authenticated execution.

## Phase 1 — multi-hedge foundation

- [x] Add typed BTC, ETH and SOL hedge definitions.
- [x] Add explicit environment labels and per-pair assignments.
- [x] Reject shared wallet and derivative resources across assignments.
- [x] Add generic quantity alignment, signed exposure and configurable directional stress.
- [x] Add risk-ranked portfolio aggregation and per-pair freshness.
- [x] Persist the registry and expose authenticated registration routes.
- [x] Generalize read-only Bybit Demo observations and instrument constraints for registered BTC, ETH and SOL pairs.
- [x] Connect per-pair repair preparation to generalized Bybit Demo and OKX Demo adapters; preserve the v1 BTC execution path.
- [x] Add the companion and 576×288 G2 Risk Radar with swipe navigation and pair inspection.
- [x] Move bounded repair preview, default-Cancel confirmation and receipts into each V2 pair workflow.

## Phase 2 — drift intelligence

- [x] Add a durable risk-event model and strict account/execution evidence correlation.
- [x] Classify verified spot sales, derivative changes, partial executions, stale data and unknown causes.
- [x] Export event history as deterministic JSON and CSV.
- [x] Wire authenticated multi-pair observations and execution fills into the durable companion timeline.

## Phase 3–4 — repair and execution reliability

- [x] Add a pure fresh-order-book walk with fee, spread, slippage and expected-residual estimates.
- [x] Enforce explicit preview bounds for book age, fee, slippage, notional, depth and precision.
- [x] Connect quotes to the fresh Bybit order-book reader and persistent 20-second pair-scoped preview tickets.
- [x] Re-read account, instrument, open orders, book and bounds at confirmation and map the approved bps bound to venue semantics.
- [x] Generalize Bybit Demo reduce-only submission and order/fill evidence contracts for BTC, ETH and SOL behind the closed V2 write gate.
- [x] Add pair-generic durable intent, duplicate-confirm serialization, ambiguous-outcome restart reconciliation and terminal partial-fill handling.
- [x] Add pure bid-depth and reserved-inventory enforcement for spot reduction.
- [x] Connect spot metadata, bid preview, separate `REDUCE_SPOT` authorization and independently verified wallet execution.

## Phase 5–8

- [x] Implement and fixture-verify the complete OKX Demo read, quote, bounded-order and reconciliation contract behind an independent closed write gate.
- [x] Implement the read-only 576×288 Risk Radar, pair inspection and stress display.
- [x] Complete pair-scoped preview, default-Cancel confirmation, pending and receipt screens.
- [x] Add fault-injection and property-style invariants without a heavyweight dependency.
- [x] Produce an authenticated OKX Demo drift-and-recovery demonstration through official Even Hub Simulator inputs after credential rotation and explicit authorization.

## Release verification

- [x] Verify hosted Paper V2 end to end in a real browser.
- [x] Verify Risk Radar, pair detail, bounded quote, default Cancel, deliberate confirmation and receipt with official Even Hub Simulator inputs.
- [x] Keep hosted Vercel output keyless and Paper-only.
- [x] Preserve durable intent, one client identity, stale-state rejection, terminal partial-fill residuals and unknown-outcome reconciliation across both Demo adapters.
- [x] Authenticated-read smoke test rotated OKX Demo credentials through both the adapter and multi-venue HTTP runtime.
- [ ] Reconfirm rotation and authenticated-read smoke test the previously exposed Bybit Demo credentials.
- [x] Execute only the explicitly authorized OKX Demo setup, controlled drift and exact `0.004 ETH` reduce-only repair sequence.

The integrated product is complete without an exchange write. The two unchecked items are operational evidence gates: credentials must be rotated and the user must separately authorize any Demo order. They are not bypassed by the release build.

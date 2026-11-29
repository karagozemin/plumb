# PLUMB 2.0 audit

This document describes post-submission work on `v2-development`. The submitted `v1.1.0` tag, release assets and evidence remain the immutable competition baseline.

## Baseline verified on 30 November 2026

- Clean `main` at `e4d490c`; `v1.1.0` tag fetched and preserved.
- Node.js 24 baseline: 36 tests passed, strict type checking passed, and both production and paper-only hosted builds passed.
- The authenticated adapter remains pinned to `https://api-demo.bybit.com`; no authenticated write was performed during this audit.
- `.env` and local SQLite journals are ignored. Previously exposed credentials must be rotated before any further authenticated execution.
- The workspace uses about 73 MB, but the host volume has only about 3.4 GB available. V2 must avoid heavyweight dependencies and redundant browser installations.

## Implemented baseline

PLUMB v1 already has unusually strong execution correctness for a hackathon build: decimal-safe risk math, freshness and skew checks, immutable expiring tickets, default Cancel, durable submission intent, idempotent client order identity, unknown-outcome reconciliation, partial-fill handling, restart recovery, separate order/fill/account evidence and a verified Bybit Demo recovery.

The companion, Paper Judge Mode and official simulator path are functional and tested. Hosted Paper remains isolated from exchange credentials and routes.

## Gaps and technical debt

| Area | Current limitation | V2 direction |
|---|---|---|
| Hedge model | Core snapshots, adapter, copy and UI are hardcoded to BTC/BTCUSDT. | Typed BTC/ETH/SOL registry, explicit assignments and portfolio aggregation. |
| Ownership | Registration is one boolean for one dedicated account. | Per-pair ownership records and shared-wallet/position double-count prevention. |
| Drift cause | Stable quantity comparison reports which leg changed but does not correlate every change with authenticated executions. | Evidence-linked risk event timeline with `UNKNOWN CAUSE` when correlation is incomplete. |
| Repair estimate | V1 uses index/ask and a fixed 0.5% submission tolerance. | Fresh order-book walk, bounded price semantics, fee/spread/slippage estimate and user bounds. |
| Event history | Execution receipts are durable, but monitoring events are not a first-class exportable journal. | Append-only structured risk event history with CSV/JSON export. |
| Venue breadth | Bybit Demo is the only authenticated adapter. | Preserve it as primary; add OKX Demo only after a full read/write/verify contract passes. |
| Hardware | Official simulator is verified; physical G2/R1, package install and microphone path are not. | Keep claims explicit until hardware evidence exists. |

## Competitive audit

### Sōba

Sōba has the broadest integration surface: multiple exchanges and apps, shared order guards, live/test environment handling, voice and several client surfaces. Its strengths are breadth, centralized action checks and comprehensive tests. That breadth also creates a much larger state and trust surface. PLUMB should not imitate the number of integrations; it should make one hedge relationship more explainable and more rigorously verified.

Source: [Blockchain-Oracle/soba](https://github.com/Blockchain-Oracle/soba)

### Glask

Glask is exceptionally focused. It walks a fresh order book, rejects malformed/stale/crossed books, separates public reference liquidity from Demo execution and uses bounded fill-or-kill semantics. PLUMB should adopt the same clarity for repair liquidity and bounds while retaining its stronger account-state reconciliation and restart recovery.

Source: [emmagh1/glask](https://github.com/emmagh1/glask)

### Eyeline

Eyeline demonstrates clean exchange routing, multi-venue labeling and a hash-chained decision journal. Its breadth includes paper and testnet workflows that are honestly labeled. PLUMB's advantage remains its assigned spot/perpetual relationship and independently corroborated recovery. V2 should add an exportable risk-event journal without making tamper-evidence claims until its durability model is fully specified and tested.

Source: [kaustubh76/Eyeline](https://github.com/kaustubh76/Eyeline)

## Highest-impact implementation order

1. Introduce a typed hedge registry and generic portfolio measurement without changing the proven v1 repair path.
2. Move authenticated reads to portfolio snapshots and persist explicit pair assignments.
3. Add evidence-correlated drift events and configurable directional stress.
4. Add book-aware bounded repair previews and an exportable event journal.
5. Migrate the G2 flow to Risk Radar, then add a second authenticated venue only after Phases 1–4 remain green.

## First v2 slice

The first slice adds the typed BTC/ETH/SOL definitions, explicit environment labels, independent persistent assignment registry, strict shared-resource rejection, generic per-pair freshness, configurable directional stress and a risk-ranked portfolio overview. Authenticated registration routes bind venue, environment and account identity on the server.

The second slice adds an append-only risk-event journal. A quantity change is called verified only when market, symbol, side, account, environment, filled quantity and execution time all correlate. Partial executions, stale or disconnected observations and unsupported structures receive distinct classifications; unmatched changes remain `UNKNOWN_CAUSE`. The journal rejects duplicate event IDs and exports deterministic JSON and CSV.

The third slice adds a read-only Bybit Demo portfolio path. Registered BTC, ETH and SOL relationships are read from signed Unified wallet and position endpoints, normalized against explicit linear-perpetual metadata, and aggregated without changing the proven v1 BTC write path. The Risk Radar UI and live journal ingestion still need to consume these foundations before the companion experience is complete.

The fourth slice adds a pure order-book repair quote. It rejects stale, crossed, unsorted or insufficient depth; walks asks for the exact reduce-short quantity; estimates spread, slippage and fees; and enforces explicit age, price, fee, notional, precision and no-cross-through bounds. It is deliberately not wired to submission until fresh venue books and immutable pair-scoped tickets are implemented.

The fifth slice makes the risk foundation visible. The companion can register explicit BTC, ETH and SOL ownership, renders a risk-ranked authenticated portfolio, and exposes the durable event timeline and CSV export. The 576×288 Risk Radar supports swipe navigation and pair inspection with a directional stress estimate. Changed quantities trigger pair-specific authenticated execution reads; multiple fills are correlated together, while missing evidence remains `UNKNOWN_CAUSE`. Generalized V2 repair remains disabled.

The sixth slice connects the quote engine to Bybit's public linear order book and a persistent V2 preview store. The companion exposes every user bound and labels the result read-only. Each 20-second ticket freezes the signed account observation, instrument constraints, depth walk, costs and expected residual; no V2 confirm or submit route exists yet.

## Final integrated release state

Later slices supersede the interim limitations above. Pair-scoped preview and submission are now connected to durable V2 execution for both repair directions. Bybit Demo and OKX Demo are routed as independent account-bound runtimes with separate credentials, journals, write switches and exact one-use grants. Both use IOC limit orders at approved absolute price boundaries; uncertain write outcomes reconcile by client identity and are never blindly retried.

The hosted Paper build runs the same bounded quote, approval, evidence and fresh-state contract entirely in the browser. The official Even Hub Simulator completed Risk Radar → pair detail → quote → default Cancel → deliberate confirmation → verified receipt using simulator input events. The remaining operational gates are deliberately outside source completion: rotate any exposed credentials, authenticated-smoke-test each configured Demo venue, and request explicit authorization before any Demo exchange write.

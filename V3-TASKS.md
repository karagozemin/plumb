# PLUMB 3.0 dependency-ordered task ledger

Legend: `[x]` verified, `[~]` implemented but not externally verified, `[ ]` unavailable or not started.

## 0. Baseline and boundaries

- [x] Create `v3-development` from immutable `v2.0.0`.
- [x] Run strict typecheck, 78-test baseline and both production builds.
- [x] Inspect installed SDK/simulator audio and gesture contracts.
- [x] Audit Sōba, EYELINE and Glask without copying code or identity.
- [x] Document architecture, audit and dependency order.
- [ ] Bybit rotation check failed closed: key and secret still match the recorded exposure fingerprints. The operator deferred this connector gate from main consolidation on 1 December 2026; unlock token is rotated and all write gates/grants remain disabled.

## 1. Shared correctness primitives

- [x] Independent venue/account identity per hedge leg.
- [x] Global inventory/position ownership conflict prevention.
- [x] Directional, funding, basis, liquidation and stress modules.
- [x] Explainable portfolio ranking without a misleading composite score.
- [x] Canonical append-only hash-chain journal and verifier.
- [x] Constrained voice intent parser and audio-source disclosure.

## 2. Integrated product slices

- [~] G2 push-to-talk lifecycle with timeout, cleanup and visible state — SDK envelope routing and lifecycle are unit verified; end-to-end simulator microphone input and physical G2 remain unverified.
- [x] Browser microphone capture, local whisper.cpp, source/provider disclosure and five genuine MacBook Air microphone commands are verified; voice cannot authorize execution.
- [~] Cross-exchange hedge detail and per-leg freshness — deterministic Paper scenario and core implemented; authenticated cross-venue read not yet verified.
- [~] Funding, basis, liquidation and stress inspection cards — deterministic views plus authenticated OKX Demo observations verified; Bybit remains blocked by credential rotation.
- [x] Executable repair alternatives with residual and failure outcomes.
- [x] Immutable proposal selection with default Cancel.

## 3. Infrastructure and companion surfaces

- [~] Snapshot/delta stream state with sequence, dedupe, backoff and polling fallback — core tested; venue stream bindings pending.
- [x] Opt-in Telegram drift/stale/receipt alerts with validated configuration, threshold, cooldown, quiet hours, deep links and no authorization path.
- [x] Explicit per-venue capability matrix.
- [x] Investigate Binance, Coinbase and IBKR official sandboxes; none is claimed implemented. See `docs/V3-VENUES.md`.

## 4. Judge Mode and adversarial verification

- [x] Ten deterministic scenarios with persistence and reset.
- [x] Unit/property tests for units, skew, funding, liquidation and inventory conflicts.
- [x] Concurrency/fault tests for duplicate events, partial fills, crashes and unknown outcomes.
- [x] Voice ambiguity and malicious-command tests.
- [x] Hosted browser regression and official simulator regression.
- [x] Local production, hosted and official Even Hub packages.
- [x] GitHub CI passed tests, production/hosted builds, official package build and hosted secret scan on `v3-development` ([run 46539355410](https://github.com/karagozemin/plumb/actions/runs/46539355410)).

## 5. External verification and release

- [ ] Physical G2 microphone and gesture test — remains unverified until performed.
- [ ] A new V3 authenticated Demo repair was deliberately not executed; the operator deferred this evidence gate from main consolidation on 1 December 2026.
- [~] Historical OKX fill/account records were migrated into and independently verified through the V3 audit chain; no new V3 execution is claimed.
- [x] Professional V3 walkthrough, technical documentation and independently testable software deliverables are complete for main consolidation. Tagging and production deployment remain separate decisions.

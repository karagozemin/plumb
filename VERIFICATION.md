# Verification log

> The original results below belong to the preserved `v1.1.0` submission. Post-submission V2 checks are recorded separately and do not rewrite that evidence.

## V2 development verification — 30 November 2026

| Check | Result |
|---|---|
| Branch and version | `v2-development`, package `2.0.0-dev.0`; `v1.1.0` tag preserved. |
| `npm test` | 58 passing behavioral tests, including pair-generic bounded reduce-only submission and evidence fixtures behind the closed V2 write gate. |
| `npm run typecheck` | Passed with strict TypeScript checks. |
| `npm run build` | Passed. |
| `npm run build:site` | Passed; hosted profile remains Paper-only. |
| Authenticated writes | None performed during V2 development. |
| Browser and simulator | Not rerun for V2 because the V2 Risk Radar UI is not implemented yet; prior v1 evidence remains applicable only to v1. |

The new tests cover BTC/ETH/SOL definitions and normalization, shared-resource rejection, persisted assignments, signed multi-pair Bybit response normalization, per-pair freshness, portfolio ranking, G2 Risk Radar navigation, configurable shock math, multi-fill execution correlation, unknown causes, partial execution, stale data, duplicate-safe journaling, JSON/CSV export, order-book walking and execution-bound rejection.

## Environment

29 November 2026, Türkiye time. Apple Silicon macOS, Node 24.22.2 and npm 11.19.1. Official Even Hub SDK 0.0.16, simulator 0.9.5, and packaging CLI 0.2.0.

## Results

| Check | Result |
|---|---|
| `npm test` | 36 passing tests, including paper scenario math, read-only queries and private stream handshake and notification behavior. |
| `npm run typecheck` | Passed with TypeScript strict checks. |
| `npm run build` | Passed. |
| `npm run pack` | Official CLI produced `PLUMB.ehpk` version 1.1.0 and stamped minimum app version 2.2.10. |
| Official simulator | Built local app and offline bundle each passed monitor, alert, detail, preview, default cancel, deliberate approval, verified result, receipt, and root exit dialog. |
| Recording | An 87.2-second H.264/AAC video captured the official framebuffer and companion in one linked paper session. Both cancellation and verified quantities were checked during recording. |
| Companion | Installed Chrome completed Paper Demo including cancellation, confirmation, verified receipt, Demo setup diagnostics and a 390 px viewport. |
| Public exchange reads | Bybit Demo instruments and public Bybit tickers both returned HTTP 200. BTCUSDT metadata parsed from the Demo result. |
| Authenticated Bybit Demo reads | Passed at 18:44 Türkiye time on 29 November 2026. Signed Unified account, wallet, position and open-order reads succeeded. Order realtime, history and execution lookups returned empty results for an unused client order ID. |
| Authenticated hedge setup | A signed read verified 0.010 BTC spot and a 0.010 BTC one-way BTCUSDT short, zero net BTC and zero open orders. Bybit returned escaped cursors for the filled setup sale and both open-position queries. The fixed adapter read through the cursors and matched the actual setup sale. |
| Local Demo access | The production app returned 401 without the local unlock code and reported FRESH with the code. |
| Bybit Demo write and fill | At 20:40 Türkiye time the user approved a single 0.004 BTC reduce-only buy in the official simulator companion. The signed Demo order and execution reads corroborated one fill at 59,904.7 USDT. A separate account read confirmed 0.006 BTC spot, a 0.006 BTC short, zero net BTC and no open orders. The one-use authorization was consumed. |
| Bybit Demo recording | The recorder observed the baseline, break, preview and recovery. Its MP4 export failed and the temporary capture was removed. The 32-second recap uses actual simulator frames and independently verified exchange data. The recorder now saves evidence before exporting and preserves completed raw footage if export fails. |
| Private Demo stream | Bybit Demo accepted the authenticated subscription. Fixtures verified relevant topic filtering and hint throttling. Signed REST remains the source for execution decisions. |
| Hosted Paper Demo | Desktop and 390 px browser tests covered drift, cancellation, confirmation, verification, history, reset, Hedge Lab and typed questions. The public build makes no exchange requests. Microphone recognition was not exercised. |
| Direct package load and physical hardware | The static offline build was tested. Direct `.ehpk` URL did not boot in the installed simulator. Even Hub installation and G2/R1 hardware are untested. |

See [the simulator frames and paper receipt](docs/DEMO-PROOF.md) for the captured session and timing method. The demo order identity identifies an isolated Paper Demo order.

## Release hygiene

The default checkout requires no secrets. Generated dependencies, live environment files, and all local ledgers are ignored. The companion source and generated package contain no API keys. Demo writes default to disabled.

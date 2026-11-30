# Verification log

> The original results below belong to the preserved `v1.1.0` submission. Post-submission V2 checks are recorded separately and do not rewrite that evidence.

## V2 development verification — 30 November 2026

| Check | Result |
|---|---|
| Branch and version | `v2-development`, package and Even Hub manifest `2.0.0`; `main` and `v1.1.0` preserved. |
| `npm test` | 78 passing behavioral tests, including two-venue routing, bidirectional V2 execution, Paper restart evidence, action-specific grants, property invariants, fault injection and G2 default-Cancel confirmation. |
| `npm run typecheck` | Passed with strict TypeScript checks. |
| `npm run build` | Passed. |
| `npm run build:site` | Passed; hosted profile remains Paper-only. |
| Authenticated writes | None performed during V2 development. The new adapters remain closed without per-venue switches and exact one-use grants. |
| Vercel production browser | `https://plumb-g2.vercel.app/` ranked BTC/SOL/ETH, quoted and repaired `0.004 BTC`, displayed default Cancel and explicit Confirm, persisted the order/fill, refreshed BTC to 100% match, and retained the balanced state through a page reload. Chrome recorded no Bybit/OKX resource request. |
| Official Even Hub Simulator | Official input events opened Risk Radar detail, created the bounded quote, showed default Cancel, armed confirmation, submitted once and displayed `VERIFIED 0.004 / 0.004 filled`. The simulator console contained normal bridge events and no application error. |
| OKX Demo contract | Official REST host/simulation header, HMAC signing, contract conversion, account constraints, IOC order terms and reconciliation passed deterministic fixtures. A rotated Demo key then authenticated successfully in Futures/net mode: BTC, ETH and SOL wallet/position/instrument reads were `FRESH`, with writes disabled and no grant. |
| Authenticated multi-venue runtime | A temporary production HTTP runtime exposed `bybit-demo` and `okx-demo`, registered an account-bound OKX BTC assignment, and returned the authentic `1 BTC spot / 0 short` state as `SPOT_EXCESS`. No exchange write endpoint was called. |
| Authenticated OKX Demo recovery | In Futures/net mode, a `1 ETH` Demo short established a balanced `1 / 1` hedge. A separately authorized `0.004 ETH` cash-spot IOC sale produced `0.996 / 1.000` and PLUMB detected `SHORT_EXCESS` from authenticated data. Official Even Hub Simulator inputs approved one bounded `0.004 ETH` reduce-only IOC buy. OKX filled it at `1660.87 USDT`; unique fill evidence and a fresh account read returned `0.996 / 0.996`, 100% match and zero net quantity. |
| OKX failure recovery | One ambiguous spot attempt was proven absent from order, pending, history and archive reads with an unchanged account before any new identity was used. A later `51138` venue-band rejection created no order. Neither attempt was blindly retried. |

The V2 tests cover BTC/ETH/SOL definitions, shared-resource rejection, persisted assignments, Bybit and OKX normalization/signing, contract conversion, multi-venue routing, per-pair freshness, portfolio ranking, Risk Radar navigation, configurable shock math, multi-fill correlation, partial/unknown outcomes, duplicate-safe journaling, JSON/CSV export, bounded order-book walking, inventory reserves, price-tick direction, concurrency, restart recovery and stale-state rejection. Generated cases exercise 500 bounded quotes and 1,000 financial-identity scenarios.

The redacted authenticated record is available at [`docs/evidence/okx-run.json`](docs/evidence/okx-run.json). It contains order/fill identities and normalized quantities but no API key, secret, passphrase or local unlock token.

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

# Verification log

## Environment

29 November 2026, Türkiye time. Apple Silicon macOS, Node 24.22.2 and npm 11.19.1. Official Even Hub SDK 0.0.16, simulator 0.9.5, and packaging CLI 0.2.0.

## Results

| Check | Result |
|---|---|
| `npm test` | 30 passing tests. Domain arithmetic, venue fixtures, freshness, changed approval, duplicate approval, terminal/partial/unknown orders, SQLite restart, paper authorization and gesture routing. |
| `npm run typecheck` | Passed with TypeScript strict checks. |
| `npm run build` | Passed. |
| `npm run pack` | Official CLI produced `PLUMB.ehpk` and stamped minimum app version 2.2.10. |
| Official simulator | Built local app and offline bundle each passed monitor, alert, detail, preview, default cancel, deliberate approval, verified result, receipt, and root exit dialog. |
| Recording | An 87.2-second H.264/AAC video captured the official framebuffer and companion in one linked paper session. Both cancellation and verified quantities were checked during recording. |
| Companion | Installed Chrome completed Paper Demo including cancellation, confirmation, verified receipt, Demo setup diagnostics and a 390 px viewport. |
| Public exchange reads | Bybit Demo instruments and public Bybit tickers both returned HTTP 200. BTCUSDT metadata parsed from the Demo result. |
| Authenticated Bybit Demo reads | Passed at 18:44 Türkiye time on 29 November 2026. Signed Unified account, wallet, position and open-order reads succeeded. Order realtime, history and execution lookups returned empty results for an unused client order ID. |
| Local Demo access | The production app returned 401 without the local unlock code and reported FRESH with the code. Writes were disabled. Live order submission and fill verification are pending. |
| Direct package load and physical hardware | The static offline build was tested. Direct `.ehpk` URL did not boot in the installed simulator. Even Hub installation and G2/R1 hardware are untested. |

See [the simulator frames and paper receipt](docs/DEMO-PROOF.md) for the captured session and timing method. The demo order identity identifies an isolated Paper Demo order.

## Release hygiene

The default checkout requires no secrets. Generated dependencies, live environment files, and all local ledgers are ignored. The companion source and generated package contain no API keys. Demo writes default to disabled.

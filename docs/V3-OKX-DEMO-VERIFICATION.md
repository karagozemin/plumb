# PLUMB 3.0 authenticated OKX Demo verification

On 2 December 2026 in Istanbul, the current `main` implementation at `d51b2a7` verified the authenticated ETH hedge baseline. The official Even Hub Simulator 0.9.5 showed **Waiting for data** and **Repairs paused** even though its companion showed the signed ETH portfolio. The run stopped before the controlled disruption. No exchange order was submitted. [Machine-readable evidence](evidence/v3-okx-demo-readonly-verification.json) · [Continuous read-only recording](evidence/v3-okx-demo-readonly-capture.mp4)

The follow-up build fixed the simulator readiness issue and displayed the signed ETH quantities in the official simulator. The results below describe the original blocked run. [Readiness fix and signed baseline](V3-OKX-SIMULATOR-READINESS.md)

## Signed account and risk

| Observation | Initial signed read | Final signed read |
| --- | --- | --- |
| Local time on 2 December 2026 (UTC+03:00) | 01:34:41 | 01:37:42 |
| ETH-USDT spot | 0.996 ETH | 0.996 ETH |
| ETH-USDT-SWAP short | 9.96 contracts, 0.996 ETH | 9.96 contracts, 0.996 ETH |
| Quantity match | 100% | 100% |
| Directional exposure | 0 ETH, 0 USDT | 0 ETH, 0 USDT |
| Mode | Futures, one-way/net, cross margin | Futures, one-way/net, cross margin |
| Open orders | 0 on spot, 0 on swap | 0 on spot, 0 on swap |

Independent signed OKX fill-history queries returned zero spot fills and zero swap fills for the observation interval. All exchange requests carried the `x-simulated-trading: 1` header. The verification session loaded only OKX Demo credentials. [OKX Demo API documentation](https://app.okx.com/docs-v5/en/#overview-demo-trading-services)

The baseline report during capture showed a **−0.96 USDT** spot/perpetual basis (**−0.057245%**), current funding of **0.0001 per eight hours**, a short-leg funding estimate of **0.166932588 USDT**, and **296.9454%** distance to the venue-provided cross-margin liquidation level. Both ±5% directional shocks returned zero estimated directional P&L. These values describe the recorded observation. [Baseline report and source fields](evidence/v3-okx-demo-readonly-verification.json)

## Simulator blocker and order safety

The current app's authenticated `/api/demo/v2/portfolio` returned `FRESH` and `BALANCED` for `okx-eth-primary`. In the same session, `/api/demo/status` returned `configured: true`, `connection: CONNECTING`, and `registered: false`. With only OKX configured, [`portfolioOnlyStatus()`](../server/http.ts#L293) supplies that status. [`LensController.frame()`](../src/lens.ts#L554) applies the connection and registration checks before rendering Risk Radar or the approval screen. The official simulator framebuffer stayed on **Repairs paused**, including after a tap. [Recorded frame](evidence/v3-okx-demo-simulator-blocker.jpg)

A 0.002 ETH cash spot sale was prepared as the smallest disruption that exceeded the assignment's 0.001 ETH drift threshold and aligned to the 0.001 ETH perpetual repair step. The authorization request was withdrawn when the simulator blocker was confirmed. PLUMB returned `NO_REPAIR` when asked to preview a reduce-short repair on the balanced account. Authenticated drift attribution, repair comparison on a drifted account, an expiring executable proposal, visible simulator confirmation, and order and fill reconciliation remain unverified for this run.

## Audit and measured performance

The exported **30-entry read-only SHA-256 chain** contains risk observations. The repository verifier independently reproduced the head `07b0686fbc1b4b2a320babbbc0c7c7bff75177f6cffc47462f7c81f461f5cecc`. [Audit export](evidence/v3-okx-demo-readonly-audit.json)

```sh
npm run audit:verify -- docs/evidence/v3-okx-demo-readonly-audit.json
```

| Timed operation | Observed duration |
| --- | --- |
| Independent initial and final account reads, nine requests in parallel per read | 463 ms, 522 ms |
| Current PLUMB OKX adapter, combined portfolio and V3 risk sample, nine requests | 393 ms |
| Local authenticated portfolio endpoint across three samples | 310 ms, 313 ms, 311 ms |
| Local authenticated V3 risk endpoint across three samples | 520 ms, 428 ms, 315 ms |

The continuous capture lasts 83.75 seconds at four frames per second. The timings cover authenticated reads through the local verification machine. No drift-to-alert, approval-to-fill or recovery latency was measured.

## Build and shutdown verification

All 112 tests, standalone typecheck, production and hosted builds, and Even Hub packaging passed. The verification package was generated separately and matched the tracked `PLUMB.ehpk` byte for byte. The hosted build passed the CI artifact checks. The source revision also passed GitHub's full `Verify PLUMB` workflow. [GitHub Actions on the tested source revision](https://github.com/karagozemin/plumb/actions/runs/46760265287)

The verification services were stopped and the temporary local unlock was removed. Both venue write switches were confirmed `false` and the one-use grants were absent. Previous releases and evidence were preserved.

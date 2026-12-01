# PLUMB 3.0 release-candidate audit

Audit date: 1 December 2026. Scope: post-submission `v3-development`. Result: **release candidate prepared for main consolidation; tagging and production deployment remain blocked**.

The [v3.0.0 GitHub release](https://github.com/karagozemin/plumb/releases/tag/v3.0.0) was authorized after this audit. It bundles the offline Even Hub package and film. The evidence classifications below describe the audited runs.

No Demo order was submitted during this audit. Before the subsequently authorized source consolidation, `main` was unchanged; `v1.1.0`, `v2.0.0`, their tags and historical evidence remain preserved.

## Gate summary

| Gate | Result | Evidence or limitation |
|---|---|---|
| Credential exposure check | **Blocked for Bybit** | Key and secret still match locally recorded one-way exposure fingerprints. No Bybit authenticated request was made. |
| Write safety | **Passed** | Both venue write switches are false; both one-use grants are absent. |
| OKX authenticated read | **Passed** | Fresh `0.996 ETH` spot / `0.996 ETH` short, 100% matched. |
| Cross-venue authenticated calculation | **Blocked** | Requires a rotated Bybit credential and compatible same-asset legs; no public or Paper value was substituted. |
| Funding and basis | **Passed for OKX** | Current exchange funding observation, explicit eight-hour interval and synchronized spot/swap tickers. |
| Liquidation | **Passed for OKX** | Exchange-provided cross-margin value with explicit qualification; no isolated recomputation. |
| Browser microphone capture | **Passed** | Real built-in Mac microphone signal at 48 kHz; raw audio was not retained. |
| Local speech stack | **Passed** | Five genuine commands from the MacBook Air microphone were transcribed locally and mapped to the expected read/prepare intents; raw audio was deleted. |
| Physical G2 voice | **Unverified** | No physical glasses are owned. This does not block software packaging. |
| Telegram Sentinel | **Unavailable** | Disabled and no bot/recipient/deep-link configuration exists; no delivery claim. |
| Cryptographic audit | **Passed** | Independent verification of a non-empty eleven-entry SHA-256 chain including signed V3 risk observations. |
| Tests and dependency security | **Passed** | 112/112 deterministic tests; `npm audit` reports zero vulnerabilities. |
| Hosted UX | **Passed** | Full browser recovery, all-ten-scenario discovery, reset, desktop/mobile and reduced-motion regression. |
| Official simulator | **Passed for non-voice flow** | Monitor, drift, detail, preview, default Cancel, deliberate confirmation, verified receipt and exit. |
| Continuous authenticated V3 recording | **Operator-deferred** | Voice is verified. The operator explicitly excluded a new OKX Demo drift/repair and the blocked Bybit connector gate from main consolidation on 1 December 2026. No new execution claim is made. |

## Financial correctness

- Quantity ownership is venue/account/instrument scoped and duplicate wallet or position allocations fail closed.
- Contract quantities are converted to base units before comparison.
- Timestamp age and cross-venue skew are mandatory inputs.
- Directional exposure, target mismatch, basis, funding, liquidation and scenario stress remain distinct outputs.
- OKX funding uses the exchange rate and schedule. The estimated payment is labeled from the short-leg perspective and is not a prediction.
- Cross-margin liquidation distance uses the venue value. PLUMB does not pretend it is an isolated-margin calculation.
- Repair candidates must pass precision, inventory, permissions, book age, slippage, fee and notional bounds.
- Durable intent precedes submit. Duplicate confirmation returns the same execution; ambiguous outcomes reconcile by client identity without resubmission.
- Partial fills expose residual risk and never generate an automatic follow-up.

## Security

- `.env` remains ignored and no credential value appears in tracked source, hosted assets or evidence.
- Hosted builds contain no Demo route, exchange host, bot token or speech-provider key.
- Unlock tokens, API secrets, authorization headers and raw audio are excluded from the audit chain.
- Local Whisper runs without a shell, uses an absolute configured model and deletes its private temporary WAV in `finally`. Optional remote speech requires HTTPS plus explicit consent; neither path silently falls back to the other.
- Sentinel is notification-only and contains no approval or execution endpoint.
- Dependency audit found zero vulnerabilities at the time of this audit.

## Performance evidence

Three actual OKX read-only runs measured 596, 332 and 1,025 ms from the local process. Instrumentation counted nine REST requests per run; portfolio and risk groups were parallelized. This is not an exchange-order or hardware-latency claim.

The final Paper simulator run measured 2,876 ms from break gesture to OCR-confirmed alert and 285 ms from approval to OCR-confirmed restored frame. Both measurements include automation delay, polling, framebuffer capture and OCR.

## Repair preparation boundary

The authenticated OKX hedge is currently balanced, so PLUMB correctly refuses to invent a repair proposal. A reproducible controlled demonstration can use a separate manual `0.004 ETH` OKX Demo spot sale, moving the observed relationship from `0.996 / 0.996 ETH` to approximately `0.992 / 0.996 ETH`. Only after a fresh signed read may PLUMB create the exact `0.004 ETH` reduce-short candidate, walk the current book and request authorization for that immutable quote.

The controlled spot sale and subsequent reduce-only repair are two separate exchange writes. Neither is authorized by this document or by prior authorization. Each programmatic write requires a new, exact user authorization immediately before submission.

## Release decision

The software and credential-free artifacts form an independently testable PLUMB 3.0 release candidate. On 1 December 2026 the operator explicitly authorized consolidation into `main` while deferring the blocked Bybit authenticated gate and a new OKX authenticated recovery. Those items remain visible limitations and are not reclassified as passed. Physical G2 and Telegram delivery also remain explicitly unverified.

Main consolidation does not authorize an exchange write, a `v3.0.0` tag, a GitHub release or production deployment. Any later Demo execution still requires a fresh immutable proposal and explicit order-specific authorization. Production promotion must separately review the deferred evidence gates.

Machine-readable read-only evidence: [v3-final-readonly.json](evidence/v3-final-readonly.json). Full verification record: [V3-VERIFICATION.md](V3-VERIFICATION.md).

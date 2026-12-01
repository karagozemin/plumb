# PLUMB 3.0 verification record

Status date: 2026-12-01. Prepared on `v3-development` before the authorized source consolidation into `main`. The stable `v1.1.0` and `v2.0.0` tags and their historical evidence remain preserved; no `v3.0.0` release or production promotion is claimed.

After this verification snapshot, the v3.0.0 release published the offline Even Hub package and film. The release-candidate measurements below retain their original scope. [v3.0.0 GitHub release](https://github.com/karagozemin/plumb/releases/tag/v3.0.0)

On 2 December 2026, `main` verified a fresh authenticated OKX Demo ETH baseline and a 30-entry read-only audit export. The official simulator's glasses display remained at **Waiting for data** and **Repairs paused** while the companion showed the signed portfolio. The run stopped before the controlled disruption. [Follow-up report and continuous recording](V3-OKX-DEMO-VERIFICATION.md)

The readiness fix subsequently verified the signed ETH baseline in the companion and official simulator, with 0.996 ETH on each leg. Following a rejected price-band attempt, a separately approved sale filled 0.002 ETH at 1,664.20 USDT. After separate authorization, the official simulator approved the 0.002 ETH reduce-only repair. Signed order and fill evidence reconciled the account to 0.994 ETH per leg, zero residual, and a verified 296-entry SHA-256 audit chain. [Completed recovery and recording](V3-OKX-DEMO-RECOVERY.md) · [Readiness regression coverage](V3-OKX-SIMULATOR-READINESS.md)

## Release-candidate checks

| Gate | Result |
|---|---|
| Strict TypeScript | Passed |
| Deterministic test suite | 112/112 passed |
| Local production build | Passed |
| Credential-free hosted build | Passed |
| Official Even Hub package build | Passed |
| Hosted browser regression | Passed at desktop and 320/390/768/1024 px layouts |
| Official Even Hub Simulator regression | Passed monitor, drift, detail, preview, default-cancel, deliberate confirm, verified receipt and exit |
| Diff whitespace validation | Passed |
| GitHub Actions | Passed tests, builds, package and hosted secret scan ([run 46539355410](https://github.com/karagozemin/plumb/actions/runs/46539355410)) |

The official simulator run was Paper-only and used no exchange credential or write. The final release-candidate run measured 2,876 ms from the break gesture to the OCR-confirmed alert frame and 285 ms from approval to the OCR-confirmed restored frame. These are development-machine measurements that include input delay, polling, framebuffer capture and OCR; they are not physical-hardware performance claims.

The generated `PLUMB.ehpk` is 380,255 bytes with SHA-256:

```text
ce999e6bced2deb7e27493d30b192f87c16bbe942453c4540f1f4acdd1cfc693
```

## Voice evidence boundary

The installed SDK contract, event-envelope routing, PCM capture, bounded duration, microphone close-before-transcription, cancellation, error cleanup, buffer zeroization, closed intent grammar and authorization denial are unit verified. The package requests the official `g2-microphone` permission.

An end-to-end simulator microphone attempt did not produce reliable audio input and caused the simulator automation endpoint to stop responding on release. PLUMB therefore does **not** claim an end-to-end simulator microphone or physical G2 voice verification. Typed and browser-source fallbacks exercise the same parser, and all voice sources remain unable to authorize or submit an order.

## Financial correctness gates

- Cross-venue legs have independent venue, account, instrument and resource identity.
- Shared wallet allocation and position ownership conflicts fail closed.
- Stale or timestamp-skewed observations cannot create executable proposals.
- Directional exposure, target mismatch, basis, funding, liquidation context and stress results remain separate typed outputs.
- Repair alternatives must be executable under inventory, precision, notional, freshness and permission constraints; the optimizer never auto-selects one.
- Durable intent, idempotent client identity, partial fills and ambiguous outcomes preserve the V2 no-blind-retry invariant.
- Audit entries use canonical append-only SHA-256 chaining with an independent verifier and idempotently project risk, drift, previews, authorization, durable submission identity, exchange state, fills and final account observations.
- Telegram Sentinel is notification/inspection only and has no execution authorization path.

## External verification deferred at release-candidate consolidation

1. Rotate the still-matching Bybit Demo credentials before any authenticated Bybit operation.
2. Perform a physical G2 microphone/gesture run and record the source honestly as `G2_MIC`.
3. If another authenticated Demo repair is desired, obtain explicit user authorization for that exact order immediately before submission.
4. Independently reconcile its terminal order, unique fills and refreshed account state, then export the audit chain.

The operator explicitly deferred items 1, 3 and 4 from main consolidation on 1 December 2026. This waiver permits a source merge only; it does not change their verification status and does not authorize tagging, deployment or an exchange write.

The 1 December release-candidate verification was read-only. The 2 December recovery later completed the OKX Demo authorization and reconciliation described above.

## Final read-only verification update

On 1 December 2026, credential fingerprints were compared locally without exposing credential material. The local unlock token had changed and every write switch/grant was disabled, but the configured Bybit key and secret still matched the fingerprints recorded after the historical screenshot exposure. Bybit authenticated calls therefore remained blocked.

OKX Demo credentials were not part of that exposure record. An authenticated read-only run returned `0.996 ETH` spot and `0.996 ETH` short, 100% match and zero directional exposure. The final integrated observation produced `−0.79 USDT` (`−0.047364%`) basis, current funding `0.0000679530895839` per eight hours, a `0.112833487701055178172 USDT` short-leg estimate and `299.0651%` venue-provided cross-margin liquidation distance. These values are time-varying; the raw liquidation price is not reinterpreted as isolated margin.

Three measured local-to-OKX read-only runs took 596, 332 and 1,025 ms. Instrumented transport counted nine REST requests per run; portfolio and risk requests were parallelized within each run. These measurements are not order-detection or hardware-latency claims.

The independent verifier accepted a non-empty eleven-entry hash chain with head `33e893553017762b42a7e87d783ad39b56b0274c2198d36378b9934abf86b3cb`; the latest entries are signed V3 risk observations. The redacted machine-readable record is [v3-final-readonly.json](evidence/v3-final-readonly.json).

The browser microphone path captured a real signal from `Default - MacBook Air Microphone (Built-in)` at 48 kHz and retained no raw audio. Chrome's own `en-US` model remained unavailable, so PLUMB supports an installed local `whisper.cpp` model instead of silently using a remote service. A subsequent live verification used `MacBook Air Mikrofonu` through AVFoundation at 16 kHz mono: all five required spoken commands were transcribed exactly and mapped to `BIGGEST_RISK`, `WHY_BROKEN`, `FUNDING_COSTS`, `COMPARE_REPAIRS` and `PREPARE_REPAIR`. Raw WAV files were deleted after each request; no remote provider, authorization or exchange write was used. [Sanitized voice evidence](evidence/v3-voice-run.json). Physical G2 voice remains unverified.

The integrated signed `/api/demo/v3/risk` route records each fresh report in the tamper-evident chain and returns unsupported adapters explicitly. No Paper or public quantity is substituted for an authenticated leg.

Final browser frames are under [v3-rc-browser](evidence/v3-rc-browser/) and official simulator frames plus sanitized Paper receipt are under [v3-rc-simulator](evidence/v3-rc-simulator/).

The authenticated OKX-only browser run displayed the same carry/margin panel and exposed local `whisper.cpp` readiness without contacting Bybit. Hosted desktop/mobile regression and the official simulator flow passed again; the simulator measured 2,876 ms from break gesture to alert frame and 285 ms from approval to verified frame.

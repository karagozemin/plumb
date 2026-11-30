# PLUMB 3.0 verification record

Status date: 2026-12-01. Branch: `v3-development`. This record describes post-submission development and does not alter the stable `v2.0.0`, `main`, or `v1.1.0` releases.

## Verified locally

| Gate | Result |
|---|---|
| Strict TypeScript | Passed |
| Deterministic test suite | 109/109 passed |
| Local production build | Passed |
| Credential-free hosted build | Passed |
| Official Even Hub package build | Passed |
| Hosted browser regression | Passed at desktop and 320/390/768/1024 px layouts |
| Official Even Hub Simulator regression | Passed monitor, drift, detail, preview, default-cancel, deliberate confirm, verified receipt and exit |
| Diff whitespace validation | Passed |
| GitHub Actions | Passed tests, builds, package and hosted secret scan ([run 46513912076](https://github.com/karagozemin/plumb/actions/runs/46513912076)) |

The official simulator run was Paper-only and used no exchange credential or write. The final release-candidate run measured 3,263 ms from the break gesture to the OCR-confirmed alert frame and 287 ms from approval to the OCR-confirmed restored frame. These are development-machine measurements that include input delay, polling, framebuffer capture and OCR; they are not physical-hardware performance claims.

The generated `PLUMB.ehpk` is 377,760 bytes with SHA-256:

```text
9f2d20223316338f366ff144b9261b3fc0ccab1f826f60ea9de983f681f8389e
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

## External gates still open

1. Confirm previously exposed Demo credentials are revoked before any new authenticated exchange operation.
2. Perform a physical G2 microphone/gesture run and record the source honestly as `G2_MIC`.
3. If another authenticated Demo repair is desired, obtain explicit user authorization for that exact order immediately before submission.
4. Independently reconcile its terminal order, unique fills and refreshed account state, then export the audit chain.
5. Promote from development only after those external gates and remote CI pass.

No Demo exchange write was submitted while producing this verification record.

## Final read-only verification update

On 1 December 2026, credential fingerprints were compared locally without exposing credential material. The local unlock token had changed and every write switch/grant was disabled, but the configured Bybit key and secret still matched the fingerprints recorded after the historical screenshot exposure. Bybit authenticated calls therefore remained blocked.

OKX Demo credentials were not part of that exposure record. An authenticated read-only run returned `0.996 ETH` spot and `0.996 ETH` short, 100% match and zero directional exposure. Synchronized exchange observations produced `−0.82 USDT` (`−0.049662%`) basis, a current `0.0000810953876771` eight-hour funding rate and a venue-provided cross-margin liquidation distance. The raw liquidation price is not reinterpreted as isolated margin.

Three measured local-to-OKX read-only runs took 596, 332 and 1,025 ms. Instrumented transport counted nine REST requests per run; portfolio and risk requests were parallelized within each run. These measurements are not order-detection or hardware-latency claims.

The independent CLI verifier accepted a non-empty seven-entry hash chain with head `e2407ee40638f65dbf3ac58bece84dccd500379f58528eedbc93d10809413dfc`. The redacted machine-readable record is [v3-final-readonly.json](evidence/v3-final-readonly.json).

The browser microphone path captured a real signal from `Default - MacBook Air Microphone (Built-in)` at 48 kHz and retained no raw audio. Chrome exposed the on-device speech API but kept the `en-US` model in `downloadable` state and rejected installation in both automated and visible test profiles. No transcript was produced. PLUMB now checks and, when allowed, installs the local model from the explicit microphone gesture; if unavailable it fails visibly and never silently falls back to remote transcription. Speech recognition and physical G2 voice therefore remain unverified.

# PLUMB 3.0 verification record

Status date: 2026-12-01. Branch: `v3-development`. This record describes post-submission development and does not alter the stable `v2.0.0`, `main`, or `v1.1.0` releases.

## Verified locally

| Gate | Result |
|---|---|
| Strict TypeScript | Passed |
| Deterministic test suite | 108/108 passed |
| Local production build | Passed |
| Credential-free hosted build | Passed |
| Official Even Hub package build | Passed |
| Hosted browser regression | Passed at desktop and 320/390/768/1024 px layouts |
| Official Even Hub Simulator regression | Passed monitor, drift, detail, preview, default-cancel, deliberate confirm, verified receipt and exit |
| Diff whitespace validation | Passed |
| GitHub Actions | Passed tests, builds, package and hosted secret scan ([run 46513912076](https://github.com/karagozemin/plumb/actions/runs/46513912076)) |

The official simulator run was Paper-only and used no exchange credential or write. The final local run measured 2,971 ms from the break gesture to the OCR-confirmed alert frame and 280 ms from approval to the OCR-confirmed restored frame. These are development-machine measurements that include input delay, polling, framebuffer capture and OCR; they are not physical-hardware performance claims.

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

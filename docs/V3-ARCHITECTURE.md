# PLUMB 3.0 architecture

PLUMB 3.0 separates observations, deterministic risk, proposals, authorization and exchange evidence. No natural-language, notification or presentation component can cross the execution boundary.

```mermaid
flowchart LR
  EX[Venue adapters\nREST + optional streams] --> OBS[Typed observations\nsource · account · freshness]
  OBS --> RISK[Deterministic risk engine\ndirection · funding · basis · liquidation · stress]
  RISK --> UX[G2 + companion + Judge Mode]
  MIC[G2 / simulator / browser audio] --> STT{Transcription boundary}
  STT --> LOCAL[Local whisper.cpp\nprivate temp WAV · delete]
  STT --> REMOTE[Explicit-consent HTTPS provider]
  LOCAL --> INTENT[Constrained intent parser]
  REMOTE --> INTENT
  INTENT --> UX
  RISK --> OPT[Repair optimizer]
  OPT --> TICKET[Immutable expiring proposal]
  TICKET --> GESTURE[Explicit supported gesture\ndefault Cancel]
  GESTURE --> EXEC[Durable execution state machine]
  EXEC --> EX
  OBS --> VERIFY[Independent reconciliation]
  EX --> VERIFY
  VERIFY --> EXEC
  OBS --> AUDIT[Canonical hash-chain journal]
  RISK --> AUDIT
  TICKET --> AUDIT
  EXEC --> AUDIT
  AUDIT --> ALERT[Telegram notification only]
```

## Trust zones

1. **Presentation:** G2, browser and Telegram can request reads or proposal preparation. They cannot manufacture financial state or grants.
2. **Voice:** PCM and transcripts are untrusted. Deterministic intent parsing emits a closed command union. Ambiguity fails safely.
3. **Risk:** calculations consume typed observations with explicit timestamps, units and support status. Incompatible or stale inputs yield unavailable results.
4. **Proposal:** optimizer output is descriptive, bounded, account-scoped and expiring. A proposal is not authorization.
5. **Authorization:** exact one-use Demo grants and a deliberate simulator/hardware gesture are both required. Cancel is the initial state.
6. **Execution:** client identifiers and intent are persisted before submit. Unknown outcomes lock the account and reconcile; no blind retry occurs.
7. **Evidence:** exchange fills and a fresh account read corroborate the terminal state. Hash chaining provides tamper evidence, not third-party attestation.

## Cross-venue ownership

```mermaid
flowchart TB
  H[Hedge relationship] --> S[Spot leg\nvenue + account + instrument + wallet allocation]
  H --> P[Perpetual leg\nvenue + account + instrument + position allocation]
  S --> SR[Unique inventory resource key]
  P --> PR[Unique position resource key]
  SR --> O[Global ownership registry]
  PR --> O
```

Each leg has an independent venue, account, environment and instrument identity. Registry validation prevents two relationships from claiming the same wallet allocation or derivative position. Cross-venue timestamps are validated explicitly. No order pair is treated as atomic.

## Risk model

- **Directional:** signed base exposure and fresh quote estimate.
- **Funding:** rate, interval, next timestamp and estimated payment remain individually visible; unknown schedules remain unknown.
- **Basis:** synchronized spot/perpetual observations only.
- **Liquidation:** venue-provided price and margin context only. Cross-margin is labeled, never recomputed as isolated.
- **Stress:** deterministic asset shocks; directional PnL stays separate from funding, fees and basis.
- **Ranking:** lexicographic severity and explainable reasons; incompatible metrics are not collapsed into a fake universal score.

## Voice lifecycle

Long press starts an explicit audio source, renders `LISTENING`, enforces maximum duration and always closes the microphone on release, timeout, cancellation, backgrounding or error. PCM is normalized as 16 kHz signed 16-bit little-endian. The simulator input is labeled `SIMULATOR_MIC`; browser fallback is labeled `BROWSER_MIC`; only actual SDK frames from a connected device may be labeled `G2_MIC`.

The preferred desktop path runs `whisper-cli` without a shell against an explicitly configured absolute model path. It writes one `0600` WAV inside a private temporary directory and removes the directory in `finally`. A remote provider is a separate HTTPS-only path that remains unavailable unless the operator supplies a key and enables explicit consent. Neither path silently falls back to the other. Both return text plus provider evidence; the browser zeroizes the PCM after the request. A typed fallback exercises the same intent parser.

## Authenticated advanced-risk read

The local `/api/demo/v3/risk` route groups registered assignments by verified adapter. It reads signed account quantities and synchronized venue market/funding/position context, constructs an ownership-scoped V3 relationship, and applies the same freshness/skew engine used in tests. An adapter without a verified V3 observation method is returned in `unavailable`; no Paper or public value is substituted. This route has no write method.

## Delivery sequence

1. Typed cross-venue registry, risk engine, voice intent and audit chain.
2. Integrate those types into Judge Mode and the G2 navigation.
3. Repair comparison and single-leg proposal selection.
4. Streaming freshness/reconciliation and notification projection.
5. Venue capability matrix and read-only adapters before any new execution venue.
6. Adversarial browser/simulator verification and release evidence.

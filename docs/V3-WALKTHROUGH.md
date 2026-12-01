# PLUMB 3.0 technical walkthrough

PLUMB 3.0 is post-submission development on `v3-development`. Stable V2 releases and their evidence remain unchanged. This walkthrough separates reproducible Paper behavior, implemented-but-unverified integrations and external evidence gates.

## Fast judge path

```sh
git switch v3-development
npm ci
npm run build:site
npx vite preview --outDir dist-site --host 127.0.0.1 --port 5181
```

Open `http://127.0.0.1:5181`, enter the Paper console and expand **PLUMB 3.0 Risk Intelligence scenarios**. The selector exposes ten deterministic scenarios with reset and reload persistence:

1. External spot sale creates hidden directional exposure.
2. BTC, ETH and SOL relationships are ranked without a synthetic universal risk score.
3. A Bybit spot leg is paired with an independently identified OKX short leg.
4. Funding deteriorates while quantity remains aligned.
5. Venue-provided cross-margin liquidation distance triggers a warning.
6. Typed voice fallback exercises the same closed intent grammar.
7. Executable repair alternatives are compared without automatic selection.
8. A terminal partial fill preserves residual exposure.
9. An ambiguous response locks the account for reconciliation without retry.
10. Fill evidence and a fresh account read establish verified recovery.

Every scenario is labeled Paper and carries explicit evidence identifiers. It does not claim an authenticated exchange read.

## G2 and simulator path

```sh
npm run dev
npm run simulate
```

The 576×288 flow is Risk Radar → hedge detail → bounded preview → default Cancel → deliberate selection → submit → pending/verified receipt. `scripts/simulator-smoke.mjs` drives the official simulator automation API, captures actual framebuffers, OCR-checks every material screen and verifies that cancelling creates no order.

Long press starts the SDK microphone path and release stops capture before transcription. Source labels distinguish `G2_MIC`, `SIMULATOR_MIC`, `EVEN_HUB_AUDIO_UNVERIFIED`, `BROWSER_MIC` and `TYPED`. Physical G2 and end-to-end simulator microphone input remain explicitly unverified.

## Financial boundary

```mermaid
sequenceDiagram
  participant O as Fresh observations
  participant R as Deterministic risk
  participant P as Immutable proposal
  participant H as Human gesture
  participant E as Demo exchange
  participant V as Reconciliation
  O->>R: venue/account/instrument-scoped quantities
  R->>P: executable alternatives + residuals
  P-->>H: Cancel selected by default
  H->>E: exact one-use authorization
  E-->>V: order and fill evidence
  O-->>V: independent refreshed account state
  V-->>H: verified / residual / unresolved receipt
```

Voice, Telegram, an AI model and the browser presentation layer cannot create the one-use grant. Cross-venue orders are never treated as atomic. Unknown outcomes retain the durable client identity and never blind-retry.

## Optional services

Local whisper.cpp is the preferred desktop transcription path and requires only an absolute local model path. Temporary audio is private and deleted after each command. Remote speech-to-text and Telegram Sentinel remain disabled by default; remote transcription requires an HTTPS endpoint plus explicit consent. Sentinel validates its recipient and HTTPS deep link, applies threshold/cooldown/quiet-hours policy, and sends drift, funding, stale-data and terminal-receipt notifications. It has no financial confirmation endpoint. See [Sentinel setup](SENTINEL.md).

The local audit export is verified with:

```sh
npm run audit:verify -- path/to/plumb-audit.json
```

Canonical SHA-256 chaining makes mutation detectable. It does not convert a local record into independent third-party attestation.

## Capability status

| Capability | Classification | Evidence |
|---|---|---|
| V3 registry, risk, optimizer, stream state, voice grammar and audit chain | Implemented and tested | 112 deterministic tests |
| Hosted ten-scenario Judge Mode | Implemented and browser verified | Headless desktop/mobile regression |
| Normal G2 risk and repair navigation | Implemented and simulator verified | Official simulator framebuffer/OCR run |
| G2 PCM lifecycle | Implemented and unit verified | SDK envelope, timeout, cleanup and zeroization tests |
| Physical G2 voice | Unavailable for verification | Hardware run required |
| Cross-venue authenticated V3 read | Partially supported | Core and Paper scenario complete; fresh rotated credentials required |
| Bybit and OKX Demo V2 recovery | Externally verified | Preserved redacted V2 evidence |
| New V3 Demo write | Not performed | Exact user authorization and credential rotation gate required |
| Telegram Sentinel | Implemented and tested | Opt-in runtime binding and delivery smoke tool; actual delivery requires operator configuration |
| Binance, Coinbase and IBKR | Investigated, unavailable at runtime | Official-source review only |

## Reproduce the gates

```sh
npm test
npm run typecheck
npm run build
npm run build:site
npm run pack
node scripts/hosted-smoke.mjs /tmp/plumb-hosted-evidence
node scripts/simulator-smoke.mjs /tmp/plumb-simulator-evidence
npm run voice:verify       # interactive; actual MacBook Air microphone + local Whisper
npm run sentinel:verify    # external Telegram write; only after operator configuration
```

The browser smoke expects `dist-site` at port 5181. The simulator smoke expects the local development server at port 5173 and uses Paper state only. Exact current results and package hash live in [V3 verification](V3-VERIFICATION.md).

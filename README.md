<p align="center">
  <img src="public/plumb-emblem.png" alt="PLUMB precision balance emblem" width="176">
</p>

> **PLUMB 3.0 post-submission development:** the V3 release candidate is on `main`. Published releases and their evidence are available under [GitHub Releases](https://github.com/karagozemin/plumb/releases). See the [V3 architecture](docs/V3-ARCHITECTURE.md), [verification record](docs/V3-VERIFICATION.md), and [product film provenance](PLUMB-V3-DEMO-PROVENANCE.md). The hosted site offers the public Paper demo.

Watch the [PLUMB 3.0 product demo (2:55 MP4)](docs/evidence/v3-film/plumb-v3-demo.mp4), with [English subtitles](docs/evidence/v3-film/plumb-v3-demo.srt) and a [playback report](PLUMB-V3-DEMO-VERIFICATION.txt). This film covers the V3 release candidate on `main`. The [original competition demo MP4](https://github.com/karagozemin/plumb/releases/download/v1.1.0/plumb-demo.mp4) is available in the V1.1 archive.

<h1 align="center">PLUMB</h1>

<p align="center">
  <strong>Bitcoin risk, in your lens.</strong><br>
  Multi-hedge integrity monitoring, bounded human approval, and independently verified Demo recovery for Even Realities G2.
</p>

<p align="center">
  <a href="https://github.com/karagozemin/plumb/actions/workflows/verify.yml"><img alt="Verification workflow" src="https://github.com/karagozemin/plumb/actions/workflows/verify.yml/badge.svg"></a>
  <img alt="Node 24" src="https://img.shields.io/badge/Node-24-25332d">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-25332d">
  <img alt="Even Hub SDK 0.0.16" src="https://img.shields.io/badge/Even_Hub_SDK-0.0.16-c5fb84">
  <img alt="Demo and paper execution only" src="https://img.shields.io/badge/execution-Demo_%2F_Paper-c5fb84">
</p>

<p align="center">
  <a href="https://plumb-g2.vercel.app/"><strong>Launch the Paper Demo</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/V3-ARCHITECTURE.md">PLUMB 3.0 architecture</a>
  &nbsp;·&nbsp;
  <a href="docs/V3-VERIFICATION.md">V3 verification</a>
  &nbsp;·&nbsp;
  <a href="docs/V3-WALKTHROUGH.md">V3 walkthrough</a>
  &nbsp;·&nbsp;
  <a href="docs/V3-FINAL-AUDIT.md">V3 RC audit</a>
  &nbsp;·&nbsp;
  <a href="docs/ARCHITECTURE.md"><strong>Architecture</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/DEMO-PROOF.md">Verification evidence</a>
</p>

[![PLUMB showing the live paper hedge and in-lens status](docs/evidence/hosted-cover.jpg)](https://plumb-g2.vercel.app/)

PLUMB keeps assigned spot/perpetual relationships visible across BTC, ETH and SOL. When a leg changes, it ranks the resulting risk, explains the mismatch on the G2 display, walks a fresh venue book, and prepares the smallest inventory-safe repair inside explicit price, fee, age and notional bounds.

PLUMB 3.0 adds a constrained push-to-talk risk interface, independent venue/account ownership per hedge leg, typed directional/funding/basis/liquidation/stress observations, explicit repair comparison, ordered stream reconciliation, notification-only Sentinel primitives, a tamper-evident audit chain, and ten credential-free Judge Mode scenarios. Its verification ledger keeps authenticated, simulator-only and unavailable-hardware claims explicitly separated.

Approval is the beginning of verification. PLUMB records a durable intent before submission, uses one immutable client identity, independently reads terminal orders and unique fills, refreshes the assigned account quantities, and reports **Verified** only when every piece of evidence agrees. Ambiguous outcomes remain locked for reconciliation; terminal partial fills expose their residual and never trigger an automatic follow-up.

Built for the **Exchanges & Stocks** track of the Heads Up Even Realities Hackathon.

## Build provenance

PLUMB's application code, product design, Even Hub integration, Bybit Demo adapter, tests and verification evidence were built during the 23–29 November 2026 hackathon build week. The project uses pre-existing open-source dependencies including the Even Hub SDK, TypeScript, Vite, `decimal.js` and Node.js. No exchange SDK or proprietary trading engine was brought into the submission.

## The experience in 60 seconds

| Moment | What the trader sees | What PLUMB does |
|---|---|---|
| **Balanced** | `+0.100 BTC spot` and `−0.100 BTC short` | Establishes a coherent 1:1 baseline from two fresh observations. |
| **Drift** | `−4,000 USDT net short` and `60% matched` | Identifies which leg changed while keeping the reference price fixed in Judge Mode. |
| **Decision** | An exact `0.040 BTC` reduce-only buy | Starts on **Cancel**, shows the expected exposure, and keeps the approval valid for 20 seconds. |
| **Verification** | A fill receipt and `100% matched` | Corroborates order state, unique fills, and a fresh `+0.060 / −0.060 BTC` account snapshot. |

The hosted demo turns these stages into a guided interaction. Every button names the next action. Submission exposes order acknowledgement and fill verification as separate states, so the user can feel the transaction moving through the system.

## Try PLUMB

### Hosted Paper Demo

Open [plumb-g2.vercel.app](https://plumb-g2.vercel.app/) and select **Try the demo**. It needs no account, API key, installation, or physical glasses.

The hosted build is deliberately Paper-only. It runs the same V2 bounded quote, one-use approval, durable browser-session evidence and fresh-state verification flow without exchange credentials or server routes. Vercel environment variables therefore remain empty.

### Local Judge Mode

Use Node.js 24.10 or later.

```sh
git clone https://github.com/karagozemin/plumb.git
cd plumb
npm ci
npm start
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) and follow the highlighted action.

1. Sell `0.040 BTC` in the isolated paper account.
2. Inspect the G2 alert and preview the proposed repair.
3. Confirm that **Cancel** is selected by default.
4. Review again, select confirm, and submit the paper repair.
5. Open the receipt after PLUMB verifies the fill and refreshed hedge.

For the official Even Hub simulator, expand **Open in the official simulator** and copy the generated command. A fresh default session can also be opened with `npm run simulate` while the local app is running.

The self-contained [PLUMB.ehpk](PLUMB.ehpk) runs the Paper Demo offline. Its manifest requests no network permission and includes no Demo authentication path.

## Verified Bybit Demo recovery

PLUMB has completed the same lifecycle against an authenticated Bybit Demo account.

| Stage | Authenticated result |
|---|---|
| Baseline | `0.010 BTC` spot and `0.010 BTC` short, with zero net exposure. |
| Controlled break | A separate `0.004 BTC` spot sale left `0.006 BTC` spot against a `0.010 BTC` short. |
| Human approval | The user approved one `0.004 BTC` reduce-only buy from the official simulator companion. |
| Venue fill | Bybit Demo reported one fill at `59,904.7 USDT`. |
| Independent read | A fresh signed read returned `0.006 BTC` on both legs, zero net exposure, and no open orders. |

[Watch the 32-second exchange recap](docs/evidence/plumb-bybit-recap.mp4) · [Inspect the redacted run record](docs/evidence/bybit-run.json) · [Read the complete proof](docs/DEMO-PROOF.md#authenticated-bybit-demo)

## Safety is part of the execution model

- **Demo Trading and Paper Demo only.** Bybit is pinned to `api-demo.bybit.com`; OKX requires the official `x-simulated-trading: 1` header on every request.
- **Human approval is scoped and expiring.** The client submits a ticket identity and approval flag. Quantity, side, symbol, and reduce-only terms come from the server-owned ticket.
- **Cancel is the default.** A deliberate selection and a separate submit gesture are required.
- **One durable intent, one submission identity.** Duplicate confirmation returns the persisted execution. An uncertain outcome is reconciled by client order ID and is never blindly resubmitted.
- **Freshness is mandatory.** Stale, incoherent, materially changed, or unsupported account data invalidates a repair.
- **Evidence precedes success.** An acknowledgement or a balanced-looking account cannot prove a fill by itself.
- **Both directions are inventory-safe.** Short excess uses a reduce-only perpetual buy. Spot excess sells only explicitly assigned, unfrozen spot inventory with borrowing disabled and a reserved-balance floor.

The full threat model and operational boundaries live in [Safety](docs/SAFETY.md). The component boundaries, state machine, persistence model, and verification protocol live in [Architecture](docs/ARCHITECTURE.md).

> [Read the architecture deep dive →](docs/ARCHITECTURE.md)

## Local Demo venue setup

Copy the template and keep the values on your machine.

```sh
cp .env.example .env
openssl rand -hex 32
```

| Variable | Purpose |
|---|---|
| `BYBIT_DEMO_API_KEY` | API key created while switched into Bybit Demo Trading. |
| `BYBIT_DEMO_API_SECRET` | Matching Demo secret. It stays in the local server process. |
| `PLUMB_DEMO_ACCESS_TOKEN` | Independent local unlock code generated by you. |
| `BYBIT_DEMO_WRITES_ENABLED` | Defaults to `false`. Enable only for an explicitly authorized Demo operation. |
| `PLUMB_V2_DEMO_GRANT` | Optional one-use `id:assignment:action:quantity` grant; leave empty except for one explicitly authorized V2 Demo repair. |
| `BYBIT_TAKER_FEE_BPS` | Account-specific taker-fee estimate displayed and bounded in V2 previews. |
| `BYBIT_DEMO_WS` | Optional private notification hint. Signed REST remains authoritative. |
| `OKX_DEMO_API_KEY` | API key created inside OKX Demo Trading. |
| `OKX_DEMO_API_SECRET` | Matching OKX Demo secret, kept only in the local server. |
| `OKX_DEMO_API_PASSPHRASE` | Matching local OKX Demo passphrase. |
| `OKX_DEMO_WRITES_ENABLED` | Independent OKX write gate; defaults to `false`. |
| `PLUMB_OKX_V2_DEMO_GRANT` | Independent one-use OKX `id:assignment:action:quantity` authorization. |
| `OKX_TAKER_FEE_BPS` | Account-specific OKX taker-fee estimate used in bounded previews. |
| `MAX_REPAIR_NOTIONAL_USDT` | Conservative repair cap. The default is `5000`. |
| `HEDGE_TOLERANCE_BTC` | Quantity tolerance. The default is exact matching. |
| `PAPER_PUBLIC_PRICE` | Optional public index quote for local Paper Demo. The reproducible default is `false`. |
| `ALLOWED_ORIGIN` | Optional additional exact origin for a local integration. |
| `PLUMB_LOCAL_WHISPER_MODEL` | Preferred absolute path to a local whisper.cpp model. Temporary WAV input is private and deleted after every command. |
| `PLUMB_LOCAL_WHISPER_BINARY` | Optional `whisper-cli` path; defaults to the command on `PATH`. |
| `PLUMB_STT_ENDPOINT` / `PLUMB_STT_API_KEY` | Optional HTTPS transcription provider; disabled unless explicit remote-transcription consent is also true. |
| `PLUMB_SENTINEL_ENABLED` | Opt-in Telegram drift, stale-data and terminal-receipt notifications; defaults to `false` and has no authorization route. |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_RECIPIENT_ID` | Server-only Sentinel delivery identity; never exposed to the browser or audit export. |
| `PLUMB_SENTINEL_COMPANION_URL` | Exact HTTPS inspection deep link used in notifications. |

Restart the server, select **Demo Portfolio**, unlock the local session, and register each owned pair against Bybit Demo or OKX Demo. PLUMB supports assigned BTC, ETH and SOL spot balances against normal one-way/net linear perpetual shorts. Borrowing, collateral or portfolio use, frozen inventory, conflicting orders, unsupported position modes, stale data and ambiguous observations block repair.

The browser receives normalized account state and the independent unlock code. The exchange key and secret stay on the server.

## Build targets

| Command | Output |
|---|---|
| `npm test` | Domain, adapter, HTTP, recovery, stream, and input-gate regression suite. |
| `npm run typecheck` | Strict TypeScript validation. |
| `npm run build` | Local companion and G2 application in `dist/`. |
| `npm run build:site` | Credential-free hosted Paper Demo in `dist-site/`. |
| `npm run pack` | Official Even Hub package at `PLUMB.ehpk`. |
| `npm run dev` | Local server with Vite development middleware. |

## Repository map

| Path | Responsibility |
|---|---|
| [`shared/`](shared) | Decimal risk math, repair protocol, paper venue, shared contracts, and Hedge Lab model. |
| [`server/`](server) | Loopback HTTP boundary, Bybit/OKX Demo adapters, SQLite journals, and optional private stream. |
| [`src/`](src) | Companion UI, guided hosted experience, lens state, and official Even Hub bridge. |
| [`tests/`](tests) | Regression fixtures for stale data, concurrency, restart recovery, partial fills, and API isolation. |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System topology, trust boundaries, state machine, and design decisions. |
| [`docs/V2-ARCHITECTURE.md`](docs/V2-ARCHITECTURE.md) | Post-submission multi-hedge ownership, portfolio, and evidence-event design. |
| [`docs/V3-ARCHITECTURE.md`](docs/V3-ARCHITECTURE.md) | Voice boundary, cross-venue ownership, typed risk, audit and execution trust zones. |
| [`docs/V3-VERIFICATION.md`](docs/V3-VERIFICATION.md) | Exact V3 gates, package hash, simulator evidence and honest external limitations. |
| [`docs/V3-WALKTHROUGH.md`](docs/V3-WALKTHROUGH.md) | Judge path, G2 flow, capability classification and complete reproduction commands. |
| [`docs/V3-FINAL-AUDIT.md`](docs/V3-FINAL-AUDIT.md) | Final security, financial, performance and UX audit with exact scope decisions and promotion boundaries. |
| [`docs/V3-DEMO-RUNBOOK.md`](docs/V3-DEMO-RUNBOOK.md) | Continuous authenticated OKX Demo recording sequence and exact authorization boundaries. |
| [`docs/SENTINEL.md`](docs/SENTINEL.md) | Telegram recipient isolation, delivery setup and synthetic notification-path verification. |
| [`docs/evidence/v3-voice-run.json`](docs/evidence/v3-voice-run.json) | Sanitized five-command MacBook Air microphone and local Whisper verification. |
| [`docs/DEMO-PROOF.md`](docs/DEMO-PROOF.md) | Simulator frames, authenticated Demo evidence, and reproduction instructions. |

## Evidence and scope

- [Verification log](VERIFICATION.md)
- [PLUMB 3.0 verification](docs/V3-VERIFICATION.md)
- [PLUMB 3.0 technical walkthrough](docs/V3-WALKTHROUGH.md)
- [Architecture deep dive](docs/ARCHITECTURE.md)
- [Safety model](docs/SAFETY.md)
- [Demo proof](docs/DEMO-PROOF.md)
- [Recording guide](docs/DEMO-RECORDING.md)
- [DoraHacks submission copy](docs/DORAHACKS.md)

The preserved v1.1.0 suite contains 36 passing tests. PLUMB 2.0 has 78 deterministic behavioral tests plus strict type checking, production/hosted packaging, a real-browser Paper V2 regression, and official Even Hub Simulator input runs. Both Bybit Demo and OKX Demo have authenticated, independently reconciled recovery evidence. The [redacted OKX run](docs/evidence/okx-run.json) records a real Demo drift, bounded reduce-only fill and refreshed 100% matched account without credentials.

PLUMB 3.0 development currently passes 112 deterministic tests and adds a signed OKX Demo risk surface, typed basis, funding, venue-provided liquidation context, local whisper.cpp transcription, browser PCM capture and scenario stress without collapsing unlike risks into one score. Physical G2 voice, actual Telegram delivery, and a newly authorized V3 Demo write remain outside the verified evidence set; the exact boundary is recorded in [V3 verification](docs/V3-VERIFICATION.md).

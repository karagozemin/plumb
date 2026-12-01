<p align="center">
  <img src="public/plumb-emblem.png" alt="PLUMB balance emblem" width="120">
</p>

<h1 align="center">PLUMB 3.0</h1>

<p align="center">
  <strong>Nothing moved. Your risk did.</strong><br>
  Voice-enabled wearable risk intelligence for Even Realities G2.
</p>

<p align="center">
  Monitor spot and perpetual hedges across venues, explain changing exposure, compare bounded repairs, and reconcile human-approved Demo executions.
</p>

<p align="center">
  <a href="https://github.com/karagozemin/plumb/actions/workflows/verify.yml"><img alt="Verify PLUMB on GitHub Actions" src="https://github.com/karagozemin/plumb/actions/workflows/verify.yml/badge.svg?branch=main"></a>
  <a href="docs/V3-VERIFICATION.md"><img alt="116 passing tests" src="https://img.shields.io/badge/tests-116%20passing-25332d"></a>
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-25332d">
  <img alt="Even Hub SDK 0.0.16" src="https://img.shields.io/badge/Even%20Hub%20SDK-0.0.16-c5fb84">
  <img alt="Paper and Demo execution" src="https://img.shields.io/badge/execution-Paper%20%2F%20Demo-c5fb84">
  <a href="https://github.com/karagozemin/plumb/releases/tag/v3.0.0"><img alt="PLUMB v3.0.0 release" src="https://img.shields.io/badge/release-v3.0.0-25332d"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-25332d"></a>
</p>

<p align="center">
  <a href="https://plumb-g2.vercel.app/"><strong>Try PLUMB</strong></a> ·
  <a href="https://github.com/karagozemin/plumb/releases/download/v3.0.0/plumb-v3-demo.mp4"><strong>Watch the 2:55 demo</strong></a> ·
  <a href="https://github.com/karagozemin/plumb/releases/download/v3.0.0/PLUMB.ehpk"><strong>Download Even Hub package</strong></a><br>
  <a href="docs/V3-ARCHITECTURE.md">Technical architecture</a> ·
  <a href="#verification">Verification evidence</a> ·
  <a href="docs/V3-WALKTHROUGH.md#product-gallery">Product gallery</a>
</p>

<p align="center">
  <a href="https://github.com/karagozemin/plumb/releases/download/v3.0.0/plumb-v3-demo.mp4"><img src="docs/evidence/v3-film/plumb-v3-demo-thumbnail.png" alt="Play the PLUMB 3.0 film featuring the current Risk Radar and official Even Hub Simulator" width="720"></a>
</p>

## Judge Quick Start

The hosted Paper experience requires no API keys, exchange accounts, installation or physical glasses.

| Step | Experience | Time |
| --- | --- | --- |
| 01 | [Launch the interactive Paper demo](https://plumb-g2.vercel.app/) | About 60 sec |
| 02 | [Watch the product demonstration](https://github.com/karagozemin/plumb/releases/download/v3.0.0/plumb-v3-demo.mp4) | 2:55 |
| 03 | [Inspect technical verification](#verification) | Optional |
| 04 | [Download the Even Hub package](https://github.com/karagozemin/plumb/releases/download/v3.0.0/PLUMB.ehpk) | Optional |

**Recommended scenario.** Choose **Sell 0.040 paper BTC**, inspect the net short, explicitly confirm the Paper repair and open the verified receipt. The hedge goes from **60% matched** back to **100%**. [Step-by-step walkthrough](#try-plumb-in-60-seconds)

For competition-specific evaluation, see the [PLUMB v1.1.0 release](https://github.com/karagozemin/plumb/releases/tag/v1.1.0).

## Engineering at a glance

| Capability | Release and environment | What the evidence shows |
| --- | --- | --- |
| Exchange execution | **V1.1 · Bybit Demo**, **V2.0 and V3.0 · OKX Demo** | Authenticated, reconciled BTC and ETH recoveries. [Execution records](#authenticated-demo-recovery-milestones) |
| Official Even Hub Simulator | **V3.0 · Paper** | Drift alert, tap and swipe navigation, default Cancel, deliberate confirmation and a verified receipt. [Simulator record](docs/evidence/v3-rc-simulator/paper-run.json) |
| Local voice recognition | **V3.0 · MacBook Air microphone** | **Five spoken commands** transcribed with local whisper.cpp. [Voice record](docs/evidence/v3-voice-run.json) |
| Financial risk observations | **V3.0 · OKX Demo, read-only** | Signed ETH baseline, funding, basis and venue-provided liquidation context. [Authenticated verification](docs/V3-OKX-DEMO-VERIFICATION.md) |
| Risk and execution engine | **V3.0 · GitHub Actions** | **112 passing tests**, including risk calculations and execution safeguards. [Release CI](https://github.com/karagozemin/plumb/actions/runs/46672858878) |
| Cross-venue modeling | **V3.0 · Paper** | Bybit spot and OKX perpetual legs modeled together. [Cross-venue scenario](docs/evidence/v3-gallery/cross-venue.webp) |
| Interactive Judge Mode | **V3.0 · Hosted Paper** | **Ten scenarios** covering risk, repair and failure handling. [Try PLUMB](https://plumb-g2.vercel.app/) |
| Audit integrity | **V3.0 · Local CLI** | Independent verification of an **eleven-entry SHA-256 chain**. [Audit record](docs/evidence/v3-final-readonly.json) |

## A flat price can hide a broken hedge

In Paper Mode, sell **0.040 BTC** from a hedge that starts with **0.100 BTC spot** and an equal short. The reference stays at **100,000 USDT**. The hedge is now **60% matched** and **−4,000 USDT net short**. A price alert alone has no wallet or position data to identify that change.

![Paper browser preview reporting a spot sale, 60% quantity match and a 4,000 USDT net short](docs/evidence/v3-gallery/paper-drift.webp)

PLUMB identifies the changed spot leg, previews a **0.040 BTC** reduce-only buy, and opens approval on **Cancel**. After deliberate confirmation, it checks the Paper fill and refreshed balances. Both legs settle at **0.060 BTC** with zero net exposure. [Official simulator receipt](docs/evidence/v3-gallery/g2-receipt.webp)

### Product workflow

```mermaid
flowchart TD
  A["Assigned spot and perpetual positions"] --> B["Detect drift and diagnose the change"]
  B --> C["Compare repairs and review on G2"]
  C --> D["Human confirms one bounded order"]
  D --> E["Submit and verify orders, fills and balances"]
```

## Beyond Market Monitoring

PLUMB uses market data to value the hedge and account data to detect changes in exposure. It brings the decision to G2 while keeping order terms and verification evidence available in the companion.

| Financial workflow | PLUMB |
| --- | --- |
| Market movement | Use fresh reference prices to value exposure. |
| Hidden exposure | Detect changes in spot and short quantities even when prices stay flat. |
| Risk diagnosis | Correlate position changes with available execution evidence. |
| Financial intelligence | Report directional exposure, funding, basis and liquidation context. |
| Corrective decisions | Compare bounded repairs against liquidity, costs and residual exposure. |
| Human control | Require deliberate authorization before submitting an order. |
| Verified outcomes | Reconcile orders, fills and refreshed account observations. |
| Accountability | Keep a tamper-evident record of proposals, decisions and execution. |

## Why Even Realities G2?

When looking away from a terminal, a trader can see which hedge changed, how much exposure it created and whether it needs attention. The active Even Hub app uses the **576 × 288** display for that decision. Tap for detail, swipe to navigate or deliberately select **Confirm**, and tap again to submit. The companion handles configuration, order-book detail and receipts.

| What to evaluate | What PLUMB shows |
| --- | --- |
| Glanceable display | Signed exposure and hedge alignment at the point of drift |
| Voice and gestures | A spoken question can inspect risk or prepare a proposal. Approval takes a separate gesture. |
| Read and write workflow | A bounded Paper repair with distinct confirmation and reconciliation states |
| Safety and traceability | Default Cancel, one submission identity and a receipt backed by fill and balance evidence |

## Try PLUMB in 60 seconds

1. Open the [hosted Paper demo](https://plumb-g2.vercel.app/) and choose **Try the demo**. It runs in the browser without accounts, API keys or glasses.
2. Expand **Explore all 10 risk scenarios** and select a card. These deterministic examples use their own Paper fixtures.
3. In the guided flow, click **Sell 0.040 paper BTC**, then **Inspect the alert** → **Preview the repair** → **Review approval**.
4. Check that **Cancel** is selected. Choose **Select confirm**, then **Submit paper repair** and **Open fill receipt**.

<details>
<summary>All ten Judge Mode scenarios</summary>

| Scenario | What to inspect |
| --- | --- |
| Hidden directional exposure | Spot sale, unchanged short and 60% match |
| Multi-asset Risk Radar | ETH liquidation priority, BTC drift and stale SOL |
| Cross-exchange hedge | Bybit spot, OKX short, independent accounts and observation skew |
| Funding deterioration | Changing carry at 100% quantity match |
| Liquidation distance | Venue-provided cross-margin distance |
| Voice-driven inspection | Typed fallback through the constrained intent grammar |
| Repair comparison | An executable alternative and a blocked one |
| Partial execution | Terminal fill with residual exposure |
| Ambiguous order response | Durable client identity and reconciliation lock |
| Verified recovery | Agreement between fill evidence and refreshed quantities |

</details>

## What PLUMB 3.0 does

### Risk Radar and financial context

Rank BTC, ETH and SOL relationships by severity, freshness and signed exposure. PLUMB tracks spot and short ownership by venue, account and instrument to protect against double allocation. The cross-venue example pairs Bybit spot with an OKX short in Paper Mode. Fresh authenticated cross-venue verification remains open.

![Current Paper Risk Radar with BTC short excess, SOL spot excess and a balanced ETH hedge](docs/evidence/v3-gallery/risk-radar.webp)

A quantity match still leaves carry and margin risk. PLUMB reports **funding, spot/perpetual basis, venue-provided liquidation context and directional stress** separately. It uses timestamp and source checks before combining observations. The [signed OKX Demo record](docs/evidence/v3-final-readonly.json) contains the values and source qualifications for the ETH read-only verification.

### Voice inspection

Ask “What is my biggest risk?”, “Why did my hedge break?” or “Show funding costs.” The local Whisper run verified five commands from a MacBook Air microphone, including repair comparison and preparation. The typed fallback uses the same constrained intents. Voice can inspect and prepare proposals. Approval requires a separate deliberate human action. [Voice transcripts and intent evidence](docs/evidence/v3-voice-run.json)

### Evidence, repair and recovery

- **Drift Intelligence** correlates quantity changes with available execution evidence and records an unknown cause when evidence is missing.
- **Smart Repair Optimizer** compares eligible inventory-safe alternatives by book depth, spread, fees, slippage and expected residual exposure. It presents a choice for human review.
- **Durable execution** persists intent and a single client identity before submission. It reconciles partial fills and ambiguous responses without a blind retry.
- **Audit history** uses canonical SHA-256 chaining to detect changes to exported entries. Run the local verifier with `npm run audit:verify -- path/to/plumb-audit.json`.
- **Sentinel** can send opt-in Telegram notifications for qualifying risk changes and terminal receipts. Delivery to an external Telegram account remains unverified. [Sentinel setup](docs/SENTINEL.md)

[See the current app and official simulator gallery](docs/V3-WALKTHROUGH.md#product-gallery) for the cross-venue scenario, signed carry and margin panel, voice evidence, repair alternatives and verified recovery.

## Verification

### Authenticated Demo recovery milestones

| Release | Approval and fill | Refreshed account |
| --- | --- | --- |
| **Bybit Demo · [V1.1](https://github.com/karagozemin/plumb/releases/tag/v1.1.0)** | The official simulator companion submitted a **0.004 BTC** reduce-only buy. A separate **0.004 BTC** spot sale had dropped the match from 100% to 60%. | From **0.010 BTC** per leg at baseline to **0.006 BTC** per leg after repair. Signed read showed **100% match**, zero net and no open orders. [Record](docs/evidence/bybit-run.json) · [Recap](https://github.com/karagozemin/plumb/releases/download/v1.1.0/plumb-bybit-recap.mp4) |
| **OKX Demo · [V2.0](https://github.com/karagozemin/plumb/releases/tag/v2.0.0)** | Deliberate official Even Hub Simulator approval for a **0.004 ETH** reduce-only IOC on `ETH-USDT-SWAP`. Order `4143910065639419905` filled at **1,660.87 USDT**. | Reconciled to **0.996 ETH** spot and **0.996 ETH** short, **100% match** and zero net. [Record](docs/evidence/okx-run.json) |
| **OKX Demo · V3.0 on `main`** | Official simulator approval for **0.002 ETH** reduce-only IOC on `ETH-USDT-SWAP`. Order `4149509008024825857` filled at **1,660.82 USDT**. | Signed order and unique fill reconciled to **0.994 ETH** on each leg, **100% match** and zero net. [Recovery report and recording](docs/V3-OKX-DEMO-RECOVERY.md) |

### PLUMB 3.0 evidence

| Scope | Verified | Boundary |
| --- | --- | --- |
| **Automated** | **112 tests**, strict TypeScript, production and hosted builds, Even Hub package and a clean dependency audit. [Release CI](https://github.com/karagozemin/plumb/actions/runs/46672858878) · [Audit](docs/V3-FINAL-AUDIT.md) | Packaged app and hosted Paper build are credential-free. |
| **Browser and official simulator** | Desktop/mobile Paper regression, deliberate Cancel/Confirm, verified receipt and exit. [Browser captures](docs/evidence/v3-rc-browser/) · [Simulator record](docs/evidence/v3-rc-simulator/paper-run.json) | Physical G2 hardware and end-to-end simulator microphone input remain unverified. |
| **Local speech** | Five genuine MacBook commands through local whisper.cpp. [Voice evidence](docs/evidence/v3-voice-run.json) | Speech runs inspection and preparation intents only. |
| **Authenticated exchange** | A signed **OKX Demo** spot sale produced a **0.002 ETH net short**. The official simulator approved the bounded repair. Signed reconciliation confirmed zero residual, and the **296-entry audit chain** verified. [Recovery report and evidence](docs/V3-OKX-DEMO-RECOVERY.md) | Single-venue OKX Demo. Fresh cross-venue authentication remains outstanding. |
| **Implemented and tested** | Cross-venue ownership, repair comparison, durable reconciliation and opt-in Sentinel. [Verification ledger](docs/V3-VERIFICATION.md) | Cross-venue UX is reproducible in Paper. External Telegram delivery is outstanding. |

[V3.0.0 release](https://github.com/karagozemin/plumb/releases/tag/v3.0.0) · [Film provenance](PLUMB-V3-DEMO-PROVENANCE.md) · [Playback and checksum report](PLUMB-V3-DEMO-VERIFICATION.txt) · [V3 verification record](docs/V3-VERIFICATION.md)

## Architecture

```mermaid
flowchart TD
  V["Bybit and OKX Demo adapters"] --> O["Ownership registry and fresh observations"]
  O --> R["Typed financial risk engine"]
  R --> C["Companion and G2 via Even Hub bridge"]
  C --> M["Voice capture and transcription"]
  M --> I["Constrained intent routing"]
  I --> R
  R --> P["Repair comparison and expiring proposal"]
  C --> H["Deliberate human authorization"]
  P --> H
  H --> E["Durable execution"]
  E --> V
  V --> F["Order, fill and account reconciliation"]
  F --> E
  R --> A["SHA-256 audit journal"]
  E --> A
  R --> S["Sentinel notifications"]
  E --> S
```

This diagram shows the local Demo path. Hosted Paper and the offline Even Hub package use Paper state and the same risk and approval principles. [V3 architecture](docs/V3-ARCHITECTURE.md) · [Execution and trust boundaries](docs/ARCHITECTURE.md)

### Execution safeguards

Paper and Demo venues are isolated. Authenticated writes require the appropriate venue switch, an exact one-use grant and a deliberate confirmation on a server-owned ticket. **Cancel** is the default. Tickets expire after 20 seconds and revalidation checks fresh account state, ownership, precision, price and costs. The server writes intent before submission. Terminal partial fills keep their residual, and an ambiguous result keeps the write locked pending reconciliation. An acknowledgement alone cannot mark a repair verified. [Safety model](docs/SAFETY.md)

## Who it could serve

Market-neutral traders, treasury teams and risk operators can have spot inventory and a short spread across accounts. PLUMB's proposed use is to surface a change in that relationship and give the operator a documented way to inspect it, review a correction and check the result. The demos cover Paper and exchange Demo environments.

## Run locally

Use **Node.js 24.10 or later**. A keyless Paper session works without `.env`.

```sh
git clone https://github.com/karagozemin/plumb.git
cd plumb
npm ci
npm run dev
```

Open [127.0.0.1:5173](http://127.0.0.1:5173). With the app still running, use `npm run simulate` in a second terminal to open the official Even Hub Simulator. The companion also provides a command for sharing a specific Paper session.

| Command | Purpose |
| --- | --- |
| `npm test` | Behavioral regressions |
| `npm run typecheck` | Strict TypeScript |
| `npm run build` | Local production assets in `dist/`, served by `npm start` |
| `npm run build:site` | Keyless Paper site in `dist-site/` |
| `npm run pack` | Official offline `PLUMB.ehpk` package |

[Local Demo, Whisper and Sentinel configuration](docs/DEMO-SETUP.md) · [Reproduce the browser and simulator checks](docs/V3-WALKTHROUGH.md#reproduce-the-gates)

## Release history and license

- [V2.0.0](https://github.com/karagozemin/plumb/releases/tag/v2.0.0) adds multi-hedge monitoring, bounded bidirectional repair and the documented OKX Demo recovery.
- [V3.0.0](https://github.com/karagozemin/plumb/releases/tag/v3.0.0) adds voice inspection, cross-venue ownership and risk views, repair comparison, audit history and ten Judge Mode scenarios. The release contains the verified film, offline Even Hub package and checksums.

PLUMB is licensed under the [MIT License](LICENSE). Third-party dependencies retain their respective licenses. The bundled Geist and Instrument Serif fonts are licensed under the SIL Open Font License 1.1, with notices in [`public/licenses/`](public/licenses/).

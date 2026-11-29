# PLUMB

**Bitcoin risk, in your lens.**

PLUMB monitors hedge integrity on Even Realities G2. A trader explicitly pairs BTC spot with a one-way BTCUSDT perpetual short. PLUMB detects a mismatch, shows its signed exposure on the glasses, prepares an exact reduce-only demo repair, and checks the fill records against the refreshed account.

Built for the **Exchanges & Stocks** track of the Heads Up Even Realities Hackathon.

[Try the hosted Paper Demo](https://plumb-g2.vercel.app/) · [Watch the demo](https://github.com/karagozemin/plumb/releases/download/v1.1.0/plumb-demo.mp4) · [Download the Even Hub package](https://github.com/karagozemin/plumb/releases/download/v1.1.0/PLUMB.ehpk)

[![PLUMB’s glasses preview with a live paper hedge reading](docs/evidence/hosted-cover.jpg)](https://plumb-g2.vercel.app/)

## Try Judge Mode

Use Node.js 24.10 or later and npm. No API keys or physical glasses are required.

The [hosted experience](https://plumb-g2.vercel.app/) runs the Paper Demo in your browser session. It includes the G2 preview, a guided approval, the paper receipt, and a Hedge Lab for simulated multi-asset examples. The hosted build has no exchange API routes or credentials.

```sh
npm ci
npm run build
npm start
```

1. Open **http://127.0.0.1:5173/**. Paper Demo starts with +0.100 BTC spot and −0.100 BTC short.
2. Click **Break hedge**. The price stays at an illustrative 100,000 USDT and spot falls to 0.060 BTC. The alert shows **−4,000 USDT net short** and **60% quantity match**.
3. In **G2 display**, tap through the hedge detail and the **0.040 BTC reduce-only buy** preview. The approval screen starts on **Cancel**. Tap to cancel and confirm that the short is unchanged.
4. Review again, choose **Select confirm**, then **Submit repair**. The independent paper fill and refreshed +0.060 / −0.060 BTC positions produce **Hedge restored**. The companion shows the receipt and the execution record.

For the **official Even Hub simulator**, expand **Open in the official simulator** in Judge Mode and copy the command to share that paper session. To start a fresh simulator session from the default local URL, run `npm run simulate`. On the lens, swipe to the Judge Scenario and tap to break the hedge, or use the companion. On the approval screen, swipe to select **Confirm repair** and tap to submit. Double-tap returns or opens the system exit dialog from home.

The self-contained [PLUMB.ehpk](PLUMB.ehpk) build runs Paper Demo offline. It carries no network permission or Demo authentication path.

## Bybit Demo

Copy `.env.example` to `.env` and set:

| Variable | Value |
|---|---|
| `BYBIT_DEMO_API_KEY`, `BYBIT_DEMO_API_SECRET` | A key pair created while switched into **Demo Trading** on Bybit |
| `PLUMB_DEMO_ACCESS_TOKEN` | A separate local unlock code. Generate one with `openssl rand -hex 32`. |
| `BYBIT_DEMO_WRITES_ENABLED` | Keep `false` for account-read validation. Set `true` only for an explicitly authorized Demo write. |
| `BYBIT_DEMO_WS` | Optional private Demo WebSocket notifications. Signed REST state remains authoritative. |
| `MAX_REPAIR_NOTIONAL_USDT`, `HEDGE_TOLERANCE_BTC` | Default 5,000 USDT cap and exact BTC matching. |
| `PORT`, `ALLOWED_ORIGIN` | Default port 5173 and loopback-only server. Use an exact additional browser origin only when needed. |
| `PAPER_PUBLIC_PRICE` | Optional unauthenticated Bybit index quote for local Paper Demo. Default `false` keeps the unchanged-price demo reproducible. |

Restart the server and select **Bybit Demo**. Unlock the local session using the separate code and register only a dedicated Unified demo account with the supported BTC spot and one-way BTCUSDT short. BTC collateral, BTC locks, borrowing, conflicting orders, and ambiguous derivatives block repair. The browser receives the local unlock code and normalized account data. The exchange key and secret stay on the server.

On 29 November 2026, a separate 0.004 BTC Bybit Demo spot sale broke a balanced hedge. The user approved a 0.004 BTC reduce-only repair in the official simulator companion. Bybit Demo filled it at 59,904.7 USDT, and a fresh signed read confirmed 0.006 BTC on each leg and zero net exposure. [Bybit Demo evidence](docs/DEMO-PROOF.md#authenticated-bybit-demo) · [32-second recap](docs/evidence/plumb-bybit-recap.mp4)

The narrated Paper Demo walkthrough remains available for keyless judging. Physical G2 and R1 behavior remain unverified.

The local authenticated interface retains the latest 12 repair receipts for the configured account. Hedge Lab uses manually entered paper quantities and prices. Its cross-venue labels and shareable scenario links model separate legs without provisioning exchange accounts or team roles.

## Architecture

```mermaid
flowchart LR
  G2["Even G2 / official simulator"] --- SDK["Even Hub SDK"]
  SDK --- UI["Companion + lens controller"]
  UI --> HTTP["Loopback TypeScript API"]
  HTTP --> Core["Hedge engine + repair state machine"]
  Core --> Demo["Bybit Demo adapter"]
  Core --> Paper["Paper adapter"]
  Demo --> DL[("Demo SQLite")]
  Paper --> PL[("Paper SQLite")]
```

The lens and companion use the same risk calculations and confirmation transitions. The independent paper build runs the same domain logic within its WebView. [Architecture](docs/ARCHITECTURE.md) · [Safety](docs/SAFETY.md)

## Build and evidence

```sh
npm run dev
npm test
npm run typecheck
npm run build
npm run build:site
npm run pack
```

[Verification log](VERIFICATION.md) · [Simulator frames and paper receipt](docs/DEMO-PROOF.md) · [Recording guide](docs/DEMO-RECORDING.md) · [DoraHacks submission copy](docs/DORAHACKS.md)

PLUMB monitors an active app session. The signed common-price stress estimate excludes basis, funding, fees, slippage, margin and liquidation. Spot excess is read-only. Every repair requires explicit approval and is limited to Demo Trading or Paper Demo.

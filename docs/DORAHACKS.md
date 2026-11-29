# DoraHacks submission — final copy

## Primary fields

| Field | Value |
|---|---|
| Logo | `public/plumb-emblem.png` |
| Name | `PLUMB — Verified Hedge Recovery on G2` |
| Brief description | `Detect hedge drift at a glance, approve an exact reduce-only repair, and verify the exchange fill before PLUMB declares the hedge restored.` |
| Track | `Exchanges & Stocks` |
| Suggested tags | `Smart Glasses`, `Trading`, `Risk Management`, `Bybit`, `TypeScript` |
| GitHub Repo | `https://github.com/karagozemin/plumb` |
| Video | `https://github.com/karagozemin/plumb/releases/download/v1.1.0/plumb-demo.mp4` |
| Website | `https://plumb-g2.vercel.app/` |
| Other: Architecture | `https://github.com/karagozemin/plumb/blob/main/docs/ARCHITECTURE.md` |
| Other: Evidence | `https://github.com/karagozemin/plumb/blob/main/docs/DEMO-PROOF.md` |

## Build description

```markdown
# PLUMB

**Nothing moved. Your risk did.**

A trader can become directionally exposed even while BTC's price barely moves. If the spot leg of a hedge changes while its perpetual short remains open, a position that still looks “hedged” can quietly become net short. Traditional price alerts miss the event because the problem is the relationship between two positions, not the market price alone.

PLUMB turns that hidden drift into a glanceable, human-controlled recovery workflow on Even Realities G2.

## Why it belongs on G2

Hedge drift matters when the trader is away from a full trading screen. PLUMB reduces the decision to the information that fits the moment: the two leg quantities, signed net exposure, quantity match, cause of the change and the exact proposed repair. The G2 interaction is deliberately short: tap to inspect, review the repair, swipe from the default **Cancel** state to **Confirm**, then tap to submit.

The glasses are not a miniature trading terminal. They are a focused exception-and-approval surface.

## Read, decide, write, verify

1. PLUMB reads the assigned BTC spot balance, the one-way BTCUSDT short, open orders, instrument constraints and a common reference price.
2. It detects a mismatch and shows the signed exposure on the 576 × 288 monochrome G2 display.
3. It calculates one exact reduce-only repair. Spot excess remains read-only.
4. Approval starts on **Cancel**, expires after 20 seconds and is invalidated if the account or instrument changes.
5. After explicit approval, PLUMB durably records one submission identity and sends one Demo order.
6. It independently checks terminal order state, deduplicated fills and a fresh account snapshot before displaying **HEDGE RESTORED**.

An accepted order is progress, not proof. PLUMB reports success only when the exchange evidence and resulting account quantities agree.

## Working end-to-end proof

The hosted Paper Demo provides a zero-setup judge experience and the complete G2 interaction flow. The same workflow was also exercised against an authenticated Bybit Demo account:

- baseline: `0.010 BTC` spot and `0.010 BTC` short
- controlled drift: a separate `0.004 BTC` spot sale left the account net short
- explicit G2 approval: one `0.004 BTC` reduce-only buy
- venue evidence: one Bybit Demo fill at `59,904.7 USDT`
- independent verification: `0.006 BTC` on both legs, zero net exposure and no open orders

The 119-second demo combines the official Even Hub simulator workflow with the authenticated Bybit Demo recovery recap.

## Safety by construction

PLUMB supports **Paper Demo and Bybit Demo only**. It never connects to a real-money endpoint, never holds user funds and does not provide financial advice. Exchange credentials remain in the local server environment. Stale data, borrowing, collateral use, locked BTC, conflicting orders, unsupported position modes and ambiguous execution outcomes all fail closed. Unknown outcomes are reconciled by client order ID and are never blindly resubmitted.

## Technical execution

- Even Hub SDK `0.0.16` and official simulator `0.9.5`
- strict TypeScript, Node.js 24 and Vite
- Bybit V5 Demo REST plus an optional private WebSocket notification hint
- decimal-safe risk and sizing calculations with `decimal.js`
- SQLite intent, receipt and restart-recovery journals
- 36 automated regression tests covering stale data, duplicate approval, pagination, partial fills, uncertain outcomes and mode isolation
- self-contained `PLUMB.ehpk` Paper Demo package with no requested network permission

## Product potential

PLUMB's core pattern extends beyond one BTC pair: monitor a relationship, surface only meaningful drift, require a deliberate wearable approval and verify the result independently. That pattern is useful for market-neutral traders, treasury teams, market makers and multi-venue risk operations where attention is scarce and false confidence is expensive.

## Links

- Live Paper Demo: https://plumb-g2.vercel.app/
- Public repository: https://github.com/karagozemin/plumb
- Demo video: https://github.com/karagozemin/plumb/releases/download/v1.1.0/plumb-demo.mp4
- Architecture: https://github.com/karagozemin/plumb/blob/main/docs/ARCHITECTURE.md
- Verification evidence: https://github.com/karagozemin/plumb/blob/main/docs/DEMO-PROOF.md
```

## API feature requests

Use no more than these three:

1. **Replayable lifecycle and connection events in the Even Hub simulator.** Let automated sessions emit foreground exit/entry, disconnect and reconnect using the same envelopes as a physical device so stale approvals and recovery paths can be tested before hardware QA.
2. **Numeric typography and text measurement for G2 containers.** A measured numeric style or text-measurement API would let risk apps emphasize signed amounts while proving that every value fits the 576 × 288 display.
3. **A linked Bybit Demo execution-verification fixture.** Document one client order ID across create, realtime/history lookup, executions and a refreshed position, including partial fill and eventual-consistency behavior.

## Final checklist

- Select only **Exchanges & Stocks**.
- Add the submitter as the team member and complete private contact information.
- Confirm the repository is public.
- Open the Website link in a private window and complete the guided Paper Demo once.
- Confirm the 119-second video plays before creating the Build.
- Do not paste API keys, unlock tokens or `.env` contents anywhere in DoraHacks.
- Create the Build before the deadline, then review any additional track/API-request screen immediately.

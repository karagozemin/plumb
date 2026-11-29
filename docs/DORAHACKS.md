# DoraHacks submission copy

- **Project** PLUMB — Hedge Integrity for Even G2
- **Track** Exchanges & Stocks
- **Tagline** Nothing moved. Your risk did.

## Problem

A trader can be net short even while BTC sits still. When one leg of a hedge changes away from the trading desk, the other leg can leave directional exposure without triggering a price alert.

## Solution

PLUMB monitors an explicitly paired BTC spot balance and BTCUSDT perpetual short. It checks the quantity relationship and surfaces exceptions on the Even G2. A trader sees how much exposure remains, reviews the exact reduce-only operation, and swipes from Cancel to Confirm before submitting. PLUMB checks both the execution record and the refreshed positions before showing recovery.

In the demo, a 0.100 BTC spot balance falls to 0.060 BTC at the same illustrative price. PLUMB displays 4,000 USDT of net short exposure. A deliberate 0.040 BTC paper repair returns the hedge to quantity balance, and the companion supplies the fill and before/after account quantities.

## Integration and verification

The keyless Paper Demo runs through the official Even Hub simulator. The optional Bybit Demo adapter implements signed account reads, pinned Demo-only reduce-only submission, order/fill reconciliation, and restart-safe execution records. Authenticated Bybit behavior remains unverified. The video uses the isolated paper adapter.

Even AI can explain hedging. PLUMB observes the customer's explicitly paired positions, asks before acting, and checks the resulting account.

## Submission fields

- Public repository [karagozemin/plumb](https://github.com/karagozemin/plumb)
- Demo video [87-second Paper Demo walkthrough](https://github.com/karagozemin/plumb/releases/download/v1.0.0/plumb-demo.mp4)
- Include `PLUMB.ehpk` if the submission supports file attachments.
- Team details and any pre-build-week work should be declared by the submitter.

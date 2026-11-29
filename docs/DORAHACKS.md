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

The keyless Paper Demo runs through the official Even Hub simulator. An authenticated Bybit Demo run also verified the full exchange write path. A 0.004 BTC spot sale broke a 0.010 BTC hedge, the user approved a 0.004 BTC reduce-only buy in the official simulator companion, and Bybit Demo reported one fill. A separate signed account read confirmed both legs at 0.006 BTC and zero net exposure. [Bybit Demo evidence](DEMO-PROOF.md#authenticated-bybit-demo)

Even AI can explain hedging. PLUMB observes the customer's explicitly paired positions, asks before acting, and checks the resulting account.

## Submission fields

- Public repository [karagozemin/plumb](https://github.com/karagozemin/plumb)
- Hosted judge experience [PLUMB Paper Demo](https://plumb-g2.vercel.app/)
- Narrated official simulator walkthrough and independently verified Bybit Demo recap [Demo video](https://github.com/karagozemin/plumb/releases/download/v1.1.0/plumb-demo.mp4)
- Supplemental [32-second Bybit Demo recap](https://plumb-g2.vercel.app/media/bybit-recap.mp4)
- Include `PLUMB.ehpk` if the submission supports file attachments.
- Team details and any pre-build-week work should be declared by the submitter.

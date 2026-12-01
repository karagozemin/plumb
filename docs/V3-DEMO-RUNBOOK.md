# PLUMB 3.0 final authenticated demonstration

This runbook is for **OKX Demo Trading only**. It does not authorize an order. Keep real-money trading unavailable, keep secrets out of the recording, and stop if the Demo label is absent.

## Verified starting point

On 1 December 2026 the signed PLUMB read returned:

- assignment `okx-eth-primary`;
- `0.996 ETH` owned spot and `0.996 ETH` one-way/net perpetual short;
- 100% quantity match and zero directional exposure;
- current signed funding, synchronized basis and venue-provided cross-margin liquidation context;
- both exchange write switches false and both one-use grants absent.

Public OKX instrument metadata also confirmed that `0.004 ETH` is a valid ETH-USDT spot quantity (`0.000001 ETH` lot, `0.0001 ETH` minimum). For ETH-USDT-SWAP, `0.004 ETH` converts to `0.04` contracts at `0.1 ETH` per contract and aligns to the `0.01`-contract lot. Filters and account state must still be re-read immediately before each action.

## Continuous recording sequence

1. Start one screen recording that includes the PLUMB companion and official Even Hub Simulator. Do not show `.env`, exchange API pages, terminal history containing secrets or Telegram tokens.
2. Show **AUTHENTICATED DEMO · OKX**, the balanced `0.996 / 0.996 ETH` relationship, signed freshness, funding, basis and cross-margin context.
3. Use the browser microphone and say: “What is my biggest risk?” Show the transcript, `BROWSER_MIC`, `whisper.cpp/local`, deterministic answer and no authorization.
4. In OKX Demo Trading, manually sell exactly `0.004 ETH` on ETH-USDT Spot with borrowing/margin disabled. This is the controlled disruption. It is separate from PLUMB's corrective order and must be deliberately performed by the operator.
5. Return immediately to PLUMB. A fresh signed read should show approximately `0.992 ETH` spot / `0.996 ETH` short and `−0.004 ETH` directional exposure. Capture the authenticated cause evidence; do not use a fabricated Paper event.
6. Ask “Why did my hedge break?”, “Show funding costs.” and “Compare repair options.” Verify navigation and financial context.
7. Say “Prepare a repair.” Voice may request proposal preparation only. It must not arm, authorize or submit.
8. PLUMB must re-read account quantities, instrument filters and fresh order-book depth. Review the immutable expiring candidate: expected `REDUCE_SHORT`, `0.004 ETH` / `0.04` contracts, reduce-only, with worst price, average price, levels, spread, slippage, fee and expected residual. Any changed quantity, stale book, insufficient depth or conflicting order invalidates it.
9. Add one exact, one-use OKX grant matching the proposal and enable OKX Demo writes only after the user explicitly authorizes that exact proposal. Restart/reload as required without ending the screen recording.
10. In the official simulator, open the proposal. Confirm that **Cancel** is selected first. Deliberately swipe to **Confirm repair**, then tap once.
11. Do not retry on timeout or ambiguous transport. PLUMB must retain its durable intent and reconcile by the client order identity.
12. Show OKX order acknowledgement, normalized fill(s), refreshed account quantities, residual risk and final state. A terminal partial must remain `RESIDUAL_EXPOSURE`; only corroborating fills plus fresh `0.992 / 0.992 ETH` may show verified recovery.
13. Open the receipt and audit export. Run the independent audit verifier. If Sentinel is configured, show the drift and verified-receipt messages without showing recipient identity or token.
14. End by disabling OKX writes and removing the one-use grant. Physical G2 must remain labeled **unverified**; this recording proves browser microphone plus official simulator, not G2 hardware.

## Authorization boundaries

The manual `0.004 ETH` spot sale and the PLUMB `0.004 ETH` reduce-short repair are two separate Demo writes. Historical authorization does not cover either action. A current proposal is not authorization. The corrective order may be requested only after the drift exists and the final account, book, fee and instrument revalidation produces an exact proposal.

## Failure rules

- No Demo badge: stop.
- Quantity or account differs from the runbook: stop and refresh.
- Stale/skewed observation or order book: discard the preview.
- Proposal expires: prepare a new preview; do not reuse authorization.
- Unknown submit outcome: reconcile; never submit a second order.
- Partial fill: show the residual; never automatically chase it.
- Telegram, voice or text command: notification/inspection/preparation only; never authorization.

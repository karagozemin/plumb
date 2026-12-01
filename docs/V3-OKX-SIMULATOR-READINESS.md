# Authenticated OKX Demo simulator readiness

The original OKX-only run returned fresh signed portfolio observations while `/api/demo/status` returned a fixed `CONNECTING` status. Both companion and simulator used `LensController`, but its display checked the legacy Bybit BTC connection and registration before it reached the portfolio screens. A failed or unconfigured venue also caused the entire portfolio request to fail. [Original verification and blocker recording](V3-OKX-DEMO-VERIFICATION.md)

## Readiness and approval

- The status and portfolio routes share in-flight signed reads and a short-lived result. Each configured venue reports its own readiness. Portfolio-only status derives its connection from the registered assignments. Where the legacy Bybit BTC route is available, its status fields remain available alongside the portfolio connection.
- The companion and simulator use the same assignment data, including which venue supplied it and when the oldest required observation expires. Failures remove financial values for the affected assignment. A healthy assignment remains inspectable when another venue is unavailable. An in-flight response from a prior session cannot update the current view.
- A repair preview is usable only while its assignment data is fresh, its observed quantities still match, and the preview is within its approval window. The confirmation screen shows the absolute limit and expiry. The server checks the signed observation again during preflight and still requires the exact one-use grant and deliberate confirmation.

## Regression coverage

The original status and display failures were reproduced in tests before the change. The fixtures cover OKX-only and Bybit-only startup, concurrent status and portfolio reads, both venues together, an authentication failure isolated to one venue, expiration based on the oldest required observation, reconnection, and an out-of-order response after a mode switch. The display test compares the portfolio used by the companion with the G2 frame, and verifies that stale or unavailable data prevents confirmation. The execution service tests reject stale short and disconnected spot preflight observations before any order is sent. Existing V3 cross-venue tests reject stale or skewed leg observations.

All 116 tests, typecheck, production and hosted builds, and Even Hub packaging passed locally. The verification package was generated separately from the published release artifact.

## Authenticated simulator baseline

On 2 December 2026 at 01:51 Istanbul time, signed OKX Demo reads and PLUMB agreed on **0.996 ETH spot**, **0.996 ETH short**, **100% matched**, and **0 ETH** net. Both spot and perpetual open-order lists were empty. The `okx-demo` venue and the status endpoint reported `FRESH`. The official Even Hub Simulator 0.9.5 displayed the match on Risk Radar and the exact leg quantities after a tap. The independent account and instrument read took **461 ms**.

![Official Even Hub Simulator showing the authenticated OKX Demo ETH hedge as balanced with 0.996 ETH on each leg](evidence/v3-okx-demo-simulator-ready.png)

## First authorized spot attempt

The existing 0.001 ETH drift threshold and 0.001 ETH perpetual lot make 0.002 ETH the smallest fully repairable disruption that triggers drift. On 2 December 2026 at 02:10 Istanbul time, one authorized cash-only IOC limit sell of 0.002 ETH was sent to OKX Demo at 1,650.00 USDT. Fresh book depth and instrument filters passed preflight. That preflight omitted the exchange's dynamic sell-price band. OKX rejected the limit in 344 ms with code `51138` and returned no order ID. [OKX REST error codes](https://www.okx.com/docs-v5/en/#error-code-rest-api) · [Attempt and reconciliation evidence](evidence/v3-okx-demo-spot-price-band-rejection.json)

The signed client-ID lookup returned `51603`. Separate order-history and fill-history queries found zero matching orders and zero spot fills. The signed account still held 0.996 ETH on each leg, with zero open orders and zero directional exposure. The PLUMB journal contained only the baseline event at this check, and the 151-entry read-only audit chain verified. [Signed reconciliation and audit head](evidence/v3-okx-demo-spot-price-band-rejection.json)

## Verified controlled drift

The separately authorized spot sale used a revised preflight that checked the live exchange sell-price band. OKX Demo order `4149492266644959233` filled **0.002 ETH at 1,664.20 USDT** against a **1,662.46 USDT** IOC limit. The signed order and fill-history reads matched one fill, `841312612`, with a **0.0033284 USDT** fee. The refreshed signed account showed **0.994 ETH spot**, **0.996 ETH short**, and zero open orders. PLUMB recorded **−0.002 ETH** net, **99.799197%** quantity match, and about **−3.33 USDT** directional exposure. The spot-based V3 calculation estimated **+0.166417 USDT** for a 5% decline and **−0.166417 USDT** for a 5% rise. [Order, fill, and signed risk evidence](evidence/v3-okx-demo-controlled-drift.json)

The first PLUMB drift event recorded the change **1,343 ms after the local acknowledgement** and retained `UNKNOWN_CAUSE`. The signed fill independently established the cause. The adapter passed OKX's native `ETH-USDT` identifier to a journal that matches the registry symbol `ETHUSDT`. The fix validates the native instrument in the signed response and passes the canonical symbol to the journal for both spot and swap. The regression reproduced missed attribution before the fix and verifies both classifications after it. A separate read of the actual spot fill through the fixed adapter confirmed the canonical symbol, quantity and fill identity. The original event remains in the audit chain. [Original event and normalized signed fill](evidence/v3-okx-demo-controlled-drift.json)

## Read-only repair proposal

At the observed drift, reducing the existing short was the eligible alternative. Selling more spot would increase the net short, and PLUMB returned `NO_REPAIR` for that path. The optimizer used the signed drift and fresh quote for the reduce-short candidate. The proposal expired after **20 seconds**, and two reads returned the same immutable data. The sample proposed buying **0.002 ETH** with a **1,664.99 USDT** maximum, an estimated **0.00166337 USDT** fee and **0.2104 bps** slippage. The official simulator displayed Cancel first and returned to the drift screen when Cancel was tapped. [Proposal, comparison and timings](evidence/v3-okx-demo-controlled-drift.json) · [Official simulator approval frame](evidence/v3-okx-demo-repair-default-cancel.png)

At the repair approval pause, the **235-entry SHA-256 audit export** verified. After separate authorization, a fresh proposal went through deliberate simulator confirmation and both legs reconciled to **0.994 ETH**, with zero residual. [Completed authenticated recovery](V3-OKX-DEMO-RECOVERY.md)

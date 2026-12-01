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

The revised spot preflight checks the live exchange price band alongside signed balances, open orders, instrument filters and order-book depth. A new spot attempt requires separate authorization. Both PLUMB exchange write switches remain off and the temporary grants are absent.

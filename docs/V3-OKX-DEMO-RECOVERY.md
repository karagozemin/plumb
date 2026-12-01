# PLUMB 3.0 authenticated OKX Demo recovery

On 2 December 2026, PLUMB completed an authenticated OKX Demo ETH hedge recovery through Official Even Hub Simulator 0.9.5. The run used simulated exchange funds. Signed order, fill and account reads confirmed the corrective execution and **0.994 ETH on each leg**, with **100% quantity match** and **zero net directional exposure**. [Continuous recording](evidence/v3-okx-demo-authenticated-recovery.mp4) · [Machine-readable evidence](evidence/v3-okx-demo-recovery.json)

## Readiness and drift attribution

The original OKX-only path returned a fixed `CONNECTING` legacy status while the portfolio already held fresh signed data. The readiness fix gives each assignment its own venue and freshness state, and the companion and simulator use those observations. The server still rechecks the approved pair, quantities, freshness and book before any write. Tests cover OKX-only and Bybit-only startup, independent venue failure, reconnection, expired observations, session races and repair blocking. [Root cause, regression coverage and signed simulator baseline](V3-OKX-SIMULATOR-READINESS.md)

A separately approved spot sale changed the authenticated ETH wallet from 0.996 to 0.994 ETH. PLUMB recorded the drift with `UNKNOWN_CAUSE`. Independent signed fill history identified the sale, and a regression found that the OKX adapter passed native instrument identifiers to the registry's symbol matcher. The fix normalizes symbols after validating the native signed instruments. The recovery preserves the original event and records the corrective fill as `VERIFIED_DERIVATIVE_EXECUTION`, linked to `swap-3806473679`. [Spot fill and before/after attribution evidence](evidence/v3-okx-demo-controlled-drift.json)

## Signed recovery

| Step | Evidence |
| --- | --- |
| Baseline | **0.996 ETH spot / 0.996 ETH short**, 100% matched, 0 ETH net. The official simulator displayed the same balance. |
| Controlled spot sale | Order `4149492266644959233` filled **0.002 ETH at 1,664.20 USDT**. The cash IOC limit was **1,662.46 USDT** after checking the live sell-price band. One unique fill, `841312612`, incurred a **0.0033284 USDT** fee. |
| Detected exposure | **0.994 ETH spot / 0.996 ETH short**, **−0.002 ETH** net and **99.799197%** matched. At the observed spot reference price, V3 calculated **−3.32834 USDT** of directional exposure and **−0.166417 USDT** for a 5% rise. |
| Alternative comparison | Reducing the existing short was eligible. A further spot reduction would increase the net short, and PLUMB returned `NO_REPAIR` for that path. The recorded optimizer comparison used the authenticated quote. |
| Fresh corrective proposal | Buy **0.002 ETH (0.02 contracts)** on `ETH-USDT-SWAP`, reduce-only IOC. Operator cap **1,675.00 USDT**. Immutable order limit **1,661.17 USDT**, within the live OKX buy limit of **1,677.35 USDT**. Book age **131 ms**, estimated fill **1,659.86 USDT**, fee **0.00165986 USDT**, slippage **2.0488 bps**, one level and zero expected residual. The proposal expired after 20 seconds. |
| Simulator approval | **Cancel** selected by default. A deliberate swipe selected **Confirm Demo Repair**, followed by one tap. One grant was consumed and one order was submitted. |
| Corrective execution | Order `4149509008024825857` filled **0.02 contracts (0.002 ETH) at 1,660.82 USDT**. One unique fill, `3806473679`, incurred a **0.00166082 USDT** fee. The signed fill matched PLUMB's quantity, price and fee. |
| Final account | **0.994 ETH spot / 0.994 ETH short**, **100% matched**, **0 ETH and 0 USDT** net, and zero spot or perpetual open orders. |

![Official Even Hub Simulator displaying the verified 0.002 ETH Demo repair receipt](evidence/v3-okx-demo-repair-verified.png)

The **14:55** recording retains all 3,581 frames, including the authorization waits. The filled spot sale appears around **04:50**, the corrective confirmation around **13:08**, and the verified receipt around **13:12**. The companion and simulator showed the same signed final quantities. The generic companion receipt card in the recording still represents the legacy BTC flow. The authenticated V2 receipt is the simulator's **Verified** frame and the independently reconciled execution record. [Continuous video](evidence/v3-okx-demo-authenticated-recovery.mp4) · [Signed corrective order and fills](evidence/v3-okx-demo-recovery.json)

## Audit and measured performance

The repository verifier and a separate SHA-256 recomputation verified **296 entries**, including one repair authorization, one submission, venue response states, one fill reconciliation and the final account observation. The head is `de8af66f78e044ab1a372f320c080bafb0a1c04a629b873873328b0d7f8bd7b2`. [Audit export](evidence/v3-okx-demo-recovery-audit.json)

```sh
npm run audit:verify -- docs/evidence/v3-okx-demo-recovery-audit.json
```

| Measurement | Observed time |
| --- | --- |
| Spot submission to OKX acknowledgement | 297 ms |
| Spot acknowledgement to recorded PLUMB drift | 1,343 ms |
| Simulator confirmation to PLUMB terminal record | 3,198 ms |
| Simulator confirmation to captured verified frame | 3,727 ms |
| Independent signed reconciliation batch | 569 ms |

These timings describe this run. The verified-frame measurement includes simulator rendering and frame sampling.

All **116 tests**, strict TypeScript, production build, hosted build, hosted artifact checks and Even Hub packaging passed. The release package and historical evidence were preserved. Both exchange write switches are disabled. The one-use grant process and verification services were stopped, and the temporary local unlock and approval markers were removed.

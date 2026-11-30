# PLUMB 3.0 venue capability review

Reviewed against official documentation on 2026-11-30. This is an availability investigation, not a claim that PLUMB implements these venues. The runtime source of truth is `shared/capabilities.ts`.

| Venue | Official non-production environment | Relevant constraints | PLUMB status |
|---|---|---|---|
| Binance USDⓈ-M Futures | Official Testnet REST `https://demo-fapi.binance.com` and WebSocket `wss://demo-fstream.binance.com` | Most endpoints are available. Official docs explicitly classify one 503 variant as an unknown execution outcome and instruct clients to query order state before avoiding duplicates. | Investigated only; no adapter, authentication, read or execution claim. |
| Coinbase Advanced Trade | Static unauthenticated sandbox at `https://api-sandbox.coinbase.com/api/v3/brokerage/{resource}` | Accounts/orders endpoints return mocked, pre-defined responses. This cannot independently verify an authentic sandbox fill or account mutation. | Useful for schema/fault fixtures only; not an authenticated execution venue. |
| Interactive Brokers | Paper Trading through Web API or TWS/IB Gateway paper session | Requires an associated live account and appropriate access. Fills are simulated, deep book is unavailable, and some order types differ from production. TWS paper defaults to port 7497 and read-only API is the safe initial posture. | Investigated only; no local gateway adapter or paper evidence. |

Official sources:

- [Binance USDⓈ-M Futures general and Testnet information](https://developers.binance.com/en/docs/products/derivatives-trading-usds-futures/general-info)
- [Coinbase Advanced Trade static sandbox](https://docs.cdp.coinbase.com/coinbase-app/advanced-trade-apis/sandbox)
- [IBKR Paper Trading account behavior](https://ibkrcampus.com/campus/glossary-terms/paper-trading-account/)
- [IBKR Web API trading and authentication](https://ibkrcampus.com/campus/ibkr-api-page/web-api-trading/)
- [IBKR TWS initial setup and paper/read-only ports](https://interactivebrokers.github.io/tws-api/initial_setup.html)

## Integration order

1. Binance Testnet is the closest fit for a future USDT perpetual risk-reduction adapter, but it must inherit PLUMB's durable unknown-outcome lock before any write test.
2. Coinbase's static sandbox can provide response-shape and rejection fixtures; it cannot satisfy authenticated execution evidence.
3. IBKR requires a local gateway/session lifecycle and asset-specific hedge semantics. It should begin read-only against a paper login and must not inherit crypto-perpetual assumptions.

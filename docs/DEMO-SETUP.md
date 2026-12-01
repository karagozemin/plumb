# PLUMB local Demo setup

The hosted Paper demo and the offline Even Hub package need no credentials. The local companion supports authenticated Bybit Demo and OKX Demo. Start in read-only mode and use the safety model before enabling any exchange write. [Safety model](SAFETY.md)

## Connect a Demo venue

1. From the repository root, run `npm ci`, copy `.env.example` to `.env`, and generate an independent unlock token with `openssl rand -hex 32`.
2. Create credentials in the venue's **Demo Trading** environment and enter them in `.env`. Leave both write switches `false` and both grants empty. Keep credentials in local server configuration.
3. Start with `npm run dev`. Open [127.0.0.1:5173](http://127.0.0.1:5173), choose **Demo portfolio**, and unlock with `PLUMB_DEMO_ACCESS_TOKEN`.
4. Register an owned BTC, ETH or SOL spot allocation against the corresponding USDT linear perpetual short in a supported one-way/net account mode. The server blocks duplicate ownership, borrowing, collateral or portfolio use, frozen inventory and unsupported positions.

| Variable | Purpose |
| --- | --- |
| `BYBIT_DEMO_API_KEY`, `BYBIT_DEMO_API_SECRET` | Bybit Demo Trading key and secret. |
| `OKX_DEMO_API_KEY`, `OKX_DEMO_API_SECRET`, `OKX_DEMO_API_PASSPHRASE` | OKX Demo Trading key, secret and passphrase. Authenticated requests require the simulated-trading header. |
| `PLUMB_DEMO_ACCESS_TOKEN` | Independent local unlock code. The companion receives this token and normalized account data. Exchange credentials stay on the server. |
| `BYBIT_DEMO_WRITES_ENABLED`, `OKX_DEMO_WRITES_ENABLED` | Independent venue write gates. Both default to `false`. |
| `PLUMB_V2_DEMO_GRANT`, `PLUMB_OKX_V2_DEMO_GRANT` | Optional exact Demo write authorizations. Format `unique-id:assignment-id:action:exact-quantity` with action `REDUCE_SHORT` or `REDUCE_SPOT`. Leave empty for reads. |
| `BYBIT_TAKER_FEE_BPS`, `OKX_TAKER_FEE_BPS` | Account-specific taker fee estimates used in bounded previews. |
| `BYBIT_DEMO_WS` | Optional private notification hints. Signed REST checks remain authoritative. |
| `PORT`, `ALLOWED_ORIGIN` | Loopback port (default `5173`) and optional exact additional origin. |
| `MAX_REPAIR_NOTIONAL_USDT`, `HEDGE_TOLERANCE_BTC` | Repair cap (default `5000`) and BTC quantity tolerance (default `0`). |
| `PAPER_PUBLIC_PRICE` | Optional public Paper quote. Keep `false` for the reproducible unchanged-price scenario. |

Keep a grant empty until the operator has approved an exact order for that venue and assignment. The application checks the grant in addition to the expiring preview and separate human confirmation. The archived Bybit credentials documented in the V3 audit require rotation before use. [Authenticated Demo runbook](V3-DEMO-RUNBOOK.md)

## Local and remote voice

Prefer local whisper.cpp with an installed model. Set `PLUMB_LOCAL_WHISPER_MODEL` to its absolute path. `PLUMB_LOCAL_WHISPER_BINARY` defaults to `whisper-cli` on `PATH`. PLUMB uses private temporary audio and deletes its working file after transcription.

Optional remote transcription uses `PLUMB_STT_ENDPOINT` (HTTPS), `PLUMB_STT_API_KEY`, `PLUMB_STT_MODEL` and an explicitly enabled `PLUMB_REMOTE_TRANSCRIPTION_CONSENT`. It stays disabled by default. The constrained parser allows inspection and preparation. Execution approval uses a separate action. [Voice verification](V3-VERIFICATION.md#voice-evidence-boundary)

## Notification-only Sentinel

Sentinel defaults to disabled. `PLUMB_SENTINEL_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_RECIPIENT_ID` and `PLUMB_SENTINEL_COMPANION_URL` configure opt-in delivery and an HTTPS inspection link. The detailed guide lists exposure and funding thresholds, liquidation distance, cooldown and quiet hours. External Telegram delivery remains unverified. [Sentinel setup](SENTINEL.md)

Use [`.env.example`](../.env.example) as the reference for variable names and defaults. The linked setup instructions cover local authenticated Demo only, and the hosted release is Paper-only.

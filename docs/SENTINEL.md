# Telegram Sentinel setup and verification

Sentinel is notification-only. It has no route, callback or command that can approve or submit an exchange order. Messages contain risk summaries, evidence identifiers and one HTTPS companion link; credentials, authorization headers and raw audio are excluded.

## Configure locally

1. Create a dedicated Telegram bot with BotFather and send that bot one message from the intended recipient chat.
2. Obtain the numeric chat ID from Telegram's bot update response. Do not paste either value into issues, screenshots or chat.
3. Set these values only in the ignored local `.env` file:

```dotenv
PLUMB_SENTINEL_ENABLED=true
TELEGRAM_BOT_TOKEN=<private bot token>
TELEGRAM_RECIPIENT_ID=<numeric chat id>
PLUMB_SENTINEL_COMPANION_URL=https://<your credential-free companion URL>/#paper-console
PLUMB_SENTINEL_MIN_EXPOSURE_USDT=100
PLUMB_SENTINEL_MIN_FUNDING_BPS=1
PLUMB_SENTINEL_MAX_LIQUIDATION_DISTANCE_PCT=10
PLUMB_SENTINEL_COOLDOWN_MS=300000
```

Quiet hours are optional. For Turkey, an offset of `180` means UTC+3; start and end are minutes after local midnight.

## Verify delivery

Run `npm run sentinel:verify`. It sends four clearly labeled synthetic verification messages—drift, funding, stale data and receipt—to the single configured recipient. It then repeats the drift event and requires the notifier to return `DUPLICATE` without sending it again. The command prints only delivery receipts and a recipient hash marker, never the token or chat ID.

This smoke check is an external Telegram write. Run it only against a bot and chat you control. A successful unit test does not count as actual Telegram delivery; retain the returned Telegram message IDs as the delivery evidence.

Runtime protections are independently tested: recipient-format validation, a fixed recipient, evidence-id deduplication, per-type/per-relationship cooldown, quiet hours, exposure thresholding and HTTPS-only deep links.

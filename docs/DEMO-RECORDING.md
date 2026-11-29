# Record the PLUMB demo

The [release video](https://github.com/karagozemin/plumb/releases/download/v1.1.0/plumb-demo.mp4) combines a narrated 87-second Paper Demo session with a 32-second narrated recap from the authenticated exchange run. The Paper Demo shows the running companion and official simulator framebuffer. Reproduce that section on macOS with `node scripts/record-demo.mjs /tmp/plumb-demo.mp4` while the production app runs. The recorder uses installed Chrome, the official simulator, FFmpeg and macOS speech synthesis.

For a manual recording, target 90–150 seconds. Maximum three minutes. Capture the companion and the official Even Hub simulator on the same screen. Use the shared paper-session command in the companion. Hide terminals, local unlock codes, bookmarks, and unrelated windows.

| Time | Action and narration |
|---|---|
| 0:00–0:18 | Show the balanced hedge and the lens. “Nothing moved. Your risk did. PLUMB watches the relationship between two positions.” |
| 0:18–0:38 | Use **Break hedge**. Keep the 100,000 USDT illustrative reference visible. Show the lens alert for −4,000 USDT and 60% quantity match. |
| 0:38–1:02 | Tap into the two leg quantities and the exact 0.040 BTC reduce-only buy. Open approval and tap **Cancel**. The short stays at 0.100 BTC. |
| 1:02–1:23 | Open a fresh preview. Swipe from **Cancel** to **Confirm repair** and tap. |
| 1:23–1:50 | Show **Hedge restored**, the paper fill, and the refreshed +0.060 / −0.060 BTC account. Open the fill details next to the lens receipt. |
| 1:50–2:04 | “Even AI can explain a hedge. PLUMB monitors the paired positions, asks before acting, and checks the resulting account.” |

Introduce the verified workflow as **Paper Demo**. Mention that the Bybit Demo adapter is fixture-tested and that this recording uses simulated fills. For an independently authorized authenticated recording, use a dedicated Demo account, keep the actual quantities and price visible, and capture matched order and fill identifiers before claiming a verified Demo write.

Export MP4 with readable text. Check playback and captions at 720p before attaching the public video link to the submission.

## Authenticated Bybit Demo rehearsal

Use the Demo Trading account that issued PLUMB's API key. The following quantities assume the verified starting point of exactly 1.000 BTC spot, no BTCUSDT position and no conflicting orders. The BTCUSDT perpetual uses a 0.001 BTC step and a 5 USDT minimum notional in the observed Demo metadata. Check the current exchange values before placing an order. [Demo Trading](https://www.bybit.com/en/help-center/article/Demo-Trading) · [Spot order controls](https://www.bybit.com/help-center/article/How-to-Get-Started-with-Spot-Trading) · [Perpetual order controls](https://www.bybit.com/en/learn/trading/get-started-with-crypto-perpetuals-trading)

1. Manually sell 0.990 BTC on **BTC/USDT Spot** using the quantity field and with spot margin off. Wait for the fill. Both the Unified Demo wallet and the authenticated API must show exactly 0.010 BTC spot before continuing. Resolve any account discrepancy before placing another order.
2. On **BTCUSDT USDT Perpetual**, verify **One-Way** position mode. Set the order quantity to 0.010 BTC and open a short manually in Demo Trading. Wait for the fill and verify **Short 0.010 BTC** with no resting orders.
3. Launch the official simulator from this project using `npx --no-install evenhub-simulator --automation-port 9898 'http://127.0.0.1:5173/#mode=demo'`. In its companion, enter the local unlock code off camera, explicitly assign both hedge legs, and register. Wait for **100% MATCHED** on the lens.
4. Enable Demo writes only for the authorized repair session. Start the server with `PLUMB_DEMO_REPAIR_GRANT=<unique-grant-id>:0.006:0.010` and `BYBIT_DEMO_WRITES_ENABLED=true` for a single repair at the specified spot and short quantities. The grant is consumed with the durable submission intent. Start the local recorder with `node scripts/record-bybit-demo.mjs` once the lens is balanced. The recorder reads the real simulator framebuffer, PLUMB account diagnostics and signed venue evidence. It sends no orders.
5. After the recorder reports that the baseline is being captured, manually sell 0.004 BTC from **BTC/USDT Spot** as a separate Demo Trading transaction. The expected observations are 0.006 BTC spot, 0.010 BTC short, −0.004 BTC net and 60% quantity match. The USDT value depends on the live reference price.
6. Review the exact **0.004 BTC reduce-only buy** through the official simulator. Approval opens on **Cancel**. Verify the environment and quantity, swipe to **Confirm repair**, and tap deliberately. If the ticket expires or the account changes, review a fresh preview. Preserve the ledger if the exchange outcome is unknown.
7. Wait for **HEDGE RESTORED** and show the receipt with the order and actual fills. Verify 0.006 BTC on both legs and zero net BTC. The recorder writes the video and sanitized exchange evidence only after reconciling PLUMB’s receipt, the separate signed spot execution and an independent fresh Bybit account read.

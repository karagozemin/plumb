# Demo proof

The linked [run record](evidence/paper-run.json) came from the running production build and official Even Hub simulator 0.9.5, using SDK 0.0.16. The capture ran on macOS Apple Silicon on 29 November 2026 at 18:18 Türkiye time. The implementation tested in this run is [commit `2a7af29`](https://github.com/karagozemin/plumb/commit/2a7af29). The [recorded walkthrough](https://github.com/karagozemin/plumb/releases/download/v1.0.0/plumb-demo.mp4) uses a separate Paper Demo session.

| Step | Observed result |
|---|---|
| Monitor | +0.100 BTC spot and −0.100 BTC short. 100% quantity match. |
| Controlled paper incident | Spot balance decreased to 0.060 BTC. The 100,000 USDT illustrative index stayed fixed. |
| Lens alert | −4,000 USDT net short, with 60% quantity match. |
| Canceled preview | No submission recorded. Short stayed at 0.100 BTC. |
| Approved operation | 0.040 BTC paper reduce-only buy. |
| Verified paper receipt | One execution record at 100,000 USDT. Refreshed quantities were +0.060 / −0.060 BTC with zero residual and 100% quantity match. |

**Paper order** `paper-4208eb1a14cc46c19dbd65475c6282` · **Paper execution** `paper-4208eb1a14cc46c19dbd65475c6282-fill`

The smoke check measured **3,089 ms** from simulated gesture to the alert framebuffer and **282 ms** from simulated approval to the restored framebuffer. These are individual local measurements that include input delay, polling, capture and OCR. They describe the paper simulator run.

## Official simulator frames

| Monitoring | Incident |
|---|---|
| ![Monitor](evidence/g2-monitor.png) | ![Hedge broken alert](evidence/g2-alert.png) |
| ![Default cancellation](evidence/g2-cancel.png) | ![Deliberate confirmation](evidence/g2-armed.png) |
| ![Verified restoration](evidence/g2-restored.png) | ![Receipt](evidence/g2-receipt.png) |

The simulator outputs an RGBA framebuffer. The PNGs shown here composite it onto a dark background for readability. [Companion alert](evidence/companion-alert.png) · [Companion receipt](evidence/companion-receipt.png)

## Reproduce

With `npm run build` and `npm start` completed, run `node scripts/simulator-smoke.mjs /tmp/plumb-proof`. The smoke script uses the installed official simulator, FFmpeg and Tesseract on PATH. Its inputs are simulator gestures. It reads the paper account independently through the authenticated paper-session API.

`node scripts/companion-smoke.mjs /tmp/plumb-browser-proof` automates installed Chrome through the local DevTools port. Set `CHROME_BIN` if Chrome is installed at a different path. The proof checks the desktop workflow, setup diagnostics and a 390 px viewport.

## Scope of evidence

Paper Demo uses simulated fills. Public Demo BTCUSDT metadata was retrieved successfully with a 0.001 BTC step, 0.001 BTC minimum size, a 150 BTC market maximum and a 5 USDT minimum notional during the observed request.

The official CLI generated the `.ehpk` artifact. The offline WebView bundle passed the simulator walkthrough via a static local server. Direct simulator loading of the packed file did not initialize the bridge in this environment. Even Hub installation, physical G2 and R1 input remain unverified.

## Authenticated Bybit Demo

| Step | Verified result |
|---|---|
| Baseline | 0.010 BTC spot and 0.010 BTC short, 100% matched. |
| Controlled break | A separate 0.004 BTC spot sell filled at 59,908.1 USDT at 20:33:54 Türkiye time. The lens showed roughly −240 USDT net short and 60% quantity match. |
| Approval | The user submitted a 0.004 BTC reduce-only buy from the official simulator companion. An earlier approval expired during preflight and produced no order. |
| Venue fill | One authenticated Bybit Demo fill for 0.004 BTC at 59,904.7 USDT at 20:40:07 Türkiye time. |
| Independent verification | 0.006 BTC spot and 0.006 BTC short. Zero net exposure and no open orders. The simulator showed **HEDGE RESTORED** and the submission grant was consumed. |

[Baseline framebuffer](evidence/g2-bybit-balanced.png) · [Drift framebuffer](evidence/g2-bybit-hedge-broken.png) · [Restored framebuffer](evidence/g2-bybit-restored.png) · [Redacted exchange evidence](evidence/bybit-run.json) · [32-second recap](evidence/plumb-bybit-recap.mp4)

The continuous recording failed during MP4 export. The recap combines the captured official simulator frames with the independently verified exchange evidence.

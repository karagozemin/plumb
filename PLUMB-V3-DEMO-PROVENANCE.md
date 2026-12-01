# PLUMB 3.0 demo provenance

Status date 1 December 2026. The V1.1 archive documents the original competition baseline. V2.0 and the V3 release candidate are subsequent development milestones.

| Scene | Mode label | Source | Verification boundary |
|---|---|---|---|
| Problem, drift and repair | `PAPER MODE · OFFICIAL EVEN HUB SIMULATOR` | Fresh run of `scripts/record-demo.mjs` against `main` with every exchange credential overridden empty | Genuine application and official simulator automation; deterministic Paper funds only |
| Multi-asset and cross-venue | `PAPER JUDGE MODE` | Current hosted build, official simulator Paper Risk Radar and `shared/v3-scenarios.ts` | Deterministic Paper models and real simulator tap and swipe inputs |
| Repair comparison and pending | `PAPER JUDGE MODE` and `PAPER MODE · COMPANION REPLAY` | Current hosted build with the comparison scenario, book-aware quote and separately captured accepted state | Separate Paper replays support the classic BTC simulator sequence. Each replay carries its own label. |
| Voice | `MACBOOK AIR MICROPHONE · whisper.cpp/local` | Operator audio recorded via AVFoundation. PLUMB transcribes through its local Paper endpoint, then runs the current `LensController` and intent parser against authenticated OKX Demo read-only data. | The production recorder saves the two WAV clips privately. The film places the actual transcript, intent and result over an authentic companion screenshot. |
| Financial intelligence | `AUTHENTICATED OKX DEMO · READ ONLY` | Fresh signed OKX Demo portfolio and V3 risk routes shown by the current companion | Time-varying basis/funding/liquidation observations; no write performed |
| Bybit evidence | `ARCHIVED VERIFIED EXCHANGE EVIDENCE · V1.1` | `docs/evidence/bybit-run.json`, official simulator frames and `plumb-bybit-recap.mp4` | Historical Bybit Demo recovery; not presented as a fresh V3 execution |
| OKX evidence | `ARCHIVED VERIFIED EXCHANGE EVIDENCE · V2.0` | Public `docs/evidence/okx-run.json` on GitHub main | Historical OKX Demo repair: order `4143910065639419905`, `0.004 ETH`, `1660.87 USDT`, final `0.996/0.996 ETH`; not a fresh V3 execution |
| Engineering | `INDEPENDENTLY REPRODUCIBLE SOFTWARE EVIDENCE` | Main CI run `46546628789`, 112-test suite, ten Judge scenarios and independently verified eleven-entry SHA-256 chain | CI verifies software/package artifacts. The local hash chain is tamper-evident, not third-party attestation |
| Closing | `SOURCE ON MAIN · RELEASE-READY ASSET` | Merge commit `0940757`, current emblem and verified Paper state | The closing slate shows the release status at recording time. |

## Explicit non-claims

- Physical Even Realities G2 hardware was not available and is not presented as tested.
- Official Even Hub Simulator interaction does not prove physical-hardware behavior.
- Telegram Sentinel delivery was not configured or externally verified.
- A fresh V3 authenticated cross-venue execution was not performed.
- No generated narration is presented as a voice-command test. Only the two separately labeled operator recordings are genuine command audio.
- All exchange execution evidence uses simulated Demo funds; no real-money order appears in the film.

## Publication boundary

The [finished MP4](docs/evidence/v3-film/plumb-v3-demo.mp4) accompanies the [PLUMB 3.0 GitHub release](https://github.com/karagozemin/plumb/releases/tag/v3.0.0). The film documents the release candidate at commit `0940757`. The hosted site offers the credential-free Paper experience. See [production and playback verification](PLUMB-V3-DEMO-VERIFICATION.txt) for the final media checks.

# PLUMB 3.0 baseline and competitive audit

Baseline date: 2026-11-30. Final public-source review: 2026-12-01. Baseline: `v2.0.0` at `e575f034c8c620ce131b25ff9d902ff483260cc0`.

## Baseline verification

| Gate | Result |
|---|---|
| TypeScript strict check | Passed |
| Unit/integration suite | 78/78 passed |
| Companion production build | Passed |
| Credential-free hosted build | Passed |
| Disk headroom | Approximately 3.9 GiB at final review; PLUMB reuses an already-installed local Whisper model and downloads nothing |
| Official SDK | `@evenrealities/even_hub_sdk` 0.0.16 |
| Official simulator | `@evenrealities/evenhub-simulator` 0.9.5 |

The installed SDK exposes `audioControl(isOpen, AudioInputSource.Glasses|Phone)` and `audioEvent` frames. The installed simulator explicitly supports audio events at 16 kHz, signed 16-bit little-endian PCM, in 100 ms / 3,200-byte frames. Simulator microphone input is a development adapter, not proof of the physical G2 microphone path. Physical G2 remains unverified.

The V2 execution core already has durable intent persistence, one-use exact grants, per-account serialization, stale preflight rejection, bounded liquidity quotes, partial-fill terminal states, ambiguous-outcome reconciliation without blind retry, and independent fill plus account-state verification. These invariants remain the floor for V3.

## Competitive capability matrix

Only capabilities supported by public source, documentation, or published evidence are marked as implemented. An undocumented capability is `not established`, not presumed absent.

| Capability | PLUMB 2.0 baseline | Sōba | EYELINE | Glask | V3 response |
|---|---|---|---|---|---|
| Product focus | Hedge integrity and bounded repair | Broad multi-app trading surface | Funding-carry desk plus conversation copilot | One depth-capped OKX buy workflow | Preserve narrow risk-control focus |
| G2 information architecture | Risk Radar, pair detail, repair, receipt | Rich ranked home, needs-you queue, read-backs, activity | Desk, leg guard, conversation cards | Stable two-row depth verdict | Add risk explanations without widening into general trading |
| Voice | Typed paper question only | Hold-to-talk, live caption, voice commands | Local/remote transcription and speaker classification | Not established | Push-to-talk inspection/preparation; never voice authorization |
| Cross-venue model | Multiple assignments, each single-venue | Multiple independent apps/accounts | Five-venue carry relationships | OKX only | Separate venue/account identity per leg |
| Funding risk | Not implemented | Funding shown in venue workflows | Current/settled funding and carry ranking | Not implemented | Typed funding observations with interval and uncertainty |
| Liquidation risk | Not implemented | Risk-ranked liquidation displays | Per-leg liquidation guard | Not implemented | Exchange-provided liquidation only; unsupported stays explicit |
| Execution evidence | Bybit and OKX Demo verified reduce-only repair | Published testnet fills and read-back architecture | Testnet/paper venue mix documented | Published OKX Demo FOK fill | Preserve exchange-specific evidence and capability labels |
| Depth protection | Walked book, max slippage/fee/notional | Exact read-back and venue constraints documented | Fees/slippage used for carry decisions | FOK under explicit price cap | Compare only executable, bounded repair alternatives |
| Ambiguous outcomes | Durable reconciliation, no blind retry | Unknown result state documented | Unhedged escalation documented | One-use quote and read-back | Preserve durable lock and independent reconciliation |
| Audit trail | Durable risk/execution journals | Activity records | Hash-chain with optional external anchor | Evidence files | Canonical append-only hash chain and verifier |
| Telegram | Not implemented | Alerts, Ask, trade surface | Alerts, recap and inspection | Not implemented | Notification/inspection only; never authorization |
| Credential-free judge mode | Deterministic hedge break/recovery | Guest demo environment | Scripted demos | Live depth explorer | Ten explicit reproducible risk/failure scenarios |

Sources reviewed:

- [Sōba public repository](https://github.com/Blockchain-Oracle/soba), including its glasses navigator, gesture/read-back documentation and published proof claims.
- [EYELINE public repository](https://github.com/kaustubh76/Eyeline), including desk, voice, journal and simulator documentation.
- [Glask public repository](https://github.com/emmagh1/glask), including the source tree, OKX evidence and bounded FOK workflow.
- Installed official Even Hub SDK and simulator documentation and typings.

No code, product identity, copy, or assets are taken from these projects.

## Final competitive re-review

The three public repositories were reopened on 1 December 2026. Conclusions below use only their current public README/source claims and PLUMB's implemented evidence; they are not rankings of unobservable product quality.

| Evaluation | Strongest public comparison | PLUMB 3.0 result |
|---|---|---|
| Practical wearable usefulness | Sōba exposes the broadest daily trading surface; Glask is exceptionally immediate for one depth decision. | PLUMB remains narrower but gives one urgent hedge relationship an unusually complete lens journey: ranked risk, cause, bounded proposal, default Cancel, verified receipt. |
| Authenticated connectivity | Sōba documents eight apps; EYELINE documents five funding venues; Glask documents OKX Demo. | PLUMB has independently verified Bybit and OKX Demo execution history, current signed OKX risk reads, and explicit unavailable states rather than connector-count claims. |
| Read/write safety | Glask's FOK cap is simple and strong; Sōba emphasizes exact read-back. | PLUMB's differentiator is durable intent-before-submit, idempotent identity, stale revalidation, partial-fill residuals, and ambiguous-outcome reconciliation without blind retry. |
| Financial correctness | EYELINE has the strongest funding-carry breadth and two-leg framing. | PLUMB now exposes direction, target mismatch, basis, current funding, venue liquidation and stress as separate typed values. It does not claim atomic cross-venue repair. |
| Voice and gesture | Sōba and EYELINE publicly demonstrate broader conversational experiences. | PLUMB implements local Whisper/browser/G2 PCM paths and a closed risk grammar. Voice may inspect or prepare, but cannot authorize. Physical G2 remains unverified. |
| Evaluation ease | Glask's 90-second judge path is the clearest single-feature entry. | PLUMB now exposes a guided recovery, all ten failure/risk scenarios, deterministic hosted mode, simulator script, machine-readable evidence and exact capability labels. |
| Commercial potential | Sōba presents the broadest consumer platform; EYELINE targets professional funding desks. | PLUMB's credible wedge is operations-grade hedge integrity: evidence, controls and post-trade reconciliation that could sit beside—not replace—execution venues. |

The remaining material disadvantages are breadth of live venue adapters, externally delivered Telegram evidence, genuine physical-G2 voice evidence and a continuous authenticated V3 film. Adding cosmetic connectors would weaken the product; the correct next proof is the already-designed, explicitly authorized OKX Demo recovery and hardware validation when hardware exists.

## Baseline risks and gaps

1. V2 assignment ownership couples both legs to one venue/account. Cross-venue monitoring requires leg-scoped identity and resource ownership.
2. Directional mismatch is strong, but funding, basis, liquidation and scenario observations have no typed freshness model.
3. G2 integration has no microphone lifecycle or source disclosure.
4. Risk/event journals are durable but not cryptographically chained.
5. Hosted Judge Mode proves one recovery journey but does not expose the full failure taxonomy.
6. Bybit private streaming exists as a hint only; OKX streams and snapshot/delta reconciliation are not implemented.
7. Telegram, Binance, Coinbase and IBKR are not implemented and must not be represented as authenticated integrations.

## Security boundary review

- Hosted builds contain no private adapter or credential material.
- Demo writes default off and require an exact, expiring proposal plus explicit gesture and exact one-use server grant.
- Voice is untrusted input. It may navigate, inspect and prepare, but cannot create authorization.
- Raw audio must remain memory-only by default and is never part of the audit record.
- Cross-venue actions are not atomic. V3 initially permits monitoring and separately authorized single-leg risk reduction only.
- Previous release tags and evidence remain immutable; all V3 work lives on `v3-development`.

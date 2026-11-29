<p align="center">
  <img src="../public/plumb-emblem.png" alt="PLUMB precision balance emblem" width="112">
</p>

# PLUMB Architecture

PLUMB is a hedge-integrity monitor for one explicitly assigned relationship. A BTC spot balance should match a normal one-way BTCUSDT perpetual short. The system observes both legs, classifies the directional exposure, presents the result on Even G2, and can prepare one exact reduce-only Demo repair after deliberate human approval.

The architecture is built around a stricter completion rule.

> An accepted order is progress. A terminal order, corroborating fills, and a fresh resulting account state are proof.

[← Back to README](../README.md) · [Safety model](SAFETY.md) · [Verification evidence](DEMO-PROOF.md)

## Design goals

1. **One financial engine.** The companion, G2 display, server, hosted demo, and receipt use the same decimal-based risk model.
2. **Server-owned execution terms.** The UI approves an immutable ticket identity. It cannot provide the repair quantity or change the order semantics.
3. **Durable at-most-once submission.** The intent and client order identity are persisted before the venue call.
4. **Independent verification.** Order acknowledgement, execution records, and the refreshed account are separate sources of evidence.
5. **Fail-closed ambiguity.** Stale data, changed terms, unsupported account structures, or an uncertain outcome prevent another repair.
6. **Clear environment boundaries.** Hosted Paper, local Paper, packaged Paper, and authenticated Bybit Demo cannot silently cross modes.

## System topology

PLUMB has four runtime profiles. They share UI concepts and domain rules while keeping their credential and network boundaries explicit.

```mermaid
flowchart LR
  subgraph Inputs["Human and wearable inputs"]
    User["Trader"]
    G2["Even G2 or official simulator"]
    Browser["Companion browser"]
    User --> G2
    User --> Browser
  end

  subgraph Local["Local authenticated application"]
    Bridge["Even Hub bridge"]
    UI["Lens controller and companion"]
    API["Loopback TypeScript API"]
    Core["Risk and repair engine"]
    Ledger[("SQLite journals")]
    Adapter["Bybit Demo adapter"]
    G2 <--> Bridge
    Bridge <--> UI
    Browser <--> UI
    UI <--> API
    API <--> Core
    Core <--> Ledger
    Core <--> Adapter
  end

  Adapter <--> Demo["Bybit Demo REST"]
  Demo -.->|private change hint| Stream["Optional Demo WebSocket"]
  Stream -.->|schedule fresh REST read| Core

  subgraph Hosted["Hosted and packaged Paper"]
    PaperUI["Same companion and lens states"]
    PaperCore["In-browser domain engine"]
    Session[("Session-scoped paper state")]
    PaperUI <--> PaperCore
    PaperCore <--> Session
  end
```

The hosted Vercel deployment contains only the Paper path. It has no exchange routes, server credentials, or required environment variables. The offline `.ehpk` also carries only Paper behavior and requests no network permission.

The local application adds the loopback API, SQLite durability, and the authenticated Bybit Demo adapter. Real-money endpoints are absent from the adapter.

## Component boundaries

| Component | Primary files | Owns | Trust level |
|---|---|---|---|
| Financial model | `shared/hedge.ts` | Decimal parsing, freshness, exposure, match, stress, and repair sizing | Pure and deterministic |
| Repair protocol | `shared/repair.ts` | Preview, approval revalidation, intent journal, submission, reconciliation, and result classification | Authoritative |
| Venue contract | `shared/adapter.ts` | Normalized snapshot, submit, and evidence interfaces | Boundary contract |
| Paper venue | `shared/paper.ts` | Isolated inventory and deterministic simulated fills | Demo data |
| Bybit Demo adapter | `server/bybit.ts` | Signed reads, pagination, schema validation, account constraints, and reduce-only submission | Untrusted remote input normalized locally |
| HTTP boundary | `server/http.ts` | Session authorization, exact bodies, origin checks, mode isolation, and route dispatch | Local security boundary |
| Durable storage | `server/ledger.ts` | Scoped registrations, previews, executions, fills, and reconciliation state | Local authoritative journal |
| Lens controller | `src/lens.ts` | User-visible state and gesture transitions | Presentation state |
| G2 bridge | `src/glasses.ts` | Five-container rendering and serialized device updates | Device boundary |
| Companion | `src/companion.ts`, `src/hosted.ts` | Guided controls, positions, receipts, and evidence navigation | Presentation layer |

Dependencies point inward. Venue adapters implement the shared contract. The repair service consumes that contract. UI clients consume normalized status and tickets. Exchange wire formats never enter the lens or companion.

## Observation and risk model

Every supported observation is normalized into a `Snapshot` containing the assigned spot quantity, absolute short quantity, common reference and ask prices, open-order identities, account constraints, instrument filters, observation times, and a deterministic fingerprint.

The financial engine uses decimal strings and `decimal.js`. Native binary floating-point arithmetic does not determine order quantities.

For spot quantity `S`, short quantity `H`, and reference price `P`:

```text
net BTC             = S − H
net USDT            = (S − H) × P
gross USDT          = (S + H) × P
quantity match      = min(S, H) / max(S, H)
5% adverse estimate = |net USDT| × 0.05
```

The engine classifies the relationship as `BALANCED`, `SHORT_EXCESS`, `SPOT_EXCESS`, `FLAT`, `UNSUPPORTED`, or `UNKNOWN`. Financial classification disappears when the observation is stale or incoherent.

Monitoring waits for two coherent samples before reporting a changed hedge. A write requires all component observations to remain within the freshness window and within a three-second read spread.

## Monitoring data flow

```mermaid
sequenceDiagram
  participant V as Venue adapter
  participant R as RepairService
  participant H as Financial model
  participant A as Companion and G2

  R->>V: Read wallet, position, orders, price, instrument
  V-->>R: Normalized Snapshot
  R->>R: Validate freshness and coherence
  R->>H: Measure snapshot
  H-->>R: Risk classification and signed exposure
  R-->>A: HedgeStatus
  A-->>A: Render the same state on companion and lens

  Note over R,A: A changed hedge is surfaced after two coherent observations
```

The optional private Bybit Demo WebSocket is a latency hint. Relevant notifications ask the repair service to perform a fresh signed REST observation. WebSocket payloads never authorize an order and never prove a fill.

## Repair protocol

Only `SHORT_EXCESS` has an executable plan. The engine floors the excess to the instrument quantity step, checks venue minimums and market maximums, applies the conservative notional cap, and rejects any quantity that would cross through zero or fail to improve the exposure.

The resulting ticket is immutable, session-scoped, and valid for 20 seconds. It contains the before snapshot, before risk, exact quantity, side, symbol, reduce-only flag, and estimated result.

```mermaid
stateDiagram-v2
  [*] --> Monitoring
  Monitoring --> Previewed: Fresh short excess
  Previewed --> Monitoring: Cancel or expiry
  Previewed --> Preflight: Explicit confirm
  Preflight --> Blocked: Snapshot or terms changed
  Preflight --> Submitting: Durable intent saved
  Submitting --> Accepted: Venue acknowledgement
  Submitting --> Unknown: Timeout or uncertain response
  Accepted --> Verifying: Read order and executions
  Verifying --> Verifying: Open order or incomplete evidence
  Verifying --> Verified: Terminal fill and fresh account agree
  Verifying --> Residual: Partial fill or remaining exposure
  Verifying --> Ended: Rejected or cancelled without fill
  Unknown --> Verifying: Evidence recovered by client order ID
  Unknown --> Unknown: Evidence unavailable and writes locked
  Verified --> [*]
  Residual --> [*]
  Ended --> [*]
  Blocked --> Monitoring: New observation and approval
```

### Preflight

Confirmation triggers a new account and instrument observation. The service requires all of the following before submission:

- the ticket exists, belongs to the active mode and session, and has not expired
- both hedge legs remain registered and writable
- no relevant open order exists
- the snapshot fingerprint and price source still match
- price drift stays within the accepted bound
- instrument filters remain unchanged
- the newly calculated plan produces the same quantity
- the observation is fresh

The client sends only `{ ticketId, approve: true }`. Extra fields fail exact-body validation.

### Durable submission

Before calling the venue, PLUMB synchronously persists an `Execution` with:

- a stable ticket identity
- a unique client order link ID
- state `SUBMITTING`
- the complete approved terms and before snapshot

If persistence fails, submission does not occur. Concurrent duplicate confirmations serialize onto the same persisted execution and return the same identity.

If the venue call times out after transmission, PLUMB records `UNKNOWN_OUTCOME`. It keeps the write lock and searches by client order link ID. Restarting the process reopens that journal and continues reconciliation without issuing a second create-order request.

### Independent verification

PLUMB does not infer success from a single signal. A verified result requires:

1. A known terminal order belonging to the persisted client order identity.
2. Deduplicated execution records whose sum equals the venue cumulative quantity.
3. A fresh account snapshot showing the short reduced by exactly that filled quantity.
4. An unchanged spot leg and no relevant open orders.
5. A resulting financial state of `BALANCED` or `FLAT`.

An accepted order with no matching execution remains unresolved. A balanced-looking account with no fill evidence also remains unresolved. A terminal partial fill produces `RESIDUAL_EXPOSURE` and never triggers an automatic follow-up order.

## Bybit Demo normalization

The adapter pins authenticated traffic to `https://api-demo.bybit.com`, rejects redirects, signs every private request, and treats every response as untrusted input.

It validates these independent scopes:

| Scope | Required properties |
|---|---|
| Unified wallet | One BTC balance, no borrow or accrued interest, no lock, no spot-hedging quantity, and no active BTC collateral use |
| BTCUSDT position | Linear perpetual, `Sell` side, normal status, one-way `positionIdx = 0` |
| Settlement positions | No additional USDT-settled exposure that makes the assigned hedge ambiguous |
| Open orders | No conflicting BTC-related order before repair or verification |
| Instrument | Trading status, quantity step, minimum quantity, maximum market quantity, and minimum notional |
| Price | Fresh Bybit index and ask used consistently across preview and preflight |
| Order evidence | Client order identity, venue order identity, terminal state, cumulative quantity, and execution rows |

Cursor pagination is consumed defensively. Empty placeholder position rows on a final cursor page are recognized only under the exact shape observed in the authenticated Demo response. Unexpected pagination or response structure fails closed.

## API and trust boundaries

The local API listens on loopback and separates Paper and Demo capabilities.

| Boundary | Enforcement |
|---|---|
| Host | Only the configured loopback host and port are accepted. |
| Origin | POST requires an allowed exact origin. Cross-site requests are rejected. |
| Body | JSON only, 2 KB maximum, exact documented fields, and validated UUID identities. |
| Paper authorization | Each session receives an isolated UUID capability and storage scope. |
| Demo authorization | A separate local unlock token is compared using a timing-safe hash. |
| Credentials | Bybit key and secret remain in the local server environment. |
| Modes | Paper capabilities cannot access Demo records, and Demo authorization cannot attach to a Paper execution. |

The principal routes are:

| Method and path | Purpose |
|---|---|
| `POST /api/paper/session` | Create an isolated Judge Mode capability. |
| `GET /api/{mode}/status` | Return normalized connection, risk, preview, and execution state. |
| `POST /api/demo/pair` | Register explicit ownership and assignment of the two Demo legs. |
| `POST /api/{mode}/repair/preview` | Create the server-owned repair ticket. |
| `POST /api/{mode}/repair/confirm` | Record explicit approval and begin at-most-once execution. |
| `POST /api/{mode}/repair/cancel` | Invalidate the active preview. |
| `GET /api/{mode}/execution/{id}` | Read one execution and its verification result. |
| `GET /api/{mode}/history` | Return recent repair receipts. |

## Persistence and recovery

The local backend uses two SQLite databases under `.plumb/`.

- `paper.sqlite` isolates each Judge Mode session by capability ID.
- `demo.sqlite` binds registration and the execution journal to a hash-derived Demo key identity.

The backend takes exclusive database ownership and uses synchronous durability. A second server instance fails closed instead of sharing a live journal.

Changing Demo keys is allowed when no execution is unresolved. If an unresolved intent belongs to the previous key identity, PLUMB requires those credentials to be restored so reconciliation can continue against the correct account.

Completed receipts retain approved terms, order identities, fills, before and after snapshots, resulting risk, timestamps, and the terminal note. The companion exposes the latest 12 records for the configured account.

## Build profiles

| Profile | Entry path | Network and credentials | Persistence | Intended use |
|---|---|---|---|---|
| Hosted Paper | `vite --mode hosted` | No exchange routes or credentials | Browser session | Immediate judging and product walkthrough |
| Local Paper | Loopback API | Optional public index only | `paper.sqlite` | Shared companion and simulator session |
| Packaged Paper | `PLUMB.ehpk` | No requested network permission | WebView-local paper state | Offline Even Hub demonstration |
| Local Bybit Demo | Loopback API and Demo adapter | Signed Demo REST, optional private stream | `demo.sqlite` | Authenticated read and explicitly authorized Demo recovery |

Artificial response pacing exists only in the hosted Paper experience so acknowledgement and verification remain legible to a user. The repair protocol still records and checks the paper order through the same domain service. Local Demo timing follows the exchange and network.

## Failure behavior

| Condition | Result |
|---|---|
| Stale or incoherent observation | Financial classification clears and repair is unavailable. |
| Preview expiry | Ticket is invalidated and a new preview is required. |
| Quantity, price, instrument, or order change | Preflight rejects the old approval. |
| Storage failure before intent | No venue request is sent. |
| Submission timeout | State becomes `UNKNOWN_OUTCOME`, writes lock, and reconciliation continues by identity. |
| Partial fill | Actual filled quantity and residual exposure are reported. No second order is created. |
| Rejected or cancelled order | Account refreshes and the terminal no-fill result is preserved. |
| Adapter schema mismatch | The observation fails closed as malformed or unsupported. |
| Process restart | Durable unresolved execution resumes evidence lookup without resubmission. |

## Verification strategy

The test suite concentrates on boundaries where financial systems commonly become ambiguous.

- decimal parsing and bounded exposure calculations
- stale and incoherent observation rejection
- approval expiry and changed-snapshot invalidation
- conflicting order detection
- concurrent duplicate confirmation
- durable-intent failure before submission
- one-use Demo authorization and restart behavior
- acknowledgement without proof
- partial fills and residual exposure
- timeout recovery without duplicate submission
- SQLite restart reconciliation
- fill deduplication and independently balanced accounts
- exact HTTP bodies, origin enforcement, and mode isolation
- official Even Hub gesture mapping and cancel-first approval
- private stream authentication, filtering, and throttling

The repository currently reports 36 passing tests. Browser automation covers the hosted guided flow at desktop and mobile widths. The official simulator automation reads the rendered framebuffer, drives gestures, and verifies monitoring, cancellation, approval, restoration, receipt, and exit behavior.

See [Verification log](../VERIFICATION.md) for the environment and results. See [Demo proof](DEMO-PROOF.md) for captured frames, reproduction commands, and the authenticated Bybit Demo recovery.

## Platform contracts

PLUMB is implemented against these upstream contracts:

- [Even G2 display and container constraints](https://hub.evenrealities.com/docs/build/display)
- [Even Hub simulator and automation](https://hub.evenrealities.com/docs/test/simulator)
- [Even Hub application templates](https://github.com/even-realities/evenhub-templates)
- [Bybit Demo Trading API](https://bybit-exchange.github.io/docs/v5/demo)
- [Unified wallet fields](https://bybit-exchange.github.io/docs/v5/account/wallet-balance)
- [Create order](https://bybit-exchange.github.io/docs/v5/order/create-order)
- [Execution records](https://bybit-exchange.github.io/docs/v5/order/execution)

## Deliberate scope

PLUMB currently models quantity alignment and a signed common-price stress estimate for one BTC hedge. It does not model basis, funding, fees, slippage, margin health, or liquidation. Spot excess is monitored and remains read-only. Additional venues, team roles, and live multi-asset account aggregation are outside this implementation.

Physical G2 and R1 hardware behavior has not been verified. The official simulator and packaged Paper workflow form the current wearable evidence set.

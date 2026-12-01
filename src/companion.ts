import { introduction, workspaceHeading, evidence } from './exhibition.ts';
import type { RemoteClient } from './client.ts';
import { modeLabel } from './client.ts';
import { age, btc, number, percent } from './format.ts';
import type { LensController } from './lens.ts';
import type { Execution, HedgeStatus } from '../shared/types.ts';
import type { AssignedHedgeRisk } from '../shared/portfolio.ts';
import type { HedgeAssignment, HedgePairId } from '../shared/registry.ts';
import type { RiskEvent } from '../shared/events.ts';
import type { V2RepairPreview } from '../shared/v2-repair.ts';
import { BrowserVoiceCapture } from './browser-voice.ts';

const labels = {
  FLAT: 'Flat', BALANCED: 'Balanced', SHORT_EXCESS: 'Short excess', SPOT_EXCESS: 'Spot excess',
  UNKNOWN: 'Awaiting data', UNSUPPORTED: 'Unsupported account',
};

function stateText(status: HedgeStatus): string {
  if (status.connection === 'STALE') return 'Data stale';
  if (status.connection === 'OFFLINE') return 'Offline';
  if (status.connection === 'AUTH_ERROR') return 'Session locked';
  return labels[status.risk.state];
}

function localTime(value: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' }).format(value);
}

function quantityPair(spot: string, short: string): string {
  return `+${btc(spot)} spot / −${btc(short)} short BTC`;
}

export function mountCompanion(root: HTMLElement, lens: LensController, remote: RemoteClient | null, hosted = false) {
  if (hosted) root.classList.add('hosted');
  root.innerHTML = `
  <a class="skip" href="#paper-console">Skip to hedge console</a>
  <header class="top">
    <div class="top-inner">
      <a class="brand" href="${hosted ? '#overview' : './'}" aria-label="PLUMB home"><span class="brand-emblem" aria-hidden="true"><img src="./plumb-emblem.png" alt=""></span><span class="brand-word">PLUMB</span></a>
      <div class="top-right">
        ${hosted ? '<nav class="site-nav" aria-label="Main navigation"><a href="#overview" data-view="overview">Overview</a><a href="#paper-console" data-view="simulator">Simulator</a><a href="#lab" data-view="lab">Hedge Lab</a><a href="#proof" data-view="evidence">Evidence</a></nav>' : ''}
        <nav class="mode-control" aria-label="Trading environment"${hosted ? ' hidden' : ''}>
          <button id="paper-tab" type="button">Paper demo</button>
          <button id="demo-tab" type="button">Demo portfolio</button>
        </nav>
        ${hosted ? '<a class="source-link" href="https://github.com/karagozemin/plumb">Source code</a>' : ''}
      </div>
    </div>
  </header>
  <main>
    ${hosted ? introduction + workspaceHeading : '<header class="local-heading" id="paper-console"><div class="overline"><i class="sight-mark" aria-hidden="true"></i> EVEN G2 COMPANION</div><h1>Hedge console<span>.</span></h1></header>'}
    <div class="dashboard">
      <div class="account-stack">
        <section class="risk-radar" id="risk-radar" aria-labelledby="radar-title" hidden>
          <div class="section-head"><div><span class="eyebrow">MULTI-HEDGE OVERVIEW</span><h2 id="radar-title">Risk Radar</h2></div><span class="eyebrow" id="radar-summary">AWAITING DATA</span></div>
          <div class="radar-strip" id="radar-strip"></div>
          <p class="muted" id="radar-note">Registered BTC, ETH and SOL assignments are ranked by data quality and directional drift.</p>
          <details id="risk-events"><summary>Evidence-based risk timeline</summary>
            <div class="timeline-actions"><button class="outline" id="events-refresh" type="button">Refresh events</button><button class="outline" id="events-export" type="button">Export CSV</button></div>
            <ol class="risk-event-list" id="risk-event-list"></ol><p class="muted" id="events-message"></p>
          </details>
          <details id="v2-quote"><summary>Book-aware repair preview</summary>
            <p>A read-only quote. Creating it cannot submit an exchange order.</p>
            <div class="quote-form">
              <label>Assignment<select id="quote-assignment"></select></label>
              <label>Repair action<select id="quote-action"><option value="REDUCE_SHORT">Reduce excess short</option><option value="REDUCE_SPOT">Sell excess owned spot</option></select></label>
              <label>Max book age (ms)<input id="quote-age" value="2000" inputmode="numeric"></label>
              <label>Max slippage (bps)<input id="quote-slippage" value="10" inputmode="decimal"></label>
              <label>Max fee (bps)<input id="quote-fee" value="10" inputmode="decimal"></label>
              <label>Max notional (USDT)<input id="quote-notional" value="5000" inputmode="decimal"></label>
            </div>
            <button class="accent" id="quote-create" type="button">Prepare read-only quote</button>
            <p class="muted" id="quote-message">Select a registered short-excess hedge.</p>
            <dl class="quote-result" id="quote-result" hidden>
              <div><dt>Reduce-only order</dt><dd id="quote-order"></dd></div>
              <div><dt>Limit price</dt><dd id="quote-limit"></dd></div>
              <div><dt>Book walk</dt><dd id="quote-fill"></dd></div>
              <div><dt>Spread / slippage</dt><dd id="quote-cost"></dd></div>
              <div><dt>Estimated fee</dt><dd id="quote-estimated-fee"></dd></div>
              <div><dt>Expected net</dt><dd id="quote-net"></dd></div>
              <div><dt>Approval window</dt><dd id="quote-expiry"></dd></div>
            </dl>
          </details>
        </section>
        <section class="instrument" id="legacy-instrument" aria-labelledby="instrument-title">
          <header class="instrument-head">
            <div>
              <div class="eyebrow instrument-label" id="pair-label">REGISTERED PAIR</div>
              <h2 id="instrument-title">BTC hedge</h2>
              <p>BTC spot <span>↔</span> BTCUSDT perpetual short</p>
            </div>
            <div class="state" id="state" role="status">Awaiting data</div>
          </header>
          <div class="reading">
            <div>
              <p class="eyebrow">NET DIRECTIONAL EXPOSURE</p>
              <div class="net-line"><strong id="net-usdt">—</strong><span>USDT</span></div>
              <p id="net-btc" class="basis">— BTC net</p>
            </div>
            <div class="plumb" aria-hidden="true">
              <span class="plumb-grid"></span><span class="plumb-axis"></span>
              <span class="plumb-needle"><i></i></span>
              <span class="scale-left">SHORT</span><span class="scale-right">LONG</span>
            </div>
          </div>
          <footer class="instrument-foot">
            <div><span class="eyebrow">QUANTITY MATCH</span><strong id="match">—</strong></div>
            <div><span class="eyebrow">GROSS EXPOSURE</span><strong id="gross">—</strong></div>
            <div><span class="eyebrow">5% ADVERSE MOVE</span><strong id="stress">—</strong></div>
          </footer>
        </section>
        <section class="positions" id="legacy-positions" aria-labelledby="positions-title">
          <div class="section-head"><h2 id="positions-title">Hedge legs</h2><span class="eyebrow" id="tolerance">1:1 BTC TARGET</span></div>
          <div class="leg">
            <div><strong>Spot BTC</strong><span>Assigned wallet balance</span></div>
            <progress id="spot-bar" max="100" value="0" aria-label="Spot size relative to the larger leg"></progress>
            <output id="spot">—</output>
          </div>
          <div class="leg">
            <div><strong>BTCUSDT short</strong><span>Linear perpetual · one-way</span></div>
            <progress id="short-bar" max="100" value="0" aria-label="Short size relative to the larger leg"></progress>
            <output id="short">—</output>
          </div>
          <div class="leg-meta"><span id="price">Reference price pending</span><span id="freshness">Connecting</span></div>
          <p id="incident" class="incident" hidden></p>
        </section>
        <section class="advanced-risk" id="advanced-risk" aria-labelledby="advanced-risk-title" hidden>
          <div class="section-head"><div><span class="eyebrow">SIGNED VENUE CONTEXT</span><h2 id="advanced-risk-title">Carry &amp; margin</h2></div><span class="eyebrow" id="advanced-risk-source">AWAITING DATA</span></div>
          <dl class="advanced-risk-grid">
            <div><dt>Spot / perpetual basis</dt><dd id="advanced-basis">—</dd></div>
            <div><dt>Current funding</dt><dd id="advanced-funding">—</dd></div>
            <div><dt>Short-leg estimate</dt><dd id="advanced-payment">—</dd></div>
            <div><dt>Liquidation distance</dt><dd id="advanced-liquidation">—</dd></div>
          </dl>
          <p class="muted" id="advanced-risk-note"></p>
        </section>
        <section class="receipt" aria-labelledby="receipt-title">
          <div class="section-head"><h2 id="receipt-title">Execution receipt</h2><span class="eyebrow" id="receipt-tag">NO REPAIR YET</span></div>
          <p id="receipt-empty" class="muted">The approved quantity, fills and refreshed hedge state appear here after a repair.</p>
          <div id="receipt-body" hidden>
            <p id="receipt-note" class="muted"></p>
            <dl class="receipt-grid">
              <div><dt>Approved / filled</dt><dd id="receipt-qty"></dd></div>
              <div><dt>Approval recorded</dt><dd id="receipt-time"></dd></div>
              <div><dt>Before</dt><dd id="receipt-before"></dd></div>
              <div><dt>After account refresh</dt><dd id="receipt-after"></dd></div>
              <div><dt>Client order ID</dt><dd id="receipt-link"></dd></div>
              <div><dt>Venue order ID</dt><dd id="receipt-order"></dd></div>
            </dl>
            <ol id="recovery-timeline" class="recovery-timeline" aria-label="Latest repair timeline"></ol>
            <details id="fill-details"><summary id="fill-summary">Execution records</summary><ul id="fills"></ul></details>
          </div>
          <details id="execution-history">
            <summary>Recent repairs</summary>
            <p id="history-message" class="muted" role="status"></p>
            <ul class="history-list" id="history-list"></ul>
          </details>
        </section>
      </div>
      <aside class="side-stack">
        <section class="lens-section" aria-labelledby="lens-heading">
          <div class="section-head"><h2 id="lens-heading">G2 display</h2><span id="bridge" class="eyebrow">BROWSER PREVIEW</span></div>
          <div class="lens-shell"><div class="lens-bezel" aria-hidden="true"><span></span><span>G2 · 576 × 288</span><span></span></div><div id="lens" class="lens">
            <div class="lens-mode" id="lens-mode"></div>
            <div class="lens-title" id="lens-title"></div>
            <div class="lens-primary" id="lens-primary"></div>
            <div class="lens-secondary" id="lens-secondary"></div>
            <div class="lens-footer" id="lens-footer"></div>
          </div></div>
          <div class="gestures" aria-label="Glasses browser controls">
            <button id="back" type="button">Back</button>
            <button id="swipe" type="button">Swipe</button>
            <button class="tap" id="tap" type="button">Tap</button>
          </div>
          <p id="action-error" class="muted action-error" role="alert" hidden></p>
        </section>
        <section class="voice-console" aria-labelledby="voice-heading">
          <div class="section-head"><div><span class="eyebrow">PUSH TO INSPECT</span><h2 id="voice-heading">PLUMB Voice</h2></div><span class="eyebrow" id="voice-source">TYPED FALLBACK</span></div>
          <p>Hold on G2 to speak, or type the same constrained command here. Voice can inspect and prepare; it can never approve or submit an order.</p>
          <form id="voice-form" class="voice-form"><input id="voice-input" type="text" maxlength="160" autocomplete="off" placeholder="What is my biggest risk?" aria-label="Risk command"><button class="outline" type="submit">Run command</button></form>
          <div class="voice-actions"><button class="accent" id="voice-mic" type="button" hidden>Start microphone</button><span id="voice-device" class="muted"></span></div>
          <output id="voice-status" role="status" aria-live="polite">Ready · raw audio is not retained.</output>
          <p id="voice-transcript" class="voice-transcript" hidden></p>
          <details><summary>Supported voice commands &amp; privacy</summary><p>Ask for portfolio, a BTC/ETH/SOL hedge, what changed, funding, liquidation, a 5% stress, repair options, a repair preview, or the latest receipt. Remote transcription is disabled by default and requires explicit local configuration and consent.</p></details>
        </section>
        <section id="scenario" class="control-panel" aria-labelledby="scenario-heading">
          <div class="section-head"><h2 id="scenario-heading">${hosted ? 'Run the scenario' : 'Judge Mode'}</h2><span class="eyebrow">PAPER DEMO</span></div>
          <p id="scenario-guide">Reduce paper spot by 0.040 BTC while the short stays in place. Then use the G2 display to review a repair.</p>
          <div class="actions">
            <button class="accent" id="break" type="button">Break hedge</button>
            <button class="outline" id="reset" type="button">Reset</button>
          </div>
          <details id="sim-help">
            <summary>Open in the official simulator</summary>
            <p>Copy the command into a terminal in this project. The simulator opens the same Paper Demo session.</p>
            <button class="outline" id="copy" type="button">Copy simulator command</button>
            <output id="sim-command" class="terminal" hidden></output>
          </details>
        </section>
        <section id="setup" class="control-panel" aria-labelledby="setup-heading" hidden>
          <div class="section-head"><h2 id="setup-heading">Account setup</h2><span class="eyebrow">BYBIT + OKX DEMO</span></div>
          <p id="setup-status">Checking local configuration.</p>
          <details id="setup-help">
            <summary>Local connection instructions</summary>
            <p>Copy <code>.env.example</code> to <code>.env</code>. Add Bybit Demo and/or OKX Demo credentials plus a separate local unlock code. Keep both write switches disabled until one exact repair is authorized.</p>
          </details>
          <form id="unlock">
            <label for="unlock-code">Local unlock code</label>
            <div class="unlock-row">
              <input id="unlock-code" type="password" autocomplete="off" required minlength="32">
              <button class="outline" type="submit">Unlock</button>
            </div>
          </form>
          <div id="registration" hidden>
            <label class="check"><input id="owns" type="checkbox"> I assign my BTC wallet balance and one-way BTCUSDT short to this hedge on this dedicated account.</label>
            <button class="accent" type="button" id="register" disabled>Register hedge</button>
          </div>
          <button class="outline" id="lock" type="button" hidden>Lock session</button>
          <details id="v2-registry">
            <summary>PLUMB 2 multi-hedge registry</summary>
            <p>Assign only hedge legs owned by this Demo account. Registration is local and read-only.</p>
            <ul class="registry-list" id="registry-list"></ul>
            <div class="registry-form">
              <label>Venue<select id="registry-venue"></select></label>
              <label>Asset<select id="registry-asset"><option value="BTC">BTC</option><option value="ETH">ETH</option><option value="SOL">SOL</option></select></label>
              <label>Target ratio<input id="registry-ratio" value="1" inputmode="decimal"></label>
              <label>Drift threshold<input id="registry-threshold" value="0.001" inputmode="decimal"></label>
              <label>Reserved spot<input id="registry-reserve" value="0" inputmode="decimal"></label>
            </div>
            <label class="check"><input id="registry-owns" type="checkbox"> I assign this asset wallet and matching one-way USDT perpetual short to one PLUMB hedge.</label>
            <button class="accent" id="registry-add" type="button" disabled>Register assignment</button>
            <p class="muted" id="registry-message" role="status"></p>
          </details>
        </section>
      </aside>
    </div>
    ${hosted ? evidence : ''}
    <footer class="site-foot"><a class="brand" href="./" aria-label="PLUMB home"><span class="brand-emblem" aria-hidden="true"><img src="./plumb-emblem.png" alt=""></span><span class="brand-word">PLUMB</span></a><span>Hedge monitoring for Even G2</span></footer>
  </main>`;

  const el = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#' + id)!;
  const text = (id: string, value: string) => { const node = el(id); if (node.textContent !== value) node.textContent = value; };
  const hide = (id: string, hidden: boolean) => { el(id).hidden = hidden; };
  const disable = (id: string, disabled: boolean) => { el<HTMLButtonElement>(id).disabled = disabled; };
  const setPressed = (id: string, pressed: boolean) => el(id).setAttribute('aria-pressed', String(pressed));
  let connected = false;
  let demoConfigured = false;
  let demoReason: string | null = null;
  let demoVenues: string[] = [];
  let receiptKey = '';
  let historyRequest = 0;
  let radarKey = '';
  let assignments: HedgeAssignment[] = [];
  let registryBusy = false;
  let riskEvents: RiskEvent[] = [];
  let activeV2Preview: V2RepairPreview | null = null;
  let quoting = false;
  const browserVoice = new BrowserVoiceCapture();
  let voiceBusy = false;

  function renderV2Preview() {
    const preview = activeV2Preview;
    hide('quote-result', !preview);
    if (!preview) return;
    text('quote-order', `${preview.quote.side} ${preview.quote.qty} ${preview.risk.asset} · ${preview.action === 'REDUCE_SHORT' ? 'reduce-only' : 'owned inventory only'}`);
    const quote = preview.quote;
    text('quote-limit', `${'priceBound' in quote ? `Max ${quote.priceBound}` : `Min ${quote.priceFloor}`} USDT`);
    text('quote-fill', `${number(preview.quote.averageFillPrice)} avg · ${number(preview.quote.worstFillPrice)} worst · ${preview.quote.levelsConsumed} levels`);
    text('quote-cost', `${preview.quote.spreadBps} / ${preview.quote.slippageBps} bps`);
    text('quote-estimated-fee', `${preview.quote.estimatedFeeUsdt} USDT`);
    text('quote-net', `${preview.quote.expectedNetQty} ${preview.risk.asset}`);
    text('quote-expiry', `${Math.max(0, Math.ceil((preview.expiresAt - Date.now()) / 1000))} seconds · no order submitted`);
  }

  function renderEvents() {
    const rows = [...riskEvents].reverse().slice(0, 24).map(event => {
      const item = document.createElement('li');
      const head = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${event.afterRisk.asset} · ${event.type.replaceAll('_', ' ')}`;
      const time = document.createElement('time');
      time.dateTime = new Date(event.occurredAt).toISOString();
      time.textContent = localTime(event.occurredAt);
      head.append(title, time);
      const cause = document.createElement('span');
      cause.textContent = event.cause.replaceAll('_', ' ');
      const detail = document.createElement('small');
      detail.textContent = event.explanation;
      item.append(head, cause, detail);
      return item;
    });
    el('risk-event-list').replaceChildren(...rows);
    text('events-message', riskEvents.length ? `${riskEvents.length} durable event${riskEvents.length === 1 ? '' : 's'}.` : 'No risk events recorded yet.');
  }

  async function refreshEvents() {
    if (!remote?.events || remote.mode !== 'demo') return;
    try { riskEvents = await remote.events(); }
    catch {
      riskEvents = [];
      renderEvents();
      text('events-message', 'Unlock the Demo session to read risk events.');
      return;
    }
    renderEvents();
  }

  function renderRegistry() {
    const list = assignments.map(assignment => {
      const item = document.createElement('li');
      const pair = document.createElement('strong');
      pair.textContent = assignment.pairId.split('-')[0]!.toUpperCase() + ' hedge';
      const detail = document.createElement('span');
      detail.textContent = `${assignment.venue} · ${assignment.targetRatio}:1 target · drift ${assignment.driftThresholdQty} · reserved ${assignment.reservedSpotQty}`;
      item.append(pair, detail);
      return item;
    });
    el('registry-list').replaceChildren(...list);
    const options = assignments.map(assignment => {
      const option = document.createElement('option');
      option.value = assignment.id;
      option.textContent = assignment.pairId.split('-')[0]!.toUpperCase() + ' · ' + assignment.id;
      return option;
    });
    el<HTMLSelectElement>('quote-assignment').replaceChildren(...options);
    disable('registry-add', registryBusy || !el<HTMLInputElement>('registry-owns').checked);
    disable('quote-create', quoting || !lens.canPrepareV2(el<HTMLSelectElement>('quote-assignment').value));
  }

  async function refreshRegistry() {
    if (!remote?.hedges || remote.mode !== 'demo') return;
    try {
      assignments = await remote.hedges();
      text('registry-message', assignments.length ? `${assignments.length} assignment${assignments.length === 1 ? '' : 's'} registered.` : 'No V2 assignments yet.');
    } catch {
      assignments = [];
      text('registry-message', 'Unlock the Demo session to manage assignments.');
    }
    renderRegistry();
  }

  function radarCard(item: AssignedHedgeRisk) {
    const card = document.createElement('article');
    card.className = 'radar-card';
    card.dataset.tone = item.connection !== 'FRESH' ? 'unknown' : item.drifted ? 'alert' : 'good';
    const head = document.createElement('div');
    const asset = document.createElement('strong');
    asset.textContent = item.asset;
    const state = document.createElement('span');
    state.textContent = item.connection === 'FRESH' ? item.state.replaceAll('_', ' ') : item.connection;
    head.append(asset, state);
    const exposure = document.createElement('output');
    exposure.textContent = item.netUsdt === null ? '—' : number(item.netUsdt, 0, true) + ' USDT';
    const detail = document.createElement('small');
    detail.textContent = item.spotQty === null || item.shortQty === null ? (item.reason ?? 'Account data unavailable') :
      `+${btc(item.spotQty)} spot / −${btc(item.shortQty)} short · ${percent(item.matchedPct)} match`;
    card.append(head, exposure, detail);
    return card;
  }

  function renderRadar(paper: boolean) {
    const portfolio = lens.portfolio;
    hide('risk-radar', paper && !hosted);
    if (paper && !hosted) return;
    const key = JSON.stringify(portfolio?.items.map(item => [item.assignmentId, item.observedAt, item.state, item.connection, item.netUsdt]) ?? []);
    if (key !== radarKey) {
      radarKey = key;
      el('radar-strip').replaceChildren(...(portfolio?.items.map(radarCard) ?? []));
      if (hosted) {
        const options = (portfolio?.items ?? []).map(item => {
          const option = document.createElement('option');
          option.value = item.assignmentId;
          option.textContent = `${item.asset} · Paper · ${item.state.replaceAll('_', ' ')}`;
          return option;
        });
        el<HTMLSelectElement>('quote-assignment').replaceChildren(...options);
      }
    }
    disable('quote-create', quoting || !lens.canPrepareV2(el<HTMLSelectElement>('quote-assignment').value));
    text('radar-summary', portfolio ? `${portfolio.drifted} DRIFT · ${portfolio.unavailable} UNAVAILABLE` : 'AWAITING DATA');
    text('radar-note', lens.portfolioIssue || (portfolio?.items.length ?
      'Risk-ranked authenticated assignments. Directional stress is an estimate, not liquidation or total portfolio risk.' :
      'Register an explicitly owned BTC, ETH or SOL hedge to start authenticated monitoring.'));
  }

  function historyRow(record: Execution) {
    const item = document.createElement('li');
    const label = document.createElement('strong');
    label.textContent = record.state.replaceAll('_', ' ') + ' · ' + btc(record.filledQty) + ' BTC filled';
    const detail = document.createElement('span');
    detail.textContent = localTime(record.startedAt) + ' · ' +
      (record.afterRisk?.netUsdt != null ? number(record.afterRisk.netUsdt, 2, true) + ' USDT net' : record.note);
    item.append(label, detail);
    return item;
  }

  async function renderHistory() {
    const sequence = ++historyRequest;
    try {
      const records = await lens.history();
      if (sequence !== historyRequest) return;
      el('history-list').replaceChildren(...records.map(historyRow));
      text('history-message', records.length ? '' : 'No repairs recorded in this session.');
    } catch {
      if (sequence !== historyRequest) return;
      el('history-list').replaceChildren();
      text('history-message', 'Repair history is unavailable.');
    }
  }

  function receipt(record: Execution | null) {
    const key = record ? `${record.id}:${record.updatedAt}:${record.state}` : '';
    hide('receipt-empty', record !== null);
    hide('receipt-body', record === null);
    if (key === receiptKey) return;
    receiptKey = key;
    if (el<HTMLDetailsElement>('execution-history').open) void renderHistory();
    text('receipt-tag', record ? `${modeLabel(record.ticket.mode)} · ${record.state.replaceAll('_', ' ')}` : 'NO REPAIR YET');
    if (!record) return;
    text('receipt-note', record.note);
    text('receipt-qty', `${record.ticket.qty} / ${record.filledQty} BTC`);
    text('receipt-time', localTime(record.startedAt));
    text('receipt-before', quantityPair(record.ticket.before.spotQty, record.ticket.before.shortQty) +
      ` · ${number(record.ticket.beforeRisk.netUsdt, 2, true)} USDT net`);
    text('receipt-after', record.after
      ? quantityPair(record.after.spotQty, record.after.shortQty) + ` · ${number(record.afterRisk?.netUsdt, 2, true)} USDT net`
      : '—');
    text('receipt-link', record.linkId);
    text('receipt-order', record.orderId ?? 'Pending');
    const lastFill = record.fills.length ? Math.max(...record.fills.map(fill => fill.at)) : null;
    const milestones = [
      ['Approval received', record.startedAt],
      ['Fill observed', lastFill],
      ['Account refreshed', record.after?.observedAt ?? null],
    ] as const;
    el('recovery-timeline').replaceChildren(...milestones.flatMap(([label, at]) => {
      if (at === null) return [];
      const step = document.createElement('li');
      const name = document.createElement('span');
      const time = document.createElement('time');
      name.textContent = label;
      time.dateTime = new Date(at).toISOString();
      time.textContent = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' }).format(at);
      step.append(name, time);
      return [step];
    }));
    text('fill-summary', `Execution records (${record.fills.length})`);
    hide('fill-details', !record.fills.length);
    const children = record.fills.map(fill => {
      const line = document.createElement('li');
      line.textContent = `${btc(fill.qty)} BTC at ${number(fill.price)} USDT · ${localTime(fill.at)} · ${fill.id}` +
        (fill.fee !== undefined ? ` · fee ${fill.fee}${fill.feeCurrency ? ' ' + fill.feeCurrency : ''}` : '');
      return line;
    });
    el('fills').replaceChildren(...children);
  }

  function render() {
    const status = lens.status;
    const frame = lens.frame();
    const risk = status.risk;
    const current = status.snapshot;
    const paper = status.mode === 'paper';
    const ready = status.connection === 'FRESH' && current !== null;
    const broken = risk.state === 'SPOT_EXCESS' || risk.state === 'SHORT_EXCESS';
    renderRadar(paper);
    setPressed('paper-tab', paper);
    setPressed('demo-tab', !paper);
    hide('demo-tab', !remote);
    hide('setup', paper);
    const portfolioOnly = !paper && demoVenues.length > 0 && !demoVenues.includes('bybit-demo');
    hide('legacy-instrument', portfolioOnly);
    hide('legacy-positions', portfolioOnly);
    hide('scenario', !paper);
    hide('sim-help', !remote);
    text('bridge', connected ? 'EVEN HUB CONNECTED' : 'BROWSER PREVIEW');
    text('pair-label', status.registered ? 'REGISTERED PAIR' : 'HEDGE PAIR');
    text('state', stateText(status));
    el('state').dataset.tone = broken ? 'alert' : ready ? 'good' : 'muted';
    text('net-usdt', number(risk.netUsdt, 0, true));
    text('net-btc', btc(risk.netBtc, true) + ' BTC net');
    text('match', percent(risk.matchedPct));
    text('gross', risk.grossUsdt === null ? '—' : number(risk.grossUsdt, 0) + ' USDT');
    text('stress', risk.stressUsdt === null ? '—' : number(risk.stressUsdt, 0) + ' USDT');
    const tilt = Number(risk.mismatchPct || 0) * 0.5 * (Number(risk.netBtc) < 0 ? -1 : 1);
    el('lens').dataset.screen = frame.code;
    root.querySelector<HTMLElement>('.plumb')!.style.setProperty('--tilt', tilt + 'deg');
    text('spot', current ? '+' + btc(current.spotQty) + ' BTC' : '—');
    text('short', current ? '−' + btc(current.shortQty) + ' BTC' : '—');
    const spot = Number(current?.spotQty || 0);
    const shortSize = Number(current?.shortQty || 0);
    const max = Math.max(spot, shortSize, Number.EPSILON);
    el<HTMLProgressElement>('spot-bar').value = spot / max * 100;
    el<HTMLProgressElement>('short-bar').value = shortSize / max * 100;
    text('tolerance', '1:1 BTC TARGET' + (status.tolerance !== '0' ? ' / ±' + status.tolerance + ' BTC' : ''));
    text('price', current ? number(current.refPrice) + ' USDT · ' +
      (current.priceSource === 'ILLUSTRATIVE' ? 'Illustrative price' : 'Bybit index') : 'Reference price pending');
    text('freshness', (ready ? 'Fresh' : stateText(status)) +
      (status.snapshotAgeMs !== null ? ' · ' + age(status.snapshotAgeMs) + ' ago' : ''));
    const incident = (broken && status.stable ? status.incident : null) ?? status.repairBlock ?? status.reason;
    hide('incident', !incident);
    text('incident', incident ?? '');
    text('lens-mode', frame.mode);
    text('lens-title', frame.title);
    text('lens-primary', frame.primary);
    text('lens-secondary', frame.secondary);
    text('lens-footer', frame.footer);
    if (!hosted) {
      text('tap', ['armed', 'v2-armed'].includes(frame.code) ? 'Submit repair' : ['confirm', 'v2-confirm'].includes(frame.code) ? 'Cancel' :
        frame.code === 'alert' ? 'Review hedge' : ['preview', 'v2-preview'].includes(frame.code) ? 'Review approval' : 'Tap');
      text('swipe', ['confirm', 'v2-confirm'].includes(frame.code) ? 'Select confirm' :
        ['armed', 'v2-armed'].includes(frame.code) ? 'Select cancel' : 'Swipe');
    }
    disable('paper-tab', lens.pending && !paper);
    disable('demo-tab', lens.pending && paper);
    for (const id of ['tap', 'swipe', 'back', 'reset']) disable(id, lens.pending);
    disable('break', lens.pending || !ready || Number(current?.spotQty) !== 0.1 || Number(current?.shortQty) !== 0.1);
    const message = lens.notice;
    text('action-error', message);
    hide('action-error', !message);
    const voice = lens.voiceState;
    text('voice-source', voice.source.replaceAll('_', ' '));
    text('voice-status', voice.phase === 'IDLE' ? 'Ready · raw audio is not retained.' : `${voice.phase.replace('_', ' ')} · ${voice.message}`);
    text('voice-transcript', voice.transcript ? `Heard: “${voice.transcript}” · ${voice.provider}` : '');
    hide('voice-transcript', !voice.transcript);
    disable('voice-input', voice.phase === 'LISTENING' || voice.phase === 'TRANSCRIBING');
    disable('voice-mic', voiceBusy || voice.phase === 'TRANSCRIBING');
    const advanced = lens.selectedAdvancedRisk;
    const advancedIssue = lens.advancedIssue;
    hide('advanced-risk', paper || (!advanced && !advancedIssue));
    if (advanced) {
      text('advanced-risk-source', `${advanced.asset} · AUTH DEMO`);
      text('advanced-basis', advanced.basis.status === 'AVAILABLE'
        ? `${number(advanced.basis.absoluteQuote)} USDT · ${number(advanced.basis.pct, 4, true)}%` : 'Unavailable');
      text('advanced-funding', advanced.funding.status === 'AVAILABLE' && advanced.funding.rate !== null
        ? `${(Number(advanced.funding.rate) * 100).toFixed(6)}% / ${advanced.funding.intervalHours ?? '—'}h` : 'Unavailable');
      text('advanced-payment', advanced.funding.estimatedPaymentQuote === null
        ? 'Unavailable' : `${number(advanced.funding.estimatedPaymentQuote, 6, true)} USDT`);
      text('advanced-liquidation', advanced.liquidation.status === 'AVAILABLE'
        ? `${number(advanced.liquidation.distancePct, 2, true)}% · ${advanced.liquidation.marginMode}` : 'Venue did not provide a usable value');
      text('advanced-risk-note', advanced.liquidation.reason ??
        `Signed quantities and exchange observations refreshed ${age(Math.max(0, Date.now() - advanced.observedAt))} ago.`);
    } else {
      text('advanced-risk-source', 'UNAVAILABLE');
      text('advanced-basis', '—'); text('advanced-funding', '—'); text('advanced-payment', '—'); text('advanced-liquidation', '—');
      text('advanced-risk-note', advancedIssue);
    }
    if (!paper) {
      const locked = !status.configured && status.connection === 'AUTH_ERROR';
      text('setup-status', locked ? 'Unlock this local Demo session.' :
        status.reason ?? demoReason ?? (status.registered
          ? status.canWrite ? 'Connected. Approved Demo repairs enabled.' : 'Connected. Demo writes disabled.'
          : 'Connected. Confirm the two hedge legs below.'));
      hide('registration', locked || !status.configured || status.registered || status.connection !== 'FRESH' || lens.pending);
      hide('unlock', !demoConfigured || (status.configured && !locked));
      hide('lock', !demoConfigured || locked || !status.configured || lens.pending);
      disable('register', !el<HTMLInputElement>('owns').checked || lens.pending);
    }
    receipt(status.execution);
    const v2Execution = lens.latestV2Execution;
    if (v2Execution) {
      text('quote-message', `${v2Execution.state.replaceAll('_', ' ')} · ${v2Execution.filledQty} filled. ${v2Execution.note}`);
    }
  }

  lens.subscribe(render);
  el('tap').addEventListener('click', () => { void lens.input('tap'); });
  el('back').addEventListener('click', () => { void lens.input('back'); });
  el('swipe').addEventListener('click', () => { void lens.input('down'); });
  el('break').addEventListener('click', () => { void lens.scenario('break'); });
  el('reset').addEventListener('click', () => { void lens.scenario('reset'); });
  el('voice-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = el<HTMLInputElement>('voice-input');
    const value = input.value.trim();
    if (!value) return;
    void lens.typedVoice(value);
    input.value = '';
  });
  async function finishBrowserVoice(): Promise<void> {
    if (!browserVoice.active || voiceBusy) return;
    voiceBusy = true;
    text('voice-mic', 'Transcribing…');
    lens.voiceTranscribing('BROWSER_MIC');
    try {
      const pcm = await browserVoice.stop();
      await lens.capturedVoice(pcm, 'BROWSER_MIC');
    } catch (error) {
      lens.voiceFailed(error instanceof Error ? error.message : 'Browser microphone failed safely.');
    } finally {
      voiceBusy = false;
      text('voice-mic', 'Start microphone');
      render();
    }
  }
  el('voice-mic').addEventListener('click', async () => {
    if (browserVoice.active) { await finishBrowserVoice(); return; }
    voiceBusy = true;
    text('voice-mic', 'Requesting microphone…');
    try {
      const source = await browserVoice.start(() => { void finishBrowserVoice(); });
      text('voice-device', `${source.label} · ${Math.round(source.sampleRate / 1_000)} kHz`);
      text('voice-mic', 'Stop & transcribe');
      lens.voiceListening('BROWSER_MIC');
    } catch (error) {
      lens.voiceFailed(error instanceof Error ? error.message : 'Microphone access failed safely.');
      text('voice-mic', 'Start microphone');
    } finally {
      voiceBusy = false;
      render();
    }
  });
  el('owns').addEventListener('change', render);
  el('register').addEventListener('click', () => { void lens.register(); });
  const history = el<HTMLDetailsElement>('execution-history');
  history.addEventListener('toggle', () => { if (history.open) void renderHistory(); });
  async function prepareV2Quote() {
    quoting = true;
    disable('quote-create', true);
    activeV2Preview = null;
    renderV2Preview();
    text('quote-message', 'Reading account, instrument and fresh order-book depth…');
    try {
      activeV2Preview = await lens.prepareV2({
        assignmentId: el<HTMLSelectElement>('quote-assignment').value,
        action: el<HTMLSelectElement>('quote-action').value as 'REDUCE_SHORT' | 'REDUCE_SPOT',
        maxBookAgeMs: Number(el<HTMLInputElement>('quote-age').value),
        maxSlippageBps: el<HTMLInputElement>('quote-slippage').value,
        maxFeeBps: el<HTMLInputElement>('quote-fee').value,
        maxNotionalUsdt: el<HTMLInputElement>('quote-notional').value,
      });
      text('quote-message', `Immutable ${hosted ? 'Paper' : 'Demo'} quote prepared. No order was submitted.`);
      renderV2Preview();
    } catch (error) {
      text('quote-message', error instanceof Error ? error.message : 'Repair quote unavailable.');
    } finally {
      quoting = false;
      render();
    }
  }
  el('quote-assignment').addEventListener('change', render);
  if (hosted) el('quote-create').addEventListener('click', () => { void prepareV2Quote(); });

  if (remote) {
    void remote.modes().then(info => {
      demoConfigured = info.demoConfigured;
      demoReason = info.demoReason;
      demoVenues = info.demoVenues;
      hide('voice-mic', !info.transcription.available || !navigator.mediaDevices?.getUserMedia);
      text('voice-device', info.transcription.available
        ? `${info.transcription.provider ?? 'Configured transcriber'} · audio deleted after transcription`
        : 'Configure local Whisper or an explicitly consented HTTPS provider.');
      el<HTMLSelectElement>('registry-venue').replaceChildren(...demoVenues.map(venue => {
        const option = document.createElement('option');
        option.value = venue;
        option.textContent = venue === 'bybit-demo' ? 'Bybit Demo' : venue === 'okx-demo' ? 'OKX Demo' : venue;
        return option;
      }));
      render();
    }).catch(() => undefined);
    function switchMode(mode: 'paper' | 'demo') {
      if (!remote || remote.mode === mode) return;
      historyRequest++;
      history.open = false;
      el('history-list').replaceChildren();
      text('history-message', '');
      remote.switch(mode);
      lens.resetView();
      if (mode === 'demo') void refreshRegistry();
    }
    el('paper-tab').addEventListener('click', () => switchMode('paper'));
    el('demo-tab').addEventListener('click', () => switchMode('demo'));
    el('unlock').addEventListener('submit', event => {
      event.preventDefault();
      const field = el<HTMLInputElement>('unlock-code');
      remote.unlock(field.value);
      field.value = '';
      lens.resetView();
      void refreshRegistry();
    });
    el('lock').addEventListener('click', () => {
      historyRequest++;
      history.open = false;
      el('history-list').replaceChildren();
      remote.lock();
      lens.resetView();
      assignments = [];
      renderRegistry();
    });
    el('copy').addEventListener('click', async () => {
      try {
        const direct = "npx --no-install evenhub-simulator '" + await remote.paperUrl() + "'";
        text('sim-command', direct);
        hide('sim-command', false);
        await navigator.clipboard?.writeText(direct);
      } catch {
        hide('sim-command', false);
      }
    });
    const pairIds: Record<string, HedgePairId> = {
      BTC: 'btc-spot-btcusdt-short', ETH: 'eth-spot-ethusdt-short', SOL: 'sol-spot-solusdt-short',
    };
    const thresholdDefaults: Record<string, string> = { BTC: '0.001', ETH: '0.01', SOL: '0.1' };
    el('registry-asset').addEventListener('change', () => {
      const asset = el<HTMLSelectElement>('registry-asset').value;
      el<HTMLInputElement>('registry-threshold').value = thresholdDefaults[asset] ?? '0';
    });
    el('registry-owns').addEventListener('change', renderRegistry);
    el<HTMLDetailsElement>('v2-registry').addEventListener('toggle', event => {
      if ((event.currentTarget as HTMLDetailsElement).open) void refreshRegistry();
    });
    el<HTMLDetailsElement>('risk-events').addEventListener('toggle', event => {
      if ((event.currentTarget as HTMLDetailsElement).open) void refreshEvents();
    });
    el('events-refresh').addEventListener('click', () => { void refreshEvents(); });
    el('events-export').addEventListener('click', async () => {
      if (!remote.eventsCsv) return;
      try {
        const value = await remote.eventsCsv();
        const url = URL.createObjectURL(new Blob([value], { type: 'text/csv;charset=utf-8' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'plumb-risk-events.csv';
        anchor.click();
        URL.revokeObjectURL(url);
      } catch (error) {
        text('events-message', error instanceof Error ? error.message : 'Event export unavailable.');
      }
    });
    el('quote-create').addEventListener('click', () => { void prepareV2Quote(); });
    el('registry-add').addEventListener('click', async () => {
      if (!remote.registerHedge || registryBusy || !el<HTMLInputElement>('registry-owns').checked) return;
      const asset = el<HTMLSelectElement>('registry-asset').value;
      const pairId = pairIds[asset];
      if (!pairId) return;
      registryBusy = true;
      renderRegistry();
      text('registry-message', 'Validating assignment ownership…');
      try {
        await remote.registerHedge({
          id: `${el<HTMLSelectElement>('registry-venue').value}-${asset.toLowerCase()}-primary`, pairId,
          venue: el<HTMLSelectElement>('registry-venue').value, targetRatio: el<HTMLInputElement>('registry-ratio').value,
          toleranceQty: '0', driftThresholdQty: el<HTMLInputElement>('registry-threshold').value,
          reservedSpotQty: el<HTMLInputElement>('registry-reserve').value, ownsBothLegs: true,
        });
        el<HTMLInputElement>('registry-owns').checked = false;
        await refreshRegistry();
        lens.resetView();
      } catch (error) {
        text('registry-message', error instanceof Error ? error.message : 'Assignment could not be registered.');
      } finally {
        registryBusy = false;
        renderRegistry();
      }
    });
  }

  window.addEventListener('pagehide', () => { void browserVoice.cancel(); });
  render();
  return { setBridgeReady(ready: boolean) { connected = ready; render(); } };
}

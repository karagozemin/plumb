import type { RemoteClient } from './client.ts';
import { modeLabel } from './client.ts';
import { age, btc, number, percent } from './format.ts';
import type { LensController } from './lens.ts';
import type { Execution, HedgeStatus } from '../shared/types.ts';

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

export function mountCompanion(root: HTMLElement, lens: LensController, remote: RemoteClient | null) {
  root.innerHTML = `
  <header class="top">
    <div class="top-inner">
      <a class="brand" href="./" aria-label="PLUMB home"><span class="brand-mark" aria-hidden="true"></span>PLUMB</a>
      <div class="top-right">
        <span class="top-caption">HEDGE INTEGRITY / EVEN G2</span>
        <nav class="mode-control" aria-label="Trading environment">
          <button id="paper-tab" type="button">Paper demo</button>
          <button id="demo-tab" type="button">Bybit Demo</button>
        </nav>
      </div>
    </div>
  </header>
  <main>
    <header class="intro">
      <div>
        <div class="eyebrow"><i></i> THE HEDGE MONITOR</div>
        <h1>Nothing moved.<br><em>Your risk did.</em></h1>
      </div>
      <p>Watch the relationship between BTC spot and a perpetual short. When the hedge drifts, review an exact repair and verify the resulting position.</p>
    </header>
    <div class="dashboard">
      <div class="account-stack">
        <section class="instrument" aria-labelledby="instrument-title">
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
        <section class="positions" aria-labelledby="positions-title">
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
            <details id="fill-details"><summary id="fill-summary">Execution records</summary><ul id="fills"></ul></details>
          </div>
        </section>
      </div>
      <aside class="side-stack">
        <section class="lens-section" aria-labelledby="lens-heading">
          <div class="section-head"><h2 id="lens-heading">G2 display</h2><span id="bridge" class="eyebrow">BROWSER PREVIEW</span></div>
          <div id="lens" class="lens">
            <div class="lens-mode" id="lens-mode"></div>
            <div class="lens-title" id="lens-title"></div>
            <div class="lens-primary" id="lens-primary"></div>
            <div class="lens-secondary" id="lens-secondary"></div>
            <div class="lens-footer" id="lens-footer"></div>
          </div>
          <div class="gestures" aria-label="Glasses browser controls">
            <button id="back" type="button">Back</button>
            <button id="swipe" type="button">Swipe</button>
            <button class="tap" id="tap" type="button">Tap</button>
          </div>
          <p id="action-error" class="muted action-error" role="alert" hidden></p>
        </section>
        <section id="scenario" class="control-panel" aria-labelledby="scenario-heading">
          <div class="section-head"><h2 id="scenario-heading">Judge Mode</h2><span class="eyebrow">PAPER DEMO</span></div>
          <p>Reduce paper spot by 0.040 BTC while the short stays in place. Then use the G2 display to review a repair.</p>
          <div class="actions">
            <button class="accent" id="break" type="button">Break hedge <span aria-hidden="true">↗</span></button>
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
          <div class="section-head"><h2 id="setup-heading">Account setup</h2><span class="eyebrow">BYBIT DEMO</span></div>
          <p id="setup-status">Checking local configuration.</p>
          <details id="setup-help">
            <summary>Local connection instructions</summary>
            <p>Copy <code>.env.example</code> to <code>.env</code>. Add a key and secret created in Bybit Demo Trading and a separate local unlock code. Restart the server.</p>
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
        </section>
      </aside>
    </div>
    <footer class="site-foot"><span>PLUMB / EXCHANGES &amp; STOCKS</span><span>Quantity alignment. Active monitoring. Demo execution.</span></footer>
  </main>`;

  const el = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#' + id)!;
  const text = (id: string, value: string) => { const node = el(id); if (node.textContent !== value) node.textContent = value; };
  const hide = (id: string, hidden: boolean) => { el(id).hidden = hidden; };
  const disable = (id: string, disabled: boolean) => { el<HTMLButtonElement>(id).disabled = disabled; };
  const setPressed = (id: string, pressed: boolean) => el(id).setAttribute('aria-pressed', String(pressed));
  let connected = false;
  let demoConfigured = false;
  let demoReason: string | null = null;
  let receiptKey = '';

  function receipt(record: Execution | null) {
    const key = record ? `${record.id}:${record.updatedAt}:${record.state}` : '';
    hide('receipt-empty', record !== null);
    hide('receipt-body', record === null);
    if (key === receiptKey) return;
    receiptKey = key;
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
    setPressed('paper-tab', paper);
    setPressed('demo-tab', !paper);
    hide('demo-tab', !remote);
    hide('setup', paper);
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
    text('tap', frame.code === 'armed' ? 'Submit repair' : frame.code === 'confirm' ? 'Cancel' :
      frame.code === 'alert' ? 'Review hedge' : frame.code === 'preview' ? 'Review approval' : 'Tap');
    text('swipe', frame.code === 'confirm' ? 'Select confirm' : frame.code === 'armed' ? 'Select cancel' : 'Swipe');
    disable('paper-tab', lens.pending && !paper);
    disable('demo-tab', lens.pending && paper);
    for (const id of ['tap', 'swipe', 'back', 'reset']) disable(id, lens.pending);
    disable('break', lens.pending || !ready || Number(current?.spotQty) !== 0.1 || Number(current?.shortQty) !== 0.1);
    const message = lens.notice;
    text('action-error', message);
    hide('action-error', !message);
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
  }

  lens.subscribe(render);
  el('tap').addEventListener('click', () => { void lens.input('tap'); });
  el('back').addEventListener('click', () => { void lens.input('back'); });
  el('swipe').addEventListener('click', () => { void lens.input('down'); });
  el('break').addEventListener('click', () => { void lens.scenario('break'); });
  el('reset').addEventListener('click', () => { void lens.scenario('reset'); });
  el('owns').addEventListener('change', render);
  el('register').addEventListener('click', () => { void lens.register(); });

  if (remote) {
    void remote.modes().then(info => {
      demoConfigured = info.demoConfigured;
      demoReason = info.demoReason;
      render();
    }).catch(() => undefined);
    el('paper-tab').addEventListener('click', () => { if (remote.mode !== 'paper') { remote.switch('paper'); lens.resetView(); } });
    el('demo-tab').addEventListener('click', () => { if (remote.mode !== 'demo') { remote.switch('demo'); lens.resetView(); } });
    el('unlock').addEventListener('submit', event => {
      event.preventDefault();
      const field = el<HTMLInputElement>('unlock-code');
      remote.unlock(field.value);
      field.value = '';
      lens.resetView();
    });
    el('lock').addEventListener('click', () => { remote.lock(); lens.resetView(); });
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
  }
  render();
  return { setBridgeReady(ready: boolean) { connected = ready; render(); } };
}

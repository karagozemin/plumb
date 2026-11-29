import type { LensController } from './lens.ts';
import { percent, btc } from './format.ts';

export const introduction = `
  <section class="flight" aria-labelledby="flight-title">
    <div class="flight-scene">
      <img class="flight-photo" src="./media/optics.webp" alt="" fetchpriority="high">
      <div class="flight-copy">
        <div class="flight-kicker"><span class="flight-emblem" aria-hidden="true"><img src="./plumb-emblem.png" alt=""></span> EVEN G2 &nbsp;/&nbsp; HEDGE MONITOR</div>
        <h1 id="flight-title">Bitcoin risk,<br><em>in your lens.</em></h1>
        <p>Sell some Bitcoin and the short protecting it can become too large. PLUMB shows the gap on your glasses and lets you approve the fix.</p>
        <div class="flight-actions"><a class="launch primary-link" href="#paper-console"><i class="play-triangle" aria-hidden="true"></i>Try the demo</a>
        <a class="film-link" href="#proof">Watch recovery <small>00:32</small></a></div>
      </div>
      <div class="projection" aria-label="Paper session heads-up preview">
        <div class="projection-label"><i></i> In-lens preview</div><strong id="flight-reading">Connecting</strong><span id="flight-direction">Paper account</span>
      </div>
    </div>
    <div class="flight-strip">
      <div class="pair-name"><i aria-hidden="true">₿</i><span><strong>Bitcoin hedge</strong><small>Paper session</small></span></div>
      <div><small>Spot position</small><strong id="flight-spot">—</strong></div>
      <div><small>Short position</small><strong id="flight-short">—</strong></div>
      <div><small>Quantity match</small><strong id="flight-match">—</strong></div>
    </div>
  </section>`;

const study = `    <figure class="study">
      <div class="cover-art">
      <div class="hanging-weight">
      <img src="./media/plumb-line.webp" width="1755" height="1088" fetchpriority="high" alt="A machined steel plumb bob suspended above a vermilion surface"></div>
      <span class="art-rule" aria-hidden="true"></span>
      <div class="art-register" aria-hidden="true"><b></b><b></b><b></b><b></b></div>
      <div class="study-reading"><span>Quantity match</span><output for="study-spot" id="study-match">100%</output></div>
      </div>
      <figcaption class="study-control">
        <label for="study-spot">Spot balance <output id="study-quantity" for="study-spot">0.100 BTC</output></label>
        <input type="range" id="study-spot" min="60" max="100" step="1" value="100" aria-describedby="study-reference" aria-valuetext="0.100 BTC, 100 percent matched">
        <span id="study-reference">Paper study · Short fixed at 0.100 BTC</span>
      </figcaption>
    </figure>`;

export const workspaceHeading = `
  <header class="workspace-heading" id="paper-console" tabindex="-1">
    <div><div class="overline"><i class="sight-mark" aria-hidden="true"></i> Interactive paper session</div><h2>Hedge simulator</h2></div>
    <p>Follow the guided actions to break a hedge, review the alert and verify the repair.</p>
  </header>
  <ol class="session-progress" aria-label="Scenario progress"><li>Balanced</li><li>Drift detected</li><li>Review &amp; approve</li><li>Verified</li></ol>`;

export const evidence = `
  <section id="proof" class="proof" aria-labelledby="proof-heading">
    <div class="proof-copy">
      <div class="overline"><i class="sight-mark" aria-hidden="true"></i> Bybit Demo exchange record</div>
      <h2 id="proof-heading">Verified<br><em>recovery.</em></h2>
      <p>A spot sale left the account 0.004 BTC net short. One approved reduce-only buy brought both legs back to 0.006 BTC.</p>
      <a class="record-link" href="https://github.com/karagozemin/plumb/blob/main/docs/evidence/bybit-run.json">View the exchange record</a>
    </div>
    <figure class="proof-film">
      <video id="recovery-film" preload="none" controls playsinline poster="./media/g2-restored.png" aria-label="Bybit Demo recovery recap"><source src="./media/bybit-recap.mp4" type="video/mp4"><a href="./media/bybit-recap.mp4">Download the recovery recap</a></video>
      <figcaption><strong>Verified recovery</strong><span>Demo recap · 00:32</span></figcaption>
    </figure>
    <div class="proof-resources"><a href="https://github.com/karagozemin/plumb/releases/download/v1.0.0/plumb-demo.mp4">Official simulator walkthrough <small>87 s · Narrated</small></a><a href="https://github.com/karagozemin/plumb">Source &amp; local setup <small>GitHub</small></a></div>
  </section>`;

export function installExhibition(root: HTMLElement, lens: LensController): void {
  const lab = root.querySelector<HTMLDetailsElement>('#lab details')!;
  lab.insertAdjacentHTML('beforeend', '<details class="lab-study"><summary>Explore quantity matching</summary>' + study + '</details>');
  const hero = root.querySelector<HTMLElement>('.flight')!;
  const workspace = root.querySelector<HTMLElement>('.workspace-heading')!;
  const sections = {
    overview: [hero],
    simulator: [workspace, root.querySelector<HTMLElement>('.session-progress')!, root.querySelector<HTMLElement>('.dashboard')!],
    lab: [root.querySelector<HTMLElement>('#lab')!],
    evidence: [root.querySelector<HTMLElement>('#proof')!],
  };
  function navigate() {
    const hash = location.hash;
    const view = hash === '#paper-console' ? 'simulator' : hash === '#proof' ? 'evidence'
      : hash === '#lab' || hash.startsWith('#lab=') ? 'lab' : 'overview';
    for (const [name, elements] of Object.entries(sections)) {
      for (const element of elements) element.hidden = name !== view;
    }
    root.dataset.view = view;
    root.querySelectorAll<HTMLAnchorElement>('.site-nav a').forEach(a => {
      if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (view === 'lab') lab.open = true;
    const film = root.querySelector<HTMLVideoElement>('#recovery-film')!;
    if (view !== 'evidence') film.pause();
    window.scrollTo({ top: 0, behavior: 'instant' });
    const heading = sections[view][0]?.querySelector<HTMLElement>('h1, h2, summary') ?? workspace;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  window.addEventListener('hashchange', navigate);
  navigate();
  lens.subscribe(() => {
    const state = lens.status;
    const frame = lens.frame();
    for (const [id, value] of Object.entries({
      'flight-reading': frame.code === 'sampling' ? 'Checking hedge' : frame.primary,
      'flight-direction': frame.code === 'sampling' ? 'Reading both legs' : frame.title,
      'flight-match': percent(state.risk.matchedPct),
      'flight-spot': state.snapshot ? '+' + btc(state.snapshot.spotQty) + ' BTC' : '—',
      'flight-short': state.snapshot ? '−' + btc(state.snapshot.shortQty) + ' BTC' : '—',
    })) {
      const el = root.querySelector('#' + id)!;
      if (el.textContent !== value) el.textContent = value;
    }
  });
  const slider = root.querySelector<HTMLInputElement>('#study-spot')!;
  const art = root.querySelector<HTMLElement>('.cover-art')!;
  const match = root.querySelector<HTMLOutputElement>('#study-match')!;
  const quantity = root.querySelector<HTMLOutputElement>('#study-quantity')!;
  const drawStudy = () => {
    // Slider units are thousandths of BTC. The study's short leg is fixed at 100 units.
    const spotBtc = slider.valueAsNumber / 1000;
    const percentage = Math.round(spotBtc / 0.100 * 100);
    const balance = spotBtc.toFixed(3) + ' BTC';
    match.value = percentage + '%';
    quantity.value = balance;
    slider.setAttribute('aria-valuetext', balance + ', ' + percentage + ' percent matched');
    art.style.setProperty('--deflection', ((100 - percentage) * 0.24).toFixed(2) + 'deg');
  };
  slider.addEventListener('input', drawStudy);
  drawStudy();
  const film = root.querySelector<HTMLVideoElement>('#recovery-film')!;
  root.querySelector('.film-link')!.addEventListener('click', () => {
    // Native video controls remain available when a browser requires a second gesture.
    void film.play().catch(() => undefined);
  });
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      if (!motion.matches) target.animate(
        [{ opacity: 0.45, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 480, easing: 'cubic-bezier(.16,1,.3,1)' }
      );
      observer.unobserve(target);
    }
  });
  root.querySelectorAll('.workspace-heading, .receipt, .paper-lab, .proof-copy, .proof-film').forEach(element => observer.observe(element));
}

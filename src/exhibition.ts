export const introduction = `
  <header class="cover" aria-labelledby="cover-title">
    <div class="cover-copy">
      <div class="overline"><i class="sight-mark" aria-hidden="true"></i> Hedge monitoring for Even G2</div>
      <h1 id="cover-title">Risk in<br><em>plain sight.</em></h1>
      <p>See when BTC spot and its perpetual hedge fall out of balance. Review the exact repair on your glasses.</p>
      <div class="cover-actions">
        <a class="primary-link" href="#paper-console">Launch simulator</a>
        <a class="film-link" href="#proof"><i aria-hidden="true"></i> Watch the recovery</a>
      </div>
    </div>
    <figure class="study">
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
    </figure>
  </header>`;

export const workspaceHeading = `
  <header class="workspace-heading" id="paper-console" tabindex="-1">
    <div><div class="overline"><i class="sight-mark" aria-hidden="true"></i> Paper environment</div><h2>Hedge console<span>.</span></h2></div>
    <p>Sell a portion of the paper spot leg, then use the G2 controls to review and approve a repair.</p>
  </header>
  <ol class="session-progress" aria-label="Scenario progress"><li>Balanced</li><li>Drift detected</li><li>Review &amp; approve</li><li>Verified</li></ol>`;

export const evidence = `
  <section id="proof" class="proof" aria-labelledby="proof-heading">
    <div class="proof-copy">
      <div class="overline"><i class="sight-mark" aria-hidden="true"></i> Bybit Demo exchange record</div>
      <h2 id="proof-heading">Anatomy of<br><em>a recovery.</em></h2>
      <p>A spot sale left the account 0.004 BTC net short. One approved reduce-only buy brought both legs back to 0.006 BTC.</p>
      <a class="record-link" href="https://github.com/karagozemin/plumb/blob/main/docs/evidence/bybit-run.json">View the exchange record</a>
    </div>
    <figure class="proof-film">
      <video id="recovery-film" preload="none" controls playsinline poster="./media/g2-restored.png" aria-label="Bybit Demo recovery recap"><source src="./media/bybit-recap.mp4" type="video/mp4"><a href="./media/bybit-recap.mp4">Download the recovery recap</a></video>
      <figcaption><strong>Verified recovery</strong><span>Demo recap · 00:32</span></figcaption>
    </figure>
    <div class="proof-resources"><a href="https://github.com/karagozemin/plumb/releases/download/v1.0.0/plumb-demo.mp4">Official simulator walkthrough <small>87 s · Narrated</small></a><a href="https://github.com/karagozemin/plumb">Source &amp; local setup <small>GitHub</small></a></div>
  </section>`;

export function installExhibition(root: HTMLElement): void {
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

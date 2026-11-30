import { judgeScenarios } from '../shared/v3-scenarios.ts';

const KEY = 'plumb-v3-judge-scenario';

function saved(): string {
  try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; }
}

function save(value: string): void {
  try { localStorage.setItem(KEY, value); } catch { /* Persistence can be unavailable in a host webview. */ }
}

export function installV3Judge(root: HTMLElement): void {
  const scenarios = judgeScenarios();
  const panel = document.createElement('details');
  panel.className = 'v3-scenarios';
  panel.open = true;
  panel.innerHTML = `<summary>Explore all 10 risk scenarios</summary>
    <p>Credential-free deterministic Paper evidence. Choose any scenario below; none represents an exchange order or live-account claim.</p>
    <div class="scenario-map" role="list" aria-label="Ten Judge Mode scenarios"></div>
    <label for="v3-scenario-select">Scenario</label>
    <select id="v3-scenario-select"></select>
    <div class="actions"><button id="v3-scenario-run" class="accent" type="button">Run scenario</button><button id="v3-scenario-reset" class="outline" type="button">Reset</button></div>
    <article id="v3-scenario-result" class="scenario-result" aria-live="polite" hidden>
      <span class="eyebrow" id="v3-scenario-stage"></span><h3 id="v3-scenario-title"></h3>
      <strong id="v3-scenario-primary"></strong><p id="v3-scenario-premise"></p>
      <ul id="v3-scenario-details"></ul><small id="v3-scenario-evidence"></small>
    </article>`;
  root.querySelector('#scenario')?.append(panel);
  const select = panel.querySelector<HTMLSelectElement>('#v3-scenario-select')!;
  select.replaceChildren(...scenarios.map(scenario => {
    const option = document.createElement('option');
    option.value = scenario.id; option.textContent = scenario.title; return option;
  }));
  const map = panel.querySelector<HTMLElement>('.scenario-map')!;
  map.replaceChildren(...scenarios.map(scenario => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'scenario-chip'; button.dataset.scenario = scenario.id;
    button.setAttribute('role', 'listitem');
    button.innerHTML = `<span>${scenario.title}</span><small>${scenario.stage}</small>`;
    button.addEventListener('click', () => { select.value = scenario.id; run(); });
    return button;
  }));
  const previous = saved();
  if (scenarios.some(scenario => scenario.id === previous)) select.value = previous;
  const text = (id: string, value: string) => { panel.querySelector<HTMLElement>('#' + id)!.textContent = value; };
  function run(): void {
    const scenario = scenarios.find(value => value.id === select.value)!;
    save(scenario.id);
    text('v3-scenario-stage', `PAPER · ${scenario.stage}`);
    text('v3-scenario-title', scenario.title);
    text('v3-scenario-primary', scenario.primary);
    text('v3-scenario-premise', scenario.premise);
    panel.querySelector('#v3-scenario-details')!.replaceChildren(...scenario.details.map(detail => {
      const item = document.createElement('li'); item.textContent = detail; return item;
    }));
    text('v3-scenario-evidence', `Evidence IDs: ${scenario.evidence.join(' · ')}`);
    panel.querySelector<HTMLElement>('#v3-scenario-result')!.hidden = false;
    map.querySelectorAll<HTMLButtonElement>('.scenario-chip').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.scenario === scenario.id)));
  }
  panel.querySelector('#v3-scenario-run')!.addEventListener('click', run);
  panel.querySelector('#v3-scenario-reset')!.addEventListener('click', () => {
    select.selectedIndex = 0; save(''); panel.querySelector<HTMLElement>('#v3-scenario-result')!.hidden = true;
    map.querySelectorAll('.scenario-chip').forEach(button => button.setAttribute('aria-pressed', 'false'));
  });
  if (previous) { panel.open = true; run(); }
}

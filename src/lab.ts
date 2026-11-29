import { LAB_ASSETS, LAB_VENUES, applyPaperSpotSale, labHedge, labReading, previewPaperSpotSale } from '../shared/workbench.ts';
import type { LabHedge, PaperSpotRepair } from '../shared/workbench.ts';
import { number } from './format.ts';

const initial: LabHedge = {
  asset: 'BTC', spotVenue: 'Bybit demo', shortVenue: 'Local scenario', spot: '0.1', short: '0.06', target: '1', reference: '100000',
};
const STORAGE = 'plumb-lab-v1';
const optionList = (options: readonly string[]) => options.map(option => `<option>${option}</option>`).join('');
type SavedHedge = { id: string; hedge: LabHedge };

function getPortfolio(): SavedHedge[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(STORAGE) || '[]');
    return !Array.isArray(raw) ? [] : raw.slice(0, 8).flatMap(value => {
      if (!value || typeof value !== 'object' || typeof value.id !== 'string') return [];
      try { return [{ id: value.id, hedge: labHedge(value.hedge) }]; } catch { return []; }
    });
  } catch {
    return [];
  }
}

export function installLab(root: HTMLElement): void {
  const section = document.createElement('section');
  section.className = 'paper-lab';
  section.id = 'lab';
  section.innerHTML = `
    <details>
      <summary>Hedge Lab <span>Paper analysis</span></summary>
      <p>Compare several paper hedges, change the ratio target, and model spot reductions. Each leg uses a quantity you supply.</p>
      <div class="lab-layout">
        <form id="lab-form" class="lab-form">
          <label>Asset<select name="asset">${optionList(LAB_ASSETS)}</select></label>
          <label>Reference price (USDT)<input name="reference" inputmode="decimal" required></label>
          <label>Spot venue<select name="spotVenue">${optionList(LAB_VENUES)}</select></label>
          <label>Short venue<select name="shortVenue">${optionList(LAB_VENUES)}</select></label>
          <label>Spot quantity<input name="spot" inputmode="decimal" required></label>
          <label>Short quantity<input name="short" inputmode="decimal" required></label>
          <label>Target short per spot<input name="target" inputmode="decimal" required></label>
          <div class="lab-actions">
            <button class="accent" type="submit">Save hedge</button>
            <button class="outline" id="lab-new" type="button">New hedge</button>
          </div>
        </form>
        <div class="lab-result">
          <dl>
            <div><dt>Directional exposure</dt><dd id="lab-net"></dd></div>
            <div><dt>Target short</dt><dd id="lab-target"></dd></div>
            <div><dt>Short minus target</dt><dd id="lab-drift"></dd></div>
            <div><dt>Ratio match</dt><dd id="lab-match"></dd></div>
          </dl>
          <div class="lab-actions">
            <button class="outline" id="lab-preview" type="button">Preview paper spot sale</button>
            <button class="outline" id="lab-share" type="button">Copy scenario link</button>
          </div>
          <div class="lab-ticket" id="lab-ticket" hidden>
            <p id="lab-preview-terms"></p>
            <div class="lab-actions"><button class="outline" id="lab-cancel" type="button">Cancel</button><button class="accent" id="lab-confirm" type="button">Confirm paper sale</button></div>
          </div>
        </div>
      </div>
      <p id="lab-message" class="lab-message" role="status"></p>
      <ul id="lab-portfolio" class="lab-portfolio" aria-label="Saved paper hedges"></ul>
    </details>`;
  root.querySelector('#proof')!.before(section);
  const el = <T extends HTMLElement = HTMLElement>(id: string) => section.querySelector<T>('#' + id)!;
  const details = section.querySelector('details')!;
  const form = el<HTMLFormElement>('lab-form');
  const writeMessage = (message: string) => { el('lab-message').textContent = message; };
  const portfolio = getPortfolio();
  let activeId: string | null = null;
  let ticket: PaperSpotRepair | null = null;
  const read = () => labHedge(Object.fromEntries(new FormData(form)));
  function populate(hedge: LabHedge): void {
    for (const [key, value] of Object.entries(hedge)) {
      const input = form.elements.namedItem(key);
      if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement) input.value = value;
    }
    clear();
    render();
  }
  function clear(): void {
    ticket = null;
    el('lab-ticket').hidden = true;
  }
  function render(): void {
    try {
      const hedge = read();
      const result = labReading(hedge);
      el('lab-net').textContent = number(result.signedNotional, 2, true) + ' USDT';
      el('lab-target').textContent = number(result.targetShort, 4) + ' ' + hedge.asset;
      el('lab-drift').textContent = number(result.ratioDrift, 4, true) + ' ' + hedge.asset;
      el('lab-match').textContent = result.match == null ? '—' : result.match + '%';
    } catch {
      for (const field of ['lab-net', 'lab-target', 'lab-drift', 'lab-match']) el(field).textContent = '—';
    }
  }
  function save(): void {
    const hedge = read();
    if (activeId === null && portfolio.length >= 8) throw new Error('This tab can store up to eight paper hedges. Remove one to add another.');
    const existing = portfolio.find(entry => entry.id === activeId);
    if (existing) existing.hedge = hedge;
    else {
      activeId = crypto.randomUUID();
      portfolio.push({ id: activeId, hedge });
    }
    persist();
  }
  function persist(): void {
    try { sessionStorage.setItem(STORAGE, JSON.stringify(portfolio)); } catch { /* The live view still works. */ }
    renderSaved();
  }
  function renderSaved(): void {
    el('lab-portfolio').replaceChildren(...portfolio.map(item => {
      const row = document.createElement('li');
      const open = document.createElement('button');
      const remove = document.createElement('button');
      open.type = remove.type = 'button';
      open.textContent = `${item.hedge.asset} · ${item.hedge.spotVenue} ↔ ${item.hedge.shortVenue} · ${item.hedge.target}:1`;
      remove.textContent = 'Remove';
      remove.className = open.className = 'outline';
      open.addEventListener('click', () => {
        activeId = item.id;
        populate(item.hedge);
        writeMessage('Loaded the saved hedge.');
      });
      remove.addEventListener('click', () => {
        if (activeId === item.id) activeId = null;
        portfolio.splice(portfolio.indexOf(item), 1);
        persist();
        writeMessage('Removed the saved hedge.');
      });
      row.append(open, remove);
      return row;
    }));
  }
  function guarded(action: () => void): void {
    try { action(); } catch (error) { writeMessage(error instanceof Error ? error.message : 'The scenario could not be updated.'); }
  }
  form.addEventListener('input', () => { clear(); writeMessage(''); render(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    guarded(() => { save(); writeMessage('Saved to this tab’s paper portfolio.'); });
  });
  el('lab-new').addEventListener('click', () => { activeId = null; populate(initial); writeMessage('New paper hedge.'); });
  el('lab-preview').addEventListener('click', () => guarded(() => {
    ticket = previewPaperSpotSale(read());
    el('lab-preview-terms').textContent = `Sell ${ticket.qty} ${ticket.preview.asset} at the scenario price. Estimated proceeds ${number(ticket.estimatedProceeds)} USDT.`;
    el('lab-ticket').hidden = false;
    el('lab-cancel').focus();
    writeMessage('');
  }));
  el('lab-cancel').addEventListener('click', () => {
    clear();
    el('lab-preview').focus();
    writeMessage('Paper sale canceled.');
  });
  el('lab-confirm').addEventListener('click', () => guarded(() => {
    if (!ticket) return;
    const result = applyPaperSpotSale(read(), ticket);
    populate(result);
    if (activeId) save();
    writeMessage('Paper spot sale applied at the scenario price. Review the updated ratio.');
  }));
  el('lab-share').addEventListener('click', () => guarded(() => {
    const link = new URL(location.href);
    link.hash = 'lab=' + encodeURIComponent(JSON.stringify(read()));
    void navigator.clipboard.writeText(link.toString()).then(() => writeMessage('Paper scenario link copied.'))
      .catch(() => writeMessage('Clipboard unavailable in this browser.'));
  }));
  populate(initial);
  renderSaved();
  const fragment = new URLSearchParams(location.hash.slice(1)).get('lab');
  if (fragment && fragment.length <= 700) guarded(() => {
    populate(labHedge(JSON.parse(fragment)));
    details.open = true;
    writeMessage('Shared paper scenario loaded.');
    section.scrollIntoView();
  });
}

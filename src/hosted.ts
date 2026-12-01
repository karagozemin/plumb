import { btc, number } from './format.ts';
import type { LensController } from './lens.ts';

type Control = 'break' | 'tap' | 'swipe' | 'back' | 'reset';
interface Step {
  title: string;
  description: string;
  primary?: [Control, string];
  secondary?: [Control, string];
}

const guideSteps: Record<string, Step> = {
  'execution-SUBMITTING': { title: 'Sending your paper order…', description: 'Your approval is recorded. The simulator is waiting for the order acknowledgement.' },
  'execution-ACCEPTED': { title: 'Checking the paper fill…', description: 'The paper venue accepted the order. PLUMB checks the fill against fresh spot and short balances.' },
  monitor: { title: 'Start with a balanced hedge.', description: 'You hold 0.100 BTC and an equal short. Sell 0.040 paper BTC to see what your glasses pick up.', primary: ['break', 'Sell 0.040 paper BTC'] },
  'risk-radar': { title: 'Start with a balanced portfolio.', description: 'Risk Radar is calm. Sell 0.040 paper BTC to reveal hidden directional exposure.', primary: ['break', 'Sell 0.040 paper BTC'] },
  sampling: { title: 'Checking both positions…', description: 'The monitor is comparing the latest paper balances.' },
  alert: { title: 'Your hedge just drifted.', description: 'Your spot balance fell. The short stayed the same. Open the alert to inspect the difference.', primary: ['tap', 'Inspect the alert'] },
  detail: { title: 'The short is too large.', description: 'Preview the exact buy that would reduce the short to match the remaining spot balance.', primary: ['tap', 'Preview the repair'], secondary: ['back', 'Back to alert'] },
  preview: { title: 'Review the proposed buy.', description: 'Check the quantity and expected exposure in the lens before continuing to approval.', primary: ['tap', 'Review approval'], secondary: ['back', 'Cancel preview'] },
  confirm: { title: 'Choose whether to proceed.', description: 'Cancel is selected in the glasses. Select confirm to arm this paper order.', primary: ['swipe', 'Select confirm'], secondary: ['tap', 'Cancel repair'] },
  armed: { title: 'Ready to submit?', description: 'Submit the displayed reduce-only buy before the approval expires, or cancel and return to the hedge.', primary: ['tap', 'Submit paper repair'], secondary: ['back', 'Cancel repair'] },
  verified: { title: 'Your hedge is balanced again.', description: 'The paper fill and refreshed positions agree. Open the receipt to see what was approved and filled.', primary: ['tap', 'Open fill receipt'] },
  receipt: { title: 'Repair receipt', description: 'Compare the approved quantity, actual paper fill and refreshed net exposure in the receipt below.', primary: ['reset', 'Run the demo again'], secondary: ['tap', 'Return to monitor'] },
};

export function installHostedControls(root: HTMLElement, lens: LensController): void {
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const steps = [...root.querySelectorAll<HTMLElement>('.session-progress li')];
  const panel = find('#scenario');
  const heading = find('#scenario-heading');
  const guide = find('#scenario-guide');
  const actions = find('#scenario .actions');
  const controls = new Map<Control, HTMLButtonElement>();
  for (const id of ['break', 'tap', 'swipe', 'back', 'reset'] as const) {
    const button = find<HTMLButtonElement>('#' + id);
    controls.set(id, button);
    actions.append(button);
  }
  find('.gestures').remove();
  panel.prepend(find('#scenario .section-head .eyebrow'));
  const lensSection = find('.lens-section');
  const lensShell = find('.lens-shell');
  const deck = document.createElement('div');
  deck.className = 'command-deck';
  find('.dashboard').prepend(deck);
  deck.append(lensSection, panel);
  const keyHelp = document.createElement('details');
  keyHelp.innerHTML = '<summary>Glasses keyboard controls</summary><p>Focus the lens. Enter taps, the arrow keys swipe, and Escape goes back.</p>';
  lensSection.append(keyHelp);
  const feed = document.createElement('div');
  feed.className = 'action-feedback';
  feed.setAttribute('role', 'status');
  panel.insertBefore(feed, actions);
  const receipt = document.createElement('dl');
  receipt.className = 'inline-receipt';
  receipt.hidden = true;
  receipt.innerHTML = '<div><dt>Paper fill</dt><dd></dd></div><div><dt>Remaining net</dt><dd></dd></div>';
  panel.insertBefore(receipt, actions);
  let keyboardAction = false;
  lensShell.tabIndex = 0;
  lensShell.setAttribute('aria-label', 'Glasses preview. Enter to tap. Up and Down to swipe. Escape to go back.');
  lensShell.addEventListener('keydown', event => {
    if (event.repeat) return;
    switch (event.key) {
      case 'Enter':
      case ' ': event.preventDefault(); void lens.input('tap'); break;
      case 'Escape': event.preventDefault(); void lens.input('back'); break;
      case 'ArrowUp': event.preventDefault(); void lens.input('up'); break;
      case 'ArrowDown': event.preventDefault(); void lens.input('down'); break;
    }
  });

  // Keep a double click from accepting a second, newly displayed decision.
  actions.addEventListener('click', event => {
    if (event.detail > 1) {
      event.stopImmediatePropagation();
      return;
    }
    keyboardAction = event.detail === 0 && actions.contains(document.activeElement);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const button = (event.target as HTMLElement).closest('button');
      if (button) {
        const ring = document.createElement('span');
        ring.className = 'press-ring';
        ring.style.left = button.offsetLeft + 'px';
        ring.style.top = button.offsetTop + 'px';
        ring.style.width = button.offsetWidth + 'px';
        ring.style.height = button.offsetHeight + 'px';
        actions.append(ring);
        const pulse = ring.animate([{ transform: 'scale(.96)', opacity: .95 }, { transform: 'scale(1.08)', opacity: 0 }], { duration: 310 });
        pulse.onfinish = () => ring.remove();
      }
    }
  }, true);
  const setText = (node: HTMLElement, value: string) => {
    if (node.textContent !== value) node.textContent = value;
  };
  let previousScreen = '';
  function render() {
    const frame = lens.frame();
    const screen = frame.code;
    const status = lens.status;
    const current = status.execution?.state === 'VERIFIED' ? 3
      : ['preview', 'confirm', 'armed'].includes(screen) || lens.pending && status.risk.state === 'SHORT_EXCESS' ? 2
      : status.risk.state === 'SHORT_EXCESS' ? 1 : 0;
    for (const [index, step] of steps.entries()) {
      step.dataset.state = index < current ? 'done' : index === current ? 'current' : 'upcoming';
      if (index === current) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    }
    const isWorking = lens.pending || screen === 'sampling';
    const finished = status.execution;
    receipt.hidden = screen !== 'receipt' || !finished;
    if (!receipt.hidden && finished) {
      const [fill, remaining] = receipt.querySelectorAll('dd');
      setText(fill!, btc(finished.filledQty) + ' BTC');
      setText(remaining!, number(finished.afterRisk?.netUsdt, 2) + ' USDT');
    }
    const initial = (screen === 'monitor' || screen === 'risk-radar') && !status.execution;
    let entry = guideSteps[screen];
    if (screen === 'busy' && frame.title === 'CHANGING PAPER ACCOUNT') {
      entry = { title: 'Updating the paper account…', description: 'Reading the spot and short positions after the change.' };
    } else if (screen === 'busy' && frame.title === 'CHECKING REPAIR') {
      entry = { title: 'Preparing the repair…', description: 'Checking the current positions and the size of the reduce-only buy.' };
    } else if (screen === 'detail' && status.risk.state !== 'SHORT_EXCESS') {
      entry = { title: 'Both positions match.', description: 'Return to the monitor to continue the scenario.', primary: ['back', 'Return to monitor'] };
    } else if (screen === 'monitor' && status.execution) {
      entry = { title: 'This session is complete.', description: 'Start again from equal spot and short positions.', primary: ['reset', 'Run the demo again'] };
    } else if (screen === 'scenario') {
      entry = { title: 'Choose a paper scenario.', description: frame.primary, primary: ['tap', 'Apply selection'], secondary: ['swipe', 'Change selection'] };
    }
    if (!entry) entry = { title: frame.title, description: lens.notice || frame.primary,
      secondary: isWorking || status.connection !== 'FRESH' ? undefined : ['reset', 'Reset paper session'] };
    deck.dataset.phase = screen;
    panel.dataset.stage = String(current);
    panel.setAttribute('aria-busy', String(isWorking));
    setText(heading, entry.title);
    setText(guide, entry.description);
    setText(feed, screen === 'execution-SUBMITTING' ? 'Approval recorded' : screen === 'execution-ACCEPTED' ? 'Paper order accepted'
      : isWorking ? frame.title : screen === 'alert' ? 'Spot sale detected' : screen === 'armed' ? 'Confirmation selected'
      : screen === 'verified' || screen === 'receipt' ? 'Fill verified' : screen === 'preview' ? 'Repair calculated' : initial ? 'Paper account ready' : 'Paper session');
    for (const [id, button] of controls) {
      const action = entry.primary?.[0] === id ? entry.primary : entry.secondary?.[0] === id ? entry.secondary : null;
      button.hidden = !action;
      button.className = action === entry.primary && action ? 'command-primary' : 'command-secondary';
      if (action) setText(button, action[1]);
    }
    if (previousScreen !== screen && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const element of [heading, guide, feed]) {
        element.animate([{ opacity: .55, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }],
          { duration: 230, easing: 'ease-out' });
      }
    }
    if (keyboardAction && !isWorking && (document.activeElement === document.body || actions.contains(document.activeElement))) {
      const next = screen === 'confirm' || screen === 'armed' ? entry.secondary : entry.primary;
      if (next) controls.get(next[0])?.focus({ preventScroll: true });
      keyboardAction = false;
    }
    previousScreen = screen;
  }
  lens.subscribe(render);
  render();
}

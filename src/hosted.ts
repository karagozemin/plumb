import type { LensController } from './lens.ts';

const guidance: Readonly<Record<string, string>> = {
  monitor: 'Sell 0.040 BTC in the paper account. The short and reference price stay unchanged.',
  sampling: 'PLUMB is checking the hedge quantities.',
  alert: 'Review the hedge on the G2 display to see which leg changed.',
  detail: 'Select Preview repair on the G2 display to see the exact corrective amount.',
  preview: 'Review the reduce-only buy and its estimated effect on net exposure.',
  confirm: 'Cancel is selected. Choose Select confirm to approve the displayed quantity.',
  armed: 'Select Submit repair before the approval expires.',
  verified: 'The paper fill and refreshed balances agree. Open the receipt below the hedge legs.',
  receipt: 'Compare the approved quantity, the paper fill, and the refreshed hedge.',
};

export function installHostedControls(root: HTMLElement, lens: LensController): void {
  const steps = [...root.querySelectorAll<HTMLElement>('.session-progress li')];
  const panel = root.querySelector<HTMLElement>('#scenario')!;
  const guide = root.querySelector<HTMLElement>('#scenario-guide')!;
  const tap = root.querySelector<HTMLButtonElement>('#tap')!;
  const lensShell = root.querySelector<HTMLElement>('.lens-shell')!;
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
  lens.subscribe(() => {
    const screen = lens.frame().code;
    const status = lens.status;
    const current = status.execution?.state === 'VERIFIED' ? 3
      : ['preview', 'confirm', 'armed'].includes(screen) || lens.pending && status.risk.state === 'SHORT_EXCESS' ? 2
      : status.risk.state === 'SHORT_EXCESS' ? 1 : 0;
    for (const [index, step] of steps.entries()) {
      step.dataset.state = index < current ? 'done' : index === current ? 'current' : 'upcoming';
      if (index === current) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    }
    panel.dataset.stage = String(current);
    const nextGuide = guidance[screen] ?? (lens.pending ? 'Waiting for the paper account.' : 'Follow the message on the G2 display.');
    if (guide.textContent !== nextGuide) guide.textContent = nextGuide;
    if (screen === 'detail' && status.risk.state === 'SHORT_EXCESS') tap.textContent = 'Preview repair';
    if (screen === 'verified') tap.textContent = 'View receipt';
    if (screen === 'receipt') tap.textContent = 'Return to monitor';
  });
}

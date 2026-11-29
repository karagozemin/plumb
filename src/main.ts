import './style.css';
import { embeddedPaper, RemoteClient } from './client.ts';
import { mountCompanion } from './companion.ts';
import { connectGlasses } from './glasses.ts';
import { LensController } from './lens.ts';

const remote = import.meta.env.MODE === 'package' ? null : new RemoteClient();
const api = remote ?? embeddedPaper();
const lens = new LensController(api, () => window.dispatchEvent(new Event('plumb:exit')));
const app = document.querySelector<HTMLElement>('#app')!;
const companion = mountCompanion(app, lens, remote);
lens.start();

let dispose: (() => void) | null = null;
void connectGlasses(lens, companion.setBridgeReady).then(stop => { dispose = stop; }).catch(() => companion.setBridgeReady(false));
window.addEventListener('pagehide', () => {
  dispose?.();
  lens.stop();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) lens.start();
});

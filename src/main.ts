import './style.css';
import './optics.css';
import { installExhibition } from './exhibition.ts';
import { embeddedPaper, RemoteClient } from './client.ts';
import { mountCompanion } from './companion.ts';
import { connectGlasses } from './glasses.ts';
import { LensController } from './lens.ts';
import { installHostedControls } from './hosted.ts';
import { installLab } from './lab.ts';
import { installPaperQueries } from './paper-queries.ts';
import { installV3Judge } from './v3-judge.ts';

const hosted = import.meta.env.MODE === 'hosted';
const remote = import.meta.env.MODE === 'package' || hosted ? null : new RemoteClient();
const api = remote ?? embeddedPaper(hosted);
const lens = new LensController(api, () => window.dispatchEvent(new Event('plumb:exit')));
const app = document.querySelector<HTMLElement>('#app')!;
const companion = mountCompanion(app, lens, remote, hosted);
if (hosted) {
  installHostedControls(app, lens);
  installLab(app);
  installPaperQueries(app, lens);
  installV3Judge(app);
  installExhibition(app, lens);
}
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

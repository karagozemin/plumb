import { btc, number, percent } from './format.ts';
import type { LensController } from './lens.ts';
import type { HedgeStatus } from '../shared/types.ts';

type LocalRecognition = EventTarget & {
  processLocally: boolean;
  lang: string;
  start(): void;
  abort(): void;
};
type RecognitionEvent = Event & { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type LocalRecognitionConstructor = (new () => LocalRecognition) & {
  available?(options: { langs: string[]; processLocally: true }): Promise<string>;
  install?(options: { langs: string[] }): Promise<boolean>;
};

export async function ensureOnDeviceSpeech(Speech: LocalRecognitionConstructor): Promise<boolean> {
  if (typeof Speech.available !== 'function') return true;
  const options = { langs: ['en-US'], processLocally: true as const };
  const before = await Speech.available(options);
  if (before === 'available') return true;
  if (before !== 'downloadable' || typeof Speech.install !== 'function') return false;
  if (!await Speech.install({ langs: options.langs })) return false;
  return await Speech.available(options) === 'available';
}

export function answerPaperQuestion(question: string, status: HedgeStatus): string {
  const safe = question.trim().toLowerCase().replace(/[?.!]$/, '');
  if (status.mode !== 'paper' || status.connection !== 'FRESH' || !status.snapshot) return 'Fresh paper hedge data is unavailable.';
  if (/^(positions|hedge legs|what are my positions)$/.test(safe)) {
    return `Paper spot is ${btc(status.snapshot.spotQty)} BTC. The short is ${btc(status.snapshot.shortQty)} BTC.`;
  }
  if (/^(match|hedge match|what is the hedge match)$/.test(safe)) {
    return `The paper hedge is ${percent(status.risk.matchedPct)} matched.`;
  }
  if (/^(risk|net exposure|what is my net exposure)$/.test(safe)) {
    return `Paper net exposure is ${number(status.risk.netUsdt, 2, true)} USDT, or ${btc(status.risk.netBtc, true)} BTC.`;
  }
  return 'Ask for net exposure, hedge match or positions.';
}

export function installPaperQueries(root: HTMLElement, lens: LensController): void {
  const node = document.createElement('details');
  node.className = 'paper-queries';
  node.innerHTML = `<summary>Ask about this hedge</summary>
    <p>Ask for net exposure, hedge match, or positions.</p>
    <form class="query-form"><input type="text" maxlength="60" aria-label="Hedge question" placeholder="Net exposure" required>
    <button type="submit" class="outline">Ask</button><button type="button" class="outline" id="paper-voice" hidden>Use microphone</button></form>
    <output role="status" aria-live="polite"></output>`;
  root.querySelector('#scenario')!.append(node);
  const form = node.querySelector('form')!;
  const input = node.querySelector('input')!;
  const output = node.querySelector('output')!;
  const mic = node.querySelector<HTMLButtonElement>('#paper-voice')!;
  form.addEventListener('submit', event => {
    event.preventDefault();
    output.textContent = answerPaperQuestion(input.value, lens.status);
  });
  const scope = window as Window & {
    SpeechRecognition?: LocalRecognitionConstructor;
    webkitSpeechRecognition?: LocalRecognitionConstructor;
  };
  const Speech = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  if (!Speech) return;
  const recognition = new Speech();
  if (!('processLocally' in recognition)) return;
  recognition.lang = 'en-US';
  recognition.processLocally = true;
  mic.hidden = false;
  recognition.addEventListener('result', event => {
    const phrase = (event as RecognitionEvent).results[0]?.[0]?.transcript;
    if (phrase) {
      input.value = phrase.slice(0, 60);
      output.textContent = answerPaperQuestion(phrase, lens.status);
      void lens.browserVoice(phrase);
    }
  });
  recognition.addEventListener('error', () => {
    output.textContent = 'On-device speech is unavailable. Type one of the supported questions.';
  });
  recognition.addEventListener('end', () => {
    mic.disabled = false;
    if (output.textContent === 'Listening on this device…') output.textContent = 'No question captured.';
  });
  mic.addEventListener('click', async () => {
    try {
      mic.disabled = true;
      output.textContent = 'Checking the on-device English speech model…';
      if (!await ensureOnDeviceSpeech(Speech)) {
        output.textContent = 'On-device English speech is unavailable. Type one of the supported questions.';
        mic.disabled = false;
        return;
      }
      recognition.start();
      output.textContent = 'Listening on this device…';
    } catch {
      output.textContent = 'On-device speech is unavailable. Type one of the supported questions.';
      mic.disabled = false;
    }
  });
  window.addEventListener('pagehide', () => recognition.abort());
}

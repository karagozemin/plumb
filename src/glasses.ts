import {
  CreateStartUpPageContainer, DeviceModel, OsEventTypeList, StartUpPageCreateResult,
  TextContainerProperty, TextContainerUpgrade, waitForEvenAppBridge, AudioInputSource,
} from '@evenrealities/even_hub_sdk';
import type { EvenHubEvent } from '@evenrealities/even_hub_sdk';
import type { Gesture, LensController, LensFrame } from './lens.ts';
import { G2VoiceSession } from './g2-voice.ts';
import type { VoiceInputSource } from '../shared/voice.ts';

const BANDS = [
  { name: 'mode', y: 22, height: 35, color: 2 },
  { name: 'title', y: 68, height: 39, color: 4 },
  { name: 'primary', y: 114, height: 39, color: 4 },
  { name: 'secondary', y: 157, height: 39, color: 3 },
  { name: 'footer', y: 220, height: 42, color: 2 },
] as const;

type Envelope = { eventType?: OsEventTypeList };
const E = OsEventTypeList;

function eventType(event?: Envelope): OsEventTypeList | undefined {
  return event ? event.eventType ?? E.CLICK_EVENT : undefined;
}

function eventTypes(event: EvenHubEvent): Array<OsEventTypeList | undefined> {
  return [eventType(event.sysEvent), eventType(event.textEvent), eventType(event.listEvent)];
}

export function voiceGestureOf(event: EvenHubEvent): 'start' | 'stop' | null {
  const types = eventTypes(event);
  if (types.includes(E.LONG_PRESS_EVENT)) return 'start';
  if (types.includes(E.LONG_PRESS_RELEASE_EVENT)) return 'stop';
  return null;
}

export function gestureOf(event: EvenHubEvent): Gesture | null {
  const types = eventTypes(event);
  if (types.includes(E.DOUBLE_CLICK_EVENT)) return 'back';
  if (types.includes(E.SCROLL_TOP_EVENT)) return 'up';
  if (types.includes(E.SCROLL_BOTTOM_EVENT)) return 'down';
  if (types.includes(E.LONG_PRESS_EVENT)) return 'long';
  if (types.includes(E.CLICK_EVENT)) return 'tap';
  return null;
}

function line(frame: LensFrame, key: typeof BANDS[number]['name']): string {
  return frame[key].replaceAll('−', '-').replaceAll('—', '-').replaceAll('…', '...') || ' ';
}

export async function connectGlasses(lens: LensController, connected: (ready: boolean) => void): Promise<() => void> {
  const bridge = await waitForEvenAppBridge();
  const initial = lens.frame();
  const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer({
    containerTotalNum: BANDS.length,
    textObject: BANDS.map((band, index) => new TextContainerProperty({
      xPosition: 36, yPosition: band.y, width: 504, height: band.height,
      paddingLength: 2, borderWidth: 0, borderColor: 0, containerID: index + 1,
      containerName: band.name, isEventCapture: band.name === 'primary' ? 1 : 0,
      content: line(initial, band.name), textColor: band.color,
    })),
  }));
  if (result !== StartUpPageCreateResult.success) throw new Error('Even Hub could not create the display page.');

  let shown: LensFrame | null = initial;
  let desired: LensFrame | null = null;
  let updating = false;
  let active = true;
  let disposed = false;
  let deviceSerial = '';
  const previous = BANDS.map(band => line(initial, band.name));
  const configuredSource = new URLSearchParams(location.search).get('audioSource');
  const voiceSource: VoiceInputSource = configuredSource === 'g2' && import.meta.env.MODE === 'package'
    ? 'G2_MIC' : import.meta.env.MODE === 'package' ? 'EVEN_HUB_AUDIO_UNVERIFIED' : 'SIMULATOR_MIC';
  const voice = new G2VoiceSession(open => bridge.audioControl(open, AudioInputSource.Glasses), {
    listening: source => lens.voiceListening(source),
    transcribing: source => lens.voiceTranscribing(source),
    complete: (pcm, source) => lens.capturedVoice(pcm, source),
    failed: message => lens.voiceFailed(message),
  });

  async function flush(): Promise<void> {
    if (updating || disposed || !active) return;
    updating = true;
    try {
      while (desired && !disposed && active) {
        const frame = desired;
        desired = null;
        let complete = true;
        for (const [index, band] of BANDS.entries()) {
          if (!active || disposed) { complete = false; break; }
          const content = line(frame, band.name);
          if (previous[index] === content) continue;
          const success = await bridge.textContainerUpgrade(new TextContainerUpgrade({
            containerID: index + 1, containerName: band.name, content, textColor: band.color,
          }));
          if (!success) { complete = false; break; }
          previous[index] = content;
        }
        shown = complete ? frame : null;
        if (!complete) break;
      }
    } finally {
      updating = false;
    }
  }

  function render(): void {
    desired = lens.frame();
    void flush().catch(() => { shown = null; });
  }

  const unsubscribe = lens.subscribe(render);
  const unsubscribeStatus = bridge.onDeviceStatusChanged(status => {
    if (deviceSerial && status.sn === deviceSerial) {
      if (status.isConnected()) previous.fill('');
      lens.setDeviceOnline(status.isConnected());
    }
  });
  void bridge.getDeviceInfo().then(device => {
    if (device && DeviceModel.isGlasses(device.model)) {
      deviceSerial = device.sn;
      if (!device.status.isNone()) lens.setDeviceOnline(device.status.isConnected());
    }
  }).catch(() => undefined);

  const unsubscribeEvent = bridge.onEvenHubEvent(event => {
    if (event.audioEvent) voice.append(event.audioEvent.audioPcm);
    const type = eventType(event.sysEvent);
    if (type === E.SYSTEM_EXIT_EVENT || type === E.ABNORMAL_EXIT_EVENT) {
      dispose();
      return;
    }
    if (type === E.FOREGROUND_EXIT_EVENT) {
      voice.cancel('Voice input cancelled while the app is in the background.');
      active = false;
      lens.stop();
      lens.setDeviceOnline(false);
      return;
    }
    if (type === E.FOREGROUND_ENTER_EVENT) {
      active = true;
      previous.fill('');
      lens.setDeviceOnline(true);
      lens.start();
      render();
      return;
    }
    if (!active || shown?.code !== lens.frame().code) return;
    const voiceGesture = voiceGestureOf(event);
    if (voiceGesture === 'start') { void voice.start(voiceSource); return; }
    if (voiceGesture === 'stop') { void voice.stop(); return; }
    const gesture = gestureOf(event);
    if (gesture) void lens.input(gesture);
  });

  const exit = () => { void bridge.shutDownPageContainer(1).catch(() => undefined); };
  window.addEventListener('plumb:exit', exit);
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    unsubscribeStatus();
    unsubscribeEvent();
    voice.cancel('Voice input closed.');
    lens.stop();
    window.removeEventListener('plumb:exit', exit);
    connected(false);
  }

  connected(true);
  console.info('[plumb] Even Hub display ready');
  render();
  return dispose;
}

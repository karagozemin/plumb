import { PaperVenue } from '../shared/paper.ts';
import { RepairService } from '../shared/repair.ts';
import { PAIR, PlumbError } from '../shared/types.ts';
import type { Execution, HedgeStatus, Mode, Ticket } from '../shared/types.ts';
import type { KeyValueStore } from '../shared/adapter.ts';
import type { PortfolioPayload } from '../shared/portfolio.ts';
import type { HedgeAssignment } from '../shared/registry.ts';
import type { RiskEvent } from '../shared/events.ts';
import type { V2RepairPreview } from '../shared/v2-repair.ts';
import type { V2ExecutionRecord } from '../shared/v2-execution.ts';

export interface AppClient {
  readonly mode: Mode;
  status(): Promise<HedgeStatus>;
  preview(): Promise<Ticket>;
  confirm(id: string): Promise<Execution>;
  cancel(id: string): Promise<void>;
  scenario(action: 'break' | 'reset'): Promise<void>;
  register(): Promise<HedgeStatus>;
  history?(): Promise<Execution[]>;
  portfolio?(): Promise<PortfolioPayload>;
  hedges?(): Promise<HedgeAssignment[]>;
  registerHedge?(input: {
    id: string; pairId: HedgeAssignment['pairId']; targetRatio: string; toleranceQty: string;
    driftThresholdQty: string; reservedSpotQty: string; ownsBothLegs: true;
  }): Promise<HedgeAssignment>;
  events?(): Promise<RiskEvent[]>;
  eventsCsv?(): Promise<string>;
  previewV2?(input: { assignmentId: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT'; maxBookAgeMs: number; maxSlippageBps: string;
    maxFeeBps: string; maxNotionalUsdt: string }): Promise<V2RepairPreview>;
  confirmV2?(previewId: string): Promise<V2ExecutionRecord>;
  executionV2?(id: string): Promise<V2ExecutionRecord>;
}

export const modeLabel = (mode: Mode) => mode === 'paper' ? 'PAPER DEMO' : 'BYBIT DEMO';

function sessionGet(key: string): string {
  try { return sessionStorage.getItem(key) ?? ''; } catch { return ''; }
}

function sessionSet(key: string, value: string): void {
  try { sessionStorage.setItem(key, value); } catch { /* Some host webviews disable storage. */ }
}

async function request<T>(path: string, body?: object, token?: string): Promise<T> {
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (body) headers.set('Content-Type', 'application/json');
  const response = await fetch('./api/' + path, {
    method: body ? 'POST' : 'GET', headers, cache: 'no-store',
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(6_000), redirect: 'error',
  });
  if (!response.ok) {
    const issue = await response.json().catch(() => ({})) as { code?: string; message?: string };
    throw new PlumbError(issue.code ?? 'CONNECTION_ERROR', issue.message ?? 'Connection unavailable.', response.status);
  }
  return response.json() as Promise<T>;
}

async function requestText(path: string, token: string): Promise<string> {
  const response = await fetch('./api/' + path, {
    headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(6_000), redirect: 'error',
  });
  if (!response.ok) {
    const issue = await response.json().catch(() => ({})) as { code?: string; message?: string };
    throw new PlumbError(issue.code ?? 'CONNECTION_ERROR', issue.message ?? 'Connection unavailable.', response.status);
  }
  return response.text();
}

export class RemoteClient implements AppClient {
  private current: Mode = 'paper';
  private paperId = '';
  private demoToken = sessionGet('plumb-demo-auth');
  private issuing: Promise<string> | null = null;

  constructor() {
    const fragment = new URLSearchParams(location.hash.slice(1));
    this.current = fragment.get('mode') === 'demo' || (!fragment.has('paper') && sessionGet('plumb-mode') === 'demo') ? 'demo' : 'paper';
    this.paperId = fragment.get('paper') || sessionGet('plumb-paper-session');
    if (this.paperId) sessionSet('plumb-paper-session', this.paperId);
    // The paper-only pairing code should not persist in navigation history.
    if (fragment.has('paper')) {
      sessionSet('plumb-mode', 'paper');
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  get mode(): Mode { return this.current; }

  switch(mode: Mode): void {
    this.current = mode;
    sessionSet('plumb-mode', mode);
  }

  unlock(token: string): void {
    this.demoToken = token;
    sessionSet('plumb-demo-auth', token);
  }

  lock(): void {
    this.unlock('');
  }

  modes() {
    return request<{ demoConfigured: boolean; demoReason: string | null }>('modes');
  }

  async paperUrl(): Promise<string> {
    const url = new URL(location.pathname, location.origin);
    url.hash = new URLSearchParams({ paper: await this.ensurePaper() }).toString();
    return url.toString();
  }

  private ensurePaper(): Promise<string> {
    if (this.paperId) return Promise.resolve(this.paperId);
    this.issuing ??= request<{ id: string }>('paper/session', {}).then(({ id }) => {
      sessionSet('plumb-paper-session', id);
      this.paperId = id;
      return id;
    }).finally(() => { this.issuing = null; });
    return this.issuing;
  }

  private async send<T>(path: string, body?: object): Promise<T> {
    const mode = this.current;
    const token = mode === 'paper' ? await this.ensurePaper() : this.demoToken;
    try {
      return await request<T>(mode + '/' + path, body, token);
    } catch (error) {
      if (mode === 'paper' && path === 'status' && error instanceof PlumbError && error.status === 401 && token === this.paperId) {
        this.paperId = '';
        sessionSet('plumb-paper-session', '');
        return request<T>('paper/status', undefined, await this.ensurePaper());
      }
      throw error;
    }
  }

  status() { return this.send<HedgeStatus>('status'); }
  preview() { return this.send<Ticket>('repair/preview', { pairId: PAIR }); }
  confirm(id: string) { return this.send<Execution>('repair/confirm', { ticketId: id, approve: true }); }
  async cancel(id: string) { await this.send('repair/cancel', { ticketId: id }); }
  async scenario(action: 'break' | 'reset') {
    if (this.mode !== 'paper') throw new PlumbError('MODE_MISMATCH', 'Open Judge Mode to use the scenario.');
    await this.send('scenario', { action });
  }
  register() { return this.send<HedgeStatus>('pair', { pairId: PAIR, ownsBothLegs: true }); }
  history() { return this.send<Execution[]>('history'); }
  portfolio() { return this.send<PortfolioPayload>('v2/portfolio'); }
  hedges() { return this.send<HedgeAssignment[]>('v2/hedges'); }
  registerHedge(input: {
    id: string; pairId: HedgeAssignment['pairId']; targetRatio: string; toleranceQty: string;
    driftThresholdQty: string; reservedSpotQty: string; ownsBothLegs: true;
  }) { return this.send<HedgeAssignment>('v2/hedges', input); }
  events() { return this.send<RiskEvent[]>('v2/events'); }
  eventsCsv() {
    if (this.current !== 'demo' || !this.demoToken) return Promise.reject(new PlumbError('UNAUTHORIZED', 'Unlock the Demo session.', 401));
    return requestText('demo/v2/events.csv', this.demoToken);
  }
  previewV2(input: { assignmentId: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT'; maxBookAgeMs: number; maxSlippageBps: string;
    maxFeeBps: string; maxNotionalUsdt: string }) { return this.send<V2RepairPreview>('v2/repair/preview', input); }
  confirmV2(previewId: string) { return this.send<V2ExecutionRecord>('v2/repair/confirm', { previewId, approve: true }); }
  executionV2(id: string) { return this.send<V2ExecutionRecord>('v2/execution/' + id); }
}

export function embeddedPaper(hosted = false): AppClient {
  const values = new Map<string, string>();
  const prefix = 'plumb-offline-v1:';
  let storage: Storage | null = null;
  try {
    storage = hosted ? window.sessionStorage : window.localStorage;
    storage.setItem(prefix + 'available', 'yes');
    storage.removeItem(prefix + 'available');
  } catch { storage = null; }
  const store: KeyValueStore = {
    get<T>(key: string): T | null {
      const value = storage ? storage.getItem(prefix + key) : values.get(key);
      return value ? JSON.parse(value) as T : null;
    },
    set<T>(key: string, value: T): void {
      const data = JSON.stringify(value);
      if (storage) storage.setItem(prefix + key, data);
      else values.set(key, data);
    },
  };
  const venue = new PaperVenue(store);
  // Pace delivery of successful local replies. The venue records the order immediately,
  // and the service still checks its evidence and a fresh snapshot before verification.
  async function paperReply<T>(work: Promise<T>, minimumMs: number): Promise<T> {
    const [result] = await Promise.all([work, new Promise<void>(resolve => setTimeout(resolve, minimumMs))]);
    return result;
  }
  const adapter = hosted ? {
    mode: venue.mode,
    read: () => venue.read(),
    submit: (qty: string, linkId: string) => paperReply(venue.submit(qty, linkId), 650),
    evidence: (linkId: string) => paperReply(venue.evidence(linkId), 1350),
  } : venue;
  const service = new RepairService(adapter, store, { tolerance: '0', cap: '5000', writable: true });
  return {
    mode: 'paper',
    status: () => service.status(),
    preview: () => hosted ? paperReply(service.preview(PAIR), 420) : service.preview(PAIR),
    confirm: id => service.confirm(id),
    cancel: id => service.cancel(id),
    scenario: action => {
      const update = service.changePaper(() => venue.scenario(action));
      return hosted ? paperReply(update, 380) : update;
    },
    register: () => service.status(),
    history: async () => service.recentExecutions(),
  };
}

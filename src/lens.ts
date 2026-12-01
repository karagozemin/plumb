import { blankRisk } from '../shared/hedge.ts';
import { PlumbError, STALE_MS, unresolved } from '../shared/types.ts';
import type { HedgeStatus, Mode, Ticket } from '../shared/types.ts';
import type { AppClient } from './client.ts';
import { currentPortfolio, hedgeReady } from '../shared/portfolio.ts';
import type { AssignedHedgeRisk, PortfolioPayload } from '../shared/portfolio.ts';
import type { V2RepairPreview } from '../shared/v2-repair.ts';
import type { V2ExecutionRecord } from '../shared/v2-execution.ts';
import { modeLabel } from './client.ts';
import { age, btc, compact, percent } from './format.ts';
import { voiceCommand } from '../shared/voice.ts';
import type { VoiceCommand, VoiceInputSource, VoiceIntent } from '../shared/voice.ts';
import type { V3RiskPayload, V3RiskReport } from '../shared/v3-risk.ts';
import { D } from '../shared/hedge.ts';

export type Gesture = 'tap' | 'up' | 'down' | 'back' | 'long';
type Page = 'home' | 'detail' | 'radar-detail' | 'v2-preview' | 'v2-confirm' | 'v2-receipt' |
  'preview' | 'confirm' | 'receipt' | 'scenario';
export interface LensFrame {
  code: string;
  title: string;
  primary: string;
  secondary: string;
  footer: string;
  mode: string;
}

function fallback(mode: Mode): HedgeStatus {
  return {
    mode, configured: false, canWrite: false, registered: false, connection: 'CONNECTING',
    risk: blankRisk(), snapshot: null, snapshotAgeMs: null, reason: null, repairBlock: null,
    incident: null, stable: false, execution: null, preview: null, tolerance: '0', cap: '0', serverTime: Date.now(),
  };
}

function short(text: string, length = 39): string {
  return text.length <= length ? text : text.slice(0, length - 1).trimEnd() + '…';
}

export class LensController {
  private readonly api: AppClient;
  private readonly onExit: () => void;
  private state: HedgeStatus;
  private page: Page = 'home';
  private ticket: Ticket | null = null;
  private armed = false;
  private busy = false;
  private workingLabel = '';
  private feedback = '';
  private feedbackUntil = 0;
  private request: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private clockSkew = 0;
  private readAt = Date.now();
  private tickId: ReturnType<typeof setInterval> | null = null;
  private pollId: ReturnType<typeof setInterval> | null = null;
  private deviceOnline = true;
  private generation = 0;
  private resultSeen: string | null = null;
  private resetSelected = false;
  private portfolioState: PortfolioPayload | null = null;
  private portfolioReadAt = 0;
  private selectedHedge = 0;
  private portfolioError = '';
  private v2Preview: V2RepairPreview | null = null;
  private v2Execution: V2ExecutionRecord | null = null;
  private v2Armed = false;
  private voicePhase: 'IDLE' | 'LISTENING' | 'TRANSCRIBING' | 'RESULT' | 'ERROR' = 'IDLE';
  private voiceSource: VoiceInputSource = 'TYPED';
  private voiceMessage = '';
  private voiceTranscript = '';
  private voiceProvider = '';
  private advancedState: V3RiskPayload | null = null;
  private advancedReadAt = 0;
  private advancedError = '';

  constructor(api: AppClient, onExit: () => void) {
    this.api = api;
    this.onExit = onExit;
    this.state = fallback(api.mode);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void { this.listeners.forEach(listener => listener()); }

  start(): void {
    if (this.pollId !== null) return;
    void this.refresh();
    this.pollId = setInterval(() => { void this.refresh(); }, 1_200);
    this.tickId = setInterval(() => {
      if (this.v2Preview && !this.canReviewV2(this.v2Preview)) {
        this.discardV2Preview();
        this.emit();
      } else if (this.ticket || this.feedback || this.v2Preview) this.emit();
    }, 250);
  }

  stop(): void {
    if (this.pollId !== null) clearInterval(this.pollId);
    if (this.tickId !== null) clearInterval(this.tickId);
    this.pollId = this.tickId = null;
    this.disarm();
    this.discardV2Preview();
  }

  setDeviceOnline(value: boolean): void {
    this.deviceOnline = value;
    if (!value) {
      this.disarm();
      this.discardV2Preview();
    }
    this.emit();
  }

  resetView(): void {
    this.generation++;
    this.state = fallback(this.api.mode);
    this.page = 'home';
    this.disarm();
    this.feedback = '';
    this.resultSeen = null;
    this.portfolioState = null;
    this.portfolioReadAt = 0;
    this.selectedHedge = 0;
    this.portfolioError = '';
    this.v2Preview = null;
    this.v2Execution = null;
    this.v2Armed = false;
    this.advancedState = null;
    this.advancedReadAt = 0;
    this.advancedError = '';
    this.emit();
    void this.refresh();
  }

  get status(): HedgeStatus {
    const ageNow = this.state.snapshotAgeMs === null ? null : this.state.snapshotAgeMs + Math.max(0, Date.now() - this.readAt);
    if (ageNow !== null && ageNow > STALE_MS && this.state.connection === 'FRESH') {
      return { ...this.state, connection: 'STALE', stable: false, risk: blankRisk(), snapshotAgeMs: ageNow };
    }
    return { ...this.state, snapshotAgeMs: ageNow };
  }

  get activeTicket(): Ticket | null { return this.ticket; }
  get selectedConfirm(): boolean { return this.armed; }
  get pending(): boolean { return this.busy || unresolved(this.state.execution); }
  get portfolio(): PortfolioPayload | null {
    return this.portfolioState && currentPortfolio(this.portfolioState, Date.now() + this.clockSkew);
  }
  get portfolioIssue(): string { return this.portfolioError; }
  get latestV2Execution(): V2ExecutionRecord | null { return this.v2Execution; }
  get voiceState() { return { phase: this.voicePhase, source: this.voiceSource, message: this.voiceMessage,
    transcript: this.voiceTranscript, provider: this.voiceProvider }; }
  get selectedAdvancedRisk(): V3RiskReport | null {
    const selected = this.portfolio?.items[this.selectedHedge];
    if (selected && !hedgeReady(selected)) return null;
    const reports = this.advancedState?.reports ?? [];
    const report = selected ? reports.find(item => item.relationshipId === selected.assignmentId) : reports[0];
    return report && Date.now() + this.clockSkew - report.observedAt <= STALE_MS ? report : null;
  }
  get advancedIssue(): string { return this.advancedError; }

  voiceListening(source: VoiceInputSource): void {
    this.voicePhase = 'LISTENING'; this.voiceSource = source; this.voiceMessage = 'Listening…';
    this.voiceTranscript = ''; this.voiceProvider = ''; this.emit();
  }

  voiceTranscribing(source: VoiceInputSource): void {
    this.voicePhase = 'TRANSCRIBING'; this.voiceSource = source; this.voiceMessage = 'Transcribing securely…'; this.emit();
  }

  voiceFailed(message: string): void {
    this.voicePhase = 'ERROR'; this.voiceMessage = message; this.emit();
  }

  clearVoice(): void {
    this.voicePhase = 'IDLE'; this.voiceMessage = ''; this.voiceTranscript = ''; this.voiceProvider = ''; this.emit();
  }

  private async applyVoiceIntent(intent: VoiceIntent): Promise<void> {
    const portfolio = this.portfolio;
    const items = portfolio?.items ?? [];
    if (intent.kind === 'CANCEL') { this.clearVoice(); return; }
    if (intent.kind === 'BIGGEST_RISK') {
      this.selectedHedge = 0; this.page = 'home';
      const risk = items[0];
      this.voiceMessage = risk
        ? `${risk.asset} ranks first · ${compact(risk.netUsdt)} USDT net · ${risk.state.replaceAll('_', ' ')}`
        : `BTC hedge · ${compact(this.status.risk.netUsdt)} USDT net`;
    } else if (intent.kind === 'SHOW_PORTFOLIO') {
      this.page = 'home';
      this.voiceMessage = items.length
        ? `${items.length} hedges · ${portfolio!.drifted} drifted · ${compact(portfolio!.totalAbsoluteNetUsdt)} USDT absolute net`
        : `One BTC hedge · ${this.status.risk.state.replaceAll('_', ' ')}`;
    } else if (intent.kind === 'SHOW_HEDGE') {
      const index = items.findIndex(item => item.asset === intent.asset);
      if (index >= 0) {
        this.selectedHedge = index; this.page = 'radar-detail';
        const risk = items[index]!;
        this.voiceMessage = `${risk.asset} · spot ${risk.spotQty ?? 'unavailable'} · short ${risk.shortQty ?? 'unavailable'} · ${percent(risk.matchedPct)} matched`;
      } else if (intent.asset === 'BTC' && this.status.snapshot) {
        this.page = 'detail';
        this.voiceMessage = `BTC · spot ${this.status.snapshot.spotQty} · short ${this.status.snapshot.shortQty} · ${percent(this.status.risk.matchedPct)} matched`;
      } else this.voiceMessage = `${intent.asset} hedge is not registered.`;
    } else if (intent.kind === 'WHY_BROKEN' || intent.kind === 'WHAT_CHANGED') {
      this.voiceMessage = this.status.incident ?? this.selectedAdvancedRisk?.reasons[0] ?? this.status.reason ??
        (this.status.risk.state === 'BALANCED' ? 'No current hedge break is detected.' : 'No verified change evidence is available.');
    } else if (intent.kind === 'STRESS') {
      const risk = items.find(item => item.asset === intent.asset);
      const stress = risk?.stress.find(value => value.shockPct === intent.shockPct);
      if (stress) this.voiceMessage = `${intent.asset} +${intent.shockPct}% directional estimate · ${compact(stress.estimatedDirectionalPnlUsdt)} USDT`;
      else if (intent.asset === 'BTC' && this.status.risk.stressUsdt !== null) {
        this.voiceMessage = `BTC +${intent.shockPct}% directional estimate · ${compact(this.status.risk.stressUsdt)} USDT`;
      } else this.voiceMessage = `${intent.asset} stress is unavailable without fresh assigned observations.`;
    } else if (intent.kind === 'LIQUIDATION_BUFFER') {
      const risk = this.selectedAdvancedRisk;
      this.voiceMessage = risk?.liquidation.status === 'AVAILABLE'
        ? `${risk.asset} liquidation distance · ${risk.liquidation.distancePct}% · ${risk.liquidation.marginMode} · venue-provided`
        : 'Liquidation distance is unavailable for this account observation; PLUMB will not invent it.';
    } else if (intent.kind === 'FUNDING_COSTS') {
      const risk = this.selectedAdvancedRisk;
      this.voiceMessage = risk?.funding.status === 'AVAILABLE' && risk.funding.rate !== null
        ? `${risk.asset} funding · ${new D(risk.funding.rate).times(100).toFixed(6)}% / ${risk.funding.intervalHours ?? 'unknown'}h · short-leg estimate ${risk.funding.estimatedPaymentQuote} USDT`
        : 'Funding is unavailable for this account observation; no rate or payment is inferred.';
    } else if (intent.kind === 'COMPARE_REPAIRS') {
      const risk = items[this.selectedHedge];
      this.voiceMessage = risk?.drifted
        ? `${risk.state === 'SHORT_EXCESS' ? 'Reduce short' : 'Reduce spot'} is the single inventory-safe leg; review executable bounds in the companion.`
        : 'No risk-reducing repair is needed for the selected hedge.';
    } else if (intent.kind === 'PREPARE_REPAIR') {
      const risk = items[this.selectedHedge];
      if (risk?.drifted && (risk.state === 'SHORT_EXCESS' || risk.state === 'SPOT_EXCESS') && this.api.previewV2) {
        this.clearVoice();
        await this.prepareV2({ assignmentId: risk.assignmentId,
          action: risk.state === 'SHORT_EXCESS' ? 'REDUCE_SHORT' : 'REDUCE_SPOT',
          maxBookAgeMs: 2_000, maxSlippageBps: '10', maxFeeBps: '10', maxNotionalUsdt: '5000' });
        return;
      } else this.voiceMessage = 'No fresh executable repair can be prepared for the selected hedge.';
    } else if (intent.kind === 'LATEST_RECEIPT') {
      if (this.v2Execution) {
        this.page = 'v2-receipt';
        this.voiceMessage = `${this.v2Execution.state.replaceAll('_', ' ')} · ${this.v2Execution.filledQty} filled · ${this.v2Execution.id}`;
      } else if (this.status.execution) {
        this.page = 'receipt';
        this.voiceMessage = `${this.status.execution.state.replaceAll('_', ' ')} · ${this.status.execution.filledQty} BTC filled · ${this.status.execution.id}`;
      } else this.voiceMessage = 'No execution receipt is available.';
    }
    this.emit();
  }

  private async acceptVoice(command: VoiceCommand, provider = command.source === 'TYPED' ? 'typed fallback' : 'browser speech'): Promise<void> {
    this.voiceSource = command.source;
    this.voiceTranscript = command.transcript;
    this.voiceProvider = provider;
    this.voiceMessage = command.intent.kind === 'UNKNOWN' ? command.intent.reason :
      `${command.intent.kind.replaceAll('_', ' ')} · ${command.transcript}`;
    this.voicePhase = command.intent.kind === 'UNKNOWN' ? 'ERROR' : 'RESULT';
    await this.applyVoiceIntent(command.intent);
  }

  async typedVoice(transcript: string): Promise<void> {
    await this.acceptVoice(voiceCommand(transcript, 'TYPED'));
  }

  async browserVoice(transcript: string): Promise<void> {
    await this.acceptVoice(voiceCommand(transcript, 'BROWSER_MIC'));
  }

  async capturedVoice(pcm: Uint8Array, source: VoiceInputSource): Promise<void> {
    if (!this.api.transcribeVoice) {
      pcm.fill(0);
      this.voiceFailed('Transcription is not configured. Use the typed fallback.');
      return;
    }
    try {
      const result = await this.api.transcribeVoice(pcm, source);
      await this.acceptVoice(voiceCommand(result.text, result.source, [result.evidenceId]), result.provider);
    } catch (error) {
      this.voiceFailed(error instanceof Error ? error.message : 'Transcription failed safely.');
    } finally {
      pcm.fill(0);
    }
  }
  async prepareV2(input: { assignmentId: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT'; maxBookAgeMs: number;
    maxSlippageBps: string; maxFeeBps: string; maxNotionalUsdt: string }): Promise<V2RepairPreview> {
    if (!this.api.previewV2) throw new PlumbError('UNAVAILABLE', 'V2 repair previews are unavailable.');
    if (!this.canPrepareV2(input.assignmentId)) throw new PlumbError('STALE_DATA', 'Fresh assigned hedge data is required.');
    const generation = this.generation;
    const preview = await this.api.previewV2(input);
    if (generation !== this.generation || !this.canReviewV2(preview)) {
      throw new PlumbError('CHANGED_SNAPSHOT', 'The assigned hedge changed while preparing the quote.');
    }
    this.reviewV2(preview);
    return preview;
  }
  reviewV2(preview: V2RepairPreview): void {
    this.v2Preview = preview;
    this.v2Armed = false;
    this.page = 'v2-preview';
    this.emit();
  }
  history() { return this.api.history?.() ?? Promise.resolve([]); }
  get notice(): string { return Date.now() < this.feedbackUntil ? this.feedback : ''; }
  get seconds(): number {
    return this.ticket ? Math.max(0, Math.ceil((this.ticket.expiresAt - (Date.now() + this.clockSkew)) / 1_000)) : 0;
  }

  canPrepareV2(assignmentId: string): boolean {
    const item = this.portfolio?.items.find(hedge => hedge.assignmentId === assignmentId);
    return !!item && hedgeReady(item) && !this.legacyExecutionBlocks(item);
  }

  private legacyExecutionBlocks(item?: AssignedHedgeRisk): boolean {
    return (!item || item.venue === 'bybit-demo') && unresolved(this.state.execution);
  }

  private canReviewV2(preview: V2RepairPreview): boolean {
    const risk = this.portfolio?.items.find(item => item.assignmentId === preview.assignmentId);
    return this.deviceOnline && !!risk && hedgeReady(risk) && risk.drifted && !this.legacyExecutionBlocks(risk) &&
      risk.environment === preview.environment && risk.spotQty !== null && risk.shortQty !== null &&
      new D(risk.spotQty).eq(preview.observation.spotQty) && new D(risk.shortQty).eq(preview.observation.shortQty) &&
      preview.expiresAt > Date.now() + this.clockSkew;
  }

  private discardV2Preview(): void {
    this.v2Preview = null;
    this.v2Armed = false;
    if (this.page === 'v2-preview' || this.page === 'v2-confirm') this.page = 'radar-detail';
  }

  private radarItems(status: HedgeStatus): AssignedHedgeRisk[] {
    if (status.mode !== 'demo' && !this.api.portfolioMode) return [];
    if (status.mode === 'paper' && ['SHORT_EXCESS', 'SPOT_EXCESS'].includes(status.risk.state)) return [];
    const items = this.portfolio?.items ?? [];
    const execution = status.execution;
    if ((status.mode === 'paper' || items[this.selectedHedge]?.venue === 'bybit-demo') && execution &&
      execution.id !== this.resultSeen && ['VERIFIED', 'RESIDUAL_EXPOSURE', 'REJECTED', 'CANCELLED'].includes(execution.state)) return [];
    return items;
  }

  private disarm(): void {
    this.armed = false;
    this.ticket = null;
    if (this.page === 'confirm' || this.page === 'preview') this.page = 'home';
  }

  private apply(state: HedgeStatus): void {
    this.readAt = Date.now();
    this.clockSkew = state.serverTime - this.readAt;
    this.state = state;
    if (this.ticket && (state.connection !== 'FRESH' || state.preview?.id !== this.ticket.id || !this.seconds)) this.disarm();
    if (this.resultSeen && !state.execution) this.resultSeen = null;
  }

  async refresh(): Promise<void> {
    if (this.request) return this.request;
    if (this.busy) return;
    const generation = this.generation;
    this.request = this.api.status().then(async status => {
      if (generation === this.generation && status.mode === this.api.mode) this.apply(status);
      if (generation !== this.generation) return;
      if (!status.configured) {
        this.portfolioState = null;
        this.advancedState = null;
      }
      if ((status.mode === 'demo' || this.api.portfolioMode === true) && this.api.portfolio &&
          Date.now() - this.portfolioReadAt >= 3_000 && status.configured) {
        try {
          const result = await this.api.portfolio();
          if (generation !== this.generation) return;
          const selectedId = this.portfolioState?.items[this.selectedHedge]?.assignmentId;
          const selectedIndex = result.items.findIndex(item => item.assignmentId === selectedId);
          this.selectedHedge = selectedIndex >= 0 ? selectedIndex : Math.max(0, result.items.findIndex(hedgeReady));
          this.portfolioState = result;
          this.portfolioError = '';
        } catch (error) {
          if (generation !== this.generation) return;
          this.portfolioState = null;
          this.portfolioError = error instanceof PlumbError ? error.message : 'Multi-hedge portfolio unavailable.';
        } finally {
          if (generation === this.generation) this.portfolioReadAt = Date.now();
        }
        if (this.v2Preview && !this.canReviewV2(this.v2Preview)) this.discardV2Preview();
      }
      if (status.mode === 'demo' && this.api.v3Risks &&
          Date.now() - this.advancedReadAt >= 10_000 && status.configured) {
        try {
          const result = await this.api.v3Risks();
          if (generation !== this.generation) return;
          this.advancedState = result;
          this.advancedError = result.reports.length ? '' :
            result.unavailable[0]?.reason ?? 'Advanced risk observation is unavailable.';
        } catch (error) {
          if (generation !== this.generation) return;
          this.advancedState = null;
          this.advancedError = error instanceof PlumbError ? error.message : 'Advanced risk observations are unavailable.';
        } finally {
          if (generation === this.generation) this.advancedReadAt = Date.now();
        }
      }
      if (generation === this.generation && this.v2Execution && this.api.executionV2 &&
          ['SUBMITTING', 'ACCEPTED', 'VERIFYING', 'PARTIAL', 'UNKNOWN_OUTCOME'].includes(this.v2Execution.state)) {
        try {
          const execution = await this.api.executionV2(this.v2Execution.id);
          if (generation !== this.generation) return;
          this.v2Execution = execution;
          if (!unresolved(execution)) {
            this.page = 'v2-receipt';
          }
        } catch { /* Keep the V2 execution unresolved without degrading the independent v1 status. */ }
      }
    }).catch((error: unknown) => {
      if (generation !== this.generation) return;
      const message = error instanceof PlumbError ? error.message : 'The local service could not be reached.';
      this.state = { ...this.status, mode: this.api.mode, risk: blankRisk(), stable: false, connection:
        error instanceof PlumbError && error.status === 401 ? 'AUTH_ERROR' : 'OFFLINE', reason: message };
      this.readAt = Date.now();
      this.portfolioState = null;
      this.portfolioError = message;
      this.portfolioReadAt = 0;
      this.advancedState = null;
      this.advancedReadAt = 0;
      this.discardV2Preview();
      this.disarm();
    }).finally(() => {
      this.request = null;
      this.emit();
      if (generation !== this.generation) void this.refresh();
    });
    return this.request;
  }

  private async action(label: string, fn: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.workingLabel = label;
    this.feedback = '';
    this.emit();
    try {
      // Finish any older response before applying an action.
      await this.request;
      await fn();
    } catch (error) {
      this.disarm();
      this.feedback = error instanceof PlumbError ? error.message : 'Request interrupted. Check current status.';
      this.feedbackUntil = Date.now() + 6_000;
    } finally {
      this.busy = false;
      this.workingLabel = '';
      await this.refresh();
      this.emit();
    }
  }

  async scenario(action: 'break' | 'reset'): Promise<void> {
    if (this.api.mode !== 'paper' || this.pending) return;
    await this.action('CHANGING PAPER ACCOUNT', async () => {
      await this.api.scenario(action);
      this.disarm();
      this.page = 'home';
    });
  }

  async register(): Promise<void> {
    await this.action('VALIDATING HEDGE LEGS', async () => this.apply(await this.api.register()));
  }

  private async preview(): Promise<void> {
    await this.action('CHECKING REPAIR', async () => {
      this.ticket = await this.api.preview();
      this.armed = false;
      this.page = 'preview';
    });
  }

  private async cancel(): Promise<void> {
    const ticket = this.ticket;
    this.disarm();
    this.page = 'detail';
    this.emit();
    if (ticket) await this.action('CANCELLING PREVIEW', async () => this.api.cancel(ticket.id));
  }

  async input(gesture: Gesture): Promise<void> {
    if (this.busy || !this.deviceOnline) return;
    const status = this.status;
    if (this.voicePhase === 'RESULT' || this.voicePhase === 'ERROR') {
      if (gesture === 'tap' || gesture === 'back') this.clearVoice();
      return;
    }
    const radarItems = this.radarItems(status);
    const radar = radarItems[this.selectedHedge];
    if (this.legacyExecutionBlocks(radar) && !this.v2Preview) return;
    if (this.v2Preview && !this.canReviewV2(this.v2Preview)) {
      this.discardV2Preview();
      this.emit();
      return;
    }
    if (this.ticket && (status.connection !== 'FRESH' || !this.seconds)) {
      this.disarm();
      this.emit();
      return;
    }
    if (gesture === 'back') {
      if (this.page === 'v2-preview' || this.page === 'v2-confirm' || this.page === 'v2-receipt') {
        this.v2Preview = null;
        this.v2Armed = false;
        this.page = 'home';
        this.emit();
        return;
      }
      if (this.ticket) return this.cancel();
      if (this.page === 'home') this.onExit();
      else {
        this.page = 'home';
        const result = status.execution;
        if (result) this.resultSeen = result.id;
        this.emit();
      }
      return;
    }
    if (this.page === 'v2-confirm') {
      if (gesture === 'up' || gesture === 'down') {
        this.v2Armed = !this.v2Armed;
        this.emit();
      } else if (gesture === 'tap') {
        if (!this.v2Armed || !this.v2Preview || !this.api.confirmV2) {
          this.discardV2Preview();
          this.emit();
          return;
        }
        const preview = this.v2Preview;
        await this.action('SUBMITTING ONCE', async () => {
          if (this.v2Preview?.id !== preview.id || !this.canReviewV2(preview)) {
            throw new PlumbError('STALE_DATA', 'The assigned hedge or repair approval is no longer current.');
          }
          this.discardV2Preview();
          this.v2Execution = await this.api.confirmV2!(preview.id);
          this.page = 'v2-receipt';
        });
      }
      return;
    }
    if (this.page === 'v2-preview') {
      if (gesture === 'tap') { this.page = 'v2-confirm'; this.v2Armed = false; this.emit(); }
      return;
    }
    if (this.page === 'v2-receipt') {
      if (gesture === 'tap' && !unresolved(this.v2Execution)) { this.page = 'home'; this.emit(); }
      return;
    }
    if (this.page === 'home' && radarItems.length && (gesture === 'up' || gesture === 'down')) {
      const direction = gesture === 'down' ? 1 : -1;
      this.selectedHedge = (this.selectedHedge + direction + radarItems.length) % radarItems.length;
      this.emit();
      return;
    }
    if (this.page === 'home' && radarItems.length && (gesture === 'tap' || gesture === 'long')) {
      this.page = 'radar-detail';
      this.emit();
      return;
    }
    if (this.page === 'radar-detail') {
      if (gesture === 'tap' && radar?.drifted && this.api.previewV2 &&
          (radar.state === 'SHORT_EXCESS' || radar.state === 'SPOT_EXCESS')) {
        await this.action('PREPARING BOUNDED QUOTE', async () => {
          await this.prepareV2({ assignmentId: radar.assignmentId,
            action: radar.state === 'SHORT_EXCESS' ? 'REDUCE_SHORT' : 'REDUCE_SPOT',
            maxBookAgeMs: 2_000, maxSlippageBps: '10', maxFeeBps: '10', maxNotionalUsdt: '5000' });
        });
      }
      return;
    }
    if (this.page === 'confirm') {
      if (gesture === 'up' || gesture === 'down') {
        this.armed = !this.armed;
        this.emit();
      } else if (gesture === 'tap') {
        if (!this.armed || !this.ticket) return this.cancel();
        const id = this.ticket.id;
        this.disarm();
        this.page = 'home';
        await this.action('SUBMITTING ONCE', async () => {
          const execution = await this.api.confirm(id);
          this.state = { ...this.state, execution };
        });
      }
      return;
    }
    if (this.page === 'preview' && gesture === 'tap') {
      this.page = 'confirm';
      this.armed = false;
    } else if (this.page === 'scenario') {
      if (gesture === 'up' || gesture === 'down') this.resetSelected = !this.resetSelected;
      if (gesture === 'tap') return this.scenario(this.resetSelected ? 'reset' : 'break');
    } else if (this.page === 'receipt' && gesture === 'tap') {
      this.resultSeen = status.execution?.id ?? null;
      this.page = 'home';
    } else if (this.page === 'home' && (gesture === 'up' || gesture === 'down') && status.mode === 'paper') {
      this.resetSelected = status.risk.state !== 'BALANCED' || status.execution !== null;
      this.page = 'scenario';
    } else if (this.page === 'home' && (gesture === 'tap' || gesture === 'long') && status.connection === 'FRESH' && status.snapshot) {
      const result = status.execution;
      const recent = result && result.id !== this.resultSeen;
      this.page = recent && (this.isRestored(status) || result.state === 'REJECTED' || result.state === 'CANCELLED') ? 'receipt' : 'detail';
    } else if (this.page === 'detail' && gesture === 'tap' && status.connection === 'FRESH' && status.risk.state === 'SHORT_EXCESS' &&
        !status.repairBlock) {
      return this.preview();
    }
    this.emit();
  }

  private isRestored(status: HedgeStatus): boolean {
    return status.execution?.state === 'VERIFIED' && status.connection === 'FRESH' &&
      status.snapshot?.fingerprint === status.execution.after?.fingerprint &&
      (status.risk.state === 'BALANCED' || status.risk.state === 'FLAT');
  }

  frame(): LensFrame {
    const s = this.status;
    const risk = s.risk;
    const mode = modeLabel(s.mode);
    const make = (code: string, title: string, primary: string, secondary: string, footer: string): LensFrame =>
      ({ code, mode, title, primary, secondary, footer });
    const fill = s.execution;
    const radarItems = this.radarItems(s);
    const radar = radarItems[this.selectedHedge];
    if (!this.deviceOnline) return make('device-offline', 'GLASSES OFFLINE', 'Reconnect in Even Hub', '', '');
    if (this.busy) return make('busy', this.workingLabel, 'Please wait', '', '');
    if (this.voicePhase === 'LISTENING') return make('voice-listening', 'PLUMB VOICE · LISTENING',
      this.voiceSource.replaceAll('_', ' '), 'Release hold when finished', 'Raw audio is not retained');
    if (this.voicePhase === 'TRANSCRIBING') return make('voice-transcribing', 'TRANSCRIBING',
      this.voiceSource.replaceAll('_', ' '), 'No financial action can be approved', 'Please wait');
    if (this.voicePhase === 'RESULT' || this.voicePhase === 'ERROR') return make('voice-result',
      this.voicePhase === 'ERROR' ? 'VOICE COMMAND BLOCKED' : 'VOICE INSPECTION', short(this.voiceMessage),
      'Voice never authorizes a trade', 'Tap return  /  Double-tap back');
    if (fill && this.legacyExecutionBlocks(radar) && !this.v2Preview) {
      const labels: Record<string, string> = {
        SUBMITTING: 'SUBMITTING', ACCEPTED: 'ORDER ACCEPTED', VERIFYING: 'VERIFYING ORDER',
        PARTIAL: 'PARTIAL FILL', UNKNOWN_OUTCOME: 'OUTCOME UNKNOWN',
      };
      return make('execution-' + fill.state, labels[fill.state]!, btc(fill.filledQty) + ' BTC filled',
        fill.state === 'UNKNOWN_OUTCOME' ? 'New repairs locked' : 'Checking order and account',
        fill.state === 'UNKNOWN_OUTCOME' ? 'See companion for status' : 'One submission');
    }
    if (this.notice) return make('notice', 'ACTION BLOCKED', short(this.notice), 'Review current account state', 'See companion for details');
    if (this.v2Execution && unresolved(this.v2Execution)) {
      return make('v2-pending', this.v2Execution.state.replace('_', ' '), `${btc(this.v2Execution.filledQty)} filled`,
        this.v2Execution.note, 'One submission · verification pending');
    }
    if (this.v2Preview && !this.canReviewV2(this.v2Preview)) {
      return make('v2-blocked', 'REPAIR PAUSED', 'Quote or hedge data expired', 'Prepare a fresh quote', 'Double-tap back');
    }
    if (this.v2Preview && this.page === 'v2-preview') {
      return make('v2-preview', this.v2Preview.action.replace('_', ' '),
        `${this.v2Preview.quote.side} ${btc(this.v2Preview.quote.qty)} ${this.v2Preview.risk.asset}`,
        `${this.v2Preview.quote.slippageBps} bps slip · ${this.v2Preview.quote.estimatedFeeUsdt} fee`,
        'Tap approval  /  Double-tap back');
    }
    if (this.v2Preview && this.page === 'v2-confirm') {
      const environment = this.v2Preview.environment === 'PAPER' ? 'PAPER' : 'DEMO';
      const quote = this.v2Preview.quote;
      const limit = 'priceBound' in quote ? `Max ${quote.priceBound}` : `Min ${quote.priceFloor}`;
      const seconds = Math.ceil((this.v2Preview.expiresAt - Date.now() - this.clockSkew) / 1_000);
      return make(this.v2Armed ? 'v2-armed' : 'v2-confirm', this.v2Armed ? `> CONFIRM ${environment} REPAIR` : '> CANCEL',
        `${quote.side} ${quote.qty} ${this.v2Preview.risk.asset}`, `${limit} USDT · ${seconds}s`,
        this.v2Armed ? 'Tap submit  /  Swipe cancel' : 'Swipe confirm  /  Tap cancel');
    }
    if (this.v2Execution && this.page === 'v2-receipt') {
      return make('v2-receipt', this.v2Execution.state.replace('_', ' '),
        `${btc(this.v2Execution.filledQty)} / ${btc(this.v2Execution.preview.quote.qty)} filled`,
        this.v2Execution.note, 'Tap return  /  See companion');
    }
    if (radar && this.page === 'radar-detail') {
      const title = !hedgeReady(radar) ? radar.asset + ' DATA UNAVAILABLE' :
        radar.asset + ' ' + radar.state.replace('_', ' ');
      const primary = radar.spotQty === null || radar.shortQty === null ? 'Account quantities unknown' :
        `SPOT +${btc(radar.spotQty)} / SHORT −${btc(radar.shortQty)}`;
      const shock = radar.stress[0];
      return make('radar-detail', title, primary,
        shock ? `${shock.shockPct}% directional estimate  ${compact(shock.estimatedDirectionalPnlUsdt)} USDT` :
          short(radar.reason ?? 'No stress estimate'),
        hedgeReady(radar) && radar.drifted && this.api.previewV2 ? 'Tap bounded quote  /  Double-tap back' : 'Double-tap back  /  See companion');
    }
    if (radar && this.page === 'home') {
      const total = this.portfolioState?.items.length ?? 0;
      const primary = radar.netUsdt === null ? radar.asset + ' unavailable' :
        radar.drifted ? `${radar.asset}  ${compact(radar.netUsdt)} USDT` : `${radar.asset}  ${percent(radar.matchedPct)} MATCHED`;
      return make('risk-radar', `RISK RADAR  ${this.selectedHedge + 1}/${total}`, primary,
        radar.connection === 'FRESH' ? radar.state.replace('_', ' ') : radar.connection,
        'Tap inspect  /  Swipe next');
    }
    if (s.connection !== 'FRESH') {
      const labels = { CONNECTING: 'WAITING FOR DATA', STALE: 'DATA STALE', AUTH_ERROR: 'ACCOUNT LOCKED', OFFLINE: 'CONNECTION LOST' };
      return make('offline', labels[s.connection], s.snapshotAgeMs === null ? 'Account state unknown' : 'Last seen ' + age(s.snapshotAgeMs) + ' ago',
        s.mode === 'demo' ? 'Check companion setup' : short(s.reason ?? 'Connecting to local service'), 'Repairs paused');
    }
    if (risk.state === 'UNSUPPORTED' || !s.registered) {
      return make('blocked', s.registered ? 'ACCOUNT UNSUPPORTED' : 'REGISTER HEDGE',
        s.registered ? 'Open companion for details' : 'Assign both legs in companion', '', 'Repairs paused');
    }
    if (this.page === 'scenario') {
      return make('scenario', 'JUDGE SCENARIO', this.resetSelected ? '> RESET TO BALANCED' : '> BREAK SPOT LEG',
        this.resetSelected ? 'Spot +0.100 / short -0.100' : 'Spot 0.100 -> 0.060 BTC', 'Swipe to switch  /  Tap to apply');
    }
    if (this.ticket && this.seconds && (this.page === 'preview' || this.page === 'confirm')) {
      const t = this.ticket;
      if (this.page === 'confirm') {
        return make(this.armed ? 'armed' : 'confirm', this.armed ? '> CONFIRM REPAIR' : '> CANCEL',
          'Buy ' + t.qty + ' BTC', 'Approval expires in ' + this.seconds + 's',
          this.armed ? 'Tap submit  /  Swipe cancel' : 'Swipe to confirm  /  Tap cancel');
      }
      return make('preview', 'REDUCE SHORT / REDUCE ONLY', 'Buy ' + t.qty + ' BTC',
        compact(t.beforeRisk.netUsdt) + ' -> ' + compact(t.expectedNetUsdt) + ' USDT est.', 'Tap review  /  Double-tap back');
    }
    if (fill && this.page === 'receipt') {
      return make('receipt', fill.state === 'VERIFIED' ? 'VERIFIED RECEIPT' : 'LAST REPAIR',
        btc(fill.filledQty) + ' / ' + btc(fill.ticket.qty) + ' BTC filled',
        'Residual ' + compact(fill.afterRisk?.netUsdt ?? null) + ' USDT', 'Tap to return');
    }
    if (this.isRestored(s) && fill?.id !== this.resultSeen) {
      return make('verified', 'HEDGE RESTORED', percent(risk.matchedPct) + ' QUANTITY MATCH',
        btc(fill?.filledQty) + ' BTC fill verified', 'Tap receipt');
    }
    if (fill && (fill.state === 'REJECTED' || fill.state === 'CANCELLED') && fill.id !== this.resultSeen) {
      return make('order-ended', fill.state === 'REJECTED' ? 'ORDER REJECTED' : 'ORDER CANCELLED',
        'No fill recorded', 'Account exposure may remain', 'Tap receipt');
    }
    if (fill?.state === 'RESIDUAL_EXPOSURE' && fill.id !== this.resultSeen) {
      return make('residual', 'RESIDUAL EXPOSURE', compact(risk.netUsdt) + ' USDT',
        btc(fill.filledQty) + ' BTC filled', 'Tap details  /  See companion');
    }
    if (this.page === 'detail' && s.snapshot) {
      const direction = risk.state === 'SHORT_EXCESS' ? 'NET SHORT' : risk.state === 'SPOT_EXCESS' ? 'NET LONG' : 'BTC HEDGE';
      return make('detail', direction, 'SPOT +' + btc(s.snapshot.spotQty) + ' / SHORT −' + btc(s.snapshot.shortQty),
        short(s.incident ?? ('5% adverse move  ' + compact(risk.stressUsdt) + ' USDT')),
        risk.state === 'SHORT_EXCESS' && !s.repairBlock ? 'Tap preview  /  Double-tap back'
          : (s.repairBlock ? short(s.repairBlock) : 'Double-tap back'));
    }
    if ((risk.state === 'SHORT_EXCESS' || risk.state === 'SPOT_EXCESS') && s.stable) {
      return make('alert', 'HEDGE BROKEN', compact(risk.netUsdt) + ' USDT', (risk.state === 'SHORT_EXCESS' ? 'NET SHORT' : 'NET LONG')
        + '  /  ' + percent(risk.matchedPct) + ' MATCHED', 'Tap to review');
    }
    if (!s.stable) return make('sampling', 'CHECKING HEDGE', 'Confirming account quantities', 'DATA FRESH', '');
    if (risk.state === 'FLAT') return make('flat', 'BTC HEDGE FLAT', 'Both legs are zero', 'DATA FRESH', 'Tap for details');
    return make('monitor', 'BTC HEDGE', percent(risk.matchedPct) + ' MATCHED',
      'DATA FRESH' + (risk.netUsdt && risk.netUsdt !== '0' ? '  /  ' + compact(risk.netUsdt) + ' USDT' : ''),
      s.mode === 'paper' ? 'Tap details  /  Swipe scenario' : 'Tap for details');
  }
}

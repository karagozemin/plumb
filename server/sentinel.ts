import { createHash } from 'node:crypto';
import type { KeyValueStore } from '../shared/adapter.ts';
import { PlumbError } from '../shared/types.ts';
import { D, decimal } from '../shared/hedge.ts';
import type { V3RiskReport } from '../shared/v3-risk.ts';

export type SentinelAlertType = 'HEDGE_DRIFT' | 'FUNDING_RISK' | 'LIQUIDATION_WARNING' | 'ACCOUNT_STALE' | 'EXECUTION_RECEIPT';

export interface SentinelAlert {
  id: string;
  type: SentinelAlertType;
  relationshipId: string;
  title: string;
  summary: string;
  observedAt: number;
  exposureQuote?: string;
  evidenceIds: string[];
}

export interface SentinelPolicy {
  cooldownMs: number;
  minAbsoluteExposureQuote: string;
  quietHours: { startMinute: number; endMinute: number; utcOffsetMinutes: number } | null;
  companionUrl: string;
}

export interface SentinelTransport {
  send(recipientId: string, message: string): Promise<string>;
}

export interface SentinelRiskThresholds {
  minAbsoluteFundingBps: string;
  maxLiquidationDistancePct: string;
}

export function sentinelRiskAlerts(report: V3RiskReport, thresholds: SentinelRiskThresholds): SentinelAlert[] {
  const rawEvidenceId = `risk:${report.relationshipId}:${report.observedAt}`;
  const evidenceIds = [rawEvidenceId.length <= 120 ? rawEvidenceId :
    `risk:${createHash('sha256').update(rawEvidenceId).digest('hex')}`];
  const eventScope = `${report.relationshipId}:${report.observedAt}`;
  const eventId = (kind: string) => {
    const value = `${kind}:${eventScope}`;
    return value.length <= 120 ? value : `${kind}:${createHash('sha256').update(value).digest('hex')}`;
  };
  const alerts: SentinelAlert[] = [];
  const fundingBps = report.funding.status === 'AVAILABLE' && report.funding.rate !== null
    ? new D(decimal(report.funding.rate, true)).abs().times(10_000) : null;
  if (fundingBps && fundingBps.gte(new D(decimal(thresholds.minAbsoluteFundingBps)))) {
    alerts.push({ id: eventId('funding'), type: 'FUNDING_RISK',
      relationshipId: report.relationshipId, title: `PLUMB ${report.asset} funding risk`,
      summary: `Current absolute funding is ${fundingBps.toFixed(4)} bps per ${report.funding.intervalHours ?? 'unknown'}h; short-leg estimate ${report.funding.estimatedPaymentQuote ?? 'unavailable'} quote.`,
      observedAt: report.observedAt, evidenceIds });
  }
  const liquidation = report.liquidation.status === 'AVAILABLE' && report.liquidation.distancePct !== null
    ? new D(decimal(report.liquidation.distancePct, true)).abs() : null;
  if (liquidation && liquidation.lte(new D(decimal(thresholds.maxLiquidationDistancePct)))) {
    alerts.push({ id: eventId('liquidation'), type: 'LIQUIDATION_WARNING',
      relationshipId: report.relationshipId, title: `PLUMB ${report.asset} liquidation warning`,
      summary: `Venue-provided ${report.liquidation.marginMode ?? 'unknown'} liquidation distance is ${liquidation.toFixed(4)}%.`,
      observedAt: report.observedAt, evidenceIds });
  }
  return alerts;
}

type SentinelState = { sent: Record<string, number>; lastByScope: Record<string, number> };

function minuteAt(at: number, offset: number): number {
  const date = new Date(at + offset * 60_000);
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

function quiet(at: number, policy: NonNullable<SentinelPolicy['quietHours']>): boolean {
  const minute = minuteAt(at, policy.utcOffsetMinutes);
  return policy.startMinute <= policy.endMinute
    ? minute >= policy.startMinute && minute < policy.endMinute
    : minute >= policy.startMinute || minute < policy.endMinute;
}

export class SentinelNotifier {
  private readonly recipientId: string;
  private readonly recipientHash: string;
  private readonly store: KeyValueStore;
  private readonly transport: SentinelTransport;
  private readonly policy: SentinelPolicy;

  constructor(store: KeyValueStore, transport: SentinelTransport, recipientId: string, policy: SentinelPolicy) {
    if (!/^-?\d{5,20}$/.test(recipientId)) throw new PlumbError('INVALID_SENTINEL_RECIPIENT', 'Telegram recipient identity is invalid.');
    if (!Number.isSafeInteger(policy.cooldownMs) || policy.cooldownMs < 0 || policy.cooldownMs > 86_400_000) {
      throw new PlumbError('INVALID_SENTINEL_POLICY', 'Sentinel cooldown is invalid.');
    }
    const url = new URL(policy.companionUrl);
    if (url.protocol !== 'https:' || url.username || url.password) throw new PlumbError('INVALID_SENTINEL_POLICY', 'Companion deep link must use HTTPS.');
    decimal(policy.minAbsoluteExposureQuote);
    if (policy.quietHours && (!Number.isSafeInteger(policy.quietHours.startMinute) || !Number.isSafeInteger(policy.quietHours.endMinute) ||
        policy.quietHours.startMinute < 0 || policy.quietHours.startMinute > 1_439 || policy.quietHours.endMinute < 1 ||
        policy.quietHours.endMinute > 1_440 || !Number.isSafeInteger(policy.quietHours.utcOffsetMinutes) ||
        Math.abs(policy.quietHours.utcOffsetMinutes) > 14 * 60)) {
      throw new PlumbError('INVALID_SENTINEL_POLICY', 'Sentinel quiet hours are invalid.');
    }
    this.store = store;
    this.transport = transport;
    this.policy = policy;
    this.recipientId = recipientId;
    this.recipientHash = createHash('sha256').update(recipientId).digest('hex').slice(0, 12);
  }

  async notify(alert: SentinelAlert, now = Date.now()): Promise<{ sent: boolean; reason: string; receiptId?: string }> {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/.test(alert.id) || !Number.isSafeInteger(alert.observedAt) || alert.observedAt > now) {
      throw new PlumbError('INVALID_SENTINEL_ALERT', 'Sentinel alert evidence is invalid.');
    }
    const state = this.store.get<SentinelState>('v3-sentinel') ?? { sent: {}, lastByScope: {} };
    if (state.sent[alert.id]) return { sent: false, reason: 'DUPLICATE' };
    if (this.policy.quietHours && quiet(now, this.policy.quietHours)) return { sent: false, reason: 'QUIET_HOURS' };
    const scope = `${alert.type}:${alert.relationshipId}`;
    const last = state.lastByScope[scope];
    if (last !== undefined && now - last < this.policy.cooldownMs) return { sent: false, reason: 'COOLDOWN' };
    if (alert.type === 'HEDGE_DRIFT' && alert.exposureQuote !== undefined &&
        new D(decimal(alert.exposureQuote, true)).abs().lt(this.policy.minAbsoluteExposureQuote)) {
      return { sent: false, reason: 'BELOW_THRESHOLD' };
    }
    const message = `${alert.title}\n${alert.summary}\nEvidence: ${alert.evidenceIds.join(', ') || 'unavailable'}\nOpen PLUMB: ${this.policy.companionUrl}`;
    const receiptId = await this.transport.send(this.recipientId, message);
    state.sent[alert.id] = now;
    state.lastByScope[scope] = now;
    this.store.set('v3-sentinel', state);
    return { sent: true, reason: `SENT_TO_${this.recipientHash}`, receiptId };
  }
}

export class TelegramTransport implements SentinelTransport {
  private readonly token: string;

  constructor(token: string) {
    if (!/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(token)) throw new PlumbError('INVALID_TELEGRAM_TOKEN', 'Telegram bot token is invalid.');
    this.token = token;
  }

  async send(recipientId: string, message: string): Promise<string> {
    const response = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: recipientId, text: message,
        disable_web_page_preview: true }), signal: AbortSignal.timeout(10_000), redirect: 'error' }).catch(() => null);
    if (!response?.ok) throw new PlumbError('SENTINEL_DELIVERY_FAILED', 'Telegram notification delivery failed.', 502);
    const result = await response.json().catch(() => null) as { ok?: boolean; result?: { message_id?: number } } | null;
    if (!result?.ok || !Number.isSafeInteger(result.result?.message_id)) {
      throw new PlumbError('SENTINEL_DELIVERY_FAILED', 'Telegram notification receipt is invalid.', 502);
    }
    return `telegram:${result.result!.message_id}`;
  }
}

function integer(value: string | undefined, fallback: number, name: string, min: number, max: number): number {
  const parsed = value === undefined || value === '' ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new PlumbError('INVALID_SENTINEL_CONFIG', `${name} is invalid.`);
  }
  return parsed;
}

export function configuredSentinel(env: NodeJS.ProcessEnv, store: KeyValueStore): SentinelNotifier | null {
  if (env.PLUMB_SENTINEL_ENABLED !== 'true') return null;
  const token = env.TELEGRAM_BOT_TOKEN;
  const recipient = env.TELEGRAM_RECIPIENT_ID;
  const companionUrl = env.PLUMB_SENTINEL_COMPANION_URL;
  if (!token || !recipient || !companionUrl) {
    throw new PlumbError('INVALID_SENTINEL_CONFIG', 'Enabled Sentinel requires a bot token, recipient and HTTPS companion URL.');
  }
  const quietConfigured = [env.PLUMB_SENTINEL_QUIET_START_MINUTE, env.PLUMB_SENTINEL_QUIET_END_MINUTE,
    env.PLUMB_SENTINEL_UTC_OFFSET_MINUTES].some(value => value !== undefined && value !== '');
  const quietHours = quietConfigured ? {
    startMinute: integer(env.PLUMB_SENTINEL_QUIET_START_MINUTE, 0, 'Quiet-hour start', 0, 1_439),
    endMinute: integer(env.PLUMB_SENTINEL_QUIET_END_MINUTE, 1_440, 'Quiet-hour end', 1, 1_440),
    utcOffsetMinutes: integer(env.PLUMB_SENTINEL_UTC_OFFSET_MINUTES, 0, 'UTC offset', -840, 840),
  } : null;
  return new SentinelNotifier(store, new TelegramTransport(token), recipient, {
    cooldownMs: integer(env.PLUMB_SENTINEL_COOLDOWN_MS, 300_000, 'Sentinel cooldown', 0, 86_400_000),
    minAbsoluteExposureQuote: env.PLUMB_SENTINEL_MIN_EXPOSURE_USDT || '100', quietHours, companionUrl,
  });
}

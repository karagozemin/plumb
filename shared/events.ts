import type { KeyValueStore } from './adapter.ts';
import { D, decimal } from './hedge.ts';
import { measureAssignedHedge } from './portfolio.ts';
import type { AssignedHedgeRisk, HedgeObservation } from './portfolio.ts';
import { definition } from './registry.ts';
import type { HedgeAssignment, HedgeEnvironment } from './registry.ts';
import { PlumbError } from './types.ts';

export type RiskEventType = 'BASELINE' | 'SPOT_CHANGE' | 'SHORT_CHANGE' | 'BOTH_CHANGED' |
  'PARTIAL_EXECUTION' | 'STALE' | 'DISCONNECTED' | 'UNSUPPORTED';

export type DriftCause = 'BASELINE' | 'VERIFIED_SPOT_EXECUTION' | 'VERIFIED_DERIVATIVE_EXECUTION' |
  'VERIFIED_ACCOUNT_EXECUTIONS' | 'PARTIAL_EXECUTION' | 'UNKNOWN_CAUSE' | 'DATA_QUALITY';

export interface AccountExecutionEvidence {
  id: string;
  environment: HedgeEnvironment;
  venue: string;
  accountId: string;
  market: 'SPOT' | 'LINEAR_PERPETUAL';
  symbol: string;
  side: 'Buy' | 'Sell';
  status: 'FILLED' | 'PARTIAL' | 'CANCELLED' | 'REJECTED';
  filledQty: string;
  executedAt: number;
  orderId: string | null;
}

export interface QuantityTransition {
  before: string | null;
  after: string | null;
  delta: string | null;
}

export interface RiskEvent {
  id: string;
  assignmentId: string;
  pairId: HedgeAssignment['pairId'];
  environment: HedgeEnvironment;
  type: RiskEventType;
  cause: DriftCause;
  occurredAt: number;
  recordedAt: number;
  spot: QuantityTransition;
  short: QuantityTransition;
  beforeRisk: AssignedHedgeRisk | null;
  afterRisk: AssignedHedgeRisk;
  evidenceIds: string[];
  explanation: string;
}

export interface DeriveRiskEventInput {
  id: string;
  assignment: HedgeAssignment;
  before: HedgeObservation | null;
  after: HedgeObservation;
  evidence?: readonly AccountExecutionEvidence[];
  now?: number;
  correlationWindowMs?: number;
}

const SAFE_EVENT_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/;

function eventId(value: string): string {
  if (!SAFE_EVENT_ID.test(value)) throw new PlumbError('INVALID_EVENT', 'Risk event ID is invalid.');
  return value;
}

function newest(observation: HedgeObservation): number {
  return Math.max(observation.spotObservedAt, observation.shortObservedAt,
    observation.priceObservedAt, observation.instrumentObservedAt);
}

function transition(before: string | null, after: string | null): QuantityTransition {
  if (before === null || after === null) return { before, after, delta: null };
  const normalizedBefore = decimal(before);
  const normalizedAfter = decimal(after);
  return {
    before: normalizedBefore,
    after: normalizedAfter,
    delta: new D(normalizedAfter).minus(normalizedBefore).toFixed(),
  };
}

function evidenceContextMatches(evidence: AccountExecutionEvidence, assignment: HedgeAssignment): boolean {
  return evidence.environment === assignment.environment && evidence.venue === assignment.venue &&
    evidence.accountId === assignment.accountId;
}

function matchingEvidence(evidence: readonly AccountExecutionEvidence[], assignment: HedgeAssignment,
  market: AccountExecutionEvidence['market'], symbol: string, side: AccountExecutionEvidence['side'],
  delta: string, occurredAt: number, windowMs: number): AccountExecutionEvidence[] | null {
  const tolerance = new D(decimal(assignment.toleranceQty));
  const magnitude = new D(decimal(delta, true)).abs();
  const matches = evidence.filter(item => {
    if (!evidenceContextMatches(item, assignment) || item.market !== market || item.symbol !== symbol ||
      item.side !== side || !['FILLED', 'PARTIAL'].includes(item.status)) return false;
    if (!Number.isSafeInteger(item.executedAt) || Math.abs(item.executedAt - occurredAt) > windowMs) return false;
    return true;
  });
  const total = matches.reduce((sum, item) => sum.plus(decimal(item.filledQty)), new D(0));
  return matches.length && total.minus(magnitude).abs().lte(tolerance) ? matches : null;
}

function dataQualityEvent(input: DeriveRiskEventInput, afterRisk: AssignedHedgeRisk,
  occurredAt: number, recordedAt: number): RiskEvent | null {
  const connection = input.after.connection;
  let type: RiskEventType | null = null;
  if (!input.after.supported || afterRisk.state === 'UNSUPPORTED') type = 'UNSUPPORTED';
  else if (connection === 'STALE' || afterRisk.connection === 'STALE') type = 'STALE';
  else if (connection !== 'FRESH' || afterRisk.connection !== 'FRESH') type = 'DISCONNECTED';
  if (!type) return null;
  return {
    id: eventId(input.id), assignmentId: input.assignment.id, pairId: input.assignment.pairId,
    environment: input.assignment.environment, type, cause: 'DATA_QUALITY', occurredAt, recordedAt,
    spot: transition(input.before?.spotQty ?? null, input.after.spotQty),
    short: transition(input.before?.shortQty ?? null, input.after.shortQty),
    beforeRisk: null, afterRisk, evidenceIds: [],
    explanation: afterRisk.reason ?? 'The account observation cannot support a financial conclusion.',
  };
}

export function deriveRiskEvent(input: DeriveRiskEventInput): RiskEvent | null {
  const recordedAt = input.now ?? Date.now();
  const occurredAt = newest(input.after);
  const windowMs = input.correlationWindowMs ?? 15_000;
  if (!Number.isSafeInteger(recordedAt) || !Number.isSafeInteger(windowMs) || windowMs < 0) {
    throw new PlumbError('INVALID_EVENT', 'Risk event timing is invalid.');
  }
  const afterRisk = measureAssignedHedge(input.assignment, input.after, [], recordedAt);
  const quality = dataQualityEvent(input, afterRisk, occurredAt, recordedAt);
  if (quality) return quality;

  const spot = transition(input.before?.spotQty ?? null, input.after.spotQty);
  const short = transition(input.before?.shortQty ?? null, input.after.shortQty);
  if (!input.before) {
    return {
      id: eventId(input.id), assignmentId: input.assignment.id, pairId: input.assignment.pairId,
      environment: input.assignment.environment, type: 'BASELINE', cause: 'BASELINE', occurredAt, recordedAt,
      spot, short, beforeRisk: null, afterRisk, evidenceIds: [],
      explanation: 'Authenticated account quantities were recorded as the monitoring baseline.',
    };
  }

  const beforeRisk = measureAssignedHedge(input.assignment, input.before, [], newest(input.before));
  const spotDelta = new D(spot.delta ?? 0);
  const shortDelta = new D(short.delta ?? 0);
  if (spotDelta.isZero() && shortDelta.isZero()) return null;

  const pair = definition(input.assignment.pairId);
  const evidence = input.evidence ?? [];
  const spotMatch = spotDelta.isZero() ? null : matchingEvidence(evidence, input.assignment, 'SPOT', pair.spotSymbol,
    spotDelta.isPositive() ? 'Buy' : 'Sell', spot.delta!, occurredAt, windowMs);
  const shortMatch = shortDelta.isZero() ? null : matchingEvidence(evidence, input.assignment, 'LINEAR_PERPETUAL',
    pair.shortSymbol, shortDelta.isPositive() ? 'Sell' : 'Buy', short.delta!, occurredAt, windowMs);
  const matches = [...(spotMatch ?? []), ...(shortMatch ?? [])];
  const partial = matches.some(item => item.status === 'PARTIAL');
  const bothChanged = !spotDelta.isZero() && !shortDelta.isZero();
  const fullyCorroborated = (!spotDelta.isZero() ? spotMatch !== null : true) &&
    (!shortDelta.isZero() ? shortMatch !== null : true);
  let type: RiskEventType = bothChanged ? 'BOTH_CHANGED' : spotDelta.isZero() ? 'SHORT_CHANGE' : 'SPOT_CHANGE';
  let cause: DriftCause = 'UNKNOWN_CAUSE';
  let explanation = 'Account quantities changed without complete matching execution evidence.';
  if (fullyCorroborated && partial) {
    type = 'PARTIAL_EXECUTION';
    cause = 'PARTIAL_EXECUTION';
    explanation = 'The account change matches a partial authenticated execution.';
  } else if (fullyCorroborated && bothChanged) {
    cause = 'VERIFIED_ACCOUNT_EXECUTIONS';
    explanation = 'Both account-leg changes match authenticated execution evidence.';
  } else if (fullyCorroborated && spotMatch?.length) {
    cause = 'VERIFIED_SPOT_EXECUTION';
    explanation = 'The spot quantity change matches authenticated execution evidence.';
  } else if (fullyCorroborated && shortMatch?.length) {
    cause = 'VERIFIED_DERIVATIVE_EXECUTION';
    explanation = 'The short quantity change matches authenticated execution evidence.';
  }
  return {
    id: eventId(input.id), assignmentId: input.assignment.id, pairId: input.assignment.pairId,
    environment: input.assignment.environment, type, cause, occurredAt, recordedAt, spot, short,
    beforeRisk, afterRisk, evidenceIds: fullyCorroborated ? matches.map(item => item.id) : [], explanation,
  };
}

function validateStoredEvent(value: RiskEvent): RiskEvent {
  eventId(value.id);
  if (!Number.isSafeInteger(value.occurredAt) || !Number.isSafeInteger(value.recordedAt)) {
    throw new PlumbError('CORRUPT_EVENT_JOURNAL', 'The persisted risk event journal is invalid.', 500);
  }
  return structuredClone(value);
}

export class RiskEventJournal {
  private readonly store: KeyValueStore;
  private readonly key: string;

  constructor(store: KeyValueStore, key = 'risk-events-v2') {
    this.store = store;
    this.key = key;
  }

  list(): RiskEvent[] {
    const stored = this.store.get<unknown>(this.key);
    if (stored === null) return [];
    if (!Array.isArray(stored)) throw new PlumbError('CORRUPT_EVENT_JOURNAL', 'The persisted risk event journal is invalid.', 500);
    return (stored as RiskEvent[]).map(validateStoredEvent);
  }

  append(event: RiskEvent): RiskEvent {
    const next = validateStoredEvent(event);
    const events = this.list();
    if (events.some(existing => existing.id === next.id)) {
      throw new PlumbError('DUPLICATE_EVENT', 'This risk event is already recorded.');
    }
    events.push(next);
    this.store.set(this.key, events);
    return structuredClone(next);
  }

  exportJson(): string {
    return `${JSON.stringify(this.list(), null, 2)}\n`;
  }

  exportCsv(): string {
    const columns = ['id', 'assignmentId', 'pairId', 'environment', 'type', 'cause', 'occurredAt',
      'spotBefore', 'spotAfter', 'spotDelta', 'shortBefore', 'shortAfter', 'shortDelta', 'evidenceIds', 'explanation'];
    const cell = (value: string | number | null): string => {
      const text = value === null ? '' : String(value);
      return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    const rows = this.list().map(event => [event.id, event.assignmentId, event.pairId, event.environment,
      event.type, event.cause, event.occurredAt, event.spot.before, event.spot.after, event.spot.delta,
      event.short.before, event.short.after, event.short.delta, event.evidenceIds.join('|'), event.explanation]
      .map(cell).join(','));
    return `${columns.join(',')}\n${rows.length ? `${rows.join('\n')}\n` : ''}`;
  }
}

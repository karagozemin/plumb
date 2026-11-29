import { D, decimal, positive } from './hedge.ts';
import { PlumbError } from './types.ts';

export const LAB_ASSETS = ['BTC', 'ETH', 'SOL'] as const;
export const LAB_VENUES = ['Bybit demo', 'Coinbase scenario', 'Kraken scenario', 'Local scenario'] as const;
export type LabAsset = typeof LAB_ASSETS[number];
export type LabVenue = typeof LAB_VENUES[number];

export interface LabHedge {
  asset: LabAsset;
  spotVenue: LabVenue;
  shortVenue: LabVenue;
  spot: string;
  short: string;
  target: string;
  reference: string;
}

export interface LabReading {
  directionalNet: string;
  targetShort: string;
  ratioDrift: string;
  signedNotional: string;
  grossNotional: string;
  match: string | null;
}
export interface PaperSpotRepair {
  qty: string;
  remainingSpot: string;
  estimatedProceeds: string;
  preview: LabHedge;
}

export function labHedge(input: Record<string, unknown>): LabHedge {
  const asset = LAB_ASSETS.find(value => value === input.asset);
  const spotVenue = LAB_VENUES.find(value => value === input.spotVenue);
  const shortVenue = LAB_VENUES.find(value => value === input.shortVenue);
  if (!asset || !spotVenue || !shortVenue) throw new PlumbError('LAB_INPUT', 'Choose a supported asset and two scenario venues.');
  try {
    const checked = {
      asset, spotVenue, shortVenue, spot: decimal(input.spot), short: decimal(input.short),
      target: positive(input.target), reference: positive(input.reference),
    };
    if (new D(checked.target).gt('10')) throw new Error();
    return checked;
  } catch {
    throw new PlumbError('LAB_INPUT', 'Use nonnegative quantities, a positive price, and a target ratio above 0 and at most 10.');
  }
}

export function labReading(hedge: LabHedge): LabReading {
  const spot = new D(hedge.spot);
  const short = new D(hedge.short);
  const targetShort = spot.times(hedge.target);
  const max = D.max(targetShort, short);
  const directionalNet = spot.minus(short);
  return {
    directionalNet: directionalNet.toFixed(), targetShort: targetShort.toFixed(),
    ratioDrift: short.minus(targetShort).toFixed(),
    signedNotional: directionalNet.times(hedge.reference).toFixed(),
    grossNotional: spot.plus(short).times(hedge.reference).toFixed(),
    match: max.isZero() ? null : D.min(targetShort, short).div(max).times(100).toFixed(2),
  };
}

export function previewPaperSpotSale(hedge: LabHedge): PaperSpotRepair {
  const step = new D('0.001');
  const spot = new D(hedge.spot);
  const exactRemaining = new D(hedge.short).div(hedge.target);
  const qty = spot.minus(exactRemaining).div(step).floor().times(step);
  const estimatedProceeds = qty.times(hedge.reference);
  const remainingSpot = spot.minus(qty);
  if (qty.lt(step) || estimatedProceeds.lt('5') || estimatedProceeds.gt('5000') ||
      remainingSpot.times(hedge.target).lt(hedge.short)) {
    throw new PlumbError('LAB_LIMIT', 'No spot reduction meets the paper step and the 5–5,000 USDT limits.');
  }
  return { qty: qty.toFixed(3), remainingSpot: remainingSpot.toFixed(), estimatedProceeds: estimatedProceeds.toFixed(), preview: hedge };
}

export function applyPaperSpotSale(hedge: LabHedge, ticket: PaperSpotRepair): LabHedge {
  const expected = previewPaperSpotSale(hedge);
  if (JSON.stringify(expected) !== JSON.stringify(ticket)) {
    throw new PlumbError('LAB_CHANGED', 'Scenario inputs changed. Preview a new paper sale.');
  }
  return { ...hedge, spot: expected.remainingSpot };
}

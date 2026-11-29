import { D } from '../shared/hedge.ts';

export function number(value: string | null | undefined, places = 2, signed = false): string {
  if (value === null || value === undefined) return '—';
  const numeric = new D(value);
  const absolute = numeric.abs().toFixed(places);
  const [whole = '0', fraction] = absolute.split('.');
  const withGroups = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = numeric.isZero() ? '' : numeric.isNegative() ? '−' : signed ? '+' : '';
  const approximate = !numeric.isZero() && new D(absolute).isZero() ? '<' : '';
  return sign + approximate + withGroups + (fraction ? '.' + fraction : '');
}

export function compact(value: string | null, places = 0): string {
  if (value === null) return '—';
  const n = new D(value);
  if (n.abs().gte('1000000000000000')) {
    return (n.isNegative() ? '−' : '+') + n.abs().toExponential(2).replace('e+', 'e');
  }
  for (const [scale, unit] of [['1000000000000', 'T'], ['1000000000', 'B'], ['1000000', 'M']]) {
    if (n.abs().gte(scale!)) return number(n.div(scale!).toFixed(), 1, true) + unit;
  }
  return number(value, places, true);
}

export const percent = (value: string | null | undefined) => value == null ? '—' : new D(value).toDecimalPlaces(2).toFixed() + '%';
export const btc = (value: string | null | undefined, signed = false) => {
  if (value == null) return '—';
  const qty = new D(value);
  return number(value, Math.max(3, Math.min(8, qty.decimalPlaces())), signed);
};

export function age(ms: number | null): string {
  if (ms === null) return '—';
  const seconds = Math.floor(Math.max(ms, 0) / 1_000);
  return seconds > 99 ? '99+s' : seconds + 's';
}

import { D } from './hedge.ts';
import { PAIR, PlumbError } from './types.ts';
import type { KeyValueStore, VenueAdapter } from './adapter.ts';
import type { OrderEvidence, Snapshot } from './types.ts';

interface PaperState {
  spot: string;
  short: string;
  generation: number;
  orders: Record<string, OrderEvidence>;
}

export type PaperPrice = { price: string; ask: string; at: number };

export class PaperVenue implements VenueAdapter {
  readonly mode = 'paper' as const;
  private readonly store: KeyValueStore;
  private readonly now: () => number;
  private readonly publicPrice?: () => Promise<PaperPrice>;

  constructor(store: KeyValueStore, now = Date.now, publicPrice?: () => Promise<PaperPrice>) {
    this.store = store;
    this.now = now;
    this.publicPrice = publicPrice;
  }

  private state(): PaperState {
    return this.store.get<PaperState>('account') ?? { spot: '0.1', short: '0.1', generation: 0, orders: {} };
  }

  scenario(action: 'break' | 'reset'): void {
    const state = this.state();
    if (action === 'break') {
      if (state.spot !== '0.1' || state.short !== '0.1') {
        throw new PlumbError('RESET_REQUIRED', 'Reset the scenario before breaking this hedge again.');
      }
      this.store.set('account', { ...state, spot: '0.06', generation: state.generation + 1 });
      return;
    }
    this.store.set('account', { spot: '0.1', short: '0.1', generation: state.generation + 1, orders: {} });
  }

  async read(): Promise<Snapshot> {
    const quote = await this.publicPrice?.().catch(() => undefined);
    const state = this.state();
    const at = this.now();
    const useQuote = quote && at - quote.at < 3_000 && at >= quote.at;
    return {
      mode: this.mode, pairId: PAIR, observedAt: at, spotObservedAt: at, perpObservedAt: at,
      ordersObservedAt: at, accountObservedAt: at, instrumentObservedAt: at, priceObservedAt: useQuote ? quote.at : at,
      spotQty: state.spot, shortQty: state.short,
      refPrice: useQuote ? quote.price : '100000', askPrice: useQuote ? quote.ask : '100000',
      priceSource: useQuote ? 'BYBIT_INDEX' : 'ILLUSTRATIVE', positionIdx: 0,
      openOrders: [], liabilities: [],
      fingerprint: JSON.stringify([this.mode, state.generation, state.spot, state.short]),
      instrument: { step: '0.001', minQty: '0.001', maxMarketQty: '100', minNotional: '5', trading: true },
    };
  }

  async submit(qty: string, linkId: string): Promise<string> {
    const quote = await this.read();
    const state = this.state();
    if (state.orders[linkId]) throw new PlumbError('VERIFY_ORDER', 'Paper order identity already exists.');
    if (new D(qty).lte(0) || new D(qty).gt(state.short)) {
      throw new PlumbError('EXCHANGE_REJECTED', 'The paper order would exceed the short.');
    }
    const orderId = 'paper-' + linkId.slice(6);
    const at = this.now();
    const evidence: OrderEvidence = {
      orderId, state: 'FILLED', exchangeStatus: 'PaperFilled', cumulativeQty: qty, terminalAt: at,
      fills: [{ id: orderId + '-fill', qty, price: quote.askPrice, at, fee: '0', feeCurrency: 'USDT' }],
    };
    this.store.set('account', {
      ...state, short: new D(state.short).minus(qty).toFixed(),
      orders: { ...state.orders, [linkId]: evidence },
    });
    return orderId;
  }

  async evidence(linkId: string): Promise<OrderEvidence> {
    return this.state().orders[linkId] ??
      { orderId: null, state: 'UNKNOWN', exchangeStatus: null, cumulativeQty: '0', fills: [], terminalAt: null };
  }
}

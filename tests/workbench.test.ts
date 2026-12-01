import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPaperSpotSale, labHedge, labReading, previewPaperSpotSale } from '../shared/workbench.ts';
import { answerPaperQuestion, ensureOnDeviceSpeech } from '../src/paper-queries.ts';
import { RepairService } from '../shared/repair.ts';
import { PaperVenue } from '../shared/paper.ts';
import { memory } from './fixtures.ts';

test('A custom hedge ratio distinguishes target mismatch from absolute directional exposure', () => {
  const hedge = labHedge({
    asset: 'ETH', spotVenue: 'Coinbase scenario', shortVenue: 'Bybit demo',
    spot: '1.000', short: '0.6', target: '0.8', reference: '3000',
  });
  assert.deepEqual(labReading(hedge), {
    directionalNet: '0.4', targetShort: '0.8', ratioDrift: '-0.2',
    signedNotional: '1200', grossNotional: '4800', match: '75.00',
  });
  const preview = previewPaperSpotSale(hedge);
  assert.equal(preview.qty, '0.250');
  assert.equal(preview.estimatedProceeds, '750');
  assert.equal(applyPaperSpotSale(hedge, preview).spot, '0.75');
  assert.throws(() => applyPaperSpotSale({ ...hedge, reference: '3010' }, preview), { code: 'LAB_CHANGED' });
  assert.throws(() => labHedge({ ...hedge, target: '0' }), { code: 'LAB_INPUT' });
  assert.throws(() => previewPaperSpotSale({ ...hedge, short: '1.1' }), { code: 'LAB_LIMIT' });
});

test('Paper voice/text questions cannot execute a repair', async () => {
  const store = memory();
  const service = new RepairService(new PaperVenue(store), store, { writable: true, tolerance: '0', cap: '5000' });
  const status = await service.status();
  assert.match(answerPaperQuestion('What is my net exposure?', status), /0\.00 USDT/);
  assert.match(answerPaperQuestion('Sell BTC now', status), /Ask for/);
  assert.equal(service.peek().execution, null);
});

test('browser speech requires an available local model and never silently falls back remote', async () => {
  class Available extends EventTarget {
    static async available() { return 'available'; }
    processLocally = true; lang = ''; start() {} abort() {}
  }
  assert.equal(await ensureOnDeviceSpeech(Available), true);
  class Installable extends Available {
    static checks = 0;
    static override async available() { return ++this.checks === 1 ? 'downloadable' : 'available'; }
    static async install() { return true; }
  }
  assert.equal(await ensureOnDeviceSpeech(Installable), true);
  class Unavailable extends Available { static override async available() { return 'unavailable'; } }
  assert.equal(await ensureOnDeviceSpeech(Unavailable), false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advance, payType, payTypeLabel, compareEmployerTraits, salaryCeiling, incidentRates, encodeSave, decodeSave } from '../public/engine.js';
import { simulationProfile } from '../scripts/simulate-life-realism.mjs';

test('treatment table, large employer and labels', () => {
  for (const [workModel, values] of Object.entries({ services: [.97, 1, 1.25], product: [1.05, 1.15, 1.1], inhouse: [1, .9, .9], public: [.93, .5, .7], self: [1, 1, 1], unknown: [1, 1, 1] })) {
    const t = payType({ workModel });
    assert.deepEqual([t.pay, t.stability, t.load], values);
    assert.ok(Object.values(t.stars).every(n => n >= 1 && n <= 5));
  }
  assert.equal(payType({ workModel: 'services', companyType: 'large' }).stability, .85);
  assert.equal(payTypeLabel({ workModel: 'unknown' }), '');
  assert.match(payTypeLabel({ workModel: 'public' }), /^給与.+ 安定.+ ゆとり.+$/);
});

test('boundary gates both ceiling branches and incident rates', () => {
  const g = createGame(simulationProfile({ workModel: 'product' }), 'steady', 42);
  const old = { ...g, payTypeFrom: 110 }, active = { ...g, payTypeFrom: 0 };
  for (const payRealismFrom of [0, 110]) {
    const a = salaryCeiling({ ...active, payRealismFrom });
    const b = salaryCeiling({ ...old, payRealismFrom });
    assert.equal(a, Math.round(b * 1.05));
  }
  const before = incidentRates(old, 'focus'), after = incidentRates(active, 'focus');
  assert.equal(after.layoff, before.layoff * 1.15);
  assert.equal(after.burnout, before.burnout * 1.1);
  assert.deepEqual(incidentRates({ ...old, employer: { ...old.employer, workModel: 'unknown' } }, 'focus'), before);
});

test('foreign companyType offers higher pay ceiling and scout odds with higher layoff and burnout risk', () => {
  const dom = { workModel: 'product', companyType: 'large' };
  const fgn = { workModel: 'product', companyType: 'foreign' };
  const domType = payType(dom), fgnType = payType(fgn);
  assert.ok(fgnType.pay > domType.pay);
  assert.ok(fgnType.stability > domType.stability * 2);
  assert.ok(fgnType.load > domType.load);
  const diff = compareEmployerTraits(dom, fgn);
  assert.equal(diff.pay, 'up');
  assert.equal(diff.stability, 'down');
  assert.equal(diff.load, 'heavier');

  const gDom = createGame(simulationProfile({ age: 30, region: 'metro', companyType: 'large', workModel: 'product' }), 'steady', 42);
  const gFgn = createGame(simulationProfile({ age: 30, region: 'metro', companyType: 'foreign', workModel: 'product' }), 'steady', 42);
  assert.ok(salaryCeiling(gFgn) > salaryCeiling(gDom) * 1.2);
  const rDom = incidentRates(gDom, 'focus'), rFgn = incidentRates(gFgn, 'focus');
  assert.ok(rFgn.layoff > rDom.layoff * 2);
  assert.ok(rFgn.burnout > rDom.burnout);
  assert.ok(rFgn.scout > rDom.scout);

  // Moving into a foreign firm is valid and survives save/decode roundtrip.
  const moved = advance(gDom, { id: 'switch', target: 'custom', name: '外資クラウド社', role: 'tech', companyType: 'foreign', workModel: 'product' });
  assert.equal(moved.employer.companyType, 'foreign');
  assert.deepEqual(decodeSave(encodeSave(moved)), moved);
});

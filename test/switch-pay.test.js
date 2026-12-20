import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advance, decodeSave, encodeSave, replay, rewindTo, compareWorlds, switchPayChange, switchPayStatsForAge, choiceForecast, incidentRates, careerSnapshotOdds, compareEmployerTraits, japanTakeHomeEstimate, MAX_AGE } from '../public/engine.js';
import { simulationProfile } from '../scripts/simulate-life-realism.mjs';
import { measureWorkLife } from '../scripts/simulate-switch-pay.mjs';

test('bands follow the 2024 labour survey shares of pay change after a move', () => {
  const draws = Array.from({ length: 10000 }, (_, k) => switchPayChange((k + 0.5) / 10000));
  const share = (f) => draws.filter(f).length / draws.length;
  assert.ok(Math.abs(share((r) => r >= 0.1) - 0.311) < 0.005);
  assert.ok(Math.abs(share((r) => r <= -0.1) - 0.217) < 0.005);
  assert.ok(Math.abs(share((r) => Math.abs(r) <= 0.01) - 0.284) < 0.005);
  assert.ok(draws.every((r) => r >= -0.3 && r <= 0.35));
});

test('synthetic careers land near the survey tails', () => {
  const { switchPay, switches } = measureWorkLife({ seeds: 300 });
  assert.ok(switches > 300);
  assert.ok(switchPay.up10 > 24 && switchPay.up10 < 36, `up10 ${switchPay.up10}`);
  assert.ok(switchPay.down10 > 17 && switchPay.down10 < 30, `down10 ${switchPay.down10}`);
});

test('older saves keep their recorded moves and the new rule starts at the boundary', () => {
  const move = { id: 'switch', target: 'custom', name: '合成勤務先', role: 'tech', companyType: 'small' };
  const fresh = createGame(simulationProfile({ age: 30 }), 'steady', 7919);
  const saved = JSON.parse(encodeSave(advance(fresh, move)));
  delete saved.switchPayFrom;
  const old = decodeSave(JSON.stringify(saved));
  assert.equal(old.switchPayFrom, 1);
  const legacy = advance(createGame(simulationProfile({ age: 30 }), 'steady', 7919,
    ...Array(22).fill(0), 'standard', 0, 110), move);
  assert.equal(old.salary, legacy.salary);
  assert.notEqual(advance(fresh, move).salary, legacy.salary);
});

test('switch pay boundary survives save, replay, rewind and comparison and rejects invalid values', () => {
  const profile = simulationProfile({ age: 30 });
  let g = createGame(profile, 'steady', 42, ...Array(22).fill(0), 'standard', 0, 7);
  g = advance(advance(g, 'rest'), 'rest');
  assert.deepEqual(decodeSave(encodeSave(g)), g);
  assert.deepEqual(replay(profile, g.scenario, g.seed, g.decisions, {}, false, ...Array(22).fill(0), undefined, g.era, 0, 7), g);
  assert.equal(rewindTo(g, 1).switchPayFrom, 7);
  for (const world of compareWorlds(g)) assert.equal(world.switchPayFrom, 7);
  const save = JSON.parse(encodeSave(g));
  for (const invalid of [-1, MAX_AGE + 1, 1.5, null]) {
    assert.throws(() => createGame(profile, 'steady', 42, ...Array(22).fill(0), 'standard', 0, invalid));
    assert.throws(() => encodeSave({ ...g, switchPayFrom: invalid }));
    assert.throws(() => decodeSave(JSON.stringify({ ...save, switchPayFrom: invalid })));
  }
});

test('age-stratified switch pay follows the 2024 labour survey age brackets', () => {
  const young = switchPayStatsForAge(23);
  const mid = switchPayStatsForAge(37);
  const senior = switchPayStatsForAge(62);
  assert.equal(young.label, '20〜24歳');
  assert.ok(young.up > 0.5 && young.down < 0.18);
  assert.ok(mid.up > 0.44 && mid.down < 0.26);
  assert.ok(senior.up < 0.15 && senior.down > 0.6);

  const drawsYoung = Array.from({ length: 5000 }, (_, k) => switchPayChange((k + 0.5) / 5000, 23));
  const drawsSenior = Array.from({ length: 5000 }, (_, k) => switchPayChange((k + 0.5) / 5000, 62));
  const upShare = (arr) => arr.filter((r) => r > 0.01).length / arr.length;
  const downShare = (arr) => arr.filter((r) => r < -0.01).length / arr.length;
  assert.ok(Math.abs(upShare(drawsYoung) - young.up) < 0.02);
  assert.ok(Math.abs(downShare(drawsYoung) - young.down) < 0.02);
  assert.ok(Math.abs(upShare(drawsSenior) - senior.up) < 0.02);
  assert.ok(Math.abs(downShare(drawsSenior) - senior.down) < 0.02);
});

test('switchPayAgeFrom boundary preserves older saves and survives roundtrip', () => {
  const move = { id: 'switch', target: 'custom', name: '合成勤務先', role: 'tech', companyType: 'small' };
  const fresh = createGame(simulationProfile({ age: 61 }), 'steady', 7919);
  const saved = JSON.parse(encodeSave(advance(fresh, move)));
  delete saved.switchPayAgeFrom;
  const old = decodeSave(JSON.stringify(saved));
  assert.equal(old.switchPayAgeFrom, 1);

  let g = createGame(simulationProfile({ age: 35 }), 'steady', 42, ...Array(22).fill(0), 'standard', 0, 0, 5);
  g = advance(advance(g, 'rest'), 'rest');
  assert.deepEqual(decodeSave(encodeSave(g)), g);
  assert.equal(rewindTo(g, 1).switchPayAgeFrom, 5);
  for (const world of compareWorlds(g)) assert.equal(world.switchPayAgeFrom, 5);
  const raw = JSON.parse(encodeSave(g));
  for (const invalid of [-1, MAX_AGE + 1, 1.5, null]) {
    assert.throws(() => createGame(simulationProfile({ age: 35 }), 'steady', 42, ...Array(22).fill(0), 'standard', 0, 0, invalid));
    assert.throws(() => encodeSave({ ...g, switchPayAgeFrom: invalid }));
    assert.throws(() => decodeSave(JSON.stringify({ ...raw, switchPayAgeFrom: invalid })));
  }
});

test('choiceForecast exposes workRisks matching engine incidentRates and age switch stats', () => {
  const g = createGame(simulationProfile({ age: 32 }), 'steady', 42);
  const focusForecast = choiceForecast(g, 'focus');
  const rates = incidentRates(g, 'focus', g.employer);
  assert.ok(focusForecast.workRisks);
  assert.ok(Math.abs(focusForecast.workRisks.mentalLeave - ((rates.burnout ?? 0) + (rates.harassment ?? 0) / 6)) < 1e-9);
  assert.ok(Math.abs(focusForecast.workRisks.layoff - (rates.layoff ?? 0)) < 1e-9);
  assert.equal(focusForecast.workRisks.switchAgeStats, null);

  const move = { id: 'switch', target: 'custom', name: '自社プロダクト社', role: 'tech', companyType: 'large', workModel: 'product' };
  const switchForecast = choiceForecast(g, move);
  assert.equal(switchForecast.workRisks.switchAgeStats.label, '30〜34歳');
});

test('careerSnapshotOdds reports live probabilities matching incidentRates and tracks promotion eligibility', () => {
  const g = createGame(simulationProfile({ age: 30, health: 28 }), 'steady', 42);
  const snap = careerSnapshotOdds(g);
  const rates = incidentRates(g, 'focus', g.employer);
  assert.ok(snap.workSuccess > 0 && snap.workSuccess < 1);
  assert.ok(Math.abs(snap.mentalLeave - ((rates.burnout ?? 0) + (rates.harassment ?? 0) / 6)) < 1e-9);
  assert.ok(Math.abs(snap.layoff - (rates.layoff ?? 0)) < 1e-9);
  assert.ok(Math.abs(snap.scout - (rates.scout ?? 0)) < 1e-9);
  assert.equal(snap.switchAgeStats.label, '30〜34歳');
  assert.ok(snap.yearsToOfferEligible >= 0);
});

test('compareEmployerTraits compares pay ceiling, stability, and mental load between employers', () => {
  const services = { workModel: 'services', companyType: 'small' };
  const productLarge = { workModel: 'product', companyType: 'large' };
  const publicOrg = { workModel: 'public', companyType: 'public' };
  const toProduct = compareEmployerTraits(services, productLarge);
  assert.equal(toProduct.pay, 'up');
  assert.equal(toProduct.load, 'lighter');
  const toPublic = compareEmployerTraits(services, publicOrg);
  assert.equal(toPublic.pay, 'down');
  assert.equal(toPublic.stability, 'up');
  assert.equal(toPublic.load, 'lighter');
});

test('japanTakeHomeEstimate models progressive Japanese income tax, resident tax, and social insurance', () => {
  assert.equal(japanTakeHomeEstimate(0).net, 0);
  const t300 = japanTakeHomeEstimate(300);
  const t500 = japanTakeHomeEstimate(500);
  const t800 = japanTakeHomeEstimate(800);
  const t1000 = japanTakeHomeEstimate(1000);
  const t1500 = japanTakeHomeEstimate(1500);
  const t2000 = japanTakeHomeEstimate(2000);
  assert.ok(t300.effectiveRate > 0.77 && t300.effectiveRate < 0.83, `300 rate ${t300.effectiveRate}`);
  assert.ok(t500.effectiveRate > 0.75 && t500.effectiveRate < 0.81, `500 rate ${t500.effectiveRate}`);
  assert.ok(t1000.effectiveRate > 0.69 && t1000.effectiveRate < 0.76, `1000 rate ${t1000.effectiveRate}`);
  assert.ok(t1500.effectiveRate > 0.64 && t1500.effectiveRate < 0.71, `1500 rate ${t1500.effectiveRate}`);
  assert.ok(t300.effectiveRate > t800.effectiveRate && t800.effectiveRate > t1000.effectiveRate && t1000.effectiveRate > t1500.effectiveRate && t1500.effectiveRate > t2000.effectiveRate);
  assert.equal(Math.round(t1000.net + t1000.tax + t1000.socialInsurance), 1000);
});

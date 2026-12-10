import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBody, navyBodyFat, mifflinStJeor, ffmi, deurenbergBodyFat } from '../js/engine/bodycomp.js';
import { simulate } from '../js/engine/simulate.js';
import { buildPlan, comparePaces, recommendGoal, whatIf } from '../js/engine/strategy.js';
import { macroTargets } from '../js/engine/nutrition.js';
import { planDay, planWeek } from '../js/engine/mealplan.js';
import { allowedFoods } from '../js/engine/foods.js';
import { trainingPlan } from '../js/engine/training.js';
import { analyzeProgress, recommendAdjustment, trend } from '../js/engine/tracker.js';
import { answer } from '../js/engine/coach.js';
import { kgToLb, lbToKg, ftInToCm, cmToFtIn } from '../js/engine/units.js';

const man = { sex: 'male', age: 30, heightCm: 178, weightKg: 90, activity: 'light', experience: 'beginner', trainingDays: 4, equipment: 'gym', bodyFatMethod: 'known', bodyFat: 25, goal: 'auto', pace: 'moderate', diet: 'omnivore', exclusions: [], mealsPerDay: 4 };
const leanMan = { ...man, weightKg: 72, heightCm: 180, bodyFat: 12, experience: 'intermediate', activity: 'moderate' };
const woman = { sex: 'female', age: 35, heightCm: 165, weightKg: 68, activity: 'light', experience: 'none', trainingDays: 3, equipment: 'home', bodyFatMethod: 'navy', neckCm: 33, waistCm: 80, hipCm: 102, goal: 'auto', pace: 'moderate', diet: 'vegan', exclusions: ['soy'], mealsPerDay: 3 };

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}±${tol}, got ${a}`);

test('unit conversions round-trip', () => {
  near(lbToKg(kgToLb(80)), 80, 1e-9);
  near(ftInToCm(5, 10), 177.8, 0.01);
  assert.deepEqual(cmToFtIn(177.8), { ft: 5, inch: 10 });
});

test('Mifflin-St Jeor matches the published formula', () => {
  near(mifflinStJeor({ sex: 'male', age: 30, weightKg: 80, heightCm: 180 }), 1780, 0.01);
  near(mifflinStJeor({ sex: 'female', age: 30, weightKg: 60, heightCm: 165 }), 1320.25, 0.01);
});

test('Navy body fat gives plausible values and rejects bad input', () => {
  const m = navyBodyFat({ sex: 'male', heightCm: 178, neckCm: 39, waistCm: 90 });
  near(m, 19, 3, 'male navy');
  const f = navyBodyFat({ sex: 'female', heightCm: 165, neckCm: 33, waistCm: 80, hipCm: 102 });
  near(f, 33, 4, 'female navy');
  assert.equal(navyBodyFat({ sex: 'male', heightCm: 178, neckCm: 40, waistCm: 38 }), null);
  assert.equal(navyBodyFat({ sex: 'female', heightCm: 165, neckCm: 33, waistCm: 80 }), null);
});

test('Deurenberg estimate is in range', () => {
  const bf = deurenbergBodyFat({ sex: 'male', age: 30, weightKg: 80, heightCm: 180 });
  near(bf, 19, 3);
});

test('FFMI normalisation', () => {
  const r = ffmi(70, 180);
  near(r.raw, 21.6, 0.05);
  near(r.normalized, 21.6, 0.05);
});

test('analysis is internally consistent', () => {
  const a = analyzeBody(man);
  near(a.fatKg + a.leanKg, man.weightKg, 1e-9);
  near(a.bf, 25, 1e-9);
  assert.ok(a.tdee > a.rmr);
  assert.ok(a.tdee > 2200 && a.tdee < 3000, `tdee ${a.tdee}`);
});

test('goal recommendation follows body composition', () => {
  assert.equal(recommendGoal(man, analyzeBody(man)).goal, 'cut');
  assert.equal(recommendGoal(leanMan, analyzeBody(leanMan)).goal, 'bulk');
  const under = { ...leanMan, weightKg: 55, bodyFat: 10 };
  assert.equal(recommendGoal(under, analyzeBody(under)).goal, 'bulk');
  const teen = { ...man, age: 16 };
  assert.equal(recommendGoal(teen, analyzeBody(teen)).goal, 'recomp');
});

test('simulator conserves energy at maintenance and moves the right way', () => {
  const a = analyzeBody({ ...man, trainingDays: 0, experience: 'none' });
  const maint = simulate({ profile: man, analysis: a, training: false, phases: [{ type: 'maintain', fixedIntake: a.tdee, maxDays: 56 }] });
  near(maint.end.weight, man.weightKg, 0.3, 'maintenance weight');
  const deficit = simulate({ profile: man, analysis: a, training: false, phases: [{ type: 'cut', fixedIntake: a.tdee - 500, maxDays: 70 }] });
  // ~500 kcal/day for 10 weeks ≈ 4.5 kg, less once expenditure adapts.
  const lost = man.weightKg - deficit.end.weight;
  assert.ok(lost > 3 && lost < 5.5, `lost ${lost}`);
  const surplus = simulate({ profile: man, analysis: a, training: false, phases: [{ type: 'bulk', fixedIntake: a.tdee + 400, maxDays: 70 }] });
  assert.ok(surplus.end.weight > man.weightKg + 1.5);
});

test('training preserves lean mass in a deficit', () => {
  const a = analyzeBody(man);
  const ph = [{ type: 'cut', fixedIntake: a.tdee - 600, maxDays: 84 }];
  const trained = simulate({ profile: man, analysis: a, training: true, phases: ph });
  const untrained = simulate({ profile: man, analysis: a, training: false, proteinOk: false, phases: ph });
  assert.ok(trained.end.ffm > untrained.end.ffm + 0.5, 'training keeps muscle');
});

test('cut plan reaches target and faster paces are quicker', () => {
  const plan = buildPlan(man);
  assert.equal(plan.goal, 'cut');
  assert.ok(plan.goalReached);
  assert.ok(plan.startKcal < plan.analysis.tdee);
  const c = comparePaces(man);
  assert.ok(c.aggressive.weeks < c.moderate.weeks && c.moderate.weeks < c.conservative.weeks);
  assert.ok(c.aggressive.leanChange <= c.conservative.leanChange, 'faster costs more lean');
});

test('bulk plan gains lean mass at a realistic rate', () => {
  const plan = buildPlan(leanMan);
  assert.equal(plan.goal, 'bulk');
  const yr = plan.sim.daily.at(-1);
  const leanGain = yr.ffm - plan.analysis.leanKg;
  assert.ok(leanGain > 1 && leanGain < 6, `lean gain ${leanGain}`);
});

test('calories never go below the safety floor', () => {
  const small = { ...woman, weightKg: 60, heightCm: 155, activity: 'sedentary', pace: 'aggressive' };
  const plan = buildPlan(small);
  for (const d of plan.sim.daily) assert.ok(d.intake >= 1200, `intake ${d.intake}`);
});

test('macros add up to calories', () => {
  const a = analyzeBody(man);
  for (const type of ['cut', 'bulk', 'maintain', 'recomp']) {
    const m = macroTargets(man, a, type, 2200);
    near(m.protein * 4 + m.carbs * 4 + m.fat * 9, 2200, 25, type);
    assert.ok(m.protein >= 120);
  }
});

test('meal plans respect diet and exclusions and land near targets', () => {
  const allowed = new Set(allowedFoods('vegan', ['soy']).map((f) => f.id));
  const macros = { kcal: 1800, protein: 130, carbs: 190, fat: 55 };
  for (let seed = 1; seed <= 6; seed++) {
    const d = planDay({ macros, meals: 3, diet: 'vegan', exclusions: ['soy'], goalType: 'cut', seed });
    for (const m of d.meals) for (const e of m.entries) assert.ok(allowed.has(e.food.id), e.food.id);
    near(d.totals.kcal, 1800, 1800 * 0.12, 'kcal');
  }
  const w = planWeek({ macros: { kcal: 2600, protein: 160, carbs: 320, fat: 75 }, meals: 4, diet: 'omnivore', exclusions: [], goalType: 'bulk', seed: 3 });
  assert.equal(w.days.length, 7);
  assert.ok(w.grocery.length > 5);
});

test('training plan matches days and equipment', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const t = trainingPlan({ trainingDays: n, experience: 'beginner', equipment: 'bodyweight', goalType: 'cut' });
    assert.equal(t.days.length, n);
    assert.ok(t.days.every((d) => d.exercises.length >= 4));
  }
});

test('tracker trend and adaptive maintenance', () => {
  // 28 days eating 2000 kcal, losing 0.5 kg/week with noise.
  const entries = Array.from({ length: 28 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
    weightKg: 90 - i * (0.5 / 7) + (i % 3 - 1) * 0.4,
    kcal: 2000,
  }));
  const t = trend(entries);
  assert.equal(t.length, 28);
  const p = analyzeProgress(entries, { formulaTdee: 2500, plannedKcal: 2000 });
  near(p.kgPerWeek, -0.5, 0.12, 'rate');
  near(p.observedTdee, 2000 + 0.5 / 7 * 7700, 150, 'observed TDEE');
  assert.ok(p.confidence > 0.9);
  const adj = recommendAdjustment(p, { targetPctPerWeek: -1, currentKcal: 2000, sex: 'male' });
  assert.ok(adj.change < 0, 'should recommend eating less to go faster');
});

test('what-if fixed intake plateaus', () => {
  const r = whatIf(man, { kcal: 2000, weeks: 52 });
  const d = r.sim.daily;
  const firstQ = d[0].weight - d[90].weight;
  const lastQ = d[270].weight - d[363].weight;
  assert.ok(lastQ < firstQ, 'loss slows down over time');
});

test('coach answers with plan numbers and handles unknown questions', () => {
  const plan = buildPlan(man);
  const ctx = { units: 'metric', training: trainingPlan({ trainingDays: 4 }) };
  const r = answer('how much protein?', plan, ctx);
  assert.ok(r.paragraphs.join(' ').includes(String(plan.macros.protein)));
  const u = answer('what is the capital of France', plan, ctx);
  assert.equal(u.topics.length, 0);
});

// ---------------------------------------------------------------- cloud merge
import { mergeSnapshots } from '../js/cloud.js';

test('cloud merge combines weigh-ins and keeps the newest profile', () => {
  const local = {
    updatedAt: '2026-12-10T10:00:00Z', profile: { weightKg: 80 },
    log: [{ date: '2026-12-01', weightKg: 81 }, { date: '2026-12-03', weightKg: 80.5, editedAt: '2026-12-03T08:00:00Z' }],
  };
  const remote = {
    updatedAt: '2026-12-09T10:00:00Z', profile: { weightKg: 82 },
    log: [{ date: '2026-12-02', weightKg: 80.8 }, { date: '2026-12-03', weightKg: 79, editedAt: '2026-12-02T08:00:00Z' }],
  };
  const m = mergeSnapshots(local, remote);
  assert.equal(m.profile.weightKg, 80, 'newer snapshot profile wins');
  assert.deepEqual(m.log.map((e) => e.date), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(m.log[2].weightKg, 80.5, 'most recently edited entry wins');
  assert.equal(m.updatedAt, '2026-12-10T10:00:00.000Z');
});

test('cloud merge respects deletions made after an entry was saved', () => {
  const local = { updatedAt: '2026-12-10T10:00:00Z', log: [], deleted: { '2026-12-02': '2026-12-10T09:00:00Z' } };
  const remote = { updatedAt: '2026-12-09T10:00:00Z', log: [{ date: '2026-12-02', weightKg: 80, editedAt: '2026-12-02T07:00:00Z' }] };
  assert.equal(mergeSnapshots(local, remote).log.length, 0);
  // Re-adding the date after the delete brings it back.
  const readd = { updatedAt: '2026-12-11T10:00:00Z', log: [{ date: '2026-12-02', weightKg: 79, editedAt: '2026-12-11T07:00:00Z' }] };
  assert.equal(mergeSnapshots(readd, local).log.length, 1);
});

test('cloud merge with one side missing returns the other', () => {
  const s = { updatedAt: '2026-12-10T10:00:00Z', log: [] };
  assert.equal(mergeSnapshots(null, s), s);
  assert.equal(mergeSnapshots(s, null), s);
});

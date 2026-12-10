// Strategy: choose the best approach for a person, turn it into phases, run
// the simulator, and compare paces to find the quickest sensible route.

import { clamp, round } from './units.js';
import { analyzeBody, bodyFatTargets } from './bodycomp.js';
import { simulate, weekly } from './simulate.js';
import { macroTargets } from './nutrition.js';

export const GOALS = {
  auto: 'Let the AI decide (recommended)',
  cut: 'Lose fat (cut)',
  bulk: 'Build muscle (lean bulk)',
  recomp: 'Recomposition (lose fat and build muscle slowly)',
  maintain: 'Maintain and get fitter',
};

export const PACES = {
  conservative: 'Steady: easiest to stick to, keeps the most muscle',
  moderate: 'Balanced: good speed with good muscle retention',
  aggressive: 'Fastest: quickest results, harder to sustain',
};

/** Recommend a goal from body composition, with the reasoning shown to the user. */
export function recommendGoal(profile, a) {
  const t = bodyFatTargets(profile.sex);
  const novice = profile.experience === 'none' || profile.experience === 'beginner';
  const r = (goal, reason) => ({ goal, reason });
  if (a.bmi < 18.5) return r('bulk', 'You are underweight, so the priority is gaining weight. With training, a good share of it will be muscle.');
  if (a.bf <= t.essential + 2) return r('bulk', 'You are already very lean. Dieting further would cost muscle and health, so building muscle is the best use of your time.');
  if (profile.age < 18) {
    if (a.bf > t.cutStartAbove + 5) return r('recomp', 'You are still growing, so a gentle approach is best: eat about maintenance with plenty of protein, train, and let your height catch up to your weight.');
    return r('recomp', 'You are still growing. Eat enough, train hard and sleep well; aggressive cutting or bulking is not needed.');
  }
  if (a.bf > t.cutStartAbove) {
    return r('cut', `At ${round(a.bf)}% body fat, losing fat first gives the biggest improvement in health, looks and how well you later use a surplus. ${novice ? 'As a beginner you will also build some muscle while cutting.' : ''}`.trim());
  }
  if (a.bf > t.bulkCeiling) {
    if (novice) return r('recomp', `At ${round(a.bf)}% body fat and new to lifting, you can lose fat and gain muscle at the same time. Eat a little under maintenance and train hard.`);
    return r('cut', `At ${round(a.bf)}% body fat, a short cut to about ${t.lean}% sets you up for a longer, cleaner lean bulk afterwards.`);
  }
  if (a.pctOfPotential > 95) return r('maintain', 'You are close to your natural muscular potential. Focus on maintaining, performance and fine-tuning.');
  return r('bulk', `At ${round(a.bf)}% body fat you are lean enough that a controlled surplus mostly builds muscle. You have about ${round(a.leanToGainKg, 1)} kg of lean mass left to gain before your estimated natural limit.`);
}

/** Weekly rate of change (% body weight/week) for a goal and pace. */
export function rateFor(goal, pace, profile, a) {
  const t = bodyFatTargets(profile.sex);
  if (goal === 'cut') {
    const veryHigh = a.bf > t.cutStartAbove + 5;
    const lean = a.bf < t.lean + 3;
    const table = veryHigh
      ? { conservative: -0.6, moderate: -0.9, aggressive: -1.25 }
      : lean
        ? { conservative: -0.4, moderate: -0.6, aggressive: -0.8 }
        : { conservative: -0.5, moderate: -0.75, aggressive: -1.0 };
    let rate = table[pace] ?? table.moderate;
    if (profile.age < 18) rate = Math.max(rate, -0.5);
    return rate;
  }
  if (goal === 'bulk') {
    // Aragon's guide: monthly gain of 1–1.5% (beginner), 0.5–1% (intermediate), 0.25–0.5% (advanced).
    const monthly = {
      none: [1.0, 1.25, 1.75], beginner: [1.0, 1.25, 1.6],
      intermediate: [0.5, 0.75, 1.0], advanced: [0.25, 0.4, 0.6],
    }[profile.experience] ?? [0.5, 0.75, 1.0];
    const i = { conservative: 0, moderate: 1, aggressive: 2 }[pace] ?? 1;
    let m = monthly[i];
    if (profile.sex === 'female') m *= 0.75;
    if (a.bmi < 18.5) m = Math.max(m, 1.5);
    return m / 4.33;
  }
  if (goal === 'recomp') {
    const hi = a.bf > t.bulkCeiling;
    return { conservative: hi ? -0.15 : 0, moderate: hi ? -0.25 : -0.1, aggressive: hi ? -0.4 : -0.2 }[pace] ?? -0.1;
  }
  return 0;
}

/** Carbs (g/day) for a phase type at a calorie level; used by the water/glycogen model. */
function phaseCarbs(profile, a, type, kcal) {
  return macroTargets(profile, a, type, kcal).carbs;
}

/** The target body fat a cut ends at (user target if set, else lean). */
export function cutTarget(profile, a) {
  const t = bodyFatTargets(profile.sex);
  if (profile.targetBodyFat) return clamp(profile.targetBodyFat, t.essential + 3, a.bf - 1);
  // From very high body fat, aim for a healthy milestone first rather than "shredded".
  if (a.bf > t.healthyMax + 8) return profile.sex === 'female' ? 28 : 18;
  return t.lean;
}

/**
 * Build the list of phases for a primary goal at a pace, followed by a sensible
 * "what comes next" so the forecast covers the whole horizon.
 */
export function buildPhases(profile, a, goal, pace, { horizonWeeks = 52, dietBreaks = true } = {}) {
  const t = bodyFatTargets(profile.sex);
  const tdee = a.tdee;
  const carbs = (type, rate) => phaseCarbs(profile, a, type, tdee * (1 + rate / 100 * 5));
  const phases = [];
  const rate = rateFor(goal, pace, profile, a);

  if (goal === 'cut') {
    const target = cutTarget(profile, a);
    const chunk = dietBreaks ? 10 * 7 : 104 * 7;
    for (let i = 0; i < 12; i++) {
      phases.push({
        type: 'cut', label: 'Fat loss', ratePctPerWeek: rate, maxDays: chunk, group: 'main',
        stopAtBf: profile.targetWeightKg ? null : target, stopAtWeight: profile.targetWeightKg || null,
        carbs: carbs('cut', rate),
      });
      if (dietBreaks) phases.push({ type: 'maintain', label: 'Diet break', ratePctPerWeek: 0, maxDays: 7, group: 'main', carbs: carbs('maintain', 0) });
    }
    phases.push({ type: 'maintain', label: 'Reverse to maintenance', ratePctPerWeek: 0, maxDays: 14, carbs: carbs('maintain', 0) });
    phases.push({ type: 'bulk', label: 'Lean bulk', ratePctPerWeek: rateFor('bulk', 'conservative', profile, a), maxDays: 104 * 7, stopAtBf: t.bulkCeiling, carbs: carbs('bulk', 0.3) });
  } else if (goal === 'bulk') {
    phases.push({
      type: 'bulk', label: 'Lean bulk', ratePctPerWeek: rate, maxDays: 104 * 7, group: 'main',
      stopAtBf: Math.max(t.bulkCeiling, a.bf + 3), stopAtWeight: profile.targetWeightKg || null,
      carbs: carbs('bulk', rate),
    });
    phases.push({ type: 'cut', label: 'Mini-cut', ratePctPerWeek: rateFor('cut', 'aggressive', profile, a), maxDays: 8 * 7, stopAtBf: t.lean + 1, carbs: carbs('cut', -1) });
    phases.push({ type: 'bulk', label: 'Lean bulk', ratePctPerWeek: rate, maxDays: 104 * 7, carbs: carbs('bulk', rate) });
  } else if (goal === 'recomp') {
    phases.push({ type: 'recomp', label: 'Recomposition', ratePctPerWeek: rate, maxDays: horizonWeeks * 7, group: 'main', carbs: carbs('recomp', rate) });
  } else {
    phases.push({ type: 'maintain', label: 'Maintenance', ratePctPerWeek: 0, maxDays: horizonWeeks * 7, group: 'main', carbs: carbs('maintain', 0) });
  }
  return phases;
}

/** Run a full plan: analysis + goal + phases + simulation + per-phase macros. */
export function buildPlan(profile, options = {}) {
  const a = analyzeBody(profile);
  const rec = recommendGoal(profile, a);
  const goal = profile.goal && profile.goal !== 'auto' ? profile.goal : rec.goal;
  const pace = profile.pace || 'moderate';
  const horizonWeeks = options.horizonWeeks ?? 52;
  const training = profile.experience !== 'none' || (profile.trainingDays ?? 0) > 0;
  const phases = buildPhases(profile, a, goal, pace, { horizonWeeks, dietBreaks: profile.dietBreaks !== false });
  const carbsBase = macroTargets(profile, a, 'maintain', a.tdee).carbs;
  const sim = simulate({ profile, analysis: a, phases, training, carbsBase, horizonDays: horizonWeeks * 7 });
  const pts = weekly(sim, sim.start);

  const main = sim.phases.filter((p) => p.group === 'main');
  const mainEnd = main.length ? main[main.length - 1] : sim.phases[0];
  const goalDays = mainEnd ? mainEnd.endDay : 0;
  const goalReached = main.some((p) => p.hitTarget);

  // Starting nutrition is based on the first phase's intake.
  const first = sim.phases[0];
  const startType = first?.type ?? 'maintain';
  const startKcal = first?.startIntake ?? a.tdee;
  const macros = macroTargets(profile, a, startType, startKcal);
  const warnings = [...a.flags];
  if (first && first.type === 'cut' && startKcal <= (profile.sex === 'male' ? 1500 : 1200) + 1) {
    warnings.push({ level: 'warn', text: 'Your calorie target hit the minimum safe floor. Losing weight more slowly, or adding activity (steps), is better than eating less.' });
  }

  return {
    profile, analysis: a, recommendation: rec, goal, pace, phases, sim, weekly: pts,
    goalDays, goalReached, macros, startKcal, warnings, carbsBase, training,
    rate: rateFor(goal, pace, profile, a),
  };
}

/** Compare the three paces for the primary goal: how long, how much muscle kept, how hard. */
export function comparePaces(profile) {
  const out = {};
  for (const pace of Object.keys(PACES)) {
    const base = buildPlan({ ...profile, pace }, { horizonWeeks: 52 });
    const plan = base.goal === 'cut' ? buildPlan({ ...profile, pace }, { horizonWeeks: 104 }) : base;
    const main = plan.sim.phases.filter((p) => p.group === 'main');
    const end = main[main.length - 1];
    const leanChange = main.reduce((s, p) => s + p.leanChange, 0);
    const fatChange = main.reduce((s, p) => s + p.fatChange, 0);
    out[pace] = {
      pace, goal: plan.goal,
      weeks: end ? end.endDay / 7 : 0,
      reached: plan.goalReached,
      endWeight: end?.endWeight, endBf: end?.endBf,
      leanChange, fatChange,
      startKcal: plan.startKcal,
      endKcal: end?.endIntake,
      ratePctPerWeek: plan.rate,
      atFloor: plan.goal === 'cut' && plan.startKcal <= (profile.sex === 'male' ? 1500 : 1200),
    };
  }
  return out;
}

/** "What if" simulation with a fixed daily intake and no coaching adjustments. */
export function whatIf(profile, { kcal, weeks = 26, training = true, proteinOk = true }) {
  const a = analyzeBody(profile);
  const carbsBase = macroTargets(profile, a, 'maintain', a.tdee).carbs;
  const type = kcal < a.tdee - 150 ? 'cut' : kcal > a.tdee + 150 ? 'bulk' : 'maintain';
  const carbs = macroTargets(profile, a, type, kcal).carbs;
  const sim = simulate({
    profile, analysis: a, training, proteinOk, carbsBase, adaptive: false,
    phases: [{ type, label: 'What-if', fixedIntake: kcal, maxDays: weeks * 7, carbs }],
  });
  return { analysis: a, sim, weekly: weekly(sim, sim.start) };
}

/** Milestones: the week you are predicted to cross round-number weights / body-fat levels. */
export function milestones(plan, units = 'metric') {
  const pts = plan.sim.daily;
  if (!pts.length) return [];
  const out = [];
  const step = units === 'imperial' ? 5 / 2.20462 : 2.5;
  const w0 = plan.sim.start.weight;
  const bf0 = plan.sim.start.bf;
  let nextW = null, nextBf = null;
  const dir = pts[Math.min(pts.length - 1, 27)].weight < w0 ? -1 : 1;
  if (dir < 0) { nextW = Math.floor(w0 / step) * step; if (w0 - nextW < step * 0.3) nextW -= step; nextBf = Math.floor(bf0) - (Math.floor(bf0) % 2 === 0 ? 2 : 1); } else { nextW = Math.ceil(w0 / step) * step; }
  for (const d of pts) {
    if (d.day < 14) continue; // ignore early water swings
    if (dir < 0) {
      if (d.weight <= nextW) { out.push({ day: d.day, kind: 'weight', value: nextW }); nextW -= step; }
      if (nextBf != null && d.bf <= nextBf) { out.push({ day: d.day, kind: 'bf', value: nextBf }); nextBf -= 2; }
    } else if (d.weight >= nextW) { out.push({ day: d.day, kind: 'weight', value: nextW }); nextW += step; }
    if (out.length > 40) break;
  }
  return out;
}

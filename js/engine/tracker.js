// Progress tracking: smoothed weight trend, real rate of change, and an
// adaptive estimate of energy expenditure from what you actually ate and
// how your weight actually moved. It corrects the formula estimate the way
// a good coach would.

import { clamp } from './units.js';

const DAY = 86400000;
export const toDay = (iso) => Math.round(new Date(`${iso}T12:00:00Z`).getTime() / DAY);
export const fromDay = (d) => new Date(d * DAY).toISOString().slice(0, 10);

/** Sort, de-duplicate (last entry per date wins) and validate log entries. */
export function cleanEntries(entries) {
  const byDate = new Map();
  for (const e of entries || []) {
    if (!e || !e.date || !(e.weightKg > 0)) continue;
    byDate.set(e.date, e);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Exponentially smoothed trend weight that handles gaps between weigh-ins. */
export function trend(entries, alpha = 0.1) {
  const list = cleanEntries(entries);
  const out = [];
  let t = null;
  let prevDay = null;
  for (const e of list) {
    const d = toDay(e.date);
    if (t == null) t = e.weightKg;
    else {
      const gap = Math.max(1, d - prevDay);
      const a = 1 - (1 - alpha) ** gap;
      t += a * (e.weightKg - t);
    }
    prevDay = d;
    out.push({ ...e, day: d, trend: t });
  }
  return out;
}

/** Least-squares slope (kg/day) of y on x. */
function slope(points) {
  const n = points.length;
  if (n < 2) return 0;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let num = 0, den = 0;
  for (const p of points) { num += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; }
  return den ? num / den : 0;
}

/**
 * Analyse progress.
 * @param entries  log entries {date, weightKg, kcal?, waistCm?}
 * @param formulaTdee  the formula-based TDEE estimate
 * @param plannedKcal  the planned daily intake (used when calories are not logged)
 * @param windowDays   how far back to look
 */
export function analyzeProgress(entries, { formulaTdee, plannedKcal, windowDays = 28 } = {}) {
  const tr = trend(entries);
  if (tr.length < 2) {
    return { enough: false, points: tr, message: 'Log at least two weigh-ins (ideally daily, after waking, before eating) to see your trend.' };
  }
  const lastDay = tr[tr.length - 1].day;
  const win = tr.filter((p) => p.day >= lastDay - windowDays);
  const span = win[win.length - 1].day - win[0].day;
  const rawSlope = slope(win.map((p) => ({ x: p.day, y: p.weightKg })));
  const kgPerWeek = rawSlope * 7;
  const current = tr[tr.length - 1].trend;
  const pctPerWeek = kgPerWeek / current * 100;

  const logged = win.filter((p) => p.kcal > 0);
  const loggedFrac = logged.length / win.length;
  const avgIntake = logged.length >= Math.max(3, win.length * 0.5)
    ? logged.reduce((s, p) => s + p.kcal, 0) / logged.length
    : plannedKcal;

  // Energy density of weight change: ~7700 kcal/kg for loss; gains with training are partly lean.
  const ED = rawSlope < 0 ? 7700 : 5500;
  let observedTdee = null;
  let tdee = formulaTdee;
  let confidence = 0;
  if (span >= 10 && win.length >= 6 && avgIntake) {
    observedTdee = avgIntake - rawSlope * ED;
    confidence = clamp(span / 28, 0, 1) * clamp(win.length / 14, 0, 1) * (loggedFrac >= 0.5 ? 1 : 0.5);
    tdee = confidence * observedTdee + (1 - confidence) * formulaTdee;
  }

  const waistPts = win.filter((p) => p.waistCm > 0).map((p) => ({ x: p.day, y: p.waistCm }));
  const waistPerWeek = waistPts.length >= 2 ? slope(waistPts) * 7 : null;

  return {
    enough: true,
    points: tr,
    current,
    spanDays: span,
    kgPerWeek,
    pctPerWeek,
    avgIntake,
    caloriesLogged: loggedFrac >= 0.5,
    observedTdee,
    tdee,
    confidence,
    waistPerWeek,
  };
}

/** Recommend a calorie change to get back on the planned rate. */
export function recommendAdjustment(progress, { targetPctPerWeek, currentKcal, sex }) {
  if (!progress.enough || progress.confidence < 0.3) {
    return { change: 0, text: 'Keep logging. After about two weeks of weigh-ins your real calorie burn can be estimated and your target fine-tuned.' };
  }
  const targetKgPerDay = targetPctPerWeek / 100 * progress.current / 7;
  const ED = targetKgPerDay < 0 ? 7700 : 5500;
  const floor = sex === 'male' ? 1500 : 1200;
  const ideal = Math.max(floor, progress.tdee + targetKgPerDay * ED);
  let change = Math.round((ideal - currentKcal) / 50) * 50;
  const diffRate = progress.pctPerWeek - targetPctPerWeek;
  if (Math.abs(change) < 100 || Math.abs(diffRate) < 0.15) {
    return { change: 0, ideal, text: 'You are on track. Keep calories where they are.' };
  }
  change = clamp(change, -300, 300); // adjust gradually
  const dir = change < 0 ? 'Reduce' : 'Increase';
  return {
    change, ideal,
    text: `${dir} your daily calories by about ${Math.abs(change)} kcal (to ~${Math.round((currentKcal + change) / 10) * 10} kcal). You are changing ${progress.pctPerWeek >= 0 ? '+' : ''}${progress.pctPerWeek.toFixed(2)}% of body weight a week against a target of ${targetPctPerWeek >= 0 ? '+' : ''}${targetPctPerWeek.toFixed(2)}%.`,
  };
}

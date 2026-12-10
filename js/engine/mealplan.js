// Meal-plan generator: picks foods that fit the diet, then solves for
// portion sizes that hit each meal's protein / carb / fat targets
// (box-constrained least squares by coordinate descent), and rounds to
// practical amounts.

import { allowedFoods, macrosFor } from './foods.js';
import { mealSplit } from './nutrition.js';

/** Small seeded PRNG (mulberry32) so a plan can be regenerated deterministically. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (arr, r, avoid = new Set()) => {
  const pool = arr.filter((x) => !avoid.has(x.id));
  const src = pool.length ? pool : arr;
  return src.length ? src[Math.floor(r() * src.length)] : null;
};

function goalFilter(foods, goalType) {
  if (goalType === 'cut') return foods.filter((x) => x.cutFriendly);
  if (goalType === 'bulk') return foods.filter((x) => x.bulkFriendly);
  return foods;
}

/** Choose the foods that make up one meal. */
function chooseFoods(slot, foods, r, usedProteins, diet) {
  const kind = slot.snack ? 'snack' : /breakfast/i.test(slot.name) ? 'breakfast' : 'main';
  const fits = (x) => x.meals.includes(kind);
  const byRole = (role) => foods.filter((x) => x.role === role && fits(x));
  const items = [];

  // Protein: anything mainly protein. Fall back to protein-rich carbs (legumes) for restricted diets.
  const density = (x) => x.p * 4 / Math.max(1, x.kcal);
  let proteins = byRole('protein').filter((x) => density(x) >= (diet === 'vegan' ? 0.25 : 0.33));
  if (!proteins.length) proteins = byRole('protein');
  if (!proteins.length) proteins = foods.filter((x) => fits(x) && x.p / Math.max(1, x.kcal) > 0.06);
  const prot = pick(proteins, r, usedProteins);
  if (prot) { items.push(prot); usedProteins.add(prot.id); }

  if (kind === 'main') {
    const carb = pick(byRole('carb'), r);
    const veg = pick(byRole('veg'), r);
    const fat = pick(byRole('fat'), r);
    [carb, veg, fat].forEach((x) => x && items.push(x));
  } else if (kind === 'breakfast') {
    const carb = pick(byRole('carb'), r);
    const fruit = pick(byRole('fruit'), r);
    const fat = pick(byRole('fat'), r);
    [carb, fruit, fat].forEach((x) => x && items.push(x));
  } else {
    const c = pick([...byRole('fruit'), ...byRole('carb')], r);
    const fat = r() < 0.6 ? pick(byRole('fat'), r) : null;
    [c, fat].forEach((x) => x && items.push(x));
  }
  // De-duplicate (a food can match two roles).
  return [...new Map(items.map((x) => [x.id, x])).values()];
}

/** Smallest portion of a food worth listing. */
function meaningfulMin(it) {
  if (it.role === 'veg') return 80;
  if (it.unit) return it.unit.g * 0.5;
  if (it.role === 'fat') return it.f > 80 ? 5 : 15;
  if (it.role === 'protein') return it.kcal > 300 ? 15 : 30;
  return 40;
}

/** Solve portions; drop foods the solver barely uses and re-solve. */
export function solvePortions(items, target) {
  let current = items;
  for (let round = 0; round < 3; round++) {
    const res = solveOnce(current, target);
    const keep = res.filter((e, i) => e.food.role === 'veg' || i === 0 || e.g >= meaningfulMin(e.food));
    if (keep.length === res.length) return res;
    current = keep.map((e) => e.food);
  }
  return solveOnce(current, target);
}

function solveOnce(items, target) {
  // Express error in kcal so macros are comparable; protein weighted double.
  const W = { p: 4 * 16, c: 16, f: 81 };
  const x = items.map((it) => {
    if (it.role === 'veg') return Math.min(it.max, 150);
    if (it.unit) return Math.min(it.max, it.unit.g);
    return Math.min(it.max, 80);
  });
  const lo = items.map((it) => (it.role === 'veg' ? 100 : Math.max(it.min, it.unit ? Math.min(it.unit.g, it.step) : 10)));
  const hi = items.map((it) => it.max);
  const totals = () => items.reduce((acc, it, i) => {
    acc.p += it.p * x[i] / 100; acc.c += it.c * x[i] / 100; acc.f += it.f * x[i] / 100;
    return acc;
  }, { p: 0, c: 0, f: 0 });

  for (let iter = 0; iter < 200; iter++) {
    let moved = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.role === 'veg') continue;
      const t = totals();
      const a = { p: it.p / 100, c: it.c / 100, f: it.f / 100 };
      const grad = 2 * (W.p * a.p * (t.p - target.protein) + W.c * a.c * (t.c - target.carbs) + W.f * a.f * (t.f - target.fat));
      const hess = 2 * (W.p * a.p * a.p + W.c * a.c * a.c + W.f * a.f * a.f) + 1e-9;
      const nx = Math.min(hi[i], Math.max(lo[i], x[i] - grad / hess));
      moved += Math.abs(nx - x[i]);
      x[i] = nx;
    }
    if (moved < 0.5) break;
  }
  // Round to practical steps.
  return items.map((it, i) => {
    const step = it.step || 5;
    let g = Math.round(x[i] / step) * step;
    g = Math.max(step, Math.min(it.max, g));
    return { food: it, g };
  });
}

function sumMacros(entries) {
  return entries.reduce((acc, e) => {
    const m = macrosFor(e.food, e.g);
    acc.kcal += m.kcal; acc.p += m.p; acc.c += m.c; acc.f += m.f; acc.fiber += m.fiber;
    return acc;
  }, { kcal: 0, p: 0, c: 0, f: 0, fiber: 0 });
}

/** Generate one day of meals. */
export function planDay({ macros, meals = 3, diet = 'omnivore', exclusions = [], goalType = 'maintain', seed = 1 }) {
  const r = rng(seed);
  let foods = goalFilter(allowedFoods(diet, exclusions), goalType);
  if (foods.length < 8) foods = allowedFoods(diet, exclusions);
  const slots = mealSplit(macros, meals);
  const usedProteins = new Set();
  const out = slots.map((slot) => {
    const items = chooseFoods(slot, foods, r, usedProteins, diet);
    const entries = solvePortions(items, slot);
    return { name: slot.name, target: slot, entries, totals: sumMacros(entries) };
  });
  // Day-level top-ups: fix protein or calorie shortfalls by adding one food to
  // the meal that is furthest behind, then re-solving that meal.
  const dayTotals = () => out.reduce((acc, m) => {
    acc.kcal += m.totals.kcal; acc.p += m.totals.p;
    return acc;
  }, { kcal: 0, p: 0 });
  for (let k = 0; k < 5; k++) {
    const t = dayTotals();
    let food = null;
    let gap = null;
    if (t.p < macros.protein * 0.94) {
      const dense = foods.filter((x) => x.role === 'protein' && x.p * 4 / x.kcal >= 0.5)
        .sort((a, b) => b.p * 4 / b.kcal - a.p * 4 / a.kcal);
      gap = (m) => m.target.protein - m.totals.p;
      const meal = [...out].sort((a, b) => gap(b) - gap(a))[0];
      const kind = meal.target.snack ? 'snack' : /breakfast/i.test(meal.name) ? 'breakfast' : 'main';
      food = dense.find((x) => x.meals.includes(kind) && !meal.entries.some((e) => e.food.id === x.id)) || null;
      if (food) { meal.entries = solvePortions([...meal.entries.map((e) => e.food), food], meal.target); meal.totals = sumMacros(meal.entries); continue; }
    }
    if (t.kcal < macros.kcal * 0.96) {
      gap = (m) => m.target.kcal - m.totals.kcal;
      const meal = [...out].sort((a, b) => gap(b) - gap(a))[0];
      const kind = meal.target.snack ? 'snack' : /breakfast/i.test(meal.name) ? 'breakfast' : 'main';
      const extras = foods.filter((x) => x.meals.includes(kind) && x.kcal >= 300 && !meal.entries.some((e) => e.food.id === x.id));
      food = pick(extras, r);
      if (food) { meal.entries = solvePortions([...meal.entries.map((e) => e.food), food], meal.target); meal.totals = sumMacros(meal.entries); continue; }
    }
    break;
  }
  const totals = out.reduce((acc, m) => {
    for (const k of Object.keys(acc)) acc[k] += m.totals[k];
    return acc;
  }, { kcal: 0, p: 0, c: 0, f: 0, fiber: 0 });
  return { meals: out, totals };
}

/** Generate several days and a combined shopping list. */
export function planWeek(opts, days = 7) {
  const base = opts.seed ?? 1;
  const plan = Array.from({ length: days }, (_, i) => planDay({ ...opts, seed: base * 1000 + i * 7919 + 13 }));
  const grocery = new Map();
  for (const d of plan) for (const m of d.meals) for (const e of m.entries) {
    const g = grocery.get(e.food.id) ?? { food: e.food, g: 0 };
    g.g += e.g;
    grocery.set(e.food.id, g);
  }
  const list = [...grocery.values()].sort((a, b) => a.food.role.localeCompare(b.food.role) || b.g - a.g);
  return { days: plan, grocery: list };
}

// Macronutrient targets.
//
// Protein: set from lean mass, so the number stays sensible for people
// carrying a lot of fat. Higher in a deficit to protect muscle
// (Helms 2014: 2.3–3.1 g/kg lean mass when lean and dieting; Morton 2018: ~1.6 g/kg
// body weight is the point of diminishing returns for growth).
// Fat: a floor of ~0.6–0.7 g/kg of adjusted body weight protects hormones, and
// fat sits at about a quarter of calories.
// Carbs: whatever calories are left. They fuel training.

import { clamp, round } from './units.js';

const PROTEIN_PER_KG_LEAN = { cut: 2.6, recomp: 2.5, maintain: 2.2, bulk: 2.2 };
const FAT_SHARE = { cut: 0.25, recomp: 0.27, maintain: 0.28, bulk: 0.25 };

export function macroTargets(profile, analysis, type, kcal) {
  const t = PROTEIN_PER_KG_LEAN[type] ?? 2.2;
  let protein = analysis.leanKg * t;
  if (profile.diet === 'vegan') protein *= 1.1; // plant proteins are slightly less digestible
  // Keep protein in a practical band: at least 1.4 g/kg, at most 2.6 g/kg of bodyweight.
  protein = clamp(protein, 1.4 * Math.min(profile.weightKg, analysis.weightAtLeanNow * 1.15), 2.6 * profile.weightKg);
  // Never more than ~40% of calories from protein on very low intakes.
  protein = Math.min(protein, kcal * 0.4 / 4);

  const adjustedWeight = Math.min(profile.weightKg, analysis.weightAtLeanNow * 1.1);
  const fatFloor = (profile.sex === 'female' ? 0.7 : 0.6) * adjustedWeight;
  let fat = Math.max(fatFloor, kcal * (FAT_SHARE[type] ?? 0.27) / 9);
  let carbs = (kcal - protein * 4 - fat * 9) / 4;
  if (carbs < 50) {
    // Low intake: pull fat down to its floor before carbs go too low.
    fat = fatFloor;
    carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
  }
  const fiber = Math.max(25, 14 * kcal / 1000);
  const trainingHours = (profile.trainingDays ?? 3) * 1 / 7;
  const waterL = clamp(0.035 * profile.weightKg, 2, 4.5) + 0.5 * trainingHours * 7 / 7;

  return {
    kcal: Math.round(kcal),
    protein: Math.round(protein),
    fat: Math.round(fat),
    carbs: Math.round(carbs),
    fiber: Math.round(fiber),
    waterL: round(waterL, 1),
    pct: {
      protein: Math.round(protein * 4 / kcal * 100),
      fat: Math.round(fat * 9 / kcal * 100),
      carbs: Math.round(carbs * 4 / kcal * 100),
    },
    proteinPerKg: round(protein / profile.weightKg, 2),
  };
}

/** Split daily targets across meals (bigger meals around training are fine but equal is simplest). */
export function mealSplit(macros, meals) {
  const n = clamp(meals, 2, 6);
  // Slightly larger main meals when there are snacks.
  const weights = {
    2: [0.5, 0.5],
    3: [0.3, 0.35, 0.35],
    4: [0.25, 0.3, 0.15, 0.3],
    5: [0.22, 0.1, 0.28, 0.12, 0.28],
    6: [0.2, 0.1, 0.25, 0.1, 0.25, 0.1],
  }[n];
  const names = {
    2: ['Meal 1', 'Meal 2'],
    3: ['Breakfast', 'Lunch', 'Dinner'],
    4: ['Breakfast', 'Lunch', 'Snack', 'Dinner'],
    5: ['Breakfast', 'Morning snack', 'Lunch', 'Afternoon snack', 'Dinner'],
    6: ['Breakfast', 'Morning snack', 'Lunch', 'Afternoon snack', 'Dinner', 'Evening snack'],
  }[n];
  return weights.map((w, i) => ({
    name: names[i],
    snack: /snack/i.test(names[i]),
    kcal: macros.kcal * w,
    protein: macros.protein * w,
    carbs: macros.carbs * w,
    fat: macros.fat * w,
  }));
}

/** Food guidance that changes with the goal. */
export function foodGuidance(type) {
  const common = [
    'Build each meal around a protein source: about a palm or two.',
    'Fill half your plate with vegetables or fruit for fibre, vitamins and fullness.',
    'Mostly minimally processed foods; leave ~10–20% of calories for foods you enjoy so the plan is sustainable.',
    'Drink water through the day; pale-yellow urine is the simple check.',
  ];
  if (type === 'cut') {
    return {
      headline: 'Eat for fullness: high protein, high volume, low calorie density',
      tips: [
        'Prioritise lean protein (chicken breast, white fish, egg whites, Greek yoghurt, tofu, lentils). It is the most filling macronutrient.',
        'Bulk meals out with low-calorie vegetables, berries, potatoes and broth-based soups. They fill you up for few calories.',
        'Measure oils, nut butters and dressings. They are the easiest calories to underestimate (1 tbsp oil ≈ 120 kcal).',
        'Limit liquid calories (juice, soda, alcohol, fancy coffees). They do not fill you up.',
        'Put most carbs around your training for performance.',
        ...common,
      ],
    };
  }
  if (type === 'bulk') {
    return {
      headline: 'Eat for surplus: enough protein, plenty of carbs, calorie-dense extras',
      tips: [
        'If hitting calories is hard, use calorie-dense foods: oats, rice, pasta, bagels, whole milk, nut butters, olive oil, dried fruit, granola.',
        'Liquid calories help: a shake of milk + oats + banana + peanut butter can add 800+ kcal.',
        'Eat 3–5 times a day, with 0.4 g/kg protein per meal to maximise muscle building.',
        'Keep the surplus small: gaining faster than the recommended rate mostly adds fat, not muscle.',
        ...common,
      ],
    };
  }
  return {
    headline: 'Eat for performance and consistency',
    tips: [
      'Hit your protein every day. It drives muscle growth at maintenance.',
      'Keep calories steady from week to week; recomposition is slow, so consistency wins.',
      'Put carbs around training for performance and recovery.',
      ...common,
    ],
  };
}

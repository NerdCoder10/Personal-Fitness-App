// Food database. Values per 100 g (cooked weight where noted), approximated from
// USDA FoodData Central. `role` is the macro the food is mainly used for in meal
// building; `meals` lists where it fits; `unit` gives a household measure.
//
// Diet tags: a food is allowed for a diet if listed in `diets`.
// Allergen/exclusion tags: dairy, gluten, nuts, eggs, soy, fish, shellfish, pork.

const ALL = ['omnivore', 'pescatarian', 'vegetarian', 'vegan'];
const VEG = ['omnivore', 'pescatarian', 'vegetarian'];
const PESC = ['omnivore', 'pescatarian'];
const OMNI = ['omnivore'];

const f = (id, name, kcal, p, c, fat, fiber, role, diets, meals, opts = {}) => ({
  id, name, kcal, p, c, f: fat, fiber, role, diets, meals,
  tags: opts.tags ?? [], unit: opts.unit ?? null, step: opts.step ?? 5,
  min: opts.min ?? 0, max: opts.max ?? 400, cutFriendly: opts.cut ?? true,
  bulkFriendly: opts.bulk ?? true, cost: opts.cost ?? 2,
});

export const FOODS = [
  // ---- Protein-dominant ----
  f('chicken_breast', 'Chicken breast (cooked)', 165, 31, 0, 3.6, 0, 'protein', OMNI, ['main'], { max: 300, cost: 2 }),
  f('chicken_thigh', 'Chicken thigh, skinless (cooked)', 209, 26, 0, 10.9, 0, 'protein', OMNI, ['main'], { max: 300, cut: false, cost: 1 }),
  f('turkey_mince', 'Lean turkey mince 93% (cooked)', 213, 27, 0, 11.6, 0, 'protein', OMNI, ['main'], { max: 300 }),
  f('beef_lean', 'Lean beef mince 95% (cooked)', 174, 26, 0, 7, 0, 'protein', OMNI, ['main'], { max: 300, cost: 3 }),
  f('steak', 'Sirloin steak (cooked)', 206, 30, 0, 9, 0, 'protein', OMNI, ['main'], { max: 300, cost: 3 }),
  f('pork_loin', 'Pork loin (cooked)', 196, 29, 0, 8, 0, 'protein', OMNI, ['main'], { max: 300, tags: ['pork'] }),
  f('salmon', 'Salmon (cooked)', 206, 22, 0, 12.4, 0, 'protein', PESC, ['main'], { max: 250, tags: ['fish'], cost: 3 }),
  f('tuna_can', 'Tuna in water (canned, drained)', 116, 26, 0, 0.8, 0, 'protein', PESC, ['main', 'snack'], { max: 200, tags: ['fish'], unit: { name: 'can', g: 120 }, cost: 1 }),
  f('cod', 'Cod / white fish (cooked)', 105, 23, 0, 0.9, 0, 'protein', PESC, ['main'], { max: 300, tags: ['fish'] }),
  f('shrimp', 'Shrimp / prawns (cooked)', 99, 24, 0.2, 0.3, 0, 'protein', PESC, ['main'], { max: 300, tags: ['shellfish'], cost: 3 }),
  f('eggs', 'Whole eggs', 143, 12.6, 0.7, 9.5, 0, 'protein', VEG, ['breakfast'], { tags: ['eggs'], unit: { name: 'egg', g: 50 }, step: 50, max: 250, cost: 1 }),
  f('egg_whites', 'Egg whites', 52, 10.9, 0.7, 0.2, 0, 'protein', VEG, ['breakfast'], { tags: ['eggs'], max: 300, cost: 1 }),
  f('greek_yogurt', 'Greek yoghurt 0% fat', 59, 10.3, 3.6, 0.4, 0, 'protein', VEG, ['breakfast', 'snack'], { tags: ['dairy'], max: 400, unit: { name: 'pot', g: 170 } }),
  f('cottage', 'Cottage cheese, low fat', 81, 11, 3.4, 2.3, 0, 'protein', VEG, ['breakfast', 'snack'], { tags: ['dairy'], max: 300 }),
  f('skyr', 'Skyr / quark', 63, 11, 4, 0.2, 0, 'protein', VEG, ['breakfast', 'snack'], { tags: ['dairy'], max: 400 }),
  f('whey', 'Whey protein powder', 380, 78, 8, 5, 0, 'protein', VEG, ['breakfast', 'snack'], { tags: ['dairy'], unit: { name: 'scoop', g: 30 }, step: 15, max: 60, cost: 2 }),
  f('pea_protein', 'Pea / plant protein powder', 375, 75, 7, 6, 2, 'protein', ALL, ['breakfast', 'snack'], { unit: { name: 'scoop', g: 30 }, step: 15, max: 60 }),
  f('tofu', 'Firm tofu', 144, 17.3, 2.8, 8.7, 2.3, 'protein', ALL, ['main'], { tags: ['soy'], max: 400, cost: 1 }),
  f('tempeh', 'Tempeh', 192, 20.3, 7.6, 10.8, 5, 'protein', ALL, ['main'], { tags: ['soy'], max: 300 }),
  f('seitan', 'Seitan', 370, 75, 14, 1.9, 0.6, 'protein', ALL, ['main'], { tags: ['gluten'], max: 150 }),
  f('edamame', 'Edamame (cooked)', 121, 11.9, 8.9, 5.2, 5.2, 'protein', ALL, ['main', 'snack'], { tags: ['soy'], max: 300 }),
  f('lentils', 'Lentils (cooked)', 116, 9, 20, 0.4, 7.9, 'protein', ALL, ['main'], { max: 400, cost: 1 }),
  f('chickpeas', 'Chickpeas (cooked)', 164, 8.9, 27.4, 2.6, 7.6, 'carb', ALL, ['main'], { max: 300, cost: 1 }),
  f('black_beans', 'Black beans (cooked)', 132, 8.9, 23.7, 0.5, 8.7, 'carb', ALL, ['main'], { max: 300, cost: 1 }),
  f('soy_milk', 'Soy milk, unsweetened', 33, 2.9, 1.7, 1.6, 0.4, 'protein', ALL, ['breakfast', 'snack'], { tags: ['soy'], max: 500, unit: { name: 'cup', g: 240 } }),
  f('milk_skim', 'Skimmed milk', 34, 3.4, 5, 0.1, 0, 'protein', VEG, ['breakfast', 'snack'], { tags: ['dairy'], max: 500, unit: { name: 'cup', g: 240 }, bulk: false }),
  f('milk_whole', 'Whole milk', 61, 3.2, 4.8, 3.3, 0, 'fat', VEG, ['breakfast', 'snack'], { tags: ['dairy'], max: 600, unit: { name: 'cup', g: 240 }, cut: false }),
  f('jerky', 'Beef jerky', 410, 33, 11, 25.6, 1.8, 'protein', OMNI, ['snack'], { max: 60, cut: false }),

  // ---- Carb-dominant ----
  f('oats', 'Rolled oats (dry)', 379, 13.2, 67.7, 6.5, 10.1, 'carb', ALL, ['breakfast'], { max: 150, unit: { name: 'cup dry', g: 80 }, cost: 1 }),
  f('rice_white', 'White rice (cooked)', 130, 2.7, 28.2, 0.3, 0.4, 'carb', ALL, ['main'], { max: 500, unit: { name: 'cup', g: 160 }, cost: 1 }),
  f('rice_brown', 'Brown rice (cooked)', 123, 2.7, 25.6, 1, 1.6, 'carb', ALL, ['main'], { max: 500, unit: { name: 'cup', g: 160 }, cost: 1 }),
  f('quinoa', 'Quinoa (cooked)', 120, 4.4, 21.3, 1.9, 2.8, 'carb', ALL, ['main'], { max: 400, unit: { name: 'cup', g: 185 } }),
  f('pasta', 'Pasta (cooked)', 158, 5.8, 30.9, 0.9, 1.8, 'carb', ALL, ['main'], { tags: ['gluten'], max: 500, unit: { name: 'cup', g: 140 }, cost: 1 }),
  f('potato', 'Potatoes (boiled)', 87, 1.9, 20.1, 0.1, 1.8, 'carb', ALL, ['main'], { max: 600, cost: 1 }),
  f('sweet_potato', 'Sweet potato (baked)', 90, 2, 20.7, 0.2, 3.3, 'carb', ALL, ['main'], { max: 500 }),
  f('bread_wholegrain', 'Wholegrain bread', 247, 13, 41, 3.4, 7, 'carb', ALL, ['breakfast', 'main', 'snack'], { tags: ['gluten'], unit: { name: 'slice', g: 35 }, step: 35, max: 175, cost: 1 }),
  f('bagel', 'Bagel', 257, 10, 50, 1.6, 2.2, 'carb', ALL, ['breakfast', 'snack'], { tags: ['gluten'], unit: { name: 'bagel', g: 100 }, step: 50, max: 200, cut: false }),
  f('tortilla', 'Wholewheat tortilla', 300, 9, 50, 7, 6, 'carb', ALL, ['main'], { tags: ['gluten'], unit: { name: 'wrap', g: 60 }, step: 30, max: 180 }),
  f('rice_cakes', 'Rice cakes', 387, 8.2, 81.5, 2.8, 4.2, 'carb', ALL, ['snack'], { unit: { name: 'cake', g: 9 }, step: 9, max: 54 }),
  f('granola', 'Granola', 471, 10, 64, 20, 7, 'carb', ALL, ['breakfast', 'snack'], { tags: ['nuts'], max: 120, cut: false }),
  f('banana', 'Banana', 89, 1.1, 22.8, 0.3, 2.6, 'fruit', ALL, ['breakfast', 'snack'], { unit: { name: 'banana', g: 118 }, step: 59, max: 236, cost: 1 }),
  f('apple', 'Apple', 52, 0.3, 13.8, 0.2, 2.4, 'fruit', ALL, ['snack', 'breakfast'], { unit: { name: 'apple', g: 180 }, step: 90, max: 360, cost: 1 }),
  f('berries', 'Mixed berries', 50, 0.9, 12, 0.3, 3.5, 'fruit', ALL, ['breakfast', 'snack'], { max: 300 }),
  f('orange', 'Orange', 47, 0.9, 11.8, 0.1, 2.4, 'fruit', ALL, ['snack'], { unit: { name: 'orange', g: 130 }, step: 65, max: 260, cost: 1 }),
  f('dates', 'Dates', 282, 2.5, 75, 0.4, 8, 'fruit', ALL, ['snack'], { unit: { name: 'date', g: 8 }, step: 8, max: 80, cut: false }),
  f('raisins', 'Raisins', 299, 3.1, 79, 0.5, 3.7, 'fruit', ALL, ['snack', 'breakfast'], { max: 80, cut: false }),

  // ---- Fat-dominant ----
  f('olive_oil', 'Olive oil', 884, 0, 0, 100, 0, 'fat', ALL, ['main'], { unit: { name: 'tbsp', g: 13.5 }, step: 2.5, max: 40 }),
  f('avocado', 'Avocado', 160, 2, 8.5, 14.7, 6.7, 'fat', ALL, ['main', 'breakfast'], { unit: { name: 'avocado', g: 150 }, step: 25, max: 200 }),
  f('peanut_butter', 'Peanut butter', 588, 25, 20, 50, 6, 'fat', ALL, ['breakfast', 'snack'], { tags: ['nuts'], unit: { name: 'tbsp', g: 16 }, step: 8, max: 64 }),
  f('almonds', 'Almonds', 579, 21, 21.6, 49.9, 12.5, 'fat', ALL, ['snack', 'breakfast'], { tags: ['nuts'], max: 60 }),
  f('walnuts', 'Walnuts', 654, 15.2, 13.7, 65.2, 6.7, 'fat', ALL, ['snack', 'breakfast'], { tags: ['nuts'], max: 50 }),
  f('chia', 'Chia seeds', 486, 16.5, 42, 30.7, 34.4, 'fat', ALL, ['breakfast'], { max: 40 }),
  f('cheese', 'Cheddar cheese', 403, 25, 1.3, 33, 0, 'fat', VEG, ['main', 'snack', 'breakfast'], { tags: ['dairy'], max: 60 }),
  f('feta', 'Feta cheese', 264, 14, 4, 21, 0, 'fat', VEG, ['main'], { tags: ['dairy'], max: 60 }),
  f('dark_choc', 'Dark chocolate 70%+', 598, 7.8, 46, 43, 11, 'fat', VEG, ['snack'], { max: 40, cut: false }),
  f('hummus', 'Hummus', 166, 7.9, 14.3, 9.6, 6, 'fat', ALL, ['main', 'snack'], { max: 120 }),

  // ---- Vegetables (fixed portions, mostly volume) ----
  f('broccoli', 'Broccoli', 35, 2.4, 7.2, 0.4, 3.3, 'veg', ALL, ['main'], { max: 300, cost: 1 }),
  f('spinach', 'Spinach', 23, 2.9, 3.6, 0.4, 2.2, 'veg', ALL, ['main', 'breakfast'], { max: 200, cost: 1 }),
  f('mixed_salad', 'Mixed salad leaves + tomato + cucumber', 18, 1, 3.5, 0.2, 1.5, 'veg', ALL, ['main'], { max: 300, cost: 1 }),
  f('green_beans', 'Green beans', 31, 1.8, 7, 0.2, 2.7, 'veg', ALL, ['main'], { max: 300, cost: 1 }),
  f('peppers', 'Bell peppers', 31, 1, 6, 0.3, 2.1, 'veg', ALL, ['main', 'breakfast'], { max: 300 }),
  f('stir_fry_veg', 'Stir-fry vegetables', 40, 2, 7, 0.3, 2.5, 'veg', ALL, ['main'], { max: 300, cost: 1 }),
  f('carrots', 'Carrots', 41, 0.9, 9.6, 0.2, 2.8, 'veg', ALL, ['main', 'snack'], { max: 250, cost: 1 }),
  f('mushrooms', 'Mushrooms', 22, 3.1, 3.3, 0.3, 1, 'veg', ALL, ['main', 'breakfast'], { max: 250 }),
  f('zucchini', 'Courgette / zucchini', 17, 1.2, 3.1, 0.3, 1, 'veg', ALL, ['main'], { max: 300 }),
  f('frozen_peas', 'Peas', 81, 5.4, 14.5, 0.4, 5.1, 'veg', ALL, ['main'], { max: 200, cost: 1 }),
];

export const FOOD_BY_ID = Object.fromEntries(FOODS.map((x) => [x.id, x]));

export const EXCLUSIONS = {
  dairy: 'Dairy', gluten: 'Gluten', eggs: 'Eggs', nuts: 'Nuts / peanuts',
  soy: 'Soy', fish: 'Fish', shellfish: 'Shellfish', pork: 'Pork',
};

export const DIETS = {
  omnivore: 'Everything',
  pescatarian: 'Pescatarian (fish, no meat)',
  vegetarian: 'Vegetarian (eggs and dairy, no meat or fish)',
  vegan: 'Vegan (plants only)',
};

/** Foods allowed for a diet + exclusion list. */
export function allowedFoods(diet = 'omnivore', exclusions = []) {
  const ex = new Set(exclusions);
  return FOODS.filter((x) => x.diets.includes(diet) && !x.tags.some((t) => ex.has(t)));
}

/** Macros for an amount (grams) of a food. */
export function macrosFor(food, g) {
  const k = g / 100;
  return { kcal: food.kcal * k, p: food.p * k, c: food.c * k, f: food.f * k, fiber: food.fiber * k };
}

/** Human-friendly amount, e.g. "150 g (≈ 1 cup)". */
export function describeAmount(food, g, units = 'metric') {
  const grams = units === 'imperial' ? `${Math.round(g / 28.35 * 10) / 10} oz` : `${Math.round(g)} g`;
  if (food.unit) {
    const n = g / food.unit.g;
    const rounded = Math.round(n * 2) / 2;
    if (rounded >= 0.5) {
      const name = rounded === 1 ? food.unit.name : pluralize(food.unit.name);
      return `${grams} (≈ ${rounded} ${name})`;
    }
  }
  return grams;
}

function pluralize(name) {
  if (/ dry$/.test(name)) return name.replace(/ dry$/, 's dry');
  if (/(sh|ch|s|x)$/.test(name)) return `${name}es`;
  if (name === 'tbsp') return name;
  return `${name}s`;
}

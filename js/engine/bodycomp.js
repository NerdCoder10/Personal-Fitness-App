// Body composition analysis: BMI, body-fat estimation, lean mass, FFMI,
// metabolic rate and energy expenditure. All inputs metric.
//
// References (formulas are standard, published equations):
//  - Mifflin MD, St Jeor ST et al. (1990) resting energy expenditure equation
//  - Katch-McArdle RMR = 370 + 21.6 * lean mass (kg)
//  - Hodgdon & Beckett (1984) US Navy circumference body-fat equations
//  - Deurenberg P et al. (1991) BMI-based body-fat estimate (fallback only)
//  - Kouri EM et al. (1995) fat-free mass index and its normalisation to 1.8 m
//  - Ashwell M et al. (2012) waist-to-height ratio as a cardiometabolic marker

import { clamp, round } from './units.js';

export const ACTIVITY_LEVELS = {
  sedentary: { factor: 1.2, label: 'Sedentary', detail: 'Desk job, under ~5,000 steps a day, little or no exercise' },
  light: { factor: 1.375, label: 'Lightly active', detail: '5,000–7,500 steps a day or exercise 1–3 days a week' },
  moderate: { factor: 1.55, label: 'Moderately active', detail: '7,500–10,000 steps a day and exercise 3–5 days a week' },
  active: { factor: 1.725, label: 'Very active', detail: '10,000+ steps a day and hard exercise 6–7 days a week' },
  athlete: { factor: 1.9, label: 'Extremely active', detail: 'Physical job plus hard daily training, or twice-a-day training' },
};

export const EXPERIENCE_LEVELS = {
  none: { label: 'Never lifted', years: 0 },
  beginner: { label: 'Beginner (under 1 year)', years: 0.5 },
  intermediate: { label: 'Intermediate (1–3 years)', years: 2 },
  advanced: { label: 'Advanced (3+ years)', years: 5 },
};

// Natural fat-free-mass-index ceilings (normalised to 1.8 m). ~25 for men is the
// commonly cited drug-free upper bound (Kouri 1995); women sit around 21–22.
export const FFMI_CEILING = { male: 25, female: 21.5 };

// Visual-estimate presets so people without a tape measure can still pick a range.
export const VISUAL_BF = {
  male: [
    { value: 8, label: '6–9%: very lean, visible abs and vascularity' },
    { value: 12, label: '10–13%: lean, abs visible in good light' },
    { value: 16, label: '14–17%: fit, faint abs outline' },
    { value: 20, label: '18–22%: soft, no ab definition' },
    { value: 25, label: '23–27%: noticeable belly and love handles' },
    { value: 30, label: '28–32%: rounder midsection' },
    { value: 36, label: '33%+: significant fat storage' },
  ],
  female: [
    { value: 15, label: '13–17%: very lean, athletic, visible abs' },
    { value: 20, label: '18–22%: lean and toned' },
    { value: 25, label: '23–27%: fit, healthy, soft curves' },
    { value: 30, label: '28–32%: average, softer shape' },
    { value: 35, label: '33–37%: noticeable fat on hips, belly and arms' },
    { value: 40, label: '38–42%: rounder overall' },
    { value: 45, label: '43%+: significant fat storage' },
  ],
};

export function bmi(weightKg, heightCm) {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

export function bmiCategory(b) {
  if (b < 18.5) return 'Underweight';
  if (b < 25) return 'Healthy range';
  if (b < 30) return 'Overweight';
  if (b < 35) return 'Obesity class I';
  if (b < 40) return 'Obesity class II';
  return 'Obesity class III';
}

/** US Navy circumference method. Returns body-fat %, or null if inputs are invalid. */
export function navyBodyFat({ sex, heightCm, neckCm, waistCm, hipCm }) {
  if (!heightCm || !neckCm || !waistCm) return null;
  let bf;
  if (sex === 'female') {
    if (!hipCm) return null;
    const x = waistCm + hipCm - neckCm;
    if (x <= 0) return null;
    bf = 495 / (1.29579 - 0.35004 * Math.log10(x) + 0.221 * Math.log10(heightCm)) - 450;
  } else {
    const x = waistCm - neckCm;
    if (x <= 0) return null;
    bf = 495 / (1.0324 - 0.19077 * Math.log10(x) + 0.15456 * Math.log10(heightCm)) - 450;
  }
  if (!Number.isFinite(bf)) return null;
  return clamp(bf, 3, 60);
}

/** Deurenberg (1991) BMI-based estimate. Low accuracy, used only as a last resort. */
export function deurenbergBodyFat({ sex, age, weightKg, heightCm }) {
  const b = bmi(weightKg, heightCm);
  const s = sex === 'male' ? 1 : 0;
  // The adult equation is used for everyone 16+; for younger users the child form applies.
  const bf = age >= 16
    ? 1.2 * b + 0.23 * age - 10.8 * s - 5.4
    : 1.51 * b - 0.7 * age - 3.6 * s + 1.4;
  return clamp(bf, 4, 60);
}

/**
 * Work out the best available body-fat estimate from a profile.
 * Returns { bf, source, confidence } where confidence is 'high' | 'medium' | 'low'.
 */
export function estimateBodyFat(p) {
  if (p.bodyFatMethod === 'known' && p.bodyFat > 0) {
    return { bf: clamp(p.bodyFat, 3, 60), source: 'Your measured value', confidence: 'high' };
  }
  if (p.bodyFatMethod === 'navy') {
    const navy = navyBodyFat(p);
    if (navy != null) return { bf: navy, source: 'US Navy tape-measure method', confidence: 'medium' };
  }
  if (p.bodyFatMethod === 'visual' && p.bodyFat > 0) {
    return { bf: p.bodyFat, source: 'Your visual estimate', confidence: 'medium' };
  }
  // If tape measurements happen to be present use them even if another method was chosen.
  const navy = navyBodyFat(p);
  if (navy != null) return { bf: navy, source: 'US Navy tape-measure method', confidence: 'medium' };
  return { bf: deurenbergBodyFat(p), source: 'Estimated from BMI, age and sex', confidence: 'low' };
}

export function mifflinStJeor({ sex, age, weightKg, heightCm }) {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

export function katchMcArdle(leanKg) {
  return 370 + 21.6 * leanKg;
}

/**
 * Resting metabolic rate. When body fat is reasonably well known the two
 * equations are blended (Katch-McArdle is better for lean/muscular people,
 * Mifflin for everyone else); otherwise Mifflin alone.
 */
export function restingMetabolicRate(p, leanKg, confidence) {
  const mif = mifflinStJeor(p);
  const katch = katchMcArdle(leanKg);
  if (confidence === 'high') return 0.4 * mif + 0.6 * katch;
  if (confidence === 'medium') return 0.5 * mif + 0.5 * katch;
  return mif;
}

export function ffmi(leanKg, heightCm) {
  const h = heightCm / 100;
  const raw = leanKg / (h * h);
  return { raw, normalized: raw + 6.1 * (1.8 - h) };
}

/** Lean mass (kg) that corresponds to a given normalised FFMI at a height. */
export function leanForFfmi(normFfmi, heightCm) {
  const h = heightCm / 100;
  return (normFfmi - 6.1 * (1.8 - h)) * h * h;
}

export function bodyFatCategory(sex, bf) {
  const t = sex === 'female'
    ? [[14, 'Essential / contest lean'], [21, 'Athletic'], [25, 'Fit'], [32, 'Average'], [39, 'Above average'], [Infinity, 'High']]
    : [[6, 'Essential / contest lean'], [14, 'Athletic'], [18, 'Fit'], [25, 'Average'], [30, 'Above average'], [Infinity, 'High']];
  return t.find(([lim]) => bf < lim)[1];
}

/** Body-fat ranges used for goal setting. */
export function bodyFatTargets(sex) {
  return sex === 'female'
    ? { veryLean: 18, lean: 22, healthyMax: 30, bulkCeiling: 28, cutStartAbove: 30, essential: 12 }
    : { veryLean: 10, lean: 12, healthyMax: 22, bulkCeiling: 18, cutStartAbove: 20, essential: 5 };
}

export function ffmiCategory(sex, norm) {
  const t = sex === 'female'
    ? [[15, 'Below average muscle'], [17, 'Average muscle'], [19, 'Above average muscle'], [20.5, 'Very muscular'], [Infinity, 'Near natural limit']]
    : [[18, 'Below average muscle'], [20, 'Average muscle'], [22, 'Above average muscle'], [23.5, 'Very muscular'], [Infinity, 'Near natural limit']];
  return t.find(([lim]) => norm < lim)[1];
}

/** Full body-composition analysis of a profile. */
export function analyzeBody(p) {
  const { bf, source, confidence } = estimateBodyFat(p);
  const fatKg = p.weightKg * bf / 100;
  const leanKg = p.weightKg - fatKg;
  const b = bmi(p.weightKg, p.heightCm);
  const f = ffmi(leanKg, p.heightCm);
  const rmr = restingMetabolicRate(p, leanKg, confidence);
  const act = ACTIVITY_LEVELS[p.activity] || ACTIVITY_LEVELS.light;
  const tdee = rmr * act.factor;

  const ceilingNorm = FFMI_CEILING[p.sex] ?? 25;
  const maxLeanKg = leanForFfmi(ceilingNorm, p.heightCm);
  const pctOfPotential = clamp(leanKg / maxLeanKg * 100, 0, 110);
  const targets = bodyFatTargets(p.sex);
  // What you'd weigh at the lean target with your current muscle vs your genetic max.
  const weightAtLeanNow = leanKg / (1 - targets.lean / 100);
  const weightAtLeanMax = maxLeanKg / (1 - targets.lean / 100);

  const m = p.heightCm / 100;
  const healthyWeight = { min: 18.5 * m * m, max: 24.9 * m * m };

  const whtr = p.waistCm ? p.waistCm / p.heightCm : null;

  const flags = [];
  if (p.age < 18) flags.push({ level: 'warn', text: 'You are under 18. Focus on good habits, enough food and sport rather than aggressive dieting. Check with a parent or doctor before any calorie deficit.' });
  if (p.age >= 65) flags.push({ level: 'info', text: 'Over 65, keeping muscle matters most. Keep protein high and resistance training regular, and talk to your doctor before a big deficit.' });
  if (b < 18.5) flags.push({ level: 'warn', text: 'Your BMI is below the healthy range. Fat loss is not recommended. The plan will focus on gaining weight and strength.' });
  if (b >= 35) flags.push({ level: 'info', text: 'At this BMI, medical support (a GP or a registered dietitian) can make fat loss safer and faster. Ask about blood pressure, blood sugar and medication.' });
  if (whtr != null && whtr >= 0.5) flags.push({ level: whtr >= 0.6 ? 'warn' : 'info', text: `Your waist-to-height ratio is ${round(whtr, 2)}. Above 0.5 is linked with higher cardiometabolic risk. Losing waist fat is the best lever here.` });
  if (bf < targets.essential + 2) flags.push({ level: 'warn', text: 'Your body fat is near essential levels. Dieting further is not advised. Hormones, mood and performance suffer this lean.' });
  if (confidence === 'low') flags.push({ level: 'info', text: 'Body fat was estimated from BMI, which can be 5%+ off (and overestimates fat in muscular people). Add a waist and neck measurement for a better estimate.' });

  return {
    bf, bfSource: source, bfConfidence: confidence, bfCategory: bodyFatCategory(p.sex, bf),
    fatKg, leanKg, bmi: b, bmiCategory: bmiCategory(b),
    ffmi: f.raw, ffmiNorm: f.normalized, ffmiCategory: ffmiCategory(p.sex, f.normalized),
    rmr, mifflin: mifflinStJeor(p), katch: katchMcArdle(leanKg),
    activityFactor: act.factor, tdee,
    maxLeanKg, pctOfPotential, leanToGainKg: Math.max(0, maxLeanKg - leanKg),
    weightAtLeanNow, weightAtLeanMax, healthyWeight, whtr, targets, flags,
  };
}

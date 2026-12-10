// Built-in coach: answers common questions using the person's own plan
// numbers. It runs fully offline, matching keywords to topics. Answers are
// arrays of paragraphs; lines starting with "• " render as bullets.

import { fmtMass, round } from './units.js';

const kcal = (x) => `${Math.round(x / 10) * 10} kcal`;

const TOPICS = [
  {
    id: 'protein', re: /protein|how much meat|whey|shake/i,
    answer: (p) => [
      `Your protein target is ${p.macros.protein} g a day (${p.macros.proteinPerKg} g per kg of body weight).`,
      'Split it over 3–5 meals of roughly 0.4 g/kg each, e.g. 25–50 g a meal. Protein shakes are just convenient food. Use one if it helps you hit the number.',
      'Good sources: chicken, fish, lean beef, eggs, Greek yoghurt, skyr, cottage cheese, tofu, tempeh, seitan, lentils and protein powder.',
    ],
  },
  {
    id: 'calories', re: /calorie|kcal|how much (should i )?eat|tdee|maintenance/i,
    answer: (p) => [
      `Your estimated maintenance (TDEE) is about ${kcal(p.analysis.tdee)} a day. Your current target is ${kcal(p.startKcal)}.`,
      `That is a ${p.startKcal < p.analysis.tdee ? 'deficit' : 'surplus'} of about ${Math.abs(Math.round((p.startKcal - p.analysis.tdee) / 10) * 10)} kcal a day.`,
      'Formula estimates can be off by ±10–15%. Log your weight (and ideally calories) in the Tracker tab, and after two weeks the app recalculates your real maintenance from your data.',
    ],
  },
  {
    id: 'timeline', re: /how long|when will|timeline|how fast|weeks|months|quick|fastest/i,
    answer: (p, c) => {
      const out = [];
      if (p.goal === 'cut') {
        out.push(p.goalReached
          ? `At your chosen pace you are predicted to reach your goal in about ${round(p.goalDays / 7)} weeks (${round(p.goalDays / 30.4, 1)} months), ending around ${fmtMass(p.sim.phases.filter((x) => x.group === 'main').at(-1).endWeight, c.units)}.`
          : 'Your goal is more than a year away at this pace. That is fine: the forecast shows the first year, and every milestone along the way counts.');
      } else if (p.goal === 'bulk') {
        const yr = p.sim.daily[Math.min(p.sim.daily.length - 1, 364)];
        out.push(`Over the next year you are predicted to gain about ${fmtMass(yr.ffm - p.analysis.leanKg, c.units)} of lean mass and reach ${fmtMass(yr.weight, c.units)}.`);
      } else {
        out.push('Recomposition and maintenance are slow by design. Expect the mirror and your strength to change more than the scale.');
      }
      out.push('The Plan tab compares the steady, balanced and fastest paces side by side. The fastest is not always best: it costs more muscle and is harder to stick to.');
      return out;
    },
  },
  {
    id: 'plateau', re: /plateau|stall|stuck|not losing|stopped losing|not gaining/i,
    answer: () => [
      'A real plateau is 2–3 weeks with no change in your average (trend) weight. Daily weight swings of 1–2 kg from water, salt and food volume are normal.',
      '• Check consistency first: weigh food for a week; oils, sauces, drinks and weekends are the usual leaks.',
      '• Check steps: NEAT often drops quietly in a diet. Hold your step target.',
      '• Then adjust: change calories by 100–200 kcal a day in the right direction, or add 2,000 steps.',
      '• On long diets, a 1–2 week diet break at maintenance can help adherence. Your plan already schedules these.',
      'The Tracker tab does this maths for you once you have logged about two weeks.',
    ],
  },
  {
    id: 'spot', re: /belly|stomach|spot|lose fat (in|from)|love handle|arm fat|face fat|chest fat/i,
    answer: () => [
      'You cannot choose where fat comes off. Spot reduction does not work; crunches will not burn belly fat.',
      'Overall fat loss, from a calorie deficit, eventually reaches every area. Stubborn areas (belly and lower back for many men, hips and thighs for many women) tend to go last.',
      'Your waist measurement is the best progress marker for belly fat. Log it weekly in the Tracker.',
    ],
  },
  {
    id: 'cardio', re: /cardio|running|run|steps|walk|hiit/i,
    answer: (p, c) => [
      `Daily step target for your goal: ${c.training.steps}.`,
      c.training.cardio,
      'Cardio is a tool for burning calories and for heart health; lifting is what builds and keeps muscle. Keep the lifting first.',
    ],
  },
  {
    id: 'muscle', re: /muscle|gain muscle|bulk|build|tone|toned|bigger|lean mass/i,
    answer: (p, c) => [
      `Your estimated lean mass is ${fmtMass(p.analysis.leanKg, c.units)} (FFMI ${round(p.analysis.ffmiNorm, 1)}: ${p.analysis.ffmiCategory.toLowerCase()}).`,
      `Your estimated natural ceiling is about ${fmtMass(p.analysis.maxLeanKg, c.units)} of lean mass. You are at roughly ${round(p.analysis.pctOfPotential)}% of it.`,
      'Muscle needs: progressive overload (lifting more over time), enough protein, enough sleep, and for faster gains, a small calorie surplus. "Toning" is just building muscle and losing fat.',
      'Realistic muscle gain is slow: about 0.5–1 kg a month in your first year for men, half that for women, and it gets slower with every year of training.',
    ],
  },
  {
    id: 'cheat', re: /cheat|treat|junk|pizza|dessert|sweets|fast food|weekend/i,
    answer: (p) => [
      'No food is banned. What matters is the weekly total.',
      `A simple rule: keep ~10–20% of calories for foods you love. That is about ${kcal(p.startKcal * 0.15)} a day on your plan.`,
      'If you plan a big meal, eat a bit less earlier in the day and keep protein high. One meal will not ruin progress; a "ruined day so I will restart Monday" mindset will.',
    ],
  },
  {
    id: 'alcohol', re: /alcohol|beer|wine|drink(ing|s)? (alcohol|beer|wine)|vodka/i,
    answer: () => [
      'Alcohol has 7 kcal per gram and no nutritional value: a pint of beer ≈ 200 kcal, a glass of wine ≈ 125–160 kcal.',
      'It also lowers inhibitions around food and hurts sleep and recovery. If you drink, count it in your calories (mostly from the carb and fat allowance), choose lower-calorie drinks, and keep it occasional.',
    ],
  },
  {
    id: 'supplements', re: /supplement|creatine|caffeine|pre.?workout|fat burner|vitamin|omega|bcaa/i,
    answer: () => [
      'Supplements are the last 1–5%. Food, training and sleep are the rest. Evidence-backed options:',
      '• Creatine monohydrate, 3–5 g every day: more strength and muscle over time. Expect ~1 kg of water weight at first (not fat).',
      '• Protein powder: convenient protein, nothing magic.',
      '• Caffeine, 1–3 mg/kg about 45 minutes before training: better performance. Avoid within ~8 hours of bed.',
      '• Vitamin D if you get little sun; omega-3 if you rarely eat oily fish.',
      'Skip "fat burners", BCAAs (pointless if protein is high) and detox teas.',
      'Check with a doctor or pharmacist if you take medication or have a health condition.',
    ],
  },
  {
    id: 'sleep', re: /sleep|tired|rest|recover|sore/i,
    answer: () => [
      'Aim for 7–9 hours. Studies show sleep-deprived dieters lose more muscle and less fat on the same calories, and hunger hormones rise.',
      'Soreness is not needed for growth. If you are constantly sore or exhausted, cut sets a little, eat at least maintenance on rest days in a bulk, and keep the next deload on schedule.',
    ],
  },
  {
    id: 'missed', re: /miss(ed)?|skip(ped)?|fell off|off track|binge|overate/i,
    answer: () => [
      'Missing a workout or overeating one day changes almost nothing. Consistency over weeks is what counts.',
      'Do not compensate by starving or doing extra cardio. Go straight back to the plan at the next meal or session.',
      'If it keeps happening, the plan may be too aggressive. Try the steady pace in the Profile tab: slower and steady beats fast and abandoned.',
    ],
  },
  {
    id: 'water', re: /water|hydrat|bloat|weight (went|is) up|fluctuat|scale/i,
    answer: (p) => [
      `Aim for about ${p.macros.waterL} L of fluid a day (more in heat or long sessions).`,
      'Your weight can swing 1–2 kg day to day from salt, carbs, food in your gut, hormones and hydration. Weigh daily under the same conditions and watch the trend line in the Tracker, not single readings.',
      'The first week of a diet usually shows a big drop that is mostly glycogen and water. The forecast includes this.',
    ],
  },
  {
    id: 'carbs', re: /carb|keto|low carb|sugar|bread|rice/i,
    answer: (p) => [
      `Your carb target is ${p.macros.carbs} g a day; fat is ${p.macros.fat} g.`,
      'With protein and calories matched, low-carb and higher-carb diets lose the same amount of fat. Pick the split you can stick to. Carbs do help training performance, so keep some around workouts.',
      'Sugar is not uniquely fattening, but it is easy to overeat and not filling. Keep most carbs from whole sources (potatoes, rice, oats, fruit, beans).',
    ],
  },
  {
    id: 'fasting', re: /fast(ing)?|intermittent|16:8|breakfast|meal timing|late at night|eat at night/i,
    answer: (p) => [
      'Meal timing matters far less than daily totals. Intermittent fasting works only because it makes eating less easier for some people.',
      `Pick a meal pattern that fits your life. Your plan uses ${p.profile.mealsPerDay ?? 3} meals. For muscle, spread protein over at least 3 meals, and eating late at night is fine.`,
    ],
  },
  {
    id: 'women', re: /bulky|period|cycle|menstrua|pregnan|breastfe|menopause/i,
    answer: () => [
      'Lifting will not make women "bulky". Building noticeable muscle takes years of deliberate effort. Lifting is what creates a "toned" look.',
      'Water weight can rise 1–3 kg around your period, so compare the same phase of your cycle month to month.',
      'If you are pregnant or breastfeeding, do not diet without guidance from your midwife or doctor. This app is not designed for that.',
    ],
  },
  {
    id: 'medical', re: /diabet|blood pressure|medication|heart|injur|pain|eating disorder|anorexi|bulimi/i,
    answer: () => [
      'This app gives general fitness guidance and cannot account for medical conditions.',
      'If you have a health condition, take medication, have pain or an injury, or have a history of disordered eating, check with a doctor or registered dietitian before changing your diet or training.',
      'If food or body image feels stressful or out of control, please reach out to a healthcare professional or an eating-disorder support line. You deserve support.',
    ],
  },
];

export const SUGGESTED_QUESTIONS = [
  'How much protein do I need?',
  'How long until I reach my goal?',
  'I hit a plateau, what should I do?',
  'Can I lose belly fat specifically?',
  'Which supplements are worth it?',
  'Can I still have treats or alcohol?',
  'How much cardio should I do?',
  'Why did my weight go up overnight?',
];

/** Answer a free-text question. Returns { topics, paragraphs }. */
export function answer(question, plan, ctx) {
  const q = String(question || '').trim();
  if (!q) return { topics: [], paragraphs: ['Ask me anything about your plan, nutrition, training or progress.'] };
  const hits = TOPICS.filter((t) => t.re.test(q)).slice(0, 2);
  if (!hits.length) {
    return {
      topics: [],
      paragraphs: [
        'I do not have a specific answer for that yet. I can answer questions about protein, calories, timelines, plateaus, belly fat, cardio, building muscle, treats, alcohol, supplements, sleep, carbs, fasting, water weight and getting back on track.',
        `Quick summary of your plan: ${plan.goal === 'cut' ? 'lose fat' : plan.goal === 'bulk' ? 'build muscle' : plan.goal === 'recomp' ? 'recomposition' : 'maintenance'} at ${kcal(plan.startKcal)} a day with ${plan.macros.protein} g protein, training ${plan.profile.trainingDays ?? 3}× a week.`,
      ],
    };
  }
  const paragraphs = hits.flatMap((t, i) => (i ? ['—', ...t.answer(plan, ctx)] : t.answer(plan, ctx)));
  return { topics: hits.map((t) => t.id), paragraphs };
}

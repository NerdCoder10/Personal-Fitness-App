// Quick-start questionnaire: one easy question per screen, big tap targets,
// auto-advance on single choices. Produces a profile for the planner.

import { h, mount } from './dom.js';
import { ACTIVITY_LEVELS, EXPERIENCE_LEVELS, VISUAL_BF, navyBodyFat } from '../engine/bodycomp.js';
import { DIETS, EXCLUSIONS } from '../engine/foods.js';
import { massIn, lenIn, ftInToCm, massUnit, lenUnit } from '../engine/units.js';

const DEFAULTS = {
  sex: null, age: '', heightCm: '', heightFt: '', heightIn: '', weight: '',
  bfMode: 'visual', bodyFat: null, neck: '', waist: '', hip: '', knownBf: '',
  activity: null, experience: null, trainingDays: 3, equipment: 'gym',
  goal: null, pace: null, diet: 'omnivore', exclusions: [], mealsPerDay: 3,
};

const ACTIVITY_SIMPLE = {
  sedentary: 'Mostly sitting: desk job, little walking',
  light: 'On my feet a bit: some walking or exercise 1–3×/week',
  moderate: 'Fairly active: lots of walking or exercise 3–5×/week',
  active: 'Very active: on my feet all day or hard exercise most days',
  athlete: 'Extremely active: physical job plus hard daily training',
};

const GOAL_SIMPLE = {
  auto: ['Not sure: pick the best for me', 'Recommended. The analysis chooses for you.'],
  cut: ['Lose fat', 'Get leaner while keeping muscle'],
  bulk: ['Build muscle', 'Get bigger and stronger with minimal fat gain'],
  recomp: ['Both at once', 'Lose fat and gain muscle slowly'],
  maintain: ['Stay as I am', 'Keep my weight, get fitter'],
};

const PACE_SIMPLE = {
  conservative: ['Steady', 'Easiest to stick to and keeps the most muscle'],
  moderate: ['Balanced', 'Good speed with good results (most people)'],
  aggressive: ['As fast as safely possible', 'Quickest, but harder'],
};

/**
 * @param {HTMLElement} root
 * @param {{ getUnits: () => string, setUnits: (u: string) => void, onDone: (p: object) => void, onCancel?: () => void }} ctx
 */
export function startWizard(root, ctx) {
  const a = { ...DEFAULTS };
  let i = 0;

  const choice = (name, value, title, desc, { auto = true, multi = false } = {}) => {
    const selected = multi ? a[name].includes(value) : a[name] === value;
    return h('button', {
      type: 'button', class: `qchoice${selected ? ' on' : ''}`, 'aria-pressed': String(selected),
      onclick: () => {
        if (multi) a[name] = selected ? a[name].filter((x) => x !== value) : [...a[name], value];
        else a[name] = value;
        if (auto && !multi) next(); else render();
      },
    }, h('strong', null, title), desc ? h('span', null, desc) : null);
  };
  const numInput = (name, label, attrs = {}) => h('label', { class: 'qfield' }, h('span', null, label),
    h('input', { type: 'number', inputmode: 'decimal', value: a[name], oninput: (e) => { a[name] = e.target.value; }, ...attrs }));
  const unitsSwitch = () => h('div', { class: 'qunits', role: 'group', 'aria-label': 'Units' },
    ['metric', 'imperial'].map((u) => h('button', {
      type: 'button', class: `btn small${ctx.getUnits() === u ? ' primary' : ''}`, 'aria-pressed': String(ctx.getUnits() === u),
      onclick: () => { ctx.setUnits(u); render(); },
    }, u === 'metric' ? 'kg / cm' : 'lb / ft')));

  const steps = [
    {
      title: 'First, are you male or female?',
      help: 'This sets the equations for metabolism and body fat.',
      body: () => h('div', { class: 'qgrid two' }, choice('sex', 'male', 'Male'), choice('sex', 'female', 'Female')),
      check: () => (a.sex ? null : 'Pick one to continue.'),
    },
    {
      title: 'How old are you?',
      body: () => numInput('age', 'Age in years', { min: 13, max: 100, inputmode: 'numeric', placeholder: 'e.g. 30', autofocus: true }),
      check: () => (a.age >= 13 && a.age <= 100 ? null : 'Enter an age between 13 and 100.'),
    },
    {
      title: 'How tall are you, and what do you weigh?',
      help: 'Weigh yourself in the morning if you can. A recent rough number is fine too.',
      body: () => {
        const imp = ctx.getUnits() === 'imperial';
        return h('div', null, unitsSwitch(), h('div', { class: 'qgrid two' },
          imp
            ? h('div', { class: 'inline' }, numInput('heightFt', 'Height (ft)', { min: 4, max: 7, inputmode: 'numeric', placeholder: '5' }), numInput('heightIn', 'and inches', { min: 0, max: 11.9, step: 0.5, placeholder: '10' }))
            : numInput('heightCm', 'Height (cm)', { min: 120, max: 230, placeholder: 'e.g. 175' }),
          numInput('weight', `Weight (${massUnit(ctx.getUnits())})`, { step: 0.1, placeholder: imp ? 'e.g. 180' : 'e.g. 80' })));
      },
      check: () => {
        const hcm = heightCm();
        const kg = a.weight ? massIn(Number(a.weight), ctx.getUnits()) : null;
        if (!(hcm >= 120 && hcm <= 230)) return 'Enter your height.';
        if (!(kg >= 30 && kg <= 350)) return 'Enter your weight.';
        return null;
      },
    },
    {
      title: 'Which sounds most like your body right now?',
      help: 'Be honest. This is only for your plan. Have a tape measure? That is more accurate.',
      body: () => h('div', null,
        h('div', { class: 'qtabs', role: 'group', 'aria-label': 'How to estimate body fat' },
          [['visual', 'Describe it'], ['navy', 'Tape measure'], ['known', 'I know my %'], ['skip', 'No idea']].map(([k, t]) => h('button', {
            type: 'button', class: `btn small${a.bfMode === k ? ' primary' : ''}`, 'aria-pressed': String(a.bfMode === k),
            onclick: () => { a.bfMode = k; render(); },
          }, t))),
        a.bfMode === 'visual' ? h('div', { class: 'qgrid' }, VISUAL_BF[a.sex || 'male'].map((o) => {
          const [range, ...rest] = o.label.split(': ');
          const text = rest.join(': ');
          return choice('bodyFat', o.value, text.charAt(0).toUpperCase() + text.slice(1), range);
        })) : null,
        a.bfMode === 'navy' ? h('div', null,
          h('div', { class: 'qgrid two' },
            numInput('neck', `Neck (${lenUnit(ctx.getUnits())})`, { step: 0.1, placeholder: 'below the Adam’s apple' }),
            numInput('waist', `Waist (${lenUnit(ctx.getUnits())})`, { step: 0.1, placeholder: a.sex === 'female' ? 'narrowest point' : 'at the belly button' }),
            a.sex === 'female' ? numInput('hip', `Hips (${lenUnit(ctx.getUnits())})`, { step: 0.1, placeholder: 'widest point' }) : null),
          h('p', { class: 'hint' }, 'Tape on bare skin, level and snug, standing relaxed. Do not suck in.')) : null,
        a.bfMode === 'known' ? numInput('knownBf', 'Body fat %', { step: 0.1, min: 3, max: 60, placeholder: 'from a scan, smart scale or calipers' }) : null,
        a.bfMode === 'skip' ? h('p', { class: 'muted' }, 'No problem. It will be estimated from your height, weight and age. You can add measurements later for better accuracy.') : null),
      check: () => {
        if (a.bfMode === 'visual' && a.bodyFat == null) return 'Tap the description closest to you.';
        if (a.bfMode === 'known' && !(a.knownBf >= 3 && a.knownBf <= 60)) return 'Enter a body-fat % between 3 and 60.';
        if (a.bfMode === 'navy') {
          const u = ctx.getUnits();
          const p = { sex: a.sex, heightCm: heightCm(), neckCm: a.neck && lenIn(+a.neck, u), waistCm: a.waist && lenIn(+a.waist, u), hipCm: a.hip && lenIn(+a.hip, u) };
          if (!p.neckCm || !p.waistCm || (a.sex === 'female' && !p.hipCm)) return 'Fill in each measurement, or pick another option.';
          if (navyBodyFat(p) == null) return 'Those measurements do not add up. Your waist should be bigger than your neck.';
        }
        return null;
      },
    },
    {
      title: 'How active is a normal day for you?',
      help: 'Think about your job and daily walking, not just the gym.',
      body: () => h('div', { class: 'qgrid' }, Object.keys(ACTIVITY_LEVELS).map((k) => choice('activity', k, ACTIVITY_LEVELS[k].label, ACTIVITY_SIMPLE[k]))),
      check: () => (a.activity ? null : 'Pick the closest one.'),
    },
    {
      title: 'Have you lifted weights before?',
      body: () => h('div', { class: 'qgrid' }, Object.keys(EXPERIENCE_LEVELS).map((k) => choice('experience', k, EXPERIENCE_LEVELS[k].label.replace(/ \(.*\)/, ''), {
        none: 'Never, or not for years', beginner: 'Less than a year', intermediate: '1–3 years of steady training', advanced: '3+ years and still progressing',
      }[k]))),
      check: () => (a.experience ? null : 'Pick one.'),
    },
    {
      title: 'How many days a week could you work out?',
      help: 'Choose what fits your life. Consistency beats ambition.',
      body: () => h('div', null,
        h('div', { class: 'qgrid six' }, [0, 2, 3, 4, 5, 6].map((n) => choice('trainingDays', n, n === 0 ? 'None yet' : `${n} days`, null, { auto: false }))),
        h('p', { class: 'qsub' }, 'Where will you train?'),
        h('div', { class: 'qgrid three' },
          choice('equipment', 'gym', 'Gym', 'Full equipment', { auto: false }),
          choice('equipment', 'home', 'Home', 'Dumbbells', { auto: false }),
          choice('equipment', 'bodyweight', 'Anywhere', 'No equipment', { auto: false }))),
      check: () => null,
    },
    {
      title: 'What do you want most?',
      body: () => h('div', { class: 'qgrid' }, Object.keys(GOAL_SIMPLE).map((k) => choice('goal', k, ...GOAL_SIMPLE[k]))),
      check: () => (a.goal ? null : 'Pick a goal.'),
    },
    {
      title: 'How fast do you want to go?',
      help: 'You can compare all three speeds later and switch any time.',
      body: () => h('div', { class: 'qgrid' }, Object.keys(PACE_SIMPLE).map((k) => choice('pace', k, ...PACE_SIMPLE[k]))),
      check: () => (a.pace ? null : 'Pick a speed.'),
    },
    {
      title: 'Last one: how do you like to eat?',
      body: () => h('div', null,
        h('div', { class: 'qgrid two' }, Object.keys(DIETS).map((k) => choice('diet', k, DIETS[k].split(' (')[0], DIETS[k].match(/\((.*)\)/)?.[1], { auto: false }))),
        h('p', { class: 'qsub' }, 'Anything to avoid? (optional)'),
        h('div', { class: 'qchips' }, Object.keys(EXCLUSIONS).map((k) => choice('exclusions', k, EXCLUSIONS[k], null, { multi: true }))),
        h('p', { class: 'qsub' }, 'Meals a day'),
        h('div', { class: 'qgrid six' }, [2, 3, 4, 5, 6].map((n) => choice('mealsPerDay', n, String(n), null, { auto: false })))),
      check: () => null,
      last: true,
    },
  ];

  function heightCm() {
    if (ctx.getUnits() === 'imperial') return a.heightFt ? ftInToCm(a.heightFt, a.heightIn || 0) : null;
    return a.heightCm ? Number(a.heightCm) : null;
  }

  function profile() {
    const u = ctx.getUnits();
    const mode = a.bfMode;
    return {
      sex: a.sex, age: Number(a.age), heightCm: heightCm(), weightKg: massIn(Number(a.weight), u),
      activity: a.activity, experience: a.experience, trainingDays: a.trainingDays, equipment: a.equipment,
      bodyFatMethod: mode === 'skip' ? 'estimate' : mode,
      bodyFat: mode === 'visual' ? a.bodyFat : mode === 'known' ? Number(a.knownBf) : null,
      neckCm: a.neck ? lenIn(+a.neck, u) : null, waistCm: a.waist ? lenIn(+a.waist, u) : null, hipCm: a.hip ? lenIn(+a.hip, u) : null,
      goal: a.goal, pace: a.pace, targetBodyFat: null, targetWeightKg: null, dietBreaks: true,
      diet: a.diet, mealsPerDay: a.mealsPerDay, exclusions: a.exclusions,
    };
  }

  let error = '';
  function next() {
    const err = steps[i].check();
    if (err) { error = err; render(); return; }
    error = '';
    if (steps[i].last) { ctx.onDone(profile()); return; }
    i += 1;
    render(true);
  }
  function back() { error = ''; if (i > 0) { i -= 1; render(true); } }

  function render(focus = false) {
    const st = steps[i];
    const pct = Math.round(i / steps.length * 100);
    const title = h('h2', { tabindex: '-1', class: 'qtitle' }, st.title);
    mount(root, h('div', { class: 'card quiz' },
      h('div', { class: 'qtop' },
        h('span', { class: 'muted small', 'aria-live': 'polite' }, `Question ${i + 1} of ${steps.length}`),
        ctx.onCancel ? h('button', { class: 'btn small ghost', type: 'button', onclick: ctx.onCancel }, 'Use the full form instead') : null),
      h('div', { class: 'meter', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': 'Progress' }, h('div', { style: { width: `${Math.max(4, pct)}%` } })),
      title,
      st.help ? h('p', { class: 'muted' }, st.help) : null,
      h('form', { onsubmit: (e) => { e.preventDefault(); next(); } },
        st.body(),
        error ? h('p', { class: 'qerror', role: 'alert' }, error) : null,
        h('div', { class: 'actions qnav' },
          i > 0 ? h('button', { class: 'btn', type: 'button', onclick: back }, '← Back') : null,
          h('button', { class: 'btn primary', type: 'submit' }, st.last ? 'Build my plan →' : 'Next →')))));
    if (focus) {
      const first = root.querySelector('input');
      (first || title).focus();
    }
  }
  render();
}

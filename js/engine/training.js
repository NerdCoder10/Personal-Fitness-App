// Training-plan generator: split, exercises by equipment, sets/reps,
// progression, cardio and step targets.

const EX = {
  squat: { gym: 'Back squat', home: 'Goblet squat (dumbbell)', bodyweight: 'Bodyweight squat → Bulgarian split squat', compound: true, muscle: 'Quads/Glutes' },
  hinge: { gym: 'Romanian deadlift (barbell)', home: 'Dumbbell Romanian deadlift', bodyweight: 'Single-leg hip hinge / hip thrust', compound: true, muscle: 'Hamstrings/Glutes' },
  hpush: { gym: 'Bench press', home: 'Dumbbell floor or bench press', bodyweight: 'Push-ups (elevate feet to progress)', compound: true, muscle: 'Chest' },
  hpush2: { gym: 'Incline dumbbell press', home: 'Incline dumbbell press', bodyweight: 'Decline / deficit push-ups', compound: true, muscle: 'Chest' },
  vpush: { gym: 'Overhead press', home: 'Seated dumbbell shoulder press', bodyweight: 'Pike push-ups', compound: true, muscle: 'Shoulders' },
  hpull: { gym: 'Chest-supported row', home: 'One-arm dumbbell row', bodyweight: 'Inverted row (table or rings)', compound: true, muscle: 'Back' },
  vpull: { gym: 'Lat pulldown or pull-ups', home: 'Pull-ups / band-assisted pull-ups', bodyweight: 'Pull-ups / negatives', compound: true, muscle: 'Back' },
  lunge: { gym: 'Walking lunge or leg press', home: 'Dumbbell reverse lunge', bodyweight: 'Reverse lunge', compound: true, muscle: 'Quads/Glutes' },
  quad: { gym: 'Leg extension', home: 'Dumbbell step-up', bodyweight: 'Sissy squat / wall sit', compound: false, muscle: 'Quads' },
  ham: { gym: 'Lying or seated leg curl', home: 'Dumbbell leg curl or sliding leg curl', bodyweight: 'Sliding leg curl (towel)', compound: false, muscle: 'Hamstrings' },
  calves: { gym: 'Standing calf raise', home: 'Single-leg dumbbell calf raise', bodyweight: 'Single-leg calf raise', compound: false, muscle: 'Calves' },
  biceps: { gym: 'Cable or EZ-bar curl', home: 'Dumbbell curl', bodyweight: 'Chin-up hold / towel curl', compound: false, muscle: 'Biceps' },
  triceps: { gym: 'Cable pushdown or overhead extension', home: 'Dumbbell overhead extension', bodyweight: 'Close-grip / diamond push-ups', compound: false, muscle: 'Triceps' },
  laterals: { gym: 'Cable or dumbbell lateral raise', home: 'Dumbbell lateral raise', bodyweight: 'Band or bottle lateral raise', compound: false, muscle: 'Shoulders' },
  rear: { gym: 'Face pull or reverse fly', home: 'Dumbbell reverse fly', bodyweight: 'Prone Y-T raises', compound: false, muscle: 'Shoulders' },
  core: { gym: 'Cable crunch or hanging knee raise', home: 'Dead bug / plank', bodyweight: 'Plank / hollow hold', compound: false, muscle: 'Core' },
};

const DAYS = {
  fullA: { name: 'Full body A', slots: ['squat', 'hpush', 'hpull', 'hinge', 'laterals', 'core'] },
  fullB: { name: 'Full body B', slots: ['hinge', 'vpush', 'vpull', 'lunge', 'biceps', 'triceps'] },
  fullC: { name: 'Full body C', slots: ['squat', 'hpush2', 'hpull', 'ham', 'calves', 'core'] },
  upperA: { name: 'Upper A', slots: ['hpush', 'hpull', 'vpush', 'vpull', 'laterals', 'triceps', 'biceps'] },
  lowerA: { name: 'Lower A', slots: ['squat', 'hinge', 'lunge', 'calves', 'core'] },
  upperB: { name: 'Upper B', slots: ['vpush', 'vpull', 'hpush2', 'hpull', 'rear', 'biceps', 'triceps'] },
  lowerB: { name: 'Lower B', slots: ['hinge', 'squat', 'quad', 'ham', 'calves'] },
  push: { name: 'Push', slots: ['hpush', 'vpush', 'hpush2', 'laterals', 'triceps'] },
  pull: { name: 'Pull', slots: ['vpull', 'hpull', 'rear', 'biceps', 'core'] },
  legs: { name: 'Legs', slots: ['squat', 'hinge', 'lunge', 'ham', 'calves'] },
};

const SPLITS = {
  1: { name: 'Full body (1×/week)', days: ['fullA'] },
  2: { name: 'Full body (2×/week)', days: ['fullA', 'fullB'] },
  3: { name: 'Full body (3×/week)', days: ['fullA', 'fullB', 'fullC'] },
  4: { name: 'Upper / Lower', days: ['upperA', 'lowerA', 'upperB', 'lowerB'] },
  5: { name: 'Upper / Lower + Push / Pull / Legs', days: ['upperA', 'lowerA', 'push', 'pull', 'legs'] },
  6: { name: 'Push / Pull / Legs ×2', days: ['push', 'pull', 'legs', 'push', 'pull', 'legs'] },
};

const SCHEDULES = {
  1: ['Wed'],
  2: ['Mon', 'Thu'],
  3: ['Mon', 'Wed', 'Fri'],
  4: ['Mon', 'Tue', 'Thu', 'Fri'],
  5: ['Mon', 'Tue', 'Wed', 'Fri', 'Sat'],
  6: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

function prescription(compound, experience, goalType) {
  const novice = experience === 'none' || experience === 'beginner';
  if (compound) {
    return {
      sets: novice ? 3 : 4,
      reps: goalType === 'cut' ? '6–10' : novice ? '8–12' : '6–10',
      rest: '2–3 min',
      rir: novice ? '2–3 reps in reserve' : '1–2 reps in reserve',
    };
  }
  return { sets: novice ? 2 : 3, reps: '10–15', rest: '60–90 s', rir: '1–2 reps in reserve' };
}

export function trainingPlan({ trainingDays = 3, experience = 'beginner', equipment = 'gym', goalType = 'maintain' }) {
  const n = Math.min(6, Math.max(1, Math.round(trainingDays || 3)));
  const split = SPLITS[n];
  const sched = SCHEDULES[n];
  const weeklySets = {};
  const days = split.days.map((key, i) => {
    const d = DAYS[key];
    const exercises = d.slots.map((slot) => {
      const ex = EX[slot];
      const rx = prescription(ex.compound, experience, goalType);
      weeklySets[ex.muscle] = (weeklySets[ex.muscle] || 0) + rx.sets;
      return { slot, name: ex[equipment] || ex.gym, muscle: ex.muscle, ...rx };
    });
    return { day: sched[i], name: d.name, exercises };
  });

  const steps = goalType === 'cut' ? '8,000–12,000' : goalType === 'bulk' ? '6,000–8,000' : '7,000–10,000';
  const cardio = goalType === 'cut'
    ? 'Optional: 2–3 × 20–40 min of easy cardio (walking incline, cycling). Steps matter more than gym cardio. Keep cardio away from leg days if you can.'
    : goalType === 'bulk'
      ? '1–2 × 20–30 min easy cardio for heart health. Doing more just means eating more.'
      : '2 × 20–30 min easy cardio plus daily steps for health and recovery.';

  const novice = experience === 'none' || experience === 'beginner';
  return {
    split: split.name,
    days,
    weeklySets,
    steps,
    cardio,
    progression: [
      'Double progression: pick a weight you can lift for the bottom of the rep range. When you hit the top of the range on every set, add the smallest weight jump (≈2.5 kg / 5 lb upper body, 5 kg / 10 lb lower body) next session.',
      `Effort: finish most sets with ${novice ? '2–3' : '1–2'} good reps left in the tank. Form first, always.`,
      `Deload every ${novice ? '8–10' : '5–7'} weeks, or when performance drops for 2 sessions in a row: same exercises, half the sets, lighter weight, for one week.`,
      goalType === 'cut'
        ? 'While cutting, try to keep the weights you lift. Holding strength is the best sign you are keeping muscle. Do not switch to "light weights, high reps".'
        : 'Log every session. If the numbers go up over the months, the muscle is coming.',
    ],
    warmup: '5 min light cardio, then 2–3 lighter warm-up sets of the first exercise.',
    novice,
  };
}

// Dynamic body-composition simulator.
//
// A daily-step energy-balance model in the spirit of Hall's (2008, 2011)
// two-compartment model, extended with a resistance-training muscle-gain term:
//
//   - Expenditure: RMR moves with tissue mass (≈22 kcal/kg lean, 3.2 kcal/kg fat a
//     day), activity cost scales with body weight, and adaptive thermogenesis
//     drifts toward ~12% of the change in intake (a first-order lag of about a week).
//   - Partitioning in a deficit follows Forbes' curve (ΔLean/ΔFat = 10.4 / fat mass),
//     so leaner people lose relatively more lean tissue. Resistance training and
//     high protein cut that lean loss by most of it (several studies show
//     near-total preservation; we stay conservative).
//   - In a surplus, lean gain is capped by a realistic muscle-gain rate that depends
//     on training age, sex, age, and how close you are to your genetic ceiling.
//     Energy beyond what muscle growth can use is stored as fat.
//   - Novices and people with higher body fat can recompose: gain some muscle while
//     losing fat near maintenance.
//   - A glycogen + water term explains the fast "whoosh" in week 1 of a diet and the
//     quick jump at the start of a bulk. It isn't fat and doesn't count toward body fat.

import { clamp } from './units.js';
import { FFMI_CEILING, leanForFfmi, bodyFatTargets } from './bodycomp.js';

export const RHO_FAT = 9440;        // kcal per kg of fat tissue energy (Hall)
export const RHO_LEAN_LOSS = 1816;  // kcal released per kg of lean tissue lost
export const RHO_LEAN_GAIN = 2500;  // kcal cost per kg of lean tissue built (incl. synthesis cost)
const FORBES_C = 10.4;              // kg, Forbes constant
const AT_BETA = 0.12;               // adaptive thermogenesis as fraction of intake change
const AT_TAU = 7;                   // days
const WATER_TAU = 4;                // days
export const CAL_FLOOR = { male: 1500, female: 1200 };

/** Monthly lean-gain potential in kg under good training and a surplus. */
export function monthlyLeanPotential({ sex, age, experience }, leanKg, heightCm) {
  const base = { none: 1.0, beginner: 0.8, intermediate: 0.4, advanced: 0.18 }[experience] ?? 0.6;
  let pot = base * (sex === 'female' ? 0.5 : 1);
  if (age >= 55) pot *= 0.7;
  else if (age >= 40) pot *= 0.85;
  else if (age < 18) pot *= 0.9; // still growing; plan is conservative anyway
  const maxLean = leanForFfmi(FFMI_CEILING[sex] ?? 25, heightCm);
  const gapFrac = (maxLean - leanKg) / maxLean;
  pot *= clamp(gapFrac / 0.2, 0.05, 1);
  return pot;
}

/** How much of the full gain rate is reachable at maintenance (body recomposition). */
export function recompFactor({ sex, experience }, bf) {
  const base = { none: 0.5, beginner: 0.35, intermediate: 0.15, advanced: 0.05 }[experience] ?? 0.2;
  const hiFat = bodyFatTargets(sex).cutStartAbove;
  return clamp(base * (bf > hiFat ? 1.3 : 1), 0, 0.65);
}

/** Water/glycogen shift (kg) produced by a change in daily carbohydrate intake. */
function waterTarget(carbs, carbsBase) {
  if (carbs == null || carbsBase == null) return 0;
  return clamp((carbs - carbsBase) * 0.006, -2.0, 1.5);
}

/** Energy density (kcal/kg) used to translate a target weight-change rate into an intake. */
function energyDensityFor(type) {
  return type === 'bulk' ? 5000 : 7700;
}

/**
 * Run the simulator.
 * @param {object} opts
 *   profile      - user profile (sex, age, heightCm, experience, ...)
 *   analysis     - output of analyzeBody (provides fat/lean mass, rmr, tdee)
 *   phases       - [{ type, label, ratePctPerWeek | fixedIntake, maxDays, minDays,
 *                    stopAtBf, stopAtWeight, carbs }]
 *   training     - does the person do resistance training (default true)
 *   proteinOk    - is protein intake adequate (default true)
 *   adaptive     - re-adjust calories every `adjustEvery` days to hold the target rate
 *   carbsBase    - carbs (g/day) at maintenance, for the water term
 */
export function simulate({
  profile, analysis, phases, training = true, proteinOk = true,
  adaptive = true, adjustEvery = 14, carbsBase = null, horizonDays = Infinity,
}) {
  const sex = profile.sex;
  let FM = analysis.fatKg;
  let FFM = analysis.leanKg;
  const FM0 = FM, FFM0 = FFM;
  const W0 = FM + FFM;
  const rmr0 = analysis.rmr;
  const actFactor = analysis.activityFactor;
  const tdee0 = analysis.tdee;
  let AT = 0;
  let water = 0;
  let day = 0;

  const floor = CAL_FLOOR[sex] ?? 1200;
  const daily = [];
  const phaseSummaries = [];

  const tee = () => {
    const rmr = rmr0 + 22 * (FFM - FFM0) + 3.2 * (FM - FM0);
    const nonResting = (actFactor - 1) * rmr0 * ((FM + FFM) / W0);
    return rmr + nonResting + AT;
  };
  // Expenditure without adaptation; used as the reference for the adaptive term.
  const teeNoAT = () => tee() - AT;

  const doneGroups = new Set();
  for (const ph of phases) {
    if (day >= horizonDays) break;
    if (ph.group != null && doneGroups.has(ph.group)) continue;
    const start = { day, weight: FM + FFM + water, fm: FM, ffm: FFM };
    let intake;
    let lastAdjust = day;
    let intakeSum = 0;
    let n = 0;
    const maxDays = ph.maxDays ?? 365;
    const minDays = ph.minDays ?? 0;
    let stopReason = 'Reached planned length';

    const computeIntake = () => {
      if (ph.fixedIntake != null) return ph.fixedIntake;
      const w = FM + FFM;
      const rate = (ph.ratePctPerWeek ?? 0) / 100 * w / 7; // kg/day, signed
      let target = tee() + rate * energyDensityFor(ph.type);
      if (rate < 0) {
        // Alpert (2005): fat stores can supply at most ~69 kcal per kg of fat mass a day.
        const maxDeficit = 69 * FM;
        target = Math.max(target, tee() - maxDeficit);
        target = Math.max(target, floor);
      }
      return Math.round(target / 10) * 10;
    };
    intake = computeIntake();

    for (let d = 0; d < maxDays; d++) {
      if (day >= horizonDays) { stopReason = 'End of forecast window'; break; }
      if (adaptive && ph.fixedIntake == null && day - lastAdjust >= adjustEvery) {
        intake = computeIntake();
        lastAdjust = day;
      }
      // Adaptive thermogenesis drifts toward a fraction of the intake change.
      const atTarget = clamp(AT_BETA * (intake - tdee0), -0.15 * tdee0, 0.08 * tdee0);
      AT += (atTarget - AT) / AT_TAU;
      water += (waterTarget(ph.carbs, carbsBase) - water) / WATER_TAU;

      const E = tee();
      const dE = intake - E;
      const bfNow = FM / (FM + FFM) * 100;
      const pot = training ? monthlyLeanPotential(profile, FFM, profile.heightCm) / 30.4 : 0;
      const rb = training ? recompFactor(profile, bfNow) : 0;

      let dL; // kg lean per day
      if (dE >= 0) {
        const drive = training ? clamp(rb + (1 - rb) * dE / 350, 0, 1) : 0;
        const muscle = pot * drive;
        const remainder = dE - muscle * RHO_LEAN_GAIN;
        let forbesLean = 0;
        if (remainder > 0) {
          const p = (FORBES_C * RHO_LEAN_LOSS / RHO_FAT) / ((FORBES_C * RHO_LEAN_LOSS / RHO_FAT) + FM);
          forbesLean = p * remainder / RHO_LEAN_GAIN * (training ? 0.5 : 1);
        }
        dL = muscle + forbesLean;
      } else {
        const p = (FORBES_C * RHO_LEAN_LOSS / RHO_FAT) / ((FORBES_C * RHO_LEAN_LOSS / RHO_FAT) + FM);
        let protect = 1;
        if (training) protect *= 0.45;
        if (proteinOk) protect *= 0.7;
        const loss = p * dE / RHO_LEAN_LOSS * protect; // negative
        const gain = pot * rb * clamp(1 - Math.abs(dE) / 1000, 0, 1);
        dL = loss + gain;
      }
      const leanEnergy = dL * (dL >= 0 ? RHO_LEAN_GAIN : RHO_LEAN_LOSS);
      const dF = (dE - leanEnergy) / RHO_FAT;

      FFM += dL;
      FM = Math.max(0.5, FM + dF);
      day += 1;
      intakeSum += intake;
      n += 1;

      const weight = FM + FFM + water;
      daily.push({
        day, phase: ph.label ?? ph.type, type: ph.type,
        weight, fm: FM, ffm: FFM, water, bf: FM / weight * 100,
        intake, tee: E, at: AT,
      });

      if (d + 1 >= minDays) {
        const bf = FM / (FM + FFM) * 100;
        if (ph.stopAtBf != null) {
          if (ph.type === 'cut' && bf <= ph.stopAtBf) { stopReason = 'Reached target body fat'; break; }
          if (ph.type === 'bulk' && bf >= ph.stopAtBf) { stopReason = 'Hit body-fat ceiling for bulking'; break; }
        }
        if (ph.stopAtWeight != null) {
          if (ph.type === 'cut' && FM + FFM <= ph.stopAtWeight) { stopReason = 'Reached target weight'; break; }
          if (ph.type === 'bulk' && FM + FFM >= ph.stopAtWeight) { stopReason = 'Reached target weight'; break; }
        }
        if (ph.stopAtLean != null && FFM >= ph.stopAtLean) { stopReason = 'Reached lean-mass target'; break; }
      }
    }

    if (ph.group != null && stopReason !== 'Reached planned length' && stopReason !== 'End of forecast window') {
      doneGroups.add(ph.group);
    }
    if (day === start.day) continue; // phase had no days (horizon reached)
    const end = { day, weight: FM + FFM + water, fm: FM, ffm: FFM };
    phaseSummaries.push({
      type: ph.type,
      label: ph.label ?? ph.type,
      startDay: start.day,
      endDay: end.day,
      days: end.day - start.day,
      startWeight: start.weight,
      endWeight: end.weight,
      startBf: start.fm / (start.fm + start.ffm) * 100,
      endBf: end.fm / (end.fm + end.ffm) * 100,
      fatChange: end.fm - start.fm,
      leanChange: end.ffm - start.ffm,
      avgIntake: n ? intakeSum / n : intake,
      startIntake: daily[start.day]?.intake ?? intake,
      endIntake: intake,
      stopReason,
      group: ph.group ?? null,
      hitTarget: stopReason !== 'Reached planned length' && stopReason !== 'End of forecast window',
    });
  }

  return {
    daily,
    phases: phaseSummaries,
    start: { weight: W0, fm: FM0, ffm: FFM0, bf: FM0 / W0 * 100 },
    end: daily.length ? daily[daily.length - 1] : null,
  };
}

/** Thin daily output to weekly points (plus day 0) for charting/tables. */
export function weekly(sim, start) {
  const pts = [{ day: 0, week: 0, weight: start.weight, fm: start.fm, ffm: start.ffm, bf: start.bf, phase: sim.daily[0]?.phase, intake: sim.daily[0]?.intake }];
  for (const d of sim.daily) {
    if (d.day % 7 === 0) pts.push({ ...d, week: d.day / 7 });
  }
  const last = sim.daily[sim.daily.length - 1];
  if (last && last.day % 7 !== 0) pts.push({ ...last, week: last.day / 7 });
  return pts;
}

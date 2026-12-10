// Unit conversion helpers. The engine works in metric internally (kg, cm).

export const LB_PER_KG = 2.20462;
export const CM_PER_IN = 2.54;

export const kgToLb = (kg) => kg * LB_PER_KG;
export const lbToKg = (lb) => lb / LB_PER_KG;
export const cmToIn = (cm) => cm / CM_PER_IN;
export const inToCm = (inch) => inch * CM_PER_IN;

export function ftInToCm(ft, inch) {
  return inToCm((Number(ft) || 0) * 12 + (Number(inch) || 0));
}

export function cmToFtIn(cm) {
  const totalIn = cmToIn(cm);
  let ft = Math.floor(totalIn / 12);
  let inch = Math.round(totalIn - ft * 12);
  if (inch === 12) { ft += 1; inch = 0; }
  return { ft, inch };
}

export const round = (x, d = 0) => {
  const m = 10 ** d;
  return Math.round(x * m) / m;
};

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Format a mass (kg) in the user's unit system. */
export function fmtMass(kg, units, d = 1) {
  if (kg == null || Number.isNaN(kg)) return '–';
  return units === 'imperial' ? `${round(kgToLb(kg), d)} lb` : `${round(kg, d)} kg`;
}

/** Convert a mass in kg to the display unit as a number. */
export function massOut(kg, units) {
  return units === 'imperial' ? kgToLb(kg) : kg;
}

/** Convert a mass entered in the display unit to kg. */
export function massIn(v, units) {
  return units === 'imperial' ? lbToKg(v) : v;
}

export function lenOut(cm, units) {
  return units === 'imperial' ? cmToIn(cm) : cm;
}

export function lenIn(v, units) {
  return units === 'imperial' ? inToCm(v) : v;
}

export const massUnit = (units) => (units === 'imperial' ? 'lb' : 'kg');
export const lenUnit = (units) => (units === 'imperial' ? 'in' : 'cm');

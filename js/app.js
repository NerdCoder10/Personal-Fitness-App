import { h, mount, clear, tile, alertBox } from './ui/dom.js';
import { lineChart, legend } from './ui/chart.js';
import {
  round, clamp, fmtMass, massOut, massIn, lenOut, lenIn, massUnit, lenUnit,
  ftInToCm, cmToFtIn, kgToLb,
} from './engine/units.js';
import { ACTIVITY_LEVELS, EXPERIENCE_LEVELS, VISUAL_BF, navyBodyFat } from './engine/bodycomp.js';
import { buildPlan, comparePaces, whatIf, milestones, GOALS, PACES } from './engine/strategy.js';
import { macroTargets, foodGuidance } from './engine/nutrition.js';
import { planWeek } from './engine/mealplan.js';
import { DIETS, EXCLUSIONS, allowedFoods, describeAmount } from './engine/foods.js';
import { trainingPlan } from './engine/training.js';
import { analyzeProgress, recommendAdjustment, toDay, fromDay, cleanEntries } from './engine/tracker.js';
import { answer, SUGGESTED_QUESTIONS } from './engine/coach.js';
import { CAL_FLOOR } from './engine/simulate.js';
import { startWizard } from './ui/wizard.js';
import { cloud, isConfigured, mergeSnapshots } from './cloud.js';

// ------------------------------------------------------------------ state
const KEY = 'physique-ai:v1';
const today = () => new Date().toISOString().slice(0, 10);
const state = Object.assign({
  units: 'metric', theme: null, profile: null, planStart: null, seed: 1, mealDay: 0,
  log: [], chat: [], whatIfKcal: null, whatIfWeeks: 26,
  updatedAt: null, deleted: {}, account: null,
}, load());
let plan = null;
let paces = null;
let training = null;
let week = null;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
/** Everything worth keeping, as one object (saved locally and to the Google account). */
function snapshot() {
  return {
    version: 1, updatedAt: state.updatedAt, units: state.units, theme: state.theme,
    profile: state.profile, planStart: state.planStart, seed: state.seed, log: state.log,
    deleted: state.deleted, chat: state.chat.slice(-40), whatIfWeeks: state.whatIfWeeks,
  };
}
function persistLocal() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...snapshot(), account: state.account }));
  } catch { /* storage full or disabled: the app still works for this session */ }
}
let cloudTimer = null;
function save() {
  state.updatedAt = new Date().toISOString();
  persistLocal();
  if (cloud.user && cloud.status !== 'paused') {
    clearTimeout(cloudTimer);
    cloud.set('saving');
    cloudTimer = setTimeout(() => cloud.save(snapshot()), 1500);
  }
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const U = () => state.units;
const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();

/** In-page dialog (native confirm/alert are blocked in embedded viewers). */
function dialog({ title, text, ok = 'OK', cancel = null, extra = null, buttons = null }) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const close = (v) => { wrap.remove(); prev?.focus?.(); resolve(v); };
    const list = buttons || [{ label: ok, value: true, primary: true }, ...(cancel ? [{ label: cancel, value: false }] : [])];
    const btns = list.map((b) => h('button', { class: `btn${b.primary ? ' primary' : ''}`, type: 'button', onclick: () => close(b.value) }, b.label));
    const okBtn = btns[0];
    const wrap = h('div', { class: 'modal-wrap', onkeydown: (e) => { if (e.key === 'Escape') close(false); } },
      h('div', { class: 'modal card', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h3', null, title), text ? h('p', null, text) : null, extra,
        h('div', { class: 'actions' }, btns)));
    document.body.appendChild(wrap);
    okBtn.focus();
  });
}
const ask = (title, text, ok = 'Yes') => dialog({ title, text, ok, cancel: 'Cancel' });
const kcalFmt = (x) => `${Math.round(x / 10) * 10}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const mass = (kg, d = 1) => fmtMass(kg, U(), d);
const signed = (kg, d = 1) => `${kg >= 0 ? '+' : '−'}${fmtMass(Math.abs(kg), U(), d)}`;
const dateAt = (dayOffset) => {
  const start = state.planStart ? new Date(`${state.planStart}T12:00:00`) : new Date();
  return new Date(start.getTime() + dayOffset * 86400000);
};
const shortDate = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const longDate = (d) => d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
const goalName = (g) => ({ cut: 'Lose fat', bulk: 'Build muscle (lean bulk)', recomp: 'Body recomposition', maintain: 'Maintain & improve' }[g] || g);
const paceName = (p) => ({ conservative: 'Steady', moderate: 'Balanced', aggressive: 'Fastest' }[p] || p);

// ------------------------------------------------------------------ theme & units
function applyTheme() {
  if (state.theme) document.documentElement.setAttribute('data-theme', state.theme);
  else document.documentElement.removeAttribute('data-theme');
  const dark = state.theme ? state.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  $('#themeToggle').textContent = dark ? '☀' : '☾';
  $('#themeToggle').setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
}
$('#themeToggle').addEventListener('click', () => {
  const dark = state.theme ? state.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  state.theme = dark ? 'light' : 'dark';
  applyTheme(); save(); if (plan) renderAll();
});
if (framed) $('#printBtn').hidden = true;
$('#printBtn').addEventListener('click', () => window.print());

function applyUnitsToForm() {
  const imp = U() === 'imperial';
  $('#unitsToggle').textContent = imp ? 'lb' : 'kg';
  $('#unitsToggle').setAttribute('aria-label', `Units: ${imp ? 'imperial (lb, in)' : 'metric (kg, cm)'}. Click to switch.`);
  $$('.metric-only').forEach((el) => { el.hidden = imp; });
  $$('.imperial-only').forEach((el) => { el.hidden = !imp; });
  $$('.mu').forEach((el) => { el.textContent = massUnit(U()); });
  $$('.lu').forEach((el) => { el.textContent = lenUnit(U()); });
}
$('#unitsToggle').addEventListener('click', () => {
  // Convert whatever is in the form so the user does not lose input.
  const f = $('#profileForm');
  const from = U();
  const to = from === 'metric' ? 'imperial' : 'metric';
  const conv = (name, kind) => {
    const el = f.elements[name];
    if (!el || el.value === '') return;
    const v = Number(el.value);
    const metric = kind === 'm' ? massIn(v, from) : lenIn(v, from);
    el.value = round(kind === 'm' ? massOut(metric, to) : lenOut(metric, to), 1);
  };
  ['weight', 'targetWeight'].forEach((n) => conv(n, 'm'));
  ['neck', 'waist', 'hip'].forEach((n) => conv(n, 'l'));
  if (to === 'imperial' && f.elements.heightCm.value) {
    const { ft, inch } = cmToFtIn(Number(f.elements.heightCm.value));
    f.elements.heightFt.value = ft; f.elements.heightIn.value = inch;
  } else if (to === 'metric' && f.elements.heightFt.value) {
    f.elements.heightCm.value = round(ftInToCm(f.elements.heightFt.value, f.elements.heightIn.value), 1);
  }
  state.units = to;
  applyUnitsToForm(); save();
  if (plan) renderAll();
});

// ------------------------------------------------------------------ tabs
const tabs = $$('nav.tabs [role="tab"]');
function selectTab(id, focus = false) {
  for (const t of tabs) {
    const on = t.getAttribute('aria-controls') === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    if (on && focus) t.focus();
  }
  if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
  window.scrollTo({ top: 0 });
  // Charts measure their width when visible.
  if (plan) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  if (plan && (id === 'plan' || id === 'tracker' || id === 'analysis')) renderPanel(id);
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t.getAttribute('aria-controls')));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(n.getAttribute('aria-controls'), true);
  });
});

// ------------------------------------------------------------------ form
const form = $('#profileForm');
function initForm() {
  mount($('#activity'), Object.entries(ACTIVITY_LEVELS).map(([k, v]) => h('option', { value: k }, v.label)));
  form.elements.activity.value = 'light';
  mount($('#experience'), Object.entries(EXPERIENCE_LEVELS).map(([k, v]) => h('option', { value: k }, v.label)));
  form.elements.experience.value = 'beginner';
  mount($('#goal'), Object.entries(GOALS).map(([k, v]) => h('option', { value: k }, v)));
  mount($('#diet'), Object.entries(DIETS).map(([k, v]) => h('option', { value: k }, v)));
  mount($('#paceChoices'), Object.entries(PACES).map(([k, v]) => h('label', { class: 'choice' },
    h('input', { type: 'radio', name: 'pace', value: k, checked: k === 'moderate' }),
    h('span', null, paceName(k), h('span', { class: 'desc' }, v.split(': ')[1] || v)))));
  mount($('#exclusions'), Object.entries(EXCLUSIONS).map(([k, v]) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', name: 'exclusions', value: k }), v)));
  form.addEventListener('change', syncFormVisibility);
  syncFormVisibility();
}

function syncFormVisibility() {
  const sex = form.elements.sex.value;
  const method = form.elements.bodyFatMethod.value;
  $$('.female-only').forEach((el) => { el.hidden = sex !== 'female'; });
  $$('.bf-navy').forEach((el) => { el.hidden = method !== 'navy'; });
  $$('.bf-visual').forEach((el) => { el.hidden = method !== 'visual'; });
  $$('.bf-known').forEach((el) => { el.hidden = method !== 'known'; });
  const sel = $('#visualBf');
  if (sel.dataset.sex !== sex) {
    const prev = sel.value;
    mount(sel, VISUAL_BF[sex].map((o) => h('option', { value: o.value }, o.label)));
    sel.value = VISUAL_BF[sex].some((o) => String(o.value) === prev) ? prev : String(VISUAL_BF[sex][2].value);
    sel.dataset.sex = sex;
  }
  $('#activityHint').textContent = ACTIVITY_LEVELS[form.elements.activity.value]?.detail || '';
}

function num(name) {
  const el = form.elements[name];
  if (!el || el.value === '') return null;
  const v = Number(el.value);
  return Number.isFinite(v) ? v : null;
}

function readForm() {
  const errors = [];
  const units = U();
  const sex = form.elements.sex.value;
  const age = num('age');
  const heightCm = units === 'imperial'
    ? (num('heightFt') != null ? ftInToCm(num('heightFt'), num('heightIn') || 0) : null)
    : num('heightCm');
  const w = num('weight');
  const weightKg = w != null ? massIn(w, units) : null;
  if (age == null || age < 13 || age > 100) errors.push('Enter an age between 13 and 100.');
  if (heightCm == null || heightCm < 120 || heightCm > 230) errors.push('Enter your height.');
  if (weightKg == null || weightKg < 30 || weightKg > 350) errors.push('Enter your weight.');
  const method = form.elements.bodyFatMethod.value;
  const len = (n) => (num(n) != null ? lenIn(num(n), units) : null);
  const p = {
    sex, age, heightCm, weightKg,
    activity: form.elements.activity.value,
    experience: form.elements.experience.value,
    trainingDays: Number(form.elements.trainingDays.value),
    equipment: form.elements.equipment.value,
    bodyFatMethod: method,
    neckCm: len('neck'), waistCm: len('waist'), hipCm: len('hip'),
    bodyFat: method === 'known' ? num('bodyFat') : method === 'visual' ? Number($('#visualBf').value) : null,
    goal: form.elements.goal.value,
    pace: form.elements.pace.value,
    targetBodyFat: num('targetBodyFat'),
    targetWeightKg: num('targetWeight') != null ? massIn(num('targetWeight'), units) : null,
    dietBreaks: form.elements.dietBreaks.checked,
    diet: form.elements.diet.value,
    mealsPerDay: Number(form.elements.mealsPerDay.value),
    exclusions: $$('input[name="exclusions"]:checked').map((x) => x.value),
  };
  if (method === 'navy' && !errors.length) {
    if (!p.neckCm || !p.waistCm || (sex === 'female' && !p.hipCm)) errors.push(`Enter your neck and waist${sex === 'female' ? ' and hip' : ''} measurements, or pick another body-fat option.`);
    else if (navyBodyFat(p) == null) errors.push('Those measurements do not work for the tape method (your waist must be larger than your neck). Please double-check them.');
  }
  if (method === 'known' && (p.bodyFat == null || p.bodyFat < 3 || p.bodyFat > 60)) errors.push('Enter a body-fat percentage between 3 and 60.');
  if (p.targetWeightKg != null && (p.targetWeightKg < 30 || p.targetWeightKg > 350)) errors.push('Target weight looks wrong. Leave it blank for automatic.');
  return { p, errors };
}

function fillForm(p) {
  const units = U();
  const set = (n, v) => { if (form.elements[n]) form.elements[n].value = v ?? ''; };
  form.elements.sex.value = p.sex;
  set('age', p.age);
  set('heightCm', round(p.heightCm, 1));
  const fi = cmToFtIn(p.heightCm); set('heightFt', fi.ft); set('heightIn', fi.inch);
  set('weight', round(massOut(p.weightKg, units), 1));
  set('activity', p.activity); set('experience', p.experience); set('trainingDays', p.trainingDays);
  set('equipment', p.equipment);
  form.elements.bodyFatMethod.value = p.bodyFatMethod;
  set('neck', p.neckCm ? round(lenOut(p.neckCm, units), 1) : '');
  set('waist', p.waistCm ? round(lenOut(p.waistCm, units), 1) : '');
  set('hip', p.hipCm ? round(lenOut(p.hipCm, units), 1) : '');
  syncFormVisibility();
  if (p.bodyFatMethod === 'known') set('bodyFat', p.bodyFat);
  if (p.bodyFatMethod === 'visual') $('#visualBf').value = String(p.bodyFat);
  set('goal', p.goal); form.elements.pace.value = p.pace;
  set('targetBodyFat', p.targetBodyFat);
  set('targetWeight', p.targetWeightKg ? round(massOut(p.targetWeightKg, units), 1) : '');
  form.elements.dietBreaks.checked = p.dietBreaks !== false;
  set('diet', p.diet); set('mealsPerDay', p.mealsPerDay);
  $$('input[name="exclusions"]').forEach((x) => { x.checked = (p.exclusions || []).includes(x.value); });
  syncFormVisibility();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const { p, errors } = readForm();
  const box = $('#formErrors');
  clear(box);
  if (errors.length) {
    errors.forEach((x) => box.appendChild(alertBox('warn', x)));
    box.querySelector('.alert')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const changedBody = !state.profile || state.profile.weightKg !== p.weightKg;
  state.profile = p;
  if (!state.planStart || changedBody) state.planStart = today();
  state.whatIfKcal = null;
  save();
  compute();
  renderAll();
  selectTab('analysis');
});

$('#demoBtn').addEventListener('click', () => {
  const demo = {
    sex: 'male', age: 32, heightCm: 178, weightKg: 88, activity: 'light', experience: 'beginner',
    trainingDays: 3, equipment: 'gym', bodyFatMethod: 'navy', neckCm: 39, waistCm: 95, hipCm: null,
    bodyFat: null, goal: 'auto', pace: 'moderate', targetBodyFat: null, targetWeightKg: null,
    dietBreaks: true, diet: 'omnivore', mealsPerDay: 4, exclusions: [],
  };
  fillForm(demo);
  form.requestSubmit();
});

$('#resetAll').addEventListener('click', async () => {
  const signedIn = !!cloud.user;
  const choice = await dialog({
    title: 'Delete your data?',
    text: signedIn
      ? 'Choose what to delete. Deleting from your Google account cannot be undone.'
      : 'This removes your profile, plan and every logged weigh-in from this browser.',
    buttons: signedIn
      ? [{ label: 'This device only', value: 'local', primary: true }, { label: 'This device and my Google account', value: 'all' }, { label: 'Cancel', value: false }]
      : [{ label: 'Delete everything', value: 'local', primary: true }, { label: 'Cancel', value: false }],
  });
  if (!choice) return;
  if (choice === 'all') {
    try { await cloud.deleteRemote(); } catch (err) { await dialog({ title: 'Could not delete from Google', text: err.message }); return; }
  }
  if (signedIn) cloud.signOut();
  localStorage.removeItem(KEY);
  location.hash = '';
  location.reload();
});

// ------------------------------------------------------------------ quick questions
function showQuiz(show) {
  $('#formCard').hidden = show;
  const root = $('#quizRoot');
  if (!show) { clear(root); return; }
  startWizard(root, {
    getUnits: U,
    setUnits: (u) => { if (u !== U()) $('#unitsToggle').click(); },
    onCancel: () => showQuiz(false),
    onDone: (p) => {
      state.profile = p;
      state.planStart = today();
      state.whatIfKcal = null;
      fillForm(p);
      save();
      compute();
      renderAll();
      showQuiz(false);
      selectTab('analysis');
    },
  });
  root.append(h('p', { class: 'muted small', style: { textAlign: 'center' } }, 'Just looking around? ',
    h('button', { class: 'btn small ghost', type: 'button', id: 'quizDemo', onclick: () => { showQuiz(false); $('#demoBtn').click(); } }, 'See it with example data')));
  if (isConfigured() && !cloud.user && !framed) {
    root.prepend(h('div', { class: 'card signin-hint' },
      h('p', { style: { margin: 0 } }, 'Already used this app? ',
        h('button', { class: 'btn small', type: 'button', onclick: () => signIn() }, googleMark(), ' Sign in with Google'),
        ' to load your saved plan and progress.')));
  }
}
$('#quizBtn').addEventListener('click', () => { showQuiz(true); window.scrollTo({ top: 0 }); });

// ------------------------------------------------------------------ Google account
function googleMark() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 48 48'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16'); svg.setAttribute('aria-hidden', 'true');
  for (const [fill, d] of [
    ['#EA4335', 'M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z'],
    ['#4285F4', 'M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z'],
    ['#FBBC05', 'M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z'],
    ['#34A853', 'M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z'],
  ]) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', fill); path.setAttribute('d', d); svg.appendChild(path);
  }
  return svg;
}

function applySnapshot(snap) {
  if (!snap) return;
  for (const k of ['units', 'theme', 'profile', 'planStart', 'seed', 'log', 'deleted', 'chat', 'whatIfWeeks', 'updatedAt']) {
    if (snap[k] !== undefined) state[k] = snap[k];
  }
  state.log = cleanEntries(state.log || []);
  state.deleted = state.deleted || {};
  applyTheme();
  applyUnitsToForm();
  if (state.profile) {
    fillForm(state.profile);
    try { compute(); } catch (err) { console.error(err); plan = null; }
    showQuiz(false);
  }
  renderAll();
}

async function signIn(hint) {
  try {
    const remote = await cloud.signIn(hint);
    const localHas = !!state.profile || state.log.length > 0;
    const switching = state.account && state.account.email !== cloud.user.email;
    let base = localHas ? snapshot() : null;
    if (remote && localHas && (switching || !state.account)) {
      const keep = await dialog({
        title: `Welcome back, ${cloud.user.name.split(' ')[0]}`,
        text: 'There is already saved data in your Google account. Do you want to add the data on this device to it, or use only what is saved in your account?',
        buttons: [{ label: 'Use my account data', value: 'remote', primary: true }, { label: 'Combine both', value: 'merge' }],
      });
      if (keep === 'remote') base = null;
    }
    const merged = mergeSnapshots(base, remote);
    state.account = { email: cloud.user.email, name: cloud.user.name };
    if (merged) applySnapshot(merged);
    persistLocal();
    await cloud.save(snapshot());
    renderAccount();
    if (remote && state.profile) selectTab('analysis');
  } catch (err) {
    renderAccount();
    if (!/closed/i.test(err.message)) dialog({ title: 'Could not sign in', text: err.message });
  }
}

async function accountMenu() {
  if (!cloud.user) {
    if (state.account) return signIn(state.account.email);
    return signIn();
  }
  if (cloud.status === 'paused') return signIn(cloud.user.email);
  const status = { synced: 'All changes saved to your Google account.', saving: 'Saving…', paused: cloud.message || 'Sync is paused.', error: `Last save failed: ${cloud.message}` }[cloud.status] || '';
  const choice = await dialog({
    title: cloud.user.name,
    text: `${cloud.user.email}. ${status}`,
    extra: h('p', { class: 'muted small' }, 'Your plan and progress are saved privately in a hidden app folder in your own Google Drive, which only this app can open. Signing in on another phone or computer loads the same data.'),
    buttons: [
      { label: 'Save now', value: 'sync', primary: true },
      { label: 'Sign out', value: 'out' },
      { label: 'Close', value: false },
    ],
  });
  if (choice === 'sync') { await cloud.save(snapshot()); }
  if (choice === 'out') {
    const clearDevice = await dialog({
      title: 'Sign out',
      text: 'Your data stays safe in your Google account. Do you also want to remove it from this device? (Recommended on shared or public computers.)',
      buttons: [{ label: 'Sign out and clear this device', value: 'clear', primary: true }, { label: 'Sign out, keep on this device', value: 'keep' }, { label: 'Cancel', value: false }],
    });
    if (!clearDevice) return;
    clearTimeout(cloudTimer);
    cloud.signOut();
    state.account = null;
    if (clearDevice === 'clear') { localStorage.removeItem(KEY); location.hash = ''; location.reload(); return; }
    persistLocal();
    renderAccount();
  }
}

function renderAccount() {
  const btn = $('#accountBtn');
  const st = $('#syncStatus');
  const note = $('#storageNote');
  if (!isConfigured() || framed) { btn.hidden = true; st.textContent = ''; return; }
  btn.hidden = false;
  clear(btn);
  if (cloud.user) {
    btn.append(h('span', { class: 'avatar', 'aria-hidden': 'true' }, (cloud.user.name || '?').trim()[0].toUpperCase()), h('span', { class: 'acct-name' }, cloud.user.name.split(' ')[0]));
    btn.setAttribute('aria-label', `Account: ${cloud.user.email}`);
    st.textContent = { synced: 'Saved ✓', saving: 'Saving…', paused: '', error: 'Not saved', connecting: 'Connecting…' }[cloud.status] || '';
    if (cloud.status === 'paused') {
      st.textContent = '';
      st.append(h('button', { class: 'btn small', type: 'button', onclick: () => signIn(cloud.user.email) }, 'Resume sync'));
    }
    note.textContent = `Your data is saved on this device and in ${cloud.user.email}'s Google account.`;
  } else if (state.account) {
    btn.append(googleMark(), h('span', { class: 'acct-name' }, `Continue as ${state.account.name.split(' ')[0]}`));
    btn.setAttribute('aria-label', `Continue as ${state.account.email} to sync your data`);
    st.textContent = cloud.status === 'connecting' ? 'Connecting…' : '';
    note.textContent = 'Your data is stored in this browser. Sign in to sync it with your Google account.';
  } else {
    btn.append(googleMark(), h('span', { class: 'acct-name' }, 'Sign in'));
    btn.setAttribute('aria-label', 'Sign in with Google to save your data to your account');
    st.textContent = cloud.status === 'connecting' ? 'Connecting…' : '';
    note.textContent = 'Your data is stored only in this browser. Sign in with Google to save it to your account and use it on any device.';
  }
}
cloud.on(renderAccount);
$('#accountBtn').addEventListener('click', accountMenu);

// ------------------------------------------------------------------ compute
function compute() {
  const p = state.profile;
  plan = buildPlan(p);
  paces = comparePaces(p);
  const goalType = plan.sim.phases[0]?.type ?? plan.goal;
  training = trainingPlan({
    trainingDays: p.trainingDays || 2, experience: p.experience, equipment: p.equipment,
    goalType: goalType === 'recomp' ? 'maintain' : goalType,
  });
  week = planWeek({
    macros: plan.macros, meals: p.mealsPerDay, diet: p.diet, exclusions: p.exclusions,
    goalType, seed: state.seed,
  });
}

// ------------------------------------------------------------------ render
function renderAll() {
  for (const id of ['analysis', 'plan', 'nutrition', 'training', 'tracker', 'coach']) renderPanel(id);
}
function renderPanel(id) {
  const el = document.getElementById(id);
  if (!plan) {
    mount(el, h('div', { class: 'card empty' },
      h('h2', null, 'Fill in your details first'),
      h('p', null, 'Your analysis, forecast, food plan and training plan appear here once you have filled in the "You" tab.'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => selectTab('profile') }, 'Go to step 1')));
    return;
  }
  ({ analysis: renderAnalysis, plan: renderPlan, nutrition: renderNutrition, training: renderTraining, tracker: renderTracker, coach: renderCoach })[id](el);
}

const goTo = (id, text) => h('button', { class: 'btn primary', type: 'button', onclick: () => selectTab(id) }, text);

// ---------- Analysis
function renderAnalysis(el) {
  const a = plan.analysis;
  const p = plan.profile;
  const rec = plan.recommendation;
  const fatPct = a.bf;
  mount(el,
    h('div', { class: 'card' },
      h('div', { class: 'hero' },
        h('div', null,
          h('div', { class: 'muted small' }, 'Body fat'),
          h('div', { class: 'big num' }, `${round(a.bf, 1)}%`),
          h('div', null, h('span', { class: 'pill' }, a.bfCategory), ' ', h('span', { class: 'muted small' }, `${a.bfSource} · ${a.bfConfidence} confidence`))),
        h('div', { style: { minWidth: '240px', flex: '1', maxWidth: '460px' } },
          h('div', { class: 'small muted', style: { marginBottom: '0.3rem' } }, `What your ${mass(p.weightKg)} is made of`),
          h('div', { class: 'stackbar', role: 'img', 'aria-label': `Fat ${mass(a.fatKg)}, lean ${mass(a.leanKg)}` },
            h('div', { style: { width: `${fatPct}%`, background: 'var(--fat)' } }),
            h('div', { style: { width: `${100 - fatPct}%`, background: 'var(--lean)' } })),
          legend([
            { name: `Fat ${mass(a.fatKg)}`, color: 'var(--fat)', kind: 'box' },
            { name: `Lean (muscle, bone, organs, water) ${mass(a.leanKg)}`, color: 'var(--lean)', kind: 'box' },
          ])))),
    h('div', { class: 'tiles', style: { marginBottom: '1rem' } },
      tile('Weight', mass(p.weightKg).split(' ')[0], massUnit(U()), `Healthy BMI range: ${mass(a.healthyWeight.min, 0)}–${mass(a.healthyWeight.max, 0)}`),
      tile('Lean mass', mass(a.leanKg).split(' ')[0], massUnit(U()), 'Everything that is not fat'),
      tile('Fat mass', mass(a.fatKg).split(' ')[0], massUnit(U())),
      tile('BMI', round(a.bmi, 1), null, `${a.bmiCategory}. BMI ignores muscle, so body fat matters more.`),
      tile('Muscle index (FFMI)', round(a.ffmiNorm, 1), null, a.ffmiCategory),
      tile('Maintenance calories', kcalFmt(a.tdee), 'kcal/day', 'What you burn on an average day (TDEE)'),
      tile('Resting metabolism', kcalFmt(a.rmr), 'kcal/day', 'Calories burned at complete rest'),
      a.whtr ? tile('Waist ÷ height', round(a.whtr, 2), null, a.whtr < 0.5 ? 'Healthy (under 0.5)' : 'Above the healthy 0.5 line') : null),
    a.flags.length ? h('div', { class: 'card' }, h('h3', null, 'Things to know'), a.flags.map((f) => alertBox(f.level, f.text))) : null,
    h('div', { class: 'grid two' },
      h('div', { class: 'card' },
        h('h3', null, 'Your muscle-building potential'),
        h('p', { class: 'muted small' }, 'Estimated from a natural fat-free-mass-index ceiling (≈25 for men, ≈21.5 for women, adjusted for height). A rough guide, not a limit.'),
        h('div', { class: 'meter', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': round(a.pctOfPotential), 'aria-label': 'Percent of muscular potential' },
          h('div', { style: { width: `${clamp(a.pctOfPotential, 0, 100)}%` } })),
        h('p', { style: { marginTop: '0.5rem' } }, h('strong', null, `${round(a.pctOfPotential)}% of your estimated natural potential.`),
          ` About ${mass(a.leanToGainKg)} more lean mass is possible.`),
        h('ul', null,
          h('li', null, `At ${a.targets.lean}% body fat with your current muscle you would weigh about ${mass(a.weightAtLeanNow)}.`),
          h('li', null, `At ${a.targets.lean}% body fat with maximum natural muscle you would weigh about ${mass(a.weightAtLeanMax)}.`))),
      h('div', { class: 'card' },
        h('h3', null, 'Recommended approach'),
        h('p', null, h('span', { class: 'pill' }, goalName(rec.goal))),
        h('p', null, rec.reason),
        p.goal !== 'auto' && p.goal !== rec.goal
          ? alertBox('info', `You chose "${goalName(p.goal)}". Your plan follows your choice, but the recommendation above is what the analysis suggests.`)
          : null,
        h('div', { class: 'actions' }, goTo('plan', 'See my plan and forecast →')))),
    h('details', null,
      h('summary', null, 'How these numbers are calculated'),
      h('ul', { class: 'small' },
        h('li', null, 'Body fat: US Navy tape method (Hodgdon & Beckett), your own value, or a BMI-based estimate (Deurenberg) as a last resort.'),
        h('li', null, `Resting metabolism: Mifflin-St Jeor (${kcalFmt(a.mifflin)} kcal) blended with Katch-McArdle (${kcalFmt(a.katch)} kcal), which uses lean mass, when body fat is known.`),
        h('li', null, `Maintenance = resting metabolism × activity factor ${a.activityFactor}. Formulas are typically within ±10–15%. The Tracker tab corrects this from your real weigh-ins.`),
        h('li', null, 'FFMI = lean mass ÷ height², normalised to 1.8 m (Kouri et al. 1995).'))));
}

// ---------- Plan
function renderPlan(el) {
  const a = plan.analysis;
  const p = plan.profile;
  const main = plan.sim.phases.filter((x) => x.group === 'main');
  const mainEnd = main.at(-1);
  const pts = plan.weekly;
  const goalDate = dateAt(plan.goalDays);
  let headline;
  if (plan.goal === 'cut') {
    headline = plan.goalReached
      ? `Reach ${round(mainEnd.endBf, 1)}% body fat at ${mass(mainEnd.endWeight)} in about ${round(plan.goalDays / 7)} weeks`
      : `Lose about ${mass(plan.sim.start.weight - mainEnd.endWeight)} in the next ${round(plan.goalDays / 7)} weeks`;
  } else if (plan.goal === 'bulk') {
    const yr = plan.sim.daily[Math.min(plan.sim.daily.length - 1, 364)];
    headline = `Gain about ${mass(yr.ffm - a.leanKg)} of lean mass over the next ${round(yr.day / 7)} weeks`;
  } else if (plan.goal === 'recomp') {
    const yr = plan.sim.daily.at(-1);
    headline = `Lose about ${mass(a.fatKg - yr.fm)} of fat and gain ${mass(Math.max(0, yr.ffm - a.leanKg))} of lean mass over ${round(yr.day / 7)} weeks`;
  } else {
    headline = 'Keep your weight steady while getting stronger and fitter';
  }

  const extraWarnings = plan.warnings.filter((w) => !a.flags.includes(w));
  const bands = plan.sim.phases.map((ph) => ({ x0: ph.startDay / 7, x1: ph.endDay / 7, label: ph.label }));
  const weekTitle = (x) => `Week ${round(x, 1)} · ${shortDate(dateAt(x * 7))}`;

  const chartW = h('div');
  const chartBf = h('div');
  const chartComp = h('div');

  const paceRows = Object.values(paces).map((r) => h('tr', { class: r.pace === plan.pace ? 'best' : null },
    h('td', null, h('strong', null, paceName(r.pace)), r.pace === plan.pace ? ' (current)' : ''),
    h('td', { class: 'r' }, r.goal === 'cut' ? (r.reached ? `${round(r.weeks)} wk` : `> ${round(r.weeks)} wk`) : `${round(r.weeks)} wk`),
    h('td', { class: 'r' }, `${r.ratePctPerWeek > 0 ? '+' : ''}${round(r.ratePctPerWeek, 2)}%`),
    h('td', { class: 'r' }, `${kcalFmt(r.startKcal)}${r.atFloor ? '*' : ''}`),
    h('td', { class: 'r' }, signed(r.fatChange)),
    h('td', { class: 'r' }, signed(r.leanChange)),
    h('td', null, r.pace === plan.pace ? '' : h('button', {
      class: 'btn small', type: 'button',
      onclick: () => { state.profile = { ...state.profile, pace: r.pace }; fillForm(state.profile); save(); compute(); renderAll(); selectTab('plan'); },
    }, 'Use this'))));

  const fastest = paces.aggressive;
  const quickest = plan.goal === 'cut' ? h('p', null,
    h('strong', null, 'Quickest sensible route: '),
    `the Fastest pace reaches the goal in about ${round(fastest.weeks)} weeks, versus ${round(paces.conservative.weeks)} weeks at the Steady pace. `,
    `It costs about ${mass(Math.abs(fastest.leanChange - paces.conservative.leanChange))} more lean mass and needs more willpower. `,
    'Going faster than this mainly burns muscle and is hard to stick to.') : plan.goal === 'bulk' ? h('p', null,
    h('strong', null, 'Quickest sensible route: '),
    'muscle grows at a fixed maximum speed. Eating more than the Fastest pace mostly adds fat, which you would later need to cut. Faster bulks gain more total weight but a worse muscle-to-fat ratio.') : null;

  const ms = milestones(plan, U()).slice(0, 14);

  // What-if
  const floor = CAL_FLOOR[p.sex];
  const wiMin = Math.max(floor, Math.round((a.tdee - 1200) / 50) * 50);
  const wiMax = Math.round((a.tdee + 1000) / 50) * 50;
  if (state.whatIfKcal == null) state.whatIfKcal = Math.round(plan.startKcal / 50) * 50;
  const wiChart = h('div');
  const wiOut = h('div', { 'aria-live': 'polite' });
  const kcalLabel = h('output', { class: 'num' });
  const weeksLabel = h('output', { class: 'num' });
  const kcalInput = h('input', { type: 'range', min: wiMin, max: wiMax, step: 50, value: clamp(state.whatIfKcal, wiMin, wiMax), 'aria-label': 'Daily calories' });
  const weeksInput = h('input', { type: 'range', min: 4, max: 78, step: 1, value: state.whatIfWeeks, 'aria-label': 'Weeks' });
  const runWhatIf = () => {
    state.whatIfKcal = Number(kcalInput.value);
    state.whatIfWeeks = Number(weeksInput.value);
    kcalLabel.textContent = `${kcalFmt(state.whatIfKcal)} kcal/day`;
    weeksLabel.textContent = `${state.whatIfWeeks} weeks`;
    const r = whatIf(p, { kcal: state.whatIfKcal, weeks: state.whatIfWeeks, training: plan.training });
    const end = r.sim.daily.at(-1);
    const base = r.weekly;
    lineChart(wiChart, {
      label: 'What-if weight forecast',
      series: [
        { name: `Eating ${kcalFmt(state.whatIfKcal)} kcal every day`, color: 'var(--series-2)', points: base.map((d) => ({ x: d.week, y: massOut(d.weight, U()) })) },
        { name: 'Your plan', color: 'var(--series-1)', dash: true, points: pts.filter((d) => d.week <= state.whatIfWeeks).map((d) => ({ x: d.week, y: massOut(d.weight, U()) })) },
      ],
      xFormat: (x) => `${round(x)}w`, yFormat: (y, tip) => (tip ? `${round(y, 1)} ${massUnit(U())}` : round(y)),
      tooltipTitle: weekTitle, yTitle: massUnit(U()),
    });
    const diff = state.whatIfKcal - a.tdee;
    mount(wiOut,
      legend([{ name: `Eating ${kcalFmt(state.whatIfKcal)} kcal every day`, color: 'var(--series-2)' }, { name: 'Your plan', color: 'var(--series-1)', kind: 'dash' }]),
      h('p', { style: { marginTop: '0.6rem' } },
        `After ${state.whatIfWeeks} weeks: `, h('strong', null, mass(end.weight)), ` (${signed(end.weight - p.weightKg)}), body fat `,
        h('strong', null, `${round(end.bf, 1)}%`), `, fat ${signed(end.fm - a.fatKg)}, lean ${signed(end.ffm - a.leanKg)}.`),
      h('p', { class: 'muted small' },
        `That is ${Math.abs(Math.round(diff))} kcal ${diff < 0 ? 'below' : 'above'} your maintenance. `,
        'Notice the curve flattens: as you get lighter (or heavier) your maintenance moves toward your intake, and your metabolism adapts a little. That is why the real plan re-adjusts calories every 2 weeks.'));
  };
  kcalInput.addEventListener('input', runWhatIf);
  weeksInput.addEventListener('input', runWhatIf);

  mount(el,
    h('div', { class: 'card' },
      h('div', { class: 'muted small' }, `${goalName(plan.goal)} · ${paceName(plan.pace)} pace · starting ${longDate(dateAt(0))}`),
      h('h2', { style: { fontSize: '1.5rem', margin: '0.3rem 0 0.6rem' } }, headline),
      plan.goal === 'cut' && plan.goalReached ? h('p', null, 'Predicted finish: ', h('strong', null, longDate(goalDate)), '.') : null,
      h('div', { class: 'tiles' },
        tile('Start eating', kcalFmt(plan.startKcal), 'kcal/day', `Maintenance ≈ ${kcalFmt(a.tdee)}`),
        tile('Protein', plan.macros.protein, 'g/day'),
        tile('Target rate', `${plan.rate > 0 ? '+' : ''}${round(plan.rate, 2)}`, '%/week', `≈ ${signed(plan.rate / 100 * p.weightKg, 2)} per week`),
        tile('Training', `${p.trainingDays || 2}×`, 'per week', training.split),
        tile('Daily steps', training.steps, null))),
    extraWarnings.length ? h('div', { class: 'card' }, extraWarnings.map((w) => alertBox(w.level, w.text))) : null,
    h('div', { class: 'card' },
      h('h3', null, 'Predicted body weight'),
      h('p', { class: 'muted small' }, 'Shaded areas are phases of the plan. The early drop or jump is mostly water and glycogen, not fat. Hover or tap the chart for weekly values.'),
      chartW),
    h('div', { class: 'grid two' },
      h('div', { class: 'card' }, h('h3', null, 'Predicted body fat %'), chartBf),
      h('div', { class: 'card' }, h('h3', null, 'Fat mass vs lean mass'), chartComp,
        legend([{ name: 'Lean mass', color: 'var(--lean)' }, { name: 'Fat mass', color: 'var(--fat)' }]))),
    h('div', { class: 'card' },
      h('h3', null, 'Phases'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['Phase', 'When', 'Weeks', 'Calories/day', 'Weight', 'Body fat', 'Fat', 'Lean'].map((x, i) => h('th', { class: i > 1 ? 'r' : null }, x)))),
        h('tbody', null, plan.sim.phases.map((ph) => h('tr', null,
          h('td', null, h('strong', null, ph.label), h('div', { class: 'muted small' }, ph.stopReason)),
          h('td', { class: 'nowrap' }, `${shortDate(dateAt(ph.startDay))} → ${shortDate(dateAt(ph.endDay))}`),
          h('td', { class: 'r' }, round(ph.days / 7, 1)),
          h('td', { class: 'r' }, ph.startIntake === ph.endIntake ? kcalFmt(ph.startIntake) : `${kcalFmt(ph.startIntake)} → ${kcalFmt(ph.endIntake)}`),
          h('td', { class: 'r' }, `${mass(ph.startWeight)} → ${mass(ph.endWeight)}`),
          h('td', { class: 'r' }, `${round(ph.startBf, 1)} → ${round(ph.endBf, 1)}%`),
          h('td', { class: 'r' }, signed(ph.fatChange)),
          h('td', { class: 'r' }, signed(ph.leanChange))))))),
      h('p', { class: 'muted small', style: { marginTop: '0.6rem' } }, 'Calories step down (or up) as your body changes. The plan re-checks every 2 weeks, like a coach would. Use the Tracker tab to adjust it to your real results.')),
    h('div', { class: 'card' },
      h('h3', null, 'Fastest vs steady: compare paces'),
      quickest,
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['Pace', plan.goal === 'cut' ? 'Time to goal' : 'Forecast', 'Rate/week', 'Start kcal', 'Fat change', 'Lean change', ''].map((x, i) => h('th', { class: i > 0 && i < 6 ? 'r' : null }, x)))),
        h('tbody', null, paceRows))),
      Object.values(paces).some((r) => r.atFloor) ? h('p', { class: 'muted small' }, `* Limited by the minimum safe intake (${kcalFmt(floor)} kcal). To go faster, add daily steps rather than eating less.`) : null),
    ms.length ? h('div', { class: 'card' },
      h('h3', null, 'Milestones'),
      h('ul', null, ms.map((m) => h('li', null,
        h('strong', null, shortDate(dateAt(m.day))), ` (week ${round(m.day / 7)}): `,
        m.kind === 'weight' ? `reach ${mass(m.value, Math.abs(massOut(m.value, U()) - Math.round(massOut(m.value, U()))) > 0.05 ? 1 : 0)}` : `reach ${m.value}% body fat`)))) : null,
    h('div', { class: 'card' },
      h('h3', null, 'What if…? Try your own calories'),
      h('p', { class: 'muted small' }, 'See what happens if you eat the same amount every day with no adjustments.'),
      h('div', { class: 'row', style: { display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' } },
        h('label', null, 'Daily calories: ', kcalLabel, kcalInput),
        h('label', null, 'Length: ', weeksLabel, weeksInput)),
      wiChart, wiOut),
    h('details', null,
      h('summary', null, 'Week-by-week table'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['Week', 'Date', 'Phase', 'Calories', 'Weight', 'Body fat', 'Fat', 'Lean'].map((x, i) => h('th', { class: i > 2 ? 'r' : null }, x)))),
        h('tbody', null, pts.map((d) => h('tr', null,
          h('td', null, round(d.week, 1)), h('td', null, shortDate(dateAt(d.day))), h('td', null, d.phase || ''),
          h('td', { class: 'r' }, d.intake ? kcalFmt(d.intake) : ''),
          h('td', { class: 'r' }, mass(d.weight)), h('td', { class: 'r' }, `${round(d.bf, 1)}%`),
          h('td', { class: 'r' }, mass(d.fm)), h('td', { class: 'r' }, mass(d.ffm)))))))),
    h('details', null,
      h('summary', null, 'How the forecast works'),
      h('ul', { class: 'small' },
        h('li', null, 'A day-by-day energy-balance simulation (based on Hall\'s body-weight model): your calorie burn falls as you lose weight, plus a little metabolic adaptation.'),
        h('li', null, 'In a deficit, the split between fat and lean loss follows Forbes\' curve: leaner people risk more muscle. Lifting and high protein protect most of it.'),
        h('li', null, 'In a surplus, muscle gain is capped at a realistic rate for your training age, sex, age and distance from your potential; the rest is stored as fat.'),
        h('li', null, 'Beginners and people with more body fat can build muscle while losing fat (recomposition).'),
        h('li', null, 'Calories are re-set every 2 weeks to hold the target rate; diet breaks and a reverse to maintenance are built in.'))));

  requestAnimationFrame(() => {
    lineChart(chartW, {
      label: 'Predicted body weight by week',
      series: [{ name: 'Weight', color: 'var(--series-1)', points: pts.map((d) => ({ x: d.week, y: massOut(d.weight, U()), note: d.phase })) }],
      bands, xFormat: (x) => `${round(x)}w`, yFormat: (y, tip) => (tip ? `${round(y, 1)} ${massUnit(U())}` : round(y)),
      tooltipTitle: weekTitle, yTitle: massUnit(U()),
    });
    lineChart(chartBf, {
      label: 'Predicted body fat percent by week',
      series: [{ name: 'Body fat', color: 'var(--series-2)', points: pts.map((d) => ({ x: d.week, y: d.bf })) }],
      bands, xFormat: (x) => `${round(x)}w`, yFormat: (y, tip) => (tip ? `${round(y, 1)}%` : `${round(y)}%`),
      tooltipTitle: weekTitle, height: 230,
    });
    lineChart(chartComp, {
      label: 'Predicted fat mass and lean mass by week',
      series: [
        { name: 'Lean', color: 'var(--lean)', points: pts.map((d) => ({ x: d.week, y: massOut(d.ffm, U()) })) },
        { name: 'Fat', color: 'var(--fat)', points: pts.map((d) => ({ x: d.week, y: massOut(d.fm, U()) })) },
      ],
      xFormat: (x) => `${round(x)}w`, yFormat: (y, tip) => (tip ? `${round(y, 1)} ${massUnit(U())}` : round(y)),
      tooltipTitle: weekTitle, height: 230, yTitle: massUnit(U()),
    });
    runWhatIf();
  });
}

// ---------- Nutrition
function renderNutrition(el) {
  const p = plan.profile;
  const m = plan.macros;
  const firstType = plan.sim.phases[0]?.type ?? 'maintain';
  const guide = foodGuidance(firstType);
  const day = week.days[clamp(state.mealDay, 0, week.days.length - 1)];

  const phaseMacros = plan.sim.phases.map((ph) => ({ ph, mac: macroTargets(p, plan.analysis, ph.type, ph.avgIntake) }));
  const foods = allowedFoods(p.diet, p.exclusions);
  const topProtein = foods.filter((f) => f.role === 'protein').sort((a, b) => b.p / b.kcal - a.p / a.kcal).slice(0, 8);
  const volume = foods.filter((f) => f.role === 'veg' || f.role === 'fruit').sort((a, b) => a.kcal - b.kcal).slice(0, 8);
  const dense = foods.filter((f) => f.kcal >= 350).sort((a, b) => b.kcal - a.kcal).slice(0, 8);

  const regen = () => {
    state.seed += 1; save();
    week = planWeek({ macros: plan.macros, meals: p.mealsPerDay, diet: p.diet, exclusions: p.exclusions, goalType: firstType, seed: state.seed });
    renderNutrition(el);
  };

  mount(el,
    h('div', { class: 'card' },
      h('h2', null, 'Daily targets'),
      h('p', { class: 'muted small' }, `For your first phase (${plan.sim.phases[0]?.label ?? 'maintenance'}). The targets change as you progress. See the schedule below.`),
      h('div', { class: 'tiles' },
        tile('Calories', kcalFmt(m.kcal), 'kcal'),
        tile('Protein', m.protein, 'g', `${m.proteinPerKg} g/kg · ${m.pct.protein}% of calories`),
        tile('Carbs', m.carbs, 'g', `${m.pct.carbs}% of calories`),
        tile('Fat', m.fat, 'g', `${m.pct.fat}% of calories`),
        tile('Fibre', m.fiber, 'g', 'at least'),
        tile('Water', m.waterL, 'litres', 'plus extra in heat')),
      h('div', { style: { marginTop: '0.9rem' } },
        h('div', { class: 'stackbar', role: 'img', 'aria-label': `Protein ${m.pct.protein}%, carbs ${m.pct.carbs}%, fat ${m.pct.fat}%` },
          h('div', { style: { width: `${m.pct.protein}%`, background: 'var(--series-1)' } }),
          h('div', { style: { width: `${m.pct.carbs}%`, background: 'var(--series-3)' } }),
          h('div', { style: { width: `${m.pct.fat}%`, background: 'var(--series-2)' } })),
        legend([{ name: 'Protein', color: 'var(--series-1)', kind: 'box' }, { name: 'Carbs', color: 'var(--series-3)', kind: 'box' }, { name: 'Fat', color: 'var(--series-2)', kind: 'box' }]))),
    h('div', { class: 'card' },
      h('div', { class: 'actions', style: { justifyContent: 'space-between' } },
        h('h2', { style: { margin: 0 } }, 'Example meal plan'),
        h('button', { class: 'btn small', type: 'button', onclick: regen }, '↻ New ideas')),
      h('p', { class: 'muted small' }, `${DIETS[p.diet]}${p.exclusions.length ? `, no ${p.exclusions.map((x) => EXCLUSIONS[x].toLowerCase()).join(', ')}` : ''}. Portions are worked out to hit your targets. Swap foods for similar ones freely.`),
      h('div', { class: 'daypicker', role: 'group', 'aria-label': 'Choose day' }, week.days.map((_, i) => h('button', {
        class: `btn small ${i === state.mealDay ? 'primary' : ''}`, type: 'button', 'aria-pressed': String(i === state.mealDay),
        onclick: () => { state.mealDay = i; renderNutrition(el); },
      }, `Day ${i + 1}`))),
      h('div', { class: 'grid three', style: { marginTop: '0.9rem' } }, day.meals.map((meal) => h('div', { class: 'meal' },
        h('h4', null, h('span', null, meal.name), h('span', { class: 'muted small num' }, `${kcalFmt(meal.totals.kcal)} kcal`)),
        h('ul', null, meal.entries.map((e) => h('li', null, h('span', null, e.food.name), h('span', { class: 'muted num' }, describeAmount(e.food, e.g, U()))))),
        h('div', { class: 'macro-line num' }, `P ${round(meal.totals.p)} g · C ${round(meal.totals.c)} g · F ${round(meal.totals.f)} g`)))),
      h('p', { style: { marginTop: '0.8rem' }, class: 'num' },
        h('strong', null, 'Day total: '),
        `${kcalFmt(day.totals.kcal)} kcal · protein ${round(day.totals.p)} g · carbs ${round(day.totals.c)} g · fat ${round(day.totals.f)} g · fibre ${round(day.totals.fiber)} g`,
        h('span', { class: 'muted' }, ` (target ${kcalFmt(m.kcal)} kcal, ${m.protein} g protein)`))),
    h('details', null,
      h('summary', null, 'Shopping list for all 7 days'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Food'), h('th', { class: 'r' }, 'Amount for the week'))),
        h('tbody', null, week.grocery.map((g) => h('tr', null, h('td', null, g.food.name), h('td', { class: 'r' }, describeAmount(g.food, g.g, U())))))))),
    h('div', { class: 'grid two' },
      h('div', { class: 'card' },
        h('h3', null, guide.headline),
        h('ul', null, guide.tips.map((t) => h('li', null, t)))),
      h('div', { class: 'card' },
        h('h3', null, 'Best foods for you'),
        h('p', null, h('strong', null, 'Most protein per calorie: ')),
        h('p', { class: 'small' }, topProtein.map((f) => f.name).join(' · ')),
        h('p', null, h('strong', null, firstType === 'bulk' ? 'Calorie-dense helpers: ' : 'Big volume, few calories: ')),
        h('p', { class: 'small' }, (firstType === 'bulk' ? dense : volume).map((f) => f.name).join(' · ')))),
    h('div', { class: 'card' },
      h('h3', null, 'Calorie & macro schedule by phase'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['Phase', 'From', 'Avg calories', 'Protein', 'Carbs', 'Fat'].map((x, i) => h('th', { class: i > 1 ? 'r' : null }, x)))),
        h('tbody', null, phaseMacros.map(({ ph, mac }) => h('tr', null,
          h('td', null, ph.label), h('td', null, shortDate(dateAt(ph.startDay))),
          h('td', { class: 'r' }, kcalFmt(mac.kcal)), h('td', { class: 'r' }, `${mac.protein} g`),
          h('td', { class: 'r' }, `${mac.carbs} g`), h('td', { class: 'r' }, `${mac.fat} g`))))))));
}

// ---------- Training
function renderTraining(el) {
  const p = plan.profile;
  mount(el,
    h('div', { class: 'card' },
      h('h2', null, `${training.split}`),
      p.trainingDays === 0 ? alertBox('info', 'You said you cannot lift yet. Here is a simple 2-day plan to start with. Even two sessions a week protects muscle and speeds up results, and bodyweight works if you have no equipment.') : null,
      h('div', { class: 'tiles' },
        tile('Sessions', training.days.length, 'per week', training.days.map((d) => d.day).join(' · ')),
        tile('Daily steps', training.steps, null, 'The easiest fat-burning tool'),
        tile('Session length', training.novice ? '45–60' : '60–75', 'min')),
      h('p', { style: { marginTop: '0.8rem' } }, h('strong', null, 'Cardio: '), training.cardio),
      h('p', null, h('strong', null, 'Warm-up: '), training.warmup)),
    h('div', { class: 'grid two' }, training.days.map((d) => h('div', { class: 'card' },
      h('h3', null, `${d.day}: ${d.name}`),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Exercise'), h('th', { class: 'r' }, 'Sets × reps'), h('th', { class: 'r' }, 'Rest'))),
        h('tbody', null, d.exercises.map((x) => h('tr', null,
          h('td', null, x.name, h('div', { class: 'muted small' }, `${x.muscle} · leave ${x.rir}`)),
          h('td', { class: 'r' }, `${x.sets} × ${x.reps}`),
          h('td', { class: 'r' }, x.rest))))))))),
    h('div', { class: 'grid two' },
      h('div', { class: 'card' },
        h('h3', null, 'How to progress'),
        h('ul', null, training.progression.map((t) => h('li', null, t)))),
      h('div', { class: 'card' },
        h('h3', null, 'Weekly hard sets per muscle'),
        h('p', { class: 'muted small' }, 'Roughly 10–20 sets per muscle a week works best for growth. Beginners do well at the lower end.'),
        h('div', { class: 'table-wrap' }, h('table', null,
          h('tbody', null, Object.entries(training.weeklySets).map(([k, v]) => h('tr', null, h('td', null, k), h('td', { class: 'r' }, v)))))))));
}

// ---------- Tracker
function renderTracker(el) {
  const p = plan.profile;
  const log = cleanEntries(state.log);
  const prog = analyzeProgress(log, { formulaTdee: plan.analysis.tdee, plannedKcal: plan.startKcal });
  // Which plan phase are we in today?
  const dayIdx = clamp(toDay(today()) - toDay(state.planStart || today()), 0, plan.sim.daily.length - 1);
  const todayPlan = plan.sim.daily[dayIdx];
  const currentKcal = todayPlan?.intake ?? plan.startKcal;
  const phaseNow = plan.sim.phases.find((ph) => dayIdx >= ph.startDay && dayIdx < ph.endDay) ?? plan.sim.phases[0];
  const targetRate = phaseNow?.type === 'maintain' ? 0 : plan.rate;
  const adj = recommendAdjustment(prog, { targetPctPerWeek: targetRate, currentKcal, sex: p.sex });

  const fDate = h('input', { type: 'date', value: today(), max: today(), required: true, id: 'logDate' });
  const fW = h('input', { type: 'number', step: '0.1', inputmode: 'decimal', required: true, id: 'logW', placeholder: massUnit(U()) });
  const fK = h('input', { type: 'number', step: '10', inputmode: 'numeric', id: 'logK', placeholder: 'optional' });
  const fWaist = h('input', { type: 'number', step: '0.1', inputmode: 'decimal', id: 'logWaist', placeholder: 'optional' });
  const msg = h('div', { 'aria-live': 'polite' });
  const add = (e) => {
    e.preventDefault();
    const w = Number(fW.value);
    if (!fDate.value || !(w > 0)) { mount(msg, alertBox('warn', 'Enter a date and your weight.')); return; }
    const entry = { date: fDate.value, weightKg: massIn(w, U()) };
    if (Number(fK.value) > 0) entry.kcal = Number(fK.value);
    if (Number(fWaist.value) > 0) entry.waistCm = lenIn(Number(fWaist.value), U());
    entry.editedAt = new Date().toISOString();
    delete state.deleted[entry.date];
    state.log = cleanEntries([...state.log, entry]);
    save();
    renderTracker(el);
  };

  const chart = h('div');
  const startDay = toDay(state.planStart || today());
  const tiles = prog.enough ? [
    tile('Trend weight', mass(prog.current).split(' ')[0], massUnit(U()), 'Smoothed: ignores daily water swings'),
    tile('Real rate', `${prog.kgPerWeek >= 0 ? '+' : '−'}${round(Math.abs(massOut(prog.kgPerWeek, U())), 2)}`, `${massUnit(U())}/week`, `${prog.pctPerWeek >= 0 ? '+' : ''}${round(prog.pctPerWeek, 2)}% (target ${targetRate >= 0 ? '+' : ''}${round(targetRate, 2)}%)`),
    tile('Your real maintenance', kcalFmt(prog.tdee), 'kcal/day', prog.observedTdee ? `${round(prog.confidence * 100)}% from your data, rest from formula` : 'Needs ~2 weeks of data'),
    prog.waistPerWeek != null ? tile('Waist change', `${prog.waistPerWeek >= 0 ? '+' : '−'}${round(Math.abs(lenOut(prog.waistPerWeek, U())), 2)}`, `${lenUnit(U())}/week`) : null,
  ] : [];

  mount(el,
    h('div', { class: 'card' },
      h('h2', null, 'Log your progress'),
      h('p', { class: 'muted small' }, 'Best practice: weigh yourself every morning after the bathroom, before eating or drinking. Logging calories is optional but makes the maintenance estimate much more accurate.'),
      h('form', { onsubmit: add, class: 'no-print' },
        h('div', { class: 'row', style: { display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' } },
          h('div', null, h('label', { for: 'logDate' }, 'Date'), fDate),
          h('div', null, h('label', { for: 'logW' }, `Weight (${massUnit(U())})`), fW),
          h('div', null, h('label', { for: 'logK' }, 'Calories eaten'), fK),
          h('div', null, h('label', { for: 'logWaist' }, `Waist (${lenUnit(U())})`), fWaist)),
        h('div', { class: 'actions', style: { marginTop: '0.75rem' } }, h('button', { class: 'btn primary', type: 'submit' }, 'Add entry'))),
      msg),
    h('div', { class: 'card' },
      h('h3', null, 'Your results vs the forecast'),
      prog.enough ? h('div', { class: 'tiles', style: { marginBottom: '0.8rem' } }, tiles) : h('p', { class: 'muted' }, prog.message),
      prog.enough ? alertBox(adj.change === 0 ? 'good' : 'info', adj.text) : null,
      chart,
      legend([
        { name: 'Weigh-ins', color: 'var(--series-4)' },
        { name: 'Trend', color: 'var(--series-1)' },
        { name: 'Forecast', color: 'var(--series-3)', kind: 'dash' },
      ])),
    h('div', { class: 'card' },
      h('div', { class: 'actions', style: { justifyContent: 'space-between' } },
        h('h3', { style: { margin: 0 } }, `Entries (${log.length})`),
        h('div', { class: 'actions no-print' },
          h('button', { class: 'btn small', type: 'button', onclick: () => exportLog('csv') }, 'Export CSV'),
          h('button', { class: 'btn small', type: 'button', onclick: () => exportLog('json') }, 'Backup (JSON)'),
          h('label', { class: 'btn small', style: { cursor: 'pointer' } }, 'Import',
            h('input', { type: 'file', accept: '.json,.csv,text/csv,application/json', class: 'sr-only', onchange: (e) => importLog(e, el) })),
          prog.enough ? h('button', {
            class: 'btn small', type: 'button',
            onclick: async () => {
              if (!await ask('Re-plan from today?', 'Your plan restarts from today using your current trend weight. Your log is kept.', 'Re-plan')) return;
              state.profile = { ...state.profile, weightKg: round(prog.current, 1) };
              const lastWaist = log.filter((x) => x.waistCm).at(-1);
              if (lastWaist) state.profile.waistCm = lastWaist.waistCm;
              state.planStart = today(); save(); fillForm(state.profile); compute(); renderAll(); selectTab('plan');
            },
          }, 'Re-plan from today') : null)),
      log.length ? h('div', { class: 'table-wrap', style: { marginTop: '0.6rem' } }, h('table', null,
        h('thead', null, h('tr', null, ['Date', 'Weight', 'Trend', 'Calories', 'Waist', ''].map((x, i) => h('th', { class: i > 0 && i < 5 ? 'r' : null }, x)))),
        h('tbody', null, [...prog.points].reverse().slice(0, 120).map((e) => h('tr', null,
          h('td', null, e.date),
          h('td', { class: 'r' }, mass(e.weightKg)),
          h('td', { class: 'r' }, mass(e.trend)),
          h('td', { class: 'r' }, e.kcal ? kcalFmt(e.kcal) : '–'),
          h('td', { class: 'r' }, e.waistCm ? `${round(lenOut(e.waistCm, U()), 1)} ${lenUnit(U())}` : '–'),
          h('td', null, h('button', {
            class: 'btn small ghost no-print', type: 'button', 'aria-label': `Delete entry ${e.date}`,
            onclick: () => { state.log = state.log.filter((x) => x.date !== e.date); state.deleted[e.date] = new Date().toISOString(); save(); renderTracker(el); },
          }, '✕'))))))) : h('p', { class: 'muted' }, 'No entries yet.')));

  requestAnimationFrame(() => {
    const lastLogDay = prog.points.length ? prog.points.at(-1).day : startDay;
    const horizon = Math.max(lastLogDay + 14, startDay + 56);
    const forecast = plan.sim.daily.filter((d) => startDay + d.day <= horizon && d.day % 2 === 0).map((d) => ({ x: startDay + d.day, y: massOut(d.weight, U()) }));
    forecast.unshift({ x: startDay, y: massOut(plan.sim.start.weight, U()) });
    lineChart(chart, {
      label: 'Logged weight, trend and forecast',
      series: [
        { name: 'Forecast', color: 'var(--series-3)', dash: true, points: forecast },
        { name: 'Weigh-in', color: 'var(--series-4)', faded: true, dots: true, width: 1, points: prog.points.map((e) => ({ x: e.day, y: massOut(e.weightKg, U()) })) },
        { name: 'Trend', color: 'var(--series-1)', points: prog.points.map((e) => ({ x: e.day, y: massOut(e.trend, U()) })) },
      ],
      xFormat: (x) => shortDate(new Date(`${fromDay(Math.round(x))}T12:00:00`)), yFormat: (y, tip) => (tip ? `${round(y, 1)} ${massUnit(U())}` : round(y)),
      tooltipTitle: (x) => longDate(new Date(`${fromDay(Math.round(x))}T12:00:00`)), yTitle: massUnit(U()),
    });
  });
}

function download(name, text, type) {
  // Downloads are blocked in embedded viewers, so always offer the text to copy too.
  if (!framed) {
    const blob = new Blob([text], { type });
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  const area = h('textarea', { rows: 10, readonly: true, style: { width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '13px' } });
  area.value = text;
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const copy = h('button', { class: 'btn small', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); status.textContent = 'Copied.'; } catch { area.select(); status.textContent = 'Select the text and copy it.'; }
  } }, 'Copy');
  dialog({ title: name, text: 'Copy this and paste it into a file to keep it.', extra: h('div', null, area, h('div', { class: 'actions' }, copy, status)), ok: 'Done' });
}
function exportLog(kind) {
  const log = cleanEntries(state.log);
  if (kind === 'csv') {
    const rows = ['date,weight_kg,weight_lb,calories,waist_cm', ...log.map((e) => [e.date, round(e.weightKg, 2), round(kgToLb(e.weightKg), 1), e.kcal ?? '', e.waistCm ? round(e.waistCm, 1) : ''].join(','))];
    download('weight-log.csv', rows.join('\n'), 'text/csv');
  } else {
    download('physique-ai-backup.json', JSON.stringify({ version: 1, profile: state.profile, planStart: state.planStart, log }, null, 2), 'application/json');
  }
}
function importLog(ev, el) {
  const file = ev.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const text = String(reader.result);
      let entries = [];
      if (file.name.endsWith('.json') || text.trim().startsWith('{')) {
        const data = JSON.parse(text);
        entries = Array.isArray(data) ? data : data.log || [];
        if (data.profile && await ask('Restore profile too?', 'This backup also contains a profile and plan start date.', 'Restore')) {
          state.profile = data.profile; state.planStart = data.planStart || state.planStart;
          fillForm(state.profile); compute();
        }
      } else {
        const lines = text.split(/\r?\n/).filter(Boolean);
        const head = lines.shift().toLowerCase().split(',').map((x) => x.trim());
        const col = (n) => head.findIndex((x) => x.startsWith(n));
        const di = col('date'), wk = col('weight_kg'), wl = col('weight_lb'), wa = col('weight'), ca = col('calor'), wc = col('waist');
        for (const line of lines) {
          const c = line.split(',').map((x) => x.trim());
          const kg = wk >= 0 && c[wk] ? Number(c[wk]) : wl >= 0 && c[wl] ? Number(c[wl]) / 2.20462 : wa >= 0 ? massIn(Number(c[wa]), U()) : NaN;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(c[di] || '') || !(kg > 0)) continue;
          entries.push({ date: c[di], weightKg: kg, kcal: ca >= 0 && Number(c[ca]) > 0 ? Number(c[ca]) : undefined, waistCm: wc >= 0 && Number(c[wc]) > 0 ? Number(c[wc]) : undefined });
        }
      }
      const valid = entries.filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.weightKg > 0 && e.weightKg < 400)
        .map((e) => ({ date: e.date, weightKg: Number(e.weightKg), ...(e.kcal > 0 ? { kcal: Number(e.kcal) } : {}), ...(e.waistCm > 0 ? { waistCm: Number(e.waistCm) } : {}) }));
      state.log = cleanEntries([...state.log, ...valid]);
      save(); renderAll(); selectTab('tracker');
      dialog({ title: 'Import complete', text: `Imported ${valid.length} entries.` });
    } catch {
      dialog({ title: 'Could not read that file', text: 'Use a CSV with "date" and "weight_kg" columns, or a backup file from this app.' });
    }
  };
  reader.readAsText(file);
}

// ---------- Coach
function renderCoach(el) {
  const list = h('div', { class: 'chat', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', placeholder: 'Ask a question, e.g. "how long until I see abs?"', 'aria-label': 'Your question', maxlength: 300 });
  const ctx = { units: U(), training };
  const renderMsgs = () => {
    clear(list);
    if (!state.chat.length) {
      list.appendChild(bubble('bot', [
        `Hi! I have read your analysis and plan. You are on a ${goalName(plan.goal).toLowerCase()} plan at ${kcalFmt(plan.startKcal)} kcal and ${plan.macros.protein} g protein a day.`,
        'Ask me anything about food, training, timelines or progress, or tap a question below.',
      ]));
    }
    for (const m of state.chat) list.appendChild(bubble(m.role, m.role === 'user' ? [m.text] : answer(m.text, plan, ctx).paragraphs));
    list.scrollTop = list.scrollHeight;
  };
  const ask = (q) => {
    const text = String(q || '').trim();
    if (!text) return;
    state.chat.push({ role: 'user', text }, { role: 'bot', text });
    save(); renderMsgs();
  };
  mount(el,
    h('div', { class: 'card' },
      h('h2', null, 'Ask the coach'),
      h('p', { class: 'muted small' }, 'Answers use your own numbers. The coach runs entirely on your device and works offline.'),
      list,
      h('div', { class: 'chips' }, SUGGESTED_QUESTIONS.map((q) => h('button', { type: 'button', onclick: () => ask(q) }, q))),
      h('form', { class: 'chat-form', onsubmit: (e) => { e.preventDefault(); ask(input.value); input.value = ''; input.focus(); } },
        input, h('button', { class: 'btn primary', type: 'submit' }, 'Ask')),
      state.chat.length ? h('button', { class: 'btn small ghost', type: 'button', style: { marginTop: '0.6rem' }, onclick: () => { state.chat = []; save(); renderMsgs(); } }, 'Clear conversation') : null));
  renderMsgs();
}

function bubble(role, paragraphs) {
  const el = h('div', { class: `msg ${role}` });
  let ul = null;
  for (const p of paragraphs) {
    if (p.startsWith('• ')) {
      if (!ul) { ul = h('ul'); el.appendChild(ul); }
      ul.appendChild(h('li', null, p.slice(2)));
    } else {
      ul = null;
      el.appendChild(p === '—' ? h('hr', { style: { border: 0, borderTop: '1px solid var(--border)' } }) : h('p', null, p));
    }
  }
  return el;
}

// ------------------------------------------------------------------ boot
applyTheme();
initForm();
applyUnitsToForm();
if (state.profile) {
  fillForm(state.profile);
  try { compute(); } catch (err) { console.error(err); plan = null; }
}
renderAll();
renderAccount();
if (!state.profile) showQuiz(true);
const initial = (location.hash || '').slice(1);
selectTab(tabs.some((t) => t.getAttribute('aria-controls') === initial) ? initial : (plan ? 'analysis' : 'profile'));

// Google account sign-in and cloud save.
//
// Uses Google Identity Services (OAuth 2 token flow) and stores one JSON file
// in the user's own Google Drive "app data" folder: a hidden folder that only
// this app can read or write. There is no server or database to run, and
// each person's data lives in their own Google account.
//
// Setup: put your OAuth Web client ID in js/config.js (see docs/GOOGLE_SETUP.md).

import { GOOGLE_CLIENT_ID } from './config.js';

const SCOPES = 'https://www.googleapis.com/auth/drive.appdata openid email profile';
const FILE_NAME = 'physique-ai-data.json';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export const isConfigured = () => typeof GOOGLE_CLIENT_ID === 'string' && /\.apps\.googleusercontent\.com$/.test(GOOGLE_CLIENT_ID.trim());

// ------------------------------------------------------------------ merge (pure, tested)

/**
 * Merge two saved snapshots ({ updatedAt, profile, planStart, log, ... }).
 * - Weigh-ins are combined by date; for the same date the entry edited most recently wins
 *   (falling back to the snapshot that was saved most recently).
 * - Deleted dates (tombstones) are respected if the delete is newer than the entry.
 * - Profile and settings come from whichever snapshot was saved more recently.
 */
export function mergeSnapshots(local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  const lt = Date.parse(local.updatedAt || 0) || 0;
  const rt = Date.parse(remote.updatedAt || 0) || 0;
  const newer = rt > lt ? remote : local;
  const older = newer === remote ? local : remote;

  const stamp = (e, snap) => Date.parse(e.editedAt || snap.updatedAt || 0) || 0;
  const byDate = new Map();
  for (const [snap, list] of [[older, older.log || []], [newer, newer.log || []]]) {
    for (const e of list) {
      const prev = byDate.get(e.date);
      if (!prev || stamp(e, snap) >= prev.t) byDate.set(e.date, { e, t: stamp(e, snap) });
    }
  }
  const deleted = { ...(older.deleted || {}), ...(newer.deleted || {}) };
  for (const [d, when] of Object.entries(older.deleted || {})) {
    if ((Date.parse(when) || 0) > (Date.parse(deleted[d]) || 0)) deleted[d] = when;
  }
  for (const [d, when] of Object.entries(deleted)) {
    const cur = byDate.get(d);
    if (cur && (Date.parse(when) || 0) >= cur.t) byDate.delete(d);
  }
  const log = [...byDate.values()].map((x) => x.e).sort((a, b) => a.date.localeCompare(b.date));
  return { ...older, ...newer, log, deleted, updatedAt: new Date(Math.max(lt, rt)).toISOString() };
}

// ------------------------------------------------------------------ Google plumbing

let gisPromise = null;
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { gisPromise = null; reject(new Error('Could not load Google sign-in. Check your connection or ad blocker.')); };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

let token = null;
let tokenExpires = 0;
let tokenClient = null;

function requestToken(hint, interactive) {
  return new Promise((resolve, reject) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID.trim(),
      scope: SCOPES,
      hint: hint || undefined,
      callback: (resp) => {
        if (resp.error) { reject(new Error(resp.error_description || resp.error)); return; }
        if (!window.google.accounts.oauth2.hasGrantedAllScopes(resp, 'https://www.googleapis.com/auth/drive.appdata')) {
          reject(new Error('Please allow access to the app data folder so your progress can be saved.'));
          return;
        }
        token = resp.access_token;
        tokenExpires = Date.now() + (Number(resp.expires_in) || 3600) * 1000 - 60000;
        resolve(token);
      },
      error_callback: (err) => reject(new Error(err?.type === 'popup_closed' ? 'Sign-in window was closed.' : err?.message || 'Sign-in failed.')),
    });
    tokenClient.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
  });
}

async function api(url, opts = {}, retry = true) {
  if (!token || Date.now() > tokenExpires) throw Object.assign(new Error('Session expired'), { code: 'reauth' });
  const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, ...(opts.headers || {}) } });
  if (res.status === 401 && retry) {
    token = null;
    throw Object.assign(new Error('Session expired'), { code: 'reauth' });
  }
  if (!res.ok) throw new Error(`Google returned ${res.status}`);
  return res;
}

async function findFile() {
  const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
  const res = await api(`${DRIVE}/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&pageSize=10`);
  const { files } = await res.json();
  return files?.[0] ?? null;
}

// ------------------------------------------------------------------ public API

export const cloud = {
  user: null,     // { email, name, picture }
  fileId: null,
  status: 'signed-out', // signed-out | connecting | synced | saving | paused | error
  message: '',
  listeners: new Set(),

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit() { for (const fn of this.listeners) fn(this); },
  set(status, message = '') { this.status = status; this.message = message; this.emit(); },

  /** Interactive sign-in. Returns the remote snapshot (or null if none saved yet). */
  async signIn(hint) {
    if (!isConfigured()) throw new Error('Google sign-in is not set up for this copy of the app.');
    this.set('connecting');
    try {
      await loadGis();
      await requestToken(hint, !hint);
      const me = await (await api('https://www.googleapis.com/oauth2/v3/userinfo')).json();
      this.user = { email: me.email, name: me.name || me.email, picture: me.picture || null };
      const file = await findFile();
      this.fileId = file?.id ?? null;
      const remote = this.fileId ? await (await api(`${DRIVE}/files/${this.fileId}?alt=media`)).json() : null;
      this.set('synced');
      return remote;
    } catch (err) {
      this.set(this.user ? 'paused' : 'signed-out', err.message);
      throw err;
    }
  },

  /** Save a snapshot to Drive (creates the file the first time). */
  async save(snapshot) {
    if (!this.user) return;
    this.set('saving');
    try {
      const body = JSON.stringify(snapshot);
      if (this.fileId) {
        await api(`${UPLOAD}/files/${this.fileId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
      } else {
        const boundary = `pa${Math.random().toString(36).slice(2)}`;
        const meta = JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' });
        const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
        const res = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart });
        this.fileId = (await res.json()).id;
      }
      this.set('synced');
    } catch (err) {
      this.set(err.code === 'reauth' ? 'paused' : 'error', err.code === 'reauth' ? 'Your Google session expired. Click "Resume sync" to continue saving.' : err.message);
    }
  },

  /** Permanently delete the saved file from the user's Drive. */
  async deleteRemote() {
    if (!this.fileId) return;
    await api(`${DRIVE}/files/${this.fileId}`, { method: 'DELETE' });
    this.fileId = null;
  },

  signOut() {
    try { if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token, () => {}); } catch { /* ignore */ }
    token = null; tokenExpires = 0;
    this.user = null; this.fileId = null;
    this.set('signed-out');
  },
};

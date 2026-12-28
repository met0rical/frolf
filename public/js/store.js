import { useEffect, useReducer } from '../vendor/preact.js';
import { gpsMarks, markChanges } from './gps.js';
import { VERSION } from './version.js'; // made by the server

// One object holds everything the pages show. The server sends the whole
// tournament each time, which is small, so there is nothing to merge.
const listeners = new Set();
export const store = {
  data: null,          // the tournament being looked at
  auth: 'loading',     // loading | out | in
  online: true,
  outdated: false,     // the server has a newer version of the app than this page
  outbox: [],          // scores not yet confirmed by the server
  toast: null,
  dialog: null,
};
let tournament = Number(sessionStorage.getItem('frolf.tournament')) || null;
let latest = 0;
let stream = null;
let flushing = false;

const emit = () => listeners.forEach((fn) => fn());
const set = (patch) => { Object.assign(store, patch); emit(); };

export function useStore() {
  const [, redraw] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    listeners.add(redraw);
    return () => listeners.delete(redraw);
  }, []);
  return { ...store, data: withOutbox(store.data) };
}

export async function api(method, path, body) {
  const options = { method, headers: {} };
  if (body instanceof Blob) options.body = body;
  else if (body !== undefined || method !== 'GET') {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body ?? {});
  }
  const response = await fetch(path, options);
  const version = response.headers.get('X-Frolf-Version');
  if (version && (version !== VERSION) !== store.outdated) set({ outdated: version !== VERSION });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'The server did not answer properly. Try again.');
    error.status = response.status;
    throw error;
  }
  return result;
}

/** Runs a change, then refreshes. Problems are shown to the player. Returns whether it worked. */
export async function act(method, path, body, done) {
  try {
    const result = await api(method, path, body);
    await refresh();
    if (done) toast(done);
    return result;
  } catch (error) {
    toast(error.status ? error.message : 'No connection. Try again when you have signal.', true);
    return null;
  }
}

export async function refresh() {
  const request = ++latest;
  try {
    const data = await api('GET', `/api/state${tournament ? `?t=${tournament}` : ''}`);
    if (request !== latest) return;
    if (store.data && store.data.me !== data.me) saveOutbox([]);
    localStorage.setItem('frolf.data', JSON.stringify(data));
    set({ data, auth: 'in', online: true });
    listen();
    flush();
  } catch (error) {
    if (request !== latest) return;
    if (error.status === 401) {
      stream?.close();
      stream = null;
      set({ auth: 'out', online: true });
    } else {
      const saved = store.data ?? JSON.parse(localStorage.getItem('frolf.data') || 'null');
      set({ online: false, data: saved, auth: saved ? 'in' : 'out' });
    }
  }
}

/** Fetches every file afresh, past any saved copies, then reopens the page. */
export async function updateApp() {
  try {
    const files = await api('GET', '/api/files');
    const got = await Promise.all(files.map((file) => fetch(file, { cache: 'reload' })));
    if (!got.every((response) => response.ok)) throw new Error();
    await Promise.all(got.map((response) => response.blob()));
  } catch {
    return toast('Could not get the new version. Try again when you have signal.', true);
  }
  location.reload();
}

function listen() {
  if (stream && stream.readyState !== EventSource.CLOSED) return;
  stream = new EventSource('/api/live');
  let first = true;
  stream.onopen = () => {
    // Anything could have changed while the connection was down.
    if (!first) refresh();
    first = false;
  };
  stream.onmessage = () => {
    clearTimeout(listen.timer);
    listen.timer = setTimeout(refresh, 80);
  };
  stream.onerror = () => set({ online: false });
}

export function start() {
  store.outbox = JSON.parse(localStorage.getItem('frolf.outbox') || '[]');
  refresh();
  addEventListener('online', refresh);
  addEventListener('offline', () => set({ online: false }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && store.auth === 'in') refresh(); });
  setInterval(() => { if (store.auth === 'in' && (!store.online || store.outbox.length)) refresh(); }, 10_000);
}

export function openTournament(id) {
  tournament = id;
  sessionStorage.setItem('frolf.tournament', id);
  return refresh();
}

export async function logOut() {
  if (store.outbox.length && !(await ask({
    title: 'Log out with scores waiting?',
    body: 'Some scores have not reached the server yet. Logging out now loses them.',
    action: 'Log out anyway',
  }))) return;
  try {
    await api('POST', '/api/logout');
  } catch {
    return toast('No connection, so you are still logged in.', true);
  }
  localStorage.removeItem('frolf.data');
  sessionStorage.removeItem('frolf.tournament');
  tournament = null;
  saveOutbox([]);
  set({ data: null });
  location.hash = '#/';
  refresh();
}

// ---- Scores typed in with no signal wait here until they get through ----

function saveOutbox(outbox) {
  localStorage.setItem('frolf.outbox', JSON.stringify(outbox));
  set({ outbox });
}

const keyOf = (type, b) => [type, b.userId, b.round, b.holeId, b.kind].join(':');

export function saveScore(body) { queue('scores', body); }
export function saveEntry(body) { queue('entries', body); }
/** Your first throw on a hole, as a list of GPS spots, or null to clear it. */
export function saveShots(body) { queue('shots', body); }

function queue(type, body) {
  const key = keyOf(type, body);
  saveOutbox([...store.outbox.filter((op) => op.key !== key), { key, type, body, at: Date.now(), n: Math.random() }]);
  flush();
}

async function flush() {
  if (flushing) return;
  flushing = true;
  let sent = false;
  try {
    while (store.outbox.length) {
      const op = store.outbox[0];
      try {
        await api('PUT', `/api/${op.type}`, op.body);
        store.data = applyOp(store.data, op);
        latest++; // a refresh already on its way may not include this score
        sent = true;
      } catch (error) {
        if (!error.status || error.status >= 500 || error.status === 401) {
          if (error.status === 401) set({ auth: 'out' });
          else set({ online: false });
          return;
        }
        toast(error.message, true);
        sent = true;
      }
      saveOutbox(store.outbox.filter((other) => other.n !== op.n));
    }
  } finally {
    flushing = false;
    if (sent) refresh();
  }
}

function applyOp(data, { type, body, at }) {
  if (!data) return data;
  const key = keyOf(type, body);
  const all = data[type] ?? []; // data saved by an older version has no shots
  const rows = all.filter((row) => keyOf(type, row) !== key);
  const empty = body[{ scores: 'strokes', entries: 'metres', shots: 'spots' }[type]] === null;
  if (!empty) rows.push({ ...body, at });
  const next = { ...data, [type]: rows };
  if (type !== 'shots') return next;
  return { ...next, entries: gpsEntries(data, body, all.find((row) => keyOf(type, row) === key)?.spots ?? [], at) };
}

/** The competition marks after your throws change, the same way the server does it. */
function gpsEntries({ holes, entries }, { userId, round, holeId, spots }, before, at) {
  const hole = holes.find((h) => h.id === holeId);
  if (!hole) return entries;
  return markChanges(gpsMarks(hole, before), gpsMarks(hole, spots ?? [])).reduce((rows, { kind, mark }) => {
    const mine = (e) => e.userId === userId && e.round === round && e.holeId === holeId && e.kind === kind;
    const old = rows.find(mine);
    if (old && old.gps == null) return rows; // measured by hand
    const rest = rows.filter((e) => !mine(e));
    return mark ? [...rest, { userId, round, holeId, kind, ...mark, at }] : rest;
  }, entries);
}
const withOutbox = (data) => store.outbox.reduce(applyOp, data);

// ---- Messages and confirmations ----

export function toast(message, bad = false) {
  clearTimeout(toast.timer);
  set({ toast: { message, bad } });
  toast.timer = setTimeout(() => set({ toast: null }), bad ? 6000 : 3000);
}

/** Asks before something that cannot be undone. Resolves to true or false. */
export const ask = (question) => new Promise((resolve) => {
  set({ dialog: { ...question, answer: (yes) => { set({ dialog: null }); resolve(yes); } } });
});

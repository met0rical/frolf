import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { defaultCourse } from './default-course.js';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    map TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT,
    admin INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL,
    stamp TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS entrants (
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    card INTEGER,
    PRIMARY KEY (tournament_id, user_id)
  );
  -- Each tournament has its own copy of the course, so changing the layout for
  -- the next one leaves past results alone. Scores belong to a tournament
  -- through the hole they were made on.
  CREATE TABLE IF NOT EXISTS holes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    name TEXT NOT NULL,
    par INTEGER NOT NULL,
    distance REAL NOT NULL,
    ctp INTEGER NOT NULL DEFAULT 0,
    ld INTEGER NOT NULL DEFAULT 0,
    shape TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS scores (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    hole_id INTEGER NOT NULL REFERENCES holes(id) ON DELETE CASCADE,
    strokes INTEGER NOT NULL,
    by_id INTEGER,
    at INTEGER NOT NULL,
    PRIMARY KEY (user_id, round, hole_id)
  );
  CREATE TABLE IF NOT EXISTS entries (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    hole_id INTEGER NOT NULL REFERENCES holes(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('ctp', 'ld')),
    metres REAL NOT NULL,
    by_id INTEGER,
    at INTEGER NOT NULL,
    gps REAL, -- how far out a GPS mark may be, or null for one measured by hand
    PRIMARY KEY (user_id, round, hole_id, kind)
  );
  -- Where a player's throws started and landed. See public/js/gps.js.
  CREATE TABLE IF NOT EXISTS shots (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    hole_id INTEGER NOT NULL REFERENCES holes(id) ON DELETE CASCADE,
    spots TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (user_id, round, hole_id)
  );
`;

// No 0/O or 1/I, so the code survives being read out loud.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newJoinCode = () =>
  Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

export const newEvent = {
  name: '', place: '', date: '', rounds: 1, currentRound: 1, units: 'ft', status: 'upcoming',
};

export function openDb(dataDir, { joinCode } = {}) {
  if (dataDir !== ':memory:') mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(dataDir === ':memory:' ? dataDir : join(dataDir, 'frolf.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);
  // Databases from before GPS marks do not have this column yet.
  if (!db.prepare('PRAGMA table_info(entries)').all().some((c) => c.name === 'gps')) db.exec('ALTER TABLE entries ADD COLUMN gps REAL');

  const cache = new Map();
  const sql = (text) => {
    if (!cache.has(text)) cache.set(text, db.prepare(text));
    return cache.get(text);
  };

  const store = {
    all: (text, ...args) => sql(text).all(...args),
    get: (text, ...args) => sql(text).get(...args),
    run: (text, ...args) => sql(text).run(...args),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    setting(key) {
      const row = store.get('SELECT value FROM settings WHERE key = ?', key);
      return row && JSON.parse(row.value);
    },
    setSetting(key, value) {
      store.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        key, JSON.stringify(value),
      );
    },
    tournament(id) {
      const row = store.get('SELECT * FROM tournaments WHERE id = ?', id);
      return row && { id: row.id, event: JSON.parse(row.event), map: JSON.parse(row.map) };
    },
    tournaments: () =>
      store.all('SELECT * FROM tournaments').map((row) => ({ id: row.id, event: JSON.parse(row.event), map: JSON.parse(row.map) })),
    /** The tournament people see when they open the site. */
    current: () => store.tournament(store.setting('current')),
    saveEvent: (id, event) => store.run('UPDATE tournaments SET event = ? WHERE id = ?', JSON.stringify(event), id),
    saveMap: (id, map) => store.run('UPDATE tournaments SET map = ? WHERE id = ?', JSON.stringify(map), id),
    createTournament(event, { height, features, image = null, holes }) {
      return store.transaction(() => {
        const { lastInsertRowid } = store.run(
          'INSERT INTO tournaments (event, map) VALUES (?, ?)',
          JSON.stringify(event), JSON.stringify({ height, features, image }),
        );
        const id = Number(lastInsertRowid);
        saveHoles(id, holes);
        return id;
      });
    },
    holes: (tournamentId) =>
      store.all('SELECT * FROM holes WHERE tournament_id = ? ORDER BY number', tournamentId).map(({ shape, tournament_id, ...hole }) => ({
        ...hole, ctp: !!hole.ctp, ld: !!hole.ld, ...JSON.parse(shape),
      })),
    /**
     * Replaces the course. Holes keep their scores as long as their id is sent back.
     * Call it inside a transaction.
     */
    saveCourse(id, { holes, features, height }) {
      saveHoles(id, holes);
      store.saveMap(id, { ...store.tournament(id).map, features, height });
    },
    close: () => db.close(),
  };

  function saveHoles(tournamentId, holes) {
    const existing = new Set(store.all('SELECT id FROM holes WHERE tournament_id = ?', tournamentId).map((h) => h.id));
    const kept = new Set();
    holes.forEach((h, i) => {
      const values = [
        i + 1, h.name, h.par, h.distance, +h.ctp, +h.ld,
        JSON.stringify({ tee: h.tee, bend: h.bend, basket: h.basket, ...(h.pin && { pin: h.pin }) }),
      ];
      if (existing.has(h.id) && !kept.has(h.id)) {
        kept.add(h.id);
        store.run('UPDATE holes SET number=?, name=?, par=?, distance=?, ctp=?, ld=?, shape=? WHERE id=?', ...values, h.id);
      } else {
        store.run('INSERT INTO holes (number, name, par, distance, ctp, ld, shape, tournament_id) VALUES (?,?,?,?,?,?,?,?)', ...values, tournamentId);
      }
    });
    for (const id of existing) if (!kept.has(id)) store.run('DELETE FROM holes WHERE id = ?', id);
  }

  if (!store.setting('current')) {
    store.setSetting('current', store.createTournament({ ...newEvent, name: 'The Chain Rattler', status: 'live' }, defaultCourse));
  }
  // JOIN_CODE only seeds the code: after that it is changed in the app.
  if (!store.setting('joinCode')) store.setSetting('joinCode', joinCode || newJoinCode());
  return store;
}

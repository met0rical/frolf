import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as auth from './auth.js';
import * as check from './validate.js';
import { newEvent, newJoinCode } from './db.js';
import { gpsMarks, markChanges } from '../public/js/gps.js';
import { courseLocation, lookupWind } from './weather.js';

const { HttpError, bad } = check;
const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const MAX_IMAGE = 15 * 1024 * 1024;

const hash = (data) => createHash('sha256').update(data).digest('hex');

/** Every static file is read once at startup, so a request can never reach outside public/. */
function loadStatic() {
  const files = new Map();
  const add = (path, body, type) => files.set(path, { body, type, etag: `"${hash(body).slice(0, 20)}"` });
  for (const entry of readdirSync(PUBLIC, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const body = readFileSync(path);
    add('/' + relative(PUBLIC, path).split(sep).join('/'), body, TYPES[extname(path)] || 'application/octet-stream');
  }
  // Changes whenever any file does. Pages compare theirs with the one sent with every API answer.
  const version = hash([...files].map(([path, file]) => path + file.etag).sort().join('\n')).slice(0, 8);
  add('/js/version.js', Buffer.from(`export const VERSION = '${version}';\n`), TYPES['.js']);
  files.set('/', files.get('/index.html'));
  return { files, version };
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'That is too large to upload.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  // Requiring JSON also stops other sites posting forms with a player's cookie.
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  try {
    const body = JSON.parse((await readBody(req, 512 * 1024)).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch (error) {
    if (error instanceof HttpError) throw error;
  }
  throw bad('That request was not valid JSON.');
}

function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function createApp({ db, dataDir, trustProxy = false, fetchImpl = fetch }) {
  const { files, version } = loadStatic();
  const streams = new Set();
  const imagePath = (version) => join(dataDir, `course-${version}`);
  const byName = auth.createLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
  const byAddress = auth.createLimiter({ max: 60, windowMs: 15 * 60 * 1000 });

  const address = (req) =>
    (trustProxy && (req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;

  const changed = () => {
    for (const res of streams) res.write('data: changed\n\n');
  };

  const snapshot = (me, wanted) => {
    const tournament = db.tournament(wanted) ?? db.current();
    const { id, event, map } = tournament;
    const cards = new Map(db.all('SELECT user_id, card FROM entrants WHERE tournament_id = ?', id).map((e) => [e.user_id, e.card]));
    const rows = (columns, table) => db.all(
      `SELECT user_id AS userId, round, hole_id AS holeId, ${columns}, at FROM ${table}
       WHERE hole_id IN (SELECT id FROM holes WHERE tournament_id = ?)`, id);
    return {
      me: me.id,
      joinCode: me.admin ? db.setting('joinCode') : undefined,
      current: db.setting('current'),
      tournaments: db.tournaments().map((t) => ({ id: t.id, name: t.event.name, date: t.event.date, status: t.event.status })),
      id, event, map,
      holes: db.holes(id),
      users: db.all('SELECT * FROM users ORDER BY name').map((u) => ({
        id: u.id, name: u.name, admin: !!u.admin, color: u.color, stamp: u.stamp, hasLogin: u.password !== null,
        playing: cards.has(u.id), card: cards.get(u.id) ?? null,
      })),
      scores: rows('strokes', 'scores'),
      entries: rows('kind, metres, gps', 'entries'),
      // Only your own: where people stood is nobody else's business.
      shots: rows('spots', 'shots').filter((s) => s.userId === me.id).map((s) => ({ ...s, spots: JSON.parse(s.spots) })),
    };
  };

  const findTournament = (id) => {
    const tournament = db.tournament(id);
    if (!tournament) throw new HttpError(404, 'That tournament no longer exists.');
    return tournament;
  };

  const setCard = (tournamentId, userId, card = null) => {
    if (card !== null) check.int(card, 'Card', 1, 30);
    db.run(
      `INSERT INTO entrants (tournament_id, user_id, card) VALUES (?,?,?)
       ON CONFLICT DO UPDATE SET card = excluded.card`, tournamentId, userId, card);
  };

  const clearScores = (tournamentId, userId = null) => db.transaction(() => {
    for (const table of ['scores', 'entries', 'shots']) {
      db.run(
        `DELETE FROM ${table} WHERE hole_id IN (SELECT id FROM holes WHERE tournament_id = ?) AND (? IS NULL OR user_id = ?)`,
        tournamentId, userId, userId);
    }
  });

  /** Writes GPS marks for a player's throw, leaving any measured by hand alone. */
  const saveMarks = ({ user_id, round, hole_id, at }, changes) => {
    const key = [user_id, round, hole_id];
    for (const { kind, mark } of changes) {
      if (mark) {
        db.run(
          `INSERT INTO entries (user_id, round, hole_id, kind, metres, gps, by_id, at) VALUES (?,?,?,?,?,?,?,?)
           ON CONFLICT DO UPDATE SET metres=excluded.metres, gps=excluded.gps, by_id=excluded.by_id, at=excluded.at
           WHERE gps IS NOT NULL`, ...key, kind, mark.metres, mark.gps, user_id, at);
      } else db.run('DELETE FROM entries WHERE user_id=? AND round=? AND hole_id=? AND kind=? AND gps IS NOT NULL', ...key, kind);
    }
  };

  // Tournaments copied from one another share an image file, so it is only
  // deleted once no tournament uses it.
  const dropImage = (image) => {
    if (image && !db.tournaments().some((t) => t.map.image?.version === image.version)) {
      rmSync(imagePath(image.version), { force: true });
    }
  };

  const findUser = (id) => {
    const user = Number.isInteger(id) && db.get('SELECT * FROM users WHERE id = ?', id);
    if (!user) throw new HttpError(404, 'That player no longer exists.');
    return user;
  };

  const nameIsFree = (name, exceptId = 0) => {
    if (db.get('SELECT 1 FROM users WHERE name = ? AND id != ?', name, exceptId)) {
      throw new HttpError(409, `Someone is already playing as ${name}. Pick another name.`);
    }
    return name;
  };

  const look = () => {
    const n = db.get('SELECT COUNT(*) AS n FROM users').n;
    return [check.COLORS[n % check.COLORS.length], check.STAMPS[n % check.STAMPS.length]];
  };

  /** Players score themselves and the people on their card. Organisers can score anyone. */
  const scoringTarget = (me, body) => {
    const player = findUser(body.userId);
    const hole = Number.isInteger(body.holeId) && db.get('SELECT * FROM holes WHERE id = ?', body.holeId);
    if (!hole) throw new HttpError(404, 'That hole is no longer on the course.');
    const { event } = findTournament(hole.tournament_id);
    const entrant = (id) => db.get('SELECT card FROM entrants WHERE tournament_id = ? AND user_id = ?', hole.tournament_id, id);
    const theirs = entrant(player.id);
    if (!theirs) throw new HttpError(403, `${player.name} is not playing in this tournament.`);
    if (!me.admin) {
      const mine = entrant(me.id);
      if (player.id !== me.id && (!mine || mine.card === null || theirs.card !== mine.card)) {
        throw new HttpError(403, `${player.name} is not on your card.`);
      }
      if (event.status !== 'live') throw new HttpError(403, 'Scoring is closed. Ask the organiser to make changes.');
    }
    const round = check.int(body.round, 'Round', 1, me.admin ? event.rounds : event.currentRound);
    return { player, round, hole };
  };

  const signIn = (req, res, userId) => res.setHeader('Set-Cookie', auth.sessionCookie(req, auth.createSession(db, userId)));

  // Routes marked open need no login, and organiser routes need an organiser.
  const open = {
    'GET /api/health': () => {
      db.get('SELECT 1');
      return { ok: true };
    },
    // What the service worker saves so the app opens without signal.
    'GET /api/files': () => [...files.keys()].filter((path) => path !== '/sw.js' && path !== '/index.html'),
    'GET /api/welcome': () => {
      const { name, date, place } = db.current().event;
      return { name, date, place, firstRun: !db.get('SELECT 1 FROM users WHERE password IS NOT NULL') };
    },
    'POST /api/signup': async (req, res) => {
      const body = await readJson(req);
      const who = address(req);
      if (byAddress.blocked(who)) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
      const code = String(body.code ?? '').replace(/[\s-]/g, '').toUpperCase();
      if (code !== db.setting('joinCode').toUpperCase()) {
        byAddress.fail(who);
        throw new HttpError(403, 'That join code is not right. Check it with the organiser.');
      }
      const name = nameIsFree(check.text(body.name, 'Your name', { max: 24 }));
      const hash = await auth.hashPassword(check.password(body.password));
      nameIsFree(name);
      const [color, stamp] = look();
      const first = !db.get('SELECT 1 FROM users WHERE password IS NOT NULL');
      const { lastInsertRowid } = db.run(
        'INSERT INTO users (name, password, admin, color, stamp, created_at) VALUES (?,?,?,?,?,?)',
        name, hash, +first,
        check.COLORS.includes(body.color) ? body.color : color,
        check.STAMPS.includes(body.stamp) ? body.stamp : stamp,
        Date.now(),
      );
      setCard(db.setting('current'), Number(lastInsertRowid));
      signIn(req, res, Number(lastInsertRowid));
      changed();
    },
    'POST /api/login': async (req, res) => {
      const body = await readJson(req);
      const name = check.text(body.name, 'Your name', { max: 24 });
      const who = address(req);
      const key = `${who} ${name.toLowerCase()}`;
      if (byName.blocked(key) || byAddress.blocked(who)) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
      const user = db.get('SELECT * FROM users WHERE name = ?', name);
      if (!(await auth.checkPassword(String(body.password ?? '').slice(0, 200), user?.password))) {
        byName.fail(key);
        byAddress.fail(who);
        throw new HttpError(401, 'That name and password do not match.');
      }
      byName.clear(key);
      signIn(req, res, user.id);
    },
    'POST /api/logout': (req, res) => {
      auth.endSession(db, req);
      res.setHeader('Set-Cookie', auth.sessionCookie(req, null));
    },
  };

  const player = {
    'GET /api/state': (req, res, me) => snapshot(me, Number(new URL(req.url, 'http://localhost').searchParams.get('t'))),
    // Past throws on one hole. Other people's spots stay hidden unless the group layer asks.
    'GET /api/history': (req, res, me) => {
      const url = new URL(req.url, 'http://localhost');
      const tournament = db.tournament(Number(url.searchParams.get('t'))) ?? db.current();
      const hole = db.holes(tournament.id).find((h) => h.id === Number(url.searchParams.get('hole')));
      if (!hole) throw new HttpError(404, 'That hole is no longer on the course.');
      const group = url.searchParams.get('group') === '1';
      const holes = new Map(db.all('SELECT id, number, tournament_id FROM holes').map((h) => [h.id, h]));
      const events = new Map(db.tournaments().map((t) => [t.id, t.event]));
      const throws = db.all('SELECT user_id AS userId, round, hole_id AS holeId, spots, at FROM shots').flatMap((row) => {
        const on = holes.get(row.holeId);
        if (!on || on.number !== hole.number) return [];
        if (row.userId !== me.id && !group) return [];
        const spots = JSON.parse(row.spots);
        if (spots.length < 2) return [];
        const event = events.get(on.tournament_id);
        return [{
          userId: row.userId, round: row.round, holeId: row.holeId, tournamentId: on.tournament_id,
          holeNumber: on.number, spots, at: row.at, eventName: event?.name ?? '', date: event?.date ?? '',
        }];
      });
      return { throws };
    },
    'GET /api/wind': async (req, res, me) => {
      const tournament = db.tournament(Number(new URL(req.url, 'http://localhost').searchParams.get('t'))) ?? db.current();
      const holes = db.holes(tournament.id);
      const shots = db.all(
        `SELECT spots FROM shots WHERE hole_id IN (SELECT id FROM holes WHERE tournament_id = ?)`, tournament.id,
      ).map((row) => ({ spots: JSON.parse(row.spots) }));
      const location = await courseLocation({ holes, shots, place: tournament.event.place }, fetchImpl);
      return lookupWind(location, fetchImpl);
    },
    'GET /api/live': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n\n');
      streams.add(res);
      res.on('close', () => streams.delete(res));
    },
    'GET /api/tournaments/:id/image': (req, res, me, id) => {
      const { image } = findTournament(id).map;
      if (!image || !existsSync(imagePath(image.version))) throw new HttpError(404, 'There is no course image.');
      res.writeHead(200, { ...HEADERS, 'Content-Type': image.type, 'Cache-Control': 'private, max-age=31536000, immutable' });
      res.end(readFileSync(imagePath(image.version)));
    },
    // Joins the tournament, or moves to another card.
    'PUT /api/tournaments/:id/me': async (req, res, me, id) => {
      const body = await readJson(req);
      if (findTournament(id).event.status === 'finished') throw bad('That tournament has finished.');
      setCard(id, me.id, body.card);
      changed();
    },
    'PATCH /api/me': async (req, res, me) => {
      const body = await readJson(req);
      const name = body.name === undefined ? me.name : nameIsFree(check.text(body.name, 'Your name', { max: 24 }), me.id);
      const color = body.color === undefined ? me.color : check.oneOf(body.color, 'Colour', check.COLORS);
      const stamp = body.stamp === undefined ? me.stamp : check.oneOf(body.stamp, 'Stamp', check.STAMPS);
      db.run('UPDATE users SET name=?, color=?, stamp=? WHERE id=?', name, color, stamp, me.id);
      changed();
    },
    'POST /api/me/password': async (req, res, me) => {
      const body = await readJson(req);
      if (!(await auth.checkPassword(String(body.current ?? '').slice(0, 200), me.password))) throw new HttpError(403, 'Your current password is not right.');
      const hash = await auth.hashPassword(check.password(body.next));
      db.run('UPDATE users SET password=? WHERE id=?', hash, me.id);
      db.run('DELETE FROM sessions WHERE user_id=?', me.id);
      signIn(req, res, me.id);
    },
    'PUT /api/scores': async (req, res, me) => {
      const body = await readJson(req);
      const { player: p, round, hole } = scoringTarget(me, body);
      if (body.strokes === null) {
        db.run('DELETE FROM scores WHERE user_id=? AND round=? AND hole_id=?', p.id, round, hole.id);
      } else {
        const strokes = check.int(body.strokes, 'Throws', 1, 20);
        db.run(
          `INSERT INTO scores (user_id, round, hole_id, strokes, by_id, at) VALUES (?,?,?,?,?,?)
           ON CONFLICT DO UPDATE SET strokes=excluded.strokes, by_id=excluded.by_id, at=excluded.at`,
          p.id, round, hole.id, strokes, me.id, Date.now(),
        );
      }
      changed();
    },
    'PUT /api/entries': async (req, res, me) => {
      const body = await readJson(req);
      const { player: p, round, hole } = scoringTarget(me, body);
      const kind = check.oneOf(body.kind, 'Competition', ['ctp', 'ld']);
      if (body.metres === null) {
        db.run('DELETE FROM entries WHERE user_id=? AND round=? AND hole_id=? AND kind=?', p.id, round, hole.id, kind);
      } else {
        if (!hole[kind]) throw bad('That hole is not part of this competition.');
        const metres = check.num(body.metres, 'Distance', 0, 400);
        db.run(
          `INSERT INTO entries (user_id, round, hole_id, kind, metres, by_id, at) VALUES (?,?,?,?,?,?,?)
           ON CONFLICT DO UPDATE SET metres=excluded.metres, by_id=excluded.by_id, at=excluded.at, gps=NULL`,
          p.id, round, hole.id, kind, metres, me.id, Date.now(),
        );
      }
      changed();
    },
    // Your own first throw, marked by GPS. It fills in the competitions unless
    // a mark was measured by hand.
    'PUT /api/shots': async (req, res, me) => {
      const body = await readJson(req);
      const { player: p, round, hole } = scoringTarget(me, body);
      if (p.id !== me.id) throw new HttpError(403, 'You can only track your own throws.');
      if (body.spots !== null && !hole.ctp && !hole.ld) throw bad('That hole is not part of a competition.');
      const spots = body.spots === null ? [] : check.spots(body.spots);
      db.transaction(() => {
        const key = [p.id, round, hole.id];
        const before = db.get('SELECT spots FROM shots WHERE user_id=? AND round=? AND hole_id=?', ...key);
        if (spots.length) {
          db.run(
            `INSERT INTO shots (user_id, round, hole_id, spots, at) VALUES (?,?,?,?,?)
             ON CONFLICT DO UPDATE SET spots=excluded.spots, at=excluded.at`, ...key, JSON.stringify(spots), Date.now());
        } else db.run('DELETE FROM shots WHERE user_id=? AND round=? AND hole_id=?', ...key);
        const course = db.holes(hole.tournament_id).find((h) => h.id === hole.id);
        const was = gpsMarks(course, before ? JSON.parse(before.spots) : []);
        saveMarks({ user_id: p.id, round, hole_id: hole.id, at: Date.now() }, markChanges(was, gpsMarks(course, spots)));
      });
      changed();
    },
  };

  const organiser = {
    'POST /api/tournaments': async (req) => {
      const body = await readJson(req);
      const source = findTournament(body.copyFrom);
      const { units, rounds } = source.event;
      const event = check.event({ name: '', ...body }, { ...newEvent, units, rounds });
      const id = db.createTournament(event, { ...source.map, holes: db.holes(source.id) });
      if (body.bringPlayers === true) {
        db.run('INSERT INTO entrants (tournament_id, user_id) SELECT ?, user_id FROM entrants WHERE tournament_id = ?', id, source.id);
      }
      changed();
      return { id };
    },
    'PATCH /api/tournaments/:id': async (req, res, me, id) => {
      const body = await readJson(req);
      db.saveEvent(id, check.event(body, findTournament(id).event));
      changed();
    },
    'POST /api/tournaments/:id/current': (req, res, me, id) => {
      findTournament(id);
      db.setSetting('current', id);
      changed();
    },
    'DELETE /api/tournaments/:id': (req, res, me, id) => {
      const { map } = findTournament(id);
      if (db.setting('current') === id) throw bad('This is the tournament everyone sees. Make another one the main tournament first.');
      db.run('DELETE FROM tournaments WHERE id = ?', id);
      dropImage(map.image);
      changed();
    },
    'DELETE /api/tournaments/:id/scores': (req, res, me, id) => {
      findTournament(id);
      clearScores(id);
      changed();
    },
    'PUT /api/tournaments/:id/players/:id': async (req, res, me, id, userId) => {
      const body = await readJson(req);
      findTournament(id);
      findUser(userId);
      setCard(id, userId, body.card);
      changed();
    },
    'DELETE /api/tournaments/:id/players/:id': (req, res, me, id, userId) => {
      findTournament(id);
      clearScores(id, userId);
      db.run('DELETE FROM entrants WHERE tournament_id = ? AND user_id = ?', id, userId);
      changed();
    },
    'DELETE /api/tournaments/:id/players/:id/scores': (req, res, me, id, userId) => {
      findTournament(id);
      clearScores(id, userId);
      changed();
    },
    'PUT /api/tournaments/:id/course': async (req, res, me, id) => {
      const course = check.course(await readJson(req));
      findTournament(id);
      db.transaction(() => {
        const old = new Map(db.holes(id).map((h) => [h.id, h]));
        db.saveCourse(id, course);
        // Marking a basket, or making a hole a competition one, counts for throws already tracked.
        for (const hole of db.holes(id).filter((h) => old.has(h.id))) {
          for (const shot of db.all('SELECT * FROM shots WHERE hole_id=?', hole.id)) {
            const spots = JSON.parse(shot.spots);
            saveMarks(shot, markChanges(gpsMarks(old.get(hole.id), spots), gpsMarks(hole, spots)));
          }
        }
      });
      changed();
    },
    'PUT /api/tournaments/:id/image': async (req, res, me, id) => {
      const bytes = await readBody(req, MAX_IMAGE);
      const type = imageType(bytes);
      if (!type) throw new HttpError(415, 'Use a PNG, JPEG or WebP image.');
      const { map } = findTournament(id);
      const version = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
      writeFileSync(imagePath(version), bytes);
      db.saveMap(id, { ...map, image: { type, version } });
      dropImage(map.image);
      changed();
    },
    'DELETE /api/tournaments/:id/image': (req, res, me, id) => {
      const { map } = findTournament(id);
      db.saveMap(id, { ...map, image: null });
      dropImage(map.image);
      changed();
    },
    'POST /api/join-code': () => {
      db.setSetting('joinCode', newJoinCode());
      changed();
    },
    'POST /api/users': async (req) => {
      const body = await readJson(req);
      const name = nameIsFree(check.text(body.name, 'Player name', { max: 24 }));
      findTournament(body.tournamentId);
      const { lastInsertRowid } = db.run('INSERT INTO users (name, color, stamp, created_at) VALUES (?,?,?,?)', name, ...look(), Date.now());
      setCard(body.tournamentId, Number(lastInsertRowid));
      changed();
    },
    'PATCH /api/users/:id': async (req, res, me, id) => {
      const body = await readJson(req);
      const user = findUser(id);
      const name = body.name === undefined ? user.name : nameIsFree(check.text(body.name, 'Player name', { max: 24 }), id);
      const admin = body.admin === undefined ? !!user.admin : body.admin === true;
      if (id === me.id && !admin) throw bad('You cannot remove yourself as organiser. Ask another organiser to do it.');
      db.run('UPDATE users SET name=?, admin=? WHERE id=?', name, +admin, id);
      changed();
    },
    'POST /api/users/:id/password': async (req, res, me, id) => {
      const body = await readJson(req);
      findUser(id);
      const hash = await auth.hashPassword(check.password(body.password));
      db.run('UPDATE users SET password=? WHERE id=?', hash, id);
      if (id !== me.id) db.run('DELETE FROM sessions WHERE user_id=?', id);
      changed();
    },
    'DELETE /api/users/:id': (req, res, me, id) => {
      if (id === me.id) throw bad('You cannot remove yourself.');
      findUser(id);
      db.run('DELETE FROM users WHERE id=?', id);
      changed();
    },
  };

  async function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');

    if (!pathname.startsWith('/api/')) {
      const file = files.get(pathname);
      if (!file || !['GET', 'HEAD'].includes(req.method)) throw new HttpError(404, 'Not found.');
      // "private" stops a proxy such as Cloudflare keeping old files after an update.
      const headers = { ...HEADERS, 'Content-Type': file.type, 'Cache-Control': 'private, no-cache', ETag: file.etag };
      // A proxy that compresses the file marks its tag as weak.
      if (req.headers['if-none-match']?.replace(/^W\//, '') === file.etag) return res.writeHead(304, headers).end();
      return res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : file.body);
    }

    res.setHeader('X-Frolf-Version', version);
    const ids = [...pathname.matchAll(/\/(\d+)(?=\/|$)/g)].map((m) => Number(m[1]));
    const route = `${req.method} ${pathname.replace(/\/\d+(?=\/|$)/g, '/:id')}`;
    let handler = Object.hasOwn(open, route) && open[route];
    let me = null;
    if (!handler) {
      me = auth.userFrom(db, req);
      if (!me) throw new HttpError(401, 'Log in to carry on.');
      if (Object.hasOwn(organiser, route)) {
        if (!me.admin) throw new HttpError(403, 'Only an organiser can do that.');
        handler = organiser[route];
      } else if (Object.hasOwn(player, route)) handler = player[route];
      else throw new HttpError(404, 'Not found.');
    }
    const result = await handler(req, res, me, ...ids);
    if (res.headersSent) return;
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(result ?? { ok: true }));
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      if (res.headersSent) return res.destroy();
      const headers = { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
      if (status === 413) headers.Connection = 'close';
      res.writeHead(status, headers);
      res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong on the server.' : error.message }));
    });
  });

  // Keeps idle live connections open through proxies.
  const heartbeat = setInterval(() => {
    for (const res of streams) res.write(': still here\n\n');
  }, 25_000);
  server.on('close', () => clearInterval(heartbeat));
  server.stop = () => {
    for (const res of streams) res.end();
    server.close();
    server.closeIdleConnections();
  };
  return server;
}

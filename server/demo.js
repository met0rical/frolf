// Runs the site with made-up players and scores, kept in memory, to try it out.
//   npm run demo      then log in as Sam with the password "frolfer"
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { hashPassword } from './auth.js';

const dataDir = mkdtempSync(join(tmpdir(), 'frolf-demo-'));
const db = openDb(':memory:', { joinCode: 'DEMO2345' });
const password = await hashPassword('frolfer');
const now = Date.now();
const players = [
  ['Sam', 'tangerine', 'burst', 1, [3, 2, 3, 3, 2, 4]], ['Priya', 'sky', 'swirl', 1, [2, 3, 2, 3, 3, 4]],
  ['Jonah', 'violet', 'rings', 1, [3, 3, 3, 4, 3, 5]], ['Mags', 'pink', 'bolt', 1, [4, 3, 3, 3, 3, 4]],
  ['Tomasz', 'lime', 'halves', 2, [3, 3, 2, 2, 3]], ['Bea', 'marigold', 'chains', 2, [3, 4, 3, 3, 4]],
  ['Oli', 'mint', 'burst', 2, [5, 3, 4, 3, 3]], ['Grandpa Lou', 'bone', 'rings', 2, [4, 4, 3, 5, 4]],
];

function fill(tournamentId, scoresFor) {
  const holes = db.holes(tournamentId);
  players.forEach(([, , , card], p) => {
    const id = p + 1;
    db.run('INSERT INTO entrants VALUES (?,?,?)', tournamentId, id, card);
    scoresFor(p, holes).forEach((strokes, h) =>
      db.run('INSERT INTO scores VALUES (?,1,?,?,?,?)', id, holes[h].id, strokes, id, now - (20 - h) * 600_000 + p * 9000));
  });
  const mark = (hole, kind, list) => list.forEach(([id, metres], i) =>
    db.run('INSERT INTO entries (user_id, round, hole_id, kind, metres, by_id, at) VALUES (?,1,?,?,?,?,?)', id, holes[hole].id, kind, metres, id, now - 900_000 + i * 30_000));
  mark(2, 'ctp', [[1, 6.4], [2, 2.36], [5, 3.81], [6, 8.1], [8, 5.05]]);
  mark(5, 'ld', [[1, 104], [2, 97], [3, 118.5], [4, 91]]);
}

players.forEach(([name, color, stamp], i) =>
  db.run('INSERT INTO users (name, password, admin, color, stamp, created_at) VALUES (?,?,?,?,?,?)', name, i === 7 ? null : password, +(i === 0), color, stamp, now));
const live = db.current();
db.saveEvent(live.id, { ...live.event, place: 'Brisbane', date: new Date(now).toISOString().slice(0, 10), rounds: 2, currentRound: 2 });
const past = db.createTournament(
  { ...live.event, name: 'Last Year\'s Open', date: '2025-06-14', status: 'finished', place: 'Brisbane' }, { ...live.map, holes: db.holes(live.id) });
fill(live.id, (p) => players[p][4]);
fill(past, (p, holes) => holes.map((h, i) => Math.max(2, h.par + [0, 1, 0, -1, 0, 1, 2, 0, -1][(i * 2 + p * 5) % 9])));

// GPS baskets and first throws so the map can show past lines and line the wind up with each hole.
const north = (metres, extra = {}) => ({ lat: -27.4679 + metres / 111195.08, lng: 153.0281, acc: 4, at: now, ...extra });
function markThrows(tournamentId, round, when) {
  const holes = db.holes(tournamentId);
  const pins = { 2: north(90), 5: north(140), 6: north(80) };
  db.saveCourse(tournamentId, {
    height: db.tournament(tournamentId).map.height,
    features: db.tournament(tournamentId).map.features,
    holes: holes.map((h) => (pins[h.number - 1] ? { ...h, pin: pins[h.number - 1] } : h)),
  });
  const lines = [
    [2, 1, -8, 18, 62], [2, 2, 10, -14, 70], [2, 5, -16, 8, 55],
    [5, 1, 0, 22, 108], [5, 3, 12, -18, 96], [5, 4, -10, 14, 88],
    [6, 1, 6, -12, 58], [6, 2, -9, 16, 64], [6, 6, 14, 4, 50],
  ];
  for (const [hole, user, teeEast, landEast, dist] of lines) {
    const tee = north(0, { lng: 153.0281 + teeEast / 111195.08 });
    const disc = north(dist, { lng: 153.0281 + landEast / 111195.08 });
    db.run('INSERT INTO shots VALUES (?,?,?,?,?)', user, round, holes[hole].id, JSON.stringify([tee, disc]), when);
  }
}
markThrows(live.id, 1, now - 86_400_000);
markThrows(past, 1, now - 200 * 86_400_000);

const port = Number(process.env.PORT) || 3000;
const server = createApp({ db, dataDir });
server.listen(port, () => console.log(`Demo running at http://localhost:${port}. Log in as Sam, password frolfer.`));
process.on('exit', () => rmSync(dataDir, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

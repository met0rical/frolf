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
db.saveEvent(live.id, { ...live.event, place: 'Out the back', date: new Date(now).toISOString().slice(0, 10) });
const past = db.createTournament(
  { ...live.event, name: 'Last Year\'s Open', date: '2025-06-14', status: 'finished' }, { ...live.map, holes: db.holes(live.id) });
fill(live.id, (p) => players[p][4]);
fill(past, (p, holes) => holes.map((h, i) => Math.max(2, h.par + [0, 1, 0, -1, 0, 1, 2, 0, -1][(i * 2 + p * 5) % 9])));

const port = Number(process.env.PORT) || 3000;
const server = createApp({ db, dataDir });
server.listen(port, () => console.log(`Demo running at http://localhost:${port}. Log in as Sam, password frolfer.`));
process.on('exit', () => rmSync(dataDir, { recursive: true, force: true }));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));

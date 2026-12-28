// Pure scoring rules, shared by every page and by the tests.

const FEET = 3.28084;

export function resultName(strokes, par) {
  if (strokes === 1) return 'Ace';
  const diff = strokes - par;
  if (diff <= -3) return 'Albatross';
  return { '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' }[diff] ?? `+${diff}`;
}

export const toParText = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${-n}`);

export function distanceText(metres, units, precise = false) {
  if (units === 'm') return precise ? `${metres.toFixed(2)} m` : `${Math.round(metres)} m`;
  if (!precise) return `${Math.round(metres * FEET)} ft`;
  const inches = Math.round(metres * FEET * 12);
  return `${Math.floor(inches / 12)} ft ${inches % 12} in`;
}
/** A competition mark. Inches and centimetres would be made up for a GPS one. */
export const markText = ({ metres, gps }, kind, units) =>
  (gps ? '~' : '') + distanceText(metres, units, kind === 'ctp' && !gps);
export const toFeet = (metres) => metres * FEET;
export const fromFeet = (feet) => feet / FEET;

/** Gives equal rows the same position: 1, T2, T2, 4. */
function rank(rows, same) {
  rows.forEach((row, i) => {
    row.position = i > 0 && same(row, rows[i - 1]) ? rows[i - 1].position : i + 1;
  });
  for (const row of rows) row.tied = rows.filter((r) => r.position === row.position).length > 1;
  return rows;
}

/**
 * The standings. Players are ordered by score against par over the holes they
 * have played. Once the tournament is finished, anyone with holes missing
 * drops below everyone who completed the course.
 */
export function leaderboard({ event, holes, users, scores }) {
  const pars = new Map(holes.map((h) => [h.id, h.par]));
  const byUser = new Map(users.filter((u) => u.playing).map((user) => [user.id, {
    user, toPar: 0, throws: 0, played: 0, thru: 0, today: 0, lastAt: 0,
  }]));
  for (const s of scores) {
    const row = byUser.get(s.userId);
    if (!row || !pars.has(s.holeId) || s.round > event.rounds) continue;
    const diff = s.strokes - pars.get(s.holeId);
    row.toPar += diff;
    row.throws += s.strokes;
    row.played += 1;
    row.lastAt = Math.max(row.lastAt, s.at);
    if (s.round === event.currentRound) {
      row.thru += 1;
      row.today += diff;
    }
  }
  const finished = event.status === 'finished';
  const rows = [...byUser.values()].map((row) => ({
    ...row,
    done: row.thru === holes.length,
    incomplete: finished && row.played < holes.length * event.rounds,
  }));
  const started = rows.filter((r) => r.played > 0);
  started.sort((a, b) =>
    a.incomplete - b.incomplete || a.toPar - b.toPar || b.played - a.played || a.user.name.localeCompare(b.user.name));
  rank(started, (a, b) => a.incomplete === b.incomplete && a.toPar === b.toPar);
  for (const row of started) if (row.incomplete) Object.assign(row, { position: null, tied: false });
  const waiting = rows.filter((r) => r.played === 0).map((r) => ({ ...r, position: null, tied: false }));
  return [...started, ...waiting];
}

/** One board per competition hole, using each player's best attempt. */
export function competitions({ holes, users, entries }, kind) {
  const people = new Map(users.filter((u) => u.playing).map((u) => [u.id, u]));
  const better = kind === 'ctp' ? (a, b) => a.metres - b.metres : (a, b) => b.metres - a.metres;
  return holes.filter((h) => h[kind]).map((hole) => {
    const best = new Map();
    for (const e of entries) {
      if (e.kind !== kind || e.holeId !== hole.id || !people.has(e.userId)) continue;
      if (!best.has(e.userId) || better(e, best.get(e.userId)) < 0) best.set(e.userId, e);
    }
    const rows = [...best.values()].map((e) => ({ ...e, user: people.get(e.userId) }));
    rows.sort((a, b) => better(a, b) || a.at - b.at);
    return { hole, rows: rank(rows, (a, b) => a.metres === b.metres) };
  });
}

/** The latest scores worth shouting about, newest first. */
export function highlights({ holes, users, scores, entries }, limit = 5) {
  const hole = new Map(holes.map((h) => [h.id, h]));
  const user = new Map(users.filter((u) => u.playing).map((u) => [u.id, u]));
  const items = [];
  for (const s of scores) {
    const h = hole.get(s.holeId);
    if (!h || !user.has(s.userId) || s.strokes >= h.par) continue;
    items.push({ at: s.at, user: user.get(s.userId), hole: h, kind: 'score', result: resultName(s.strokes, h.par) });
  }
  for (const kind of ['ctp', 'ld']) {
    for (const { hole: h, rows } of competitions({ holes, users, entries }, kind)) {
      if (rows[0]) items.push({ at: rows[0].at, user: rows[0].user, hole: h, kind, metres: rows[0].metres, gps: rows[0].gps });
    }
  }
  return items.sort((a, b) => b.at - a.at).slice(0, limit);
}

/** Where each player is now: the hole after the one they scored last this round. */
export function whereabouts({ event, holes, users, scores }) {
  const index = new Map(holes.map((h, i) => [h.id, i]));
  const places = new Map();
  for (const user of users.filter((u) => u.playing)) {
    const mine = scores.filter((s) => s.userId === user.id && s.round === event.currentRound && index.has(s.holeId));
    if (!mine.length || mine.length >= holes.length) continue;
    const played = new Set(mine.map((s) => index.get(s.holeId)));
    const last = mine.reduce((a, b) => (b.at > a.at ? b : a));
    let next = index.get(last.holeId);
    do next = (next + 1) % holes.length; while (played.has(next));
    const id = holes[next].id;
    places.set(id, [...(places.get(id) ?? []), user]);
  }
  return places;
}

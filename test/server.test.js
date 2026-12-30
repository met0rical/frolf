import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { clearWeatherCache } from '../server/weather.js';

async function setup(t, extra = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'frolf-test-'));
  const db = openDb(':memory:', { joinCode: 'DISC2345' });
  const server = createApp({ db, dataDir, ...extra });
  await new Promise((resolve) => server.listen(0, resolve));
  const origin = `http://localhost:${server.address().port}`;
  t.after(() => { server.stop(); db.close(); rmSync(dataDir, { recursive: true }); });

  const client = () => {
    let cookie = '';
    return async (method, path, body, type = 'application/json') => {
      const response = await fetch(origin + path, {
        method, headers: { cookie, ...(body !== undefined && { 'content-type': type }) },
        body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
      });
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: response.status, headers: response.headers, body: await response.json().catch(() => null) };
    };
  };
  const join_ = async (name) => {
    const call = client();
    assert.equal((await call('POST', '/api/signup', { code: 'disc-2345', name, password: 'hunter22' })).status, 200);
    const state = async (id = '') => (await call('GET', `/api/state?t=${id}`)).body;
    return { call, state, id: (await state()).me };
  };
  return { origin, client, join: join_, dataDir, db };
}

test('the first person to join is the organiser, and a wrong code is refused', async (t) => {
  const { client, join } = await setup(t);
  assert.equal((await client()('POST', '/api/signup', { code: 'NOPE', name: 'X', password: 'hunter22' })).status, 403);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const { users, joinCode } = await bo.state();
  assert.deepEqual(users.map((u) => [u.name, u.admin, u.playing]), [['Ann', true, true], ['Bo', false, true]]);
  assert.equal(joinCode, undefined);
  assert.equal((await ann.state()).joinCode, 'DISC2345');
  assert.ok(!JSON.stringify(await ann.state()).includes('password'));
  assert.equal((await client()('POST', '/api/signup', { code: 'DISC2345', name: 'ann', password: 'hunter22' })).status, 409);
});

test('log in, log out, and lock out after too many tries', async (t) => {
  const { client, join } = await setup(t);
  await join('Ann');
  const phone = client();
  assert.equal((await phone('GET', '/api/state')).status, 401);
  assert.equal((await phone('POST', '/api/login', { name: 'ANN', password: 'hunter22' })).status, 200);
  assert.equal((await phone('GET', '/api/state')).status, 200);
  await phone('POST', '/api/logout', {});
  assert.equal((await phone('GET', '/api/state')).status, 401);
  for (let i = 0; i < 10; i++) assert.equal((await phone('POST', '/api/login', { name: 'Ann', password: 'wrong' })).status, 401);
  assert.equal((await phone('POST', '/api/login', { name: 'Ann', password: 'hunter22' })).status, 429);
});

test('players score themselves and their card, and nobody else', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const cy = await join('Cy');
  const { id, holes } = await bo.state();
  const score = (userId, strokes = 3) => ({ userId, round: 1, holeId: holes[0].id, strokes });
  assert.equal((await bo.call('PUT', '/api/scores', score(bo.id))).status, 200);
  assert.equal((await bo.call('PUT', '/api/scores', score(cy.id))).status, 403);
  for (const p of [bo, cy]) await p.call('PUT', `/api/tournaments/${id}/me`, { card: 2 });
  assert.equal((await bo.call('PUT', '/api/scores', score(cy.id, 4))).status, 200);
  assert.equal((await ann.call('PUT', '/api/scores', score(cy.id, 5))).status, 200);
  assert.equal((await bo.call('PUT', '/api/scores', score(bo.id, 0))).status, 400);
  assert.equal((await bo.call('PUT', '/api/scores', { ...score(bo.id), round: 2 })).status, 400);
  assert.equal((await bo.call('PUT', '/api/scores', score(bo.id, null))).status, 200);
  assert.deepEqual((await ann.state()).scores.map((s) => [s.userId, s.strokes]), [[cy.id, 5]]);

  await ann.call('PATCH', `/api/tournaments/${id}`, { status: 'finished' });
  assert.equal((await bo.call('PUT', '/api/scores', score(bo.id))).status, 403);
  assert.equal((await ann.call('PUT', '/api/scores', score(bo.id))).status, 200);
});

test('competition marks are only taken on competition holes', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const { holes } = await ann.state();
  const entry = (hole, metres) => ({ userId: ann.id, round: 1, holeId: hole.id, kind: 'ctp', metres });
  assert.equal((await ann.call('PUT', '/api/entries', entry(holes.find((h) => h.ctp), 2.5))).status, 200);
  assert.equal((await ann.call('PUT', '/api/entries', entry(holes.find((h) => !h.ctp), 2.5))).status, 400);
  assert.equal((await ann.state()).entries.length, 1);
});

test('only organisers can use organiser routes', async (t) => {
  const { join, client } = await setup(t);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const { id } = await ann.state();
  for (const [method, path] of [
    ['POST', '/api/tournaments'], ['PATCH', `/api/tournaments/${id}`], ['DELETE', `/api/tournaments/${id}`], ['DELETE', `/api/tournaments/${id}/scores`],
    ['PUT', `/api/tournaments/${id}/course`], ['PUT', `/api/tournaments/${id}/image`], ['DELETE', `/api/tournaments/${id}/players/${ann.id}`],
    ['DELETE', `/api/users/${ann.id}`], ['POST', `/api/users/${ann.id}/password`], ['PATCH', `/api/users/${bo.id}`], ['POST', '/api/join-code'],
  ]) {
    assert.equal((await bo.call(method, path, {})).status, 403, `${method} ${path}`);
    assert.equal((await client()(method, path, {})).status, 401, `${method} ${path}`);
  }
});

test('tournaments are separate, and deleting one leaves the others alone', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const first = await ann.state();
  const put = (state) => bo.call('PUT', '/api/scores', { userId: bo.id, round: 1, holeId: state.holes[0].id, strokes: 2 });
  await put(first);

  const { body: { id } } = await ann.call('POST', '/api/tournaments', { name: 'Next Year', copyFrom: first.id, bringPlayers: true });
  let next = await ann.state(id);
  assert.equal(next.event.name, 'Next Year');
  assert.equal(next.holes.length, first.holes.length);
  assert.equal(next.scores.length, 0);
  assert.equal(next.users.filter((u) => u.playing).length, 2);
  assert.equal((await ann.state()).id, first.id);

  assert.equal((await ann.call('DELETE', `/api/tournaments/${first.id}`)).status, 400);
  await ann.call('POST', `/api/tournaments/${id}/current`, {});
  await ann.call('PATCH', `/api/tournaments/${id}`, { status: 'live' });
  assert.equal((await put(next)).status, 200);
  assert.equal((await ann.call('DELETE', `/api/tournaments/${first.id}`)).status, 200);
  next = await ann.state(first.id);
  assert.equal(next.id, id);
  assert.equal(next.scores.length, 1);
  assert.equal(next.tournaments.length, 1);
});

test('clearing scores, taking someone out, and deleting them', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const { id, holes } = await ann.state();
  const fill = async () => {
    for (const p of [ann, bo]) await p.call('PUT', '/api/scores', { userId: p.id, round: 1, holeId: holes[0].id, strokes: 3 });
  };
  const scorers = async () => (await ann.state()).scores.map((s) => s.userId);
  await fill();
  await ann.call('DELETE', `/api/tournaments/${id}/players/${bo.id}/scores`);
  assert.deepEqual(await scorers(), [ann.id]);
  await fill();
  await ann.call('DELETE', `/api/tournaments/${id}/players/${bo.id}`);
  assert.deepEqual(await scorers(), [ann.id]);
  assert.equal((await bo.state()).users.find((u) => u.id === bo.id).playing, false);
  await bo.call('PUT', `/api/tournaments/${id}/me`, { card: null });
  await fill();
  await ann.call('DELETE', `/api/tournaments/${id}/scores`);
  assert.deepEqual(await scorers(), []);
  await fill();
  await ann.call('DELETE', `/api/users/${bo.id}`);
  assert.deepEqual(await scorers(), [ann.id]);
  assert.equal((await bo.call('GET', '/api/state')).status, 401);
  assert.equal((await ann.call('DELETE', `/api/users/${ann.id}`)).status, 400);
});

test('editing the course keeps scores on the holes that stay', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const { id, holes, map } = await ann.state();
  for (const h of holes.slice(0, 2)) await ann.call('PUT', '/api/scores', { userId: ann.id, round: 1, holeId: h.id, strokes: 3 });
  const [gone, ...rest] = holes;
  const course = { height: map.height, features: [], holes: [...rest, { ...gone, id: -1, name: 'New' }] };
  assert.equal((await ann.call('PUT', `/api/tournaments/${id}/course`, course)).status, 200);
  const after = await ann.state();
  assert.deepEqual(after.scores.map((s) => s.holeId), [holes[1].id]);
  assert.deepEqual(after.holes.map((h) => h.number), holes.map((h) => h.number));
  assert.equal(after.holes[0].id, holes[1].id);
  assert.equal((await ann.call('PUT', `/api/tournaments/${id}/course`, { ...course, holes: [] })).status, 400);
});

test('course images are checked, shared by copies, and tidied up', async (t) => {
  const { join, dataDir } = await setup(t);
  const ann = await join('Ann');
  const { id } = await ann.state();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  assert.equal((await ann.call('PUT', `/api/tournaments/${id}/image`, Buffer.from('<svg onload=alert(1)>'), 'image/png')).status, 415);
  assert.equal((await ann.call('PUT', `/api/tournaments/${id}/image`, png, 'image/png')).status, 200);
  const copy = (await ann.call('POST', '/api/tournaments', { name: 'Copy', copyFrom: id })).body.id;
  await ann.call('DELETE', `/api/tournaments/${id}/image`);
  const served = await ann.call('GET', `/api/tournaments/${copy}/image`);
  assert.equal(served.headers.get('content-type'), 'image/png');
  await ann.call('DELETE', `/api/tournaments/${copy}`);
  assert.deepEqual(readdirSync(dataDir), []);
});

test('changes reach everyone watching', async (t) => {
  const { join, origin, client } = await setup(t);
  const ann = await join('Ann');
  const login = await fetch(`${origin}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ann', password: 'hunter22' }) });
  const live = await fetch(`${origin}/api/live`, { headers: { cookie: login.headers.get('set-cookie').split(';')[0] } });
  const reader = live.body.pipeThrough(new TextDecoderStream()).getReader();
  await reader.read();
  const { holes } = await ann.state();
  await ann.call('PUT', '/api/scores', { userId: ann.id, round: 1, holeId: holes[0].id, strokes: 2 });
  assert.match((await reader.read()).value, /data: changed/);
  await reader.cancel();
  assert.equal((await client()('GET', '/api/live')).status, 401);
});

test('static files cannot be used to read anything else', async (t) => {
  const { origin } = await setup(t);
  assert.equal((await fetch(`${origin}/`)).status, 200);
  for (const path of ['/../server/db.js', '/%2e%2e/package.json', '/server/db.js']) assert.equal((await fetch(origin + path)).status, 404);
});

const north = (metres, extra = {}) => ({ lat: -27.4975 + metres / 111195.08, lng: 153.117, acc: 3, at: 1, ...extra });

test('GPS throws fill in the competitions, and a measured mark beats them', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const { id, holes, map } = await ann.state();
  const course = { height: map.height, features: [], holes: holes.map((h, i) => ({ ...h, ctp: i === 0, ld: i === 0, ...(i === 0 && { pin: north(100) }) })) };
  assert.equal((await ann.call('PUT', `/api/tournaments/${id}/course`, course)).status, 200);
  const hole = (await ann.state()).holes[0];
  assert.equal(hole.pin.acc, 3);
  const key = { userId: ann.id, round: 1, holeId: hole.id };
  const shots = async (spots) => assert.equal((await ann.call('PUT', '/api/shots', { ...key, spots })).status, 200);
  const marks = async () => (await ann.state()).entries.map((e) => [e.kind, Math.round(e.metres), e.gps !== null]).sort();

  await shots([north(0)]);
  assert.deepEqual(await marks(), []);
  await shots([north(0), north(80)]);
  assert.deepEqual(await marks(), [['ctp', 20, true], ['ld', 80, true]]);
  // Measured by hand, so undoing or moving the throw leaves it alone.
  await ann.call('PUT', '/api/entries', { ...key, kind: 'ctp', metres: 18 });
  await shots([north(0), north(70)]);
  assert.deepEqual(await marks(), [['ctp', 18, false], ['ld', 70, true]]);
  // A cleared mark stays cleared as the rest of the hole is tracked.
  await ann.call('PUT', '/api/entries', { ...key, kind: 'ld', metres: null });
  await shots([north(0), north(70)]);
  assert.deepEqual(await marks(), [['ctp', 18, false]]);
  assert.equal((await ann.state()).shots[0].spots.length, 2);
  await shots(null);
  assert.deepEqual([(await ann.state()).shots, await marks()], [[], [['ctp', 18, false]]]);
});

test('marking the basket later fills in throws already tracked', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const { id, holes, map } = await ann.state();
  const save = async (extra) => assert.equal((await ann.call('PUT', `/api/tournaments/${id}/course`,
    { height: map.height, features: [], holes: holes.map((h, i) => (i ? h : { ...h, ctp: true, ld: false, ...extra })) })).status, 200);
  await save({});
  const key = { round: 1, holeId: holes[0].id };
  for (const p of [ann, bo]) await p.call('PUT', '/api/shots', { ...key, userId: p.id, spots: [north(0), north(80)] });
  await bo.call('PUT', '/api/entries', { ...key, userId: bo.id, kind: 'ctp', metres: 18 });
  const marks = async () => (await ann.state()).entries.map((e) => [e.userId, Math.round(e.metres)]).sort();
  assert.deepEqual(await marks(), [[bo.id, 18]]);
  await save({ pin: north(100) });
  assert.deepEqual(await marks(), [[ann.id, 20], [bo.id, 18]].sort());
  // Saving again brings nothing back that has been cleared.
  await ann.call('PUT', '/api/entries', { ...key, userId: ann.id, kind: 'ctp', metres: null });
  await save({ pin: north(100) });
  assert.deepEqual(await marks(), [[bo.id, 18]]);
});

test('past throws stay private until the group layer asks', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const { id, holes, map } = await ann.state();
  const course = { height: map.height, features: [], holes: holes.map((h, i) => ({ ...h, ctp: i === 0, ld: i === 0, ...(i === 0 && { pin: north(100) }) })) };
  assert.equal((await ann.call('PUT', `/api/tournaments/${id}/course`, course)).status, 200);
  const hole = (await ann.state()).holes[0];
  await bo.call('PUT', '/api/shots', { userId: bo.id, round: 1, holeId: hole.id, spots: [north(0), north(60)] });
  await ann.call('PUT', '/api/shots', { userId: ann.id, round: 1, holeId: hole.id, spots: [north(0), north(70)] });
  const mine = (await ann.call('GET', `/api/history?t=${id}&hole=${hole.id}`)).body.throws;
  assert.deepEqual(mine.map((s) => s.userId), [ann.id]);
  assert.ok(!JSON.stringify(mine).includes('Bo'));
  const group = (await ann.call('GET', `/api/history?t=${id}&hole=${hole.id}&group=1`)).body.throws;
  assert.deepEqual(group.map((s) => s.userId).sort(), [ann.id, bo.id].sort());
  assert.equal((await ann.state()).shots.every((s) => s.userId === ann.id), true);
});

test('wind is looked up for the course, using BoM in Australia', async (t) => {
  clearWeatherCache();
  const xml = `<product><observations>
    <station wmo-id="94576" description="Brisbane" lat="-27.4808" lon="153.0389">
      <period time-local="2026-12-31T08:20:00+10:00"><level>
        <element type="gust_kmh">12</element><element type="wind_dir">N</element>
        <element type="wind_dir_deg">10</element><element type="wind_spd_kmh">15</element>
      </level></period></station></observations></product>`;
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href.includes('IDQ60920.xml')) return { ok: true, text: async () => xml, json: async () => ({}) };
    if (href.includes('IDQ60801.94576.json')) {
      return { ok: true, json: async () => ({ observations: { data: [{ name: 'Brisbane', wmo: 94576, wind_dir: 'N', wind_spd_kmh: 15, gust_kmh: 12, local_date_time_full: '20261231080000' }] } }) };
    }
    return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
  };
  const { join } = await setup(t, { fetchImpl });
  const ann = await join('Ann');
  const { id, holes, map } = await ann.state();
  assert.equal((await ann.call('GET', `/api/wind?t=${id}`)).body.error != null, true);
  const course = { height: map.height, features: [], holes: holes.map((h, i) => (i ? h : { ...h, pin: north(0) })) };
  await ann.call('PUT', `/api/tournaments/${id}/course`, course);
  const wind = (await ann.call('GET', `/api/wind?t=${id}`)).body;
  assert.equal(wind.source, 'bom');
  assert.equal(wind.speedKmh, 15);
  assert.equal(wind.gustKmh, 12);
  assert.equal(wind.station, 'Brisbane');
});

test('throws are private, and bad spots are refused', async (t) => {
  const { join } = await setup(t);
  const ann = await join('Ann');
  const bo = await join('Bo');
  const { id, holes: all } = await bo.state();
  const holes = all.filter((h) => h.ctp || h.ld);
  const plain = all.find((h) => !h.ctp && !h.ld);
  assert.equal((await bo.call('PUT', '/api/shots', { userId: bo.id, round: 1, holeId: plain.id, spots: [north(0)] })).status, 400);
  const put = async (who, userId, spots) => (await who.call('PUT', '/api/shots', { userId, round: 1, holeId: holes[0].id, spots })).status;
  assert.equal(await put(bo, bo.id, [north(0), north(60)]), 200);
  assert.equal((await bo.state()).shots.length, 1);
  assert.equal((await ann.state()).shots.length, 0);
  assert.ok(!JSON.stringify(await ann.state()).includes('153.117'));
  assert.equal(await put(ann, bo.id, [north(0)]), 403);
  for (const spots of [[], 'x', [null], [{ ...north(0), lat: 91 }], [{ ...north(0), acc: 5000 }], [north(0, { holed: true })], [north(0), north(9), north(9)]]) {
    assert.equal(await put(bo, bo.id, spots), 400, JSON.stringify(spots));
  }
  await ann.call('DELETE', `/api/tournaments/${id}/scores`);
  assert.equal((await bo.state()).shots.length, 0);
});

test('a database from before GPS marks still opens', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'frolf-old-'));
  t.after(() => rmSync(dir, { recursive: true }));
  let db = openDb(dir);
  db.run('ALTER TABLE entries DROP COLUMN gps');
  db.run('DROP TABLE shots');
  db.close();
  db = openDb(dir);
  assert.deepEqual(db.all('SELECT gps FROM entries'), []);
  assert.deepEqual(db.all('SELECT * FROM shots'), []);
  db.close();
});

test('pages can tell when they are out of date', async (t) => {
  const { origin, client } = await setup(t);
  const [, version] = (await (await fetch(`${origin}/js/version.js`)).text()).match(/^export const VERSION = '([0-9a-f]{8})';/);
  // Sent with every answer, so it works logged out as well.
  assert.equal((await client()('GET', '/api/welcome')).headers.get('x-frolf-version'), version);
  assert.equal((await client()('GET', '/api/state')).headers.get('x-frolf-version'), version);
  assert.ok((await client()('GET', '/api/files')).body.includes('/js/version.js'));
  const file = await fetch(`${origin}/js/app.js`);
  assert.equal(file.headers.get('cache-control'), 'private, no-cache');
  for (const tag of [file.headers.get('etag'), `W/${file.headers.get('etag')}`]) {
    assert.equal((await fetch(`${origin}/js/app.js`, { headers: { 'if-none-match': tag } })).status, 304);
  }
});

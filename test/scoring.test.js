import test from 'node:test';
import assert from 'node:assert/strict';
import { competitions, distanceText, fromFeet, leaderboard, resultName, whereabouts } from '../public/js/scoring.js';

const holes = [{ id: 1, number: 1, par: 3, ctp: true, ld: false }, { id: 2, number: 2, par: 4, ctp: false, ld: true }];
const users = ['Ann', 'Bo', 'Cy', 'Di'].map((name, i) => ({ id: i + 1, name, playing: name !== 'Di' }));
const s = (userId, holeId, strokes, round = 1, at = holeId) => ({ userId, holeId, strokes, round, at });
const event = { rounds: 1, currentRound: 1, status: 'live' };

test('names results against par', () => {
  assert.deepEqual([[1, 3], [2, 4], [2, 3], [3, 3], [4, 3], [8, 3], [2, 5]].map((a) => resultName(...a)),
    ['Ace', 'Eagle', 'Birdie', 'Par', 'Bogey', '+5', 'Albatross']);
});

test('orders by score to par and shares tied places', () => {
  const rows = leaderboard({ event, holes, users, scores: [s(1, 1, 2), s(2, 1, 3), s(2, 2, 3), s(3, 1, 5), s(4, 1, 1)] });
  assert.deepEqual(rows.map((r) => [r.user.name, r.position, r.tied, r.toPar, r.thru]),
    [['Bo', 1, true, -1, 2], ['Ann', 1, true, -1, 1], ['Cy', 3, false, 2, 1]]);
});

test('someone who did not finish cannot win a finished tournament', () => {
  const rows = leaderboard({ event: { ...event, status: 'finished' }, holes, users, scores: [s(1, 1, 1), s(2, 1, 3), s(2, 2, 6)] });
  assert.deepEqual(rows.map((r) => [r.user.name, r.position]), [['Bo', 1], ['Ann', null], ['Cy', null]]);
});

test('adds up rounds and ignores rounds that were removed', () => {
  const scores = [s(1, 1, 2, 1), s(1, 1, 4, 2), s(1, 2, 3, 2), s(1, 1, 9, 3)];
  const [ann] = leaderboard({ event: { ...event, rounds: 2, currentRound: 2 }, holes, users, scores });
  assert.deepEqual([ann.toPar, ann.today, ann.thru, ann.done], [-1, 0, 2, true]);
});

test('closest to the pin takes the shortest mark, longest drive the longest', () => {
  const e = (userId, holeId, kind, metres, round = 1) => ({ userId, holeId, kind, metres, round, at: 1 });
  const data = { holes, users, entries: [e(1, 1, 'ctp', 5), e(1, 1, 'ctp', 3, 2), e(2, 1, 'ctp', 4), e(1, 2, 'ld', 80), e(2, 2, 'ld', 90), e(4, 2, 'ld', 200)] };
  assert.deepEqual(competitions(data, 'ctp')[0].rows.map((r) => [r.user.name, r.metres]), [['Ann', 3], ['Bo', 4]]);
  assert.deepEqual(competitions(data, 'ld')[0].rows.map((r) => r.user.name), ['Bo', 'Ann']);
});

test('shows players at their next hole, going round after a shotgun start', () => {
  assert.deepEqual([...whereabouts({ event, holes, users, scores: [s(1, 2, 4), s(2, 1, 3), s(3, 1, 3), s(3, 2, 3)] })].map(([h, p]) => [h, p[0].name]), [[1, 'Ann'], [2, 'Bo']]);
});

test('feet and inches never show 12 inches', () => {
  assert.equal(distanceText(fromFeet(5.999), 'ft', true), '6 ft 0 in');
  assert.equal(distanceText(fromFeet(12 + 4 / 12), 'ft', true), '12 ft 4 in');
});

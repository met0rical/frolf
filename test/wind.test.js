import test from 'node:test';
import assert from 'node:assert/strict';
import { bearing, compass, fromCompass, windOnHole, windOnMap } from '../public/js/wind.js';
import { historyColour, pastThrows } from '../public/js/history.js';
import { nearestStation } from '../server/weather.js';

test('compass points and bearings', () => {
  assert.equal(compass(0), 'N');
  assert.equal(compass(355), 'N');
  assert.equal(fromCompass('NNW'), 337.5);
  assert.equal(fromCompass('CALM'), null);
  const north = bearing({ lat: -27.5, lng: 153 }, { lat: -27.4, lng: 153 });
  assert.ok(north < 1 || north > 359, String(north));
});

test('wind is named against the direction of play', () => {
  const hole = { speedKmh: 18, gustKmh: 26, heading: 0 };
  assert.equal(windOnHole({ ...hole, fromDeg: 0 }).label, 'Headwind');
  assert.equal(windOnHole({ ...hole, fromDeg: 180 }).label, 'Tailwind');
  assert.equal(windOnHole({ ...hole, fromDeg: 270 }).label, 'Crosswind from the left');
  assert.equal(windOnHole({ ...hole, fromDeg: 90 }).label, 'Crosswind from the right');
  assert.match(windOnHole({ ...hole, fromDeg: 0 }).tip, /stable/);
  assert.equal(windOnHole({ speedKmh: 0, fromDeg: 10, heading: 0 }).kind, 'calm');
});

test('the wind arrow follows the drawn hole', () => {
  const hole = { tee: [100, 500], basket: [100, 100], pin: { lat: -27.4, lng: 153 } };
  const tee = { lat: -27.5, lng: 153 };
  // Hole runs north on the ground and up the map. A wind from the south blows up the map.
  const arrow = windOnMap(hole, tee, { blowDeg: 0 });
  assert.ok(arrow.dy < -0.9, JSON.stringify(arrow));
  assert.ok(Math.abs(arrow.dx) < 0.1, JSON.stringify(arrow));
});

test('history keeps the live throw off the past layer', () => {
  const rows = [
    { userId: 1, tournamentId: 1, round: 1, holeNumber: 3, spots: [{}, {}] },
    { userId: 1, tournamentId: 1, round: 2, holeNumber: 3, spots: [{}, {}] },
    { userId: 2, tournamentId: 1, round: 1, holeNumber: 3, spots: [{}, {}] },
  ];
  const mine = pastThrows(rows, { me: 1, holeNumber: 3, mine: true, group: false, tournamentId: 1, round: 2 });
  assert.deepEqual(mine.map((s) => [s.userId, s.round]), [[1, 1]]);
  const group = pastThrows(rows, { me: 1, holeNumber: 3, mine: false, group: true, tournamentId: 1, round: 2 });
  assert.deepEqual(group.map((s) => s.userId), [2]);
  assert.equal(historyColour(0), '#ff6b2c');
});

const xml = `<?xml version="1.0"?>
<product>
  <observations>
    <station wmo-id="94576" description="Brisbane" lat="-27.4808" lon="153.0389">
      <period index="0" time-local="2026-12-31T08:20:00+10:00">
        <level>
          <element units="km/h" type="gust_kmh">9</element>
          <element type="wind_dir">N</element>
          <element units="deg" type="wind_dir_deg">355</element>
          <element units="km/h" type="wind_spd_kmh">4</element>
        </level>
      </period>
    </station>
    <station wmo-id="94578" description="Brisbane Airport" lat="-27.3917" lon="153.1292">
      <period index="0" time-local="2026-12-31T08:20:00+10:00">
        <level>
          <element units="km/h" type="gust_kmh">28</element>
          <element type="wind_dir">NNW</element>
          <element units="deg" type="wind_dir_deg">340</element>
          <element units="km/h" type="wind_spd_kmh">19</element>
        </level>
      </period>
    </station>
  </observations>
</product>`;

test('the nearest BoM station with wind is chosen', () => {
  const station = nearestStation(xml, -27.47, 153.03);
  assert.equal(station.wmo, '94576');
  assert.equal(station.speedKmh, 4);
  assert.equal(station.fromDeg, 355);
  assert.equal(nearestStation(xml, -27.39, 153.13).name, 'Brisbane Airport');
});

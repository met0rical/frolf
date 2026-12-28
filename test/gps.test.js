import test from 'node:test';
import assert from 'node:assert/strict';
import { gpsMarks, markChanges, metresBetween, throwLength, trackOnMap } from '../public/js/gps.js';
import { markText } from '../public/js/scoring.js';

// North of a point in Brisbane by some metres, where a degree of latitude is about 111,195 m.
const at = (north, extra = {}) => ({ lat: -27.4975 + north / 111195.08, lng: 153.117, acc: 3, at: 1, ...extra });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.05, `${actual} is not ${expected}`);
const hole = { ctp: true, ld: true, tee: [100, 500], basket: [100, 100] };

test('measures distances and adds up how far out both ends may be', () => {
  near(metresBetween(at(0), at(100)), 100);
  near(metresBetween({ lat: -27.5, lng: 153 }, { lat: -27.5, lng: 153.001 }), 98.63);
  const first = throwLength([at(0), at(80, { acc: 4 })]);
  near(first.metres, 80);
  assert.equal(first.gps, 5);
  assert.equal(throwLength([at(0)]), null);
});

test('the drive counts from the tee, and closest to the pin from the first landing', () => {
  assert.deepEqual(gpsMarks(hole, [at(0)]), {});
  assert.equal(gpsMarks(hole, [at(0), at(80)]).ctp, undefined);
  const both = gpsMarks({ ...hole, pin: at(90) }, [at(0), at(80)]);
  near(both.ld.metres, 80);
  near(both.ctp.metres, 10);
  assert.deepEqual(gpsMarks({ ...hole, ld: false }, [at(0), at(100, { holed: true })]), { ctp: { metres: 0, gps: 0 } });
  assert.deepEqual(gpsMarks({ ...hole, ctp: false, ld: false }, [at(0), at(80)]), {});
});

test('only marks that change are touched', () => {
  const marks = (spots) => gpsMarks({ ...hole, pin: at(100) }, spots);
  assert.deepEqual(markChanges(marks([at(0), at(80)]), marks([at(0), at(80)])), []);
  assert.deepEqual(markChanges(marks([at(0), at(80)]), marks([at(0)])), [{ kind: 'ctp', mark: null }, { kind: 'ld', mark: null }]);
});

test('spots are turned to fit the drawn hole', () => {
  assert.deepEqual(trackOnMap({ ...hole, pin: at(100) }, [at(0), at(50)]), [[100, 500], [100, 300]]);
  assert.deepEqual(trackOnMap({ ...hole, basket: [500, 500] }, [at(0), at(100, { holed: true })]), [[100, 500], [500, 500]]);
  assert.deepEqual(trackOnMap(hole, [at(0), at(50)]), []);
});

test('GPS marks are not shown to the inch', () => {
  assert.equal(markText({ metres: 3, gps: 4 }, 'ctp', 'ft'), '~10 ft');
  assert.equal(markText({ metres: 3, gps: null }, 'ctp', 'ft'), '9 ft 10 in');
});

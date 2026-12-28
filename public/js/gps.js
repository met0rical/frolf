// Working out throws from GPS spots. Shared by the pages, the server and the tests.
//
// Only the first throw on a competition hole is tracked. It is a list of up to
// two spots: the tee, then where the disc landed, with `holed` set for an ace.
// A spot is { lat, lng, acc, at }, where acc is how far out it may be in metres.

const RADIUS = 6371008.8;
const rad = (degrees) => (degrees * Math.PI) / 180;

/** Metres between two spots. */
export function metresBetween(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

const between = (a, b) => ({ metres: metresBetween(a, b), gps: Math.hypot(a.acc, b.acc) });

/** The length of the first throw, and how far out it may be. */
export const throwLength = ([tee, disc]) => (disc ? between(tee, disc) : null);

/** What the tee shot is worth in each competition on this hole. */
export function gpsMarks(hole, spots) {
  const [tee, disc] = spots;
  const marks = {};
  if (!disc) return marks;
  if (hole.ld) {
    const drive = between(tee, disc);
    if (drive.metres <= 400) marks.ld = drive;
  }
  if (hole.ctp) {
    if (disc.holed) marks.ctp = { metres: 0, gps: 0 };
    else if (hole.pin) {
      const left = between(disc, hole.pin);
      if (left.metres <= 400) marks.ctp = left;
    }
  }
  return marks;
}

/**
 * Which competition marks to change, given what gpsMarks said before and after.
 * Marks that come out the same are left out, so one the player has cleared
 * stays cleared.
 */
export function markChanges(was, now) {
  return ['ctp', 'ld']
    .filter((kind) => was[kind]?.metres !== now[kind]?.metres)
    .map((kind) => ({ kind, mark: now[kind] ?? null }));
}

/**
 * Where the spots fall on the drawn map. The map is not to scale, so they are
 * turned and stretched to make the real tee and basket land on the drawn ones.
 */
export function trackOnMap(hole, spots) {
  const basket = spots[1]?.holed ? spots[1] : hole.pin;
  if (!spots.length || !basket) return [];
  const [origin] = spots;
  const flat = (s) => [rad(s.lng - origin.lng) * Math.cos(rad(origin.lat)) * RADIUS, -rad(s.lat - origin.lat) * RADIUS];
  const [bx, by] = flat(basket);
  const size = bx * bx + by * by;
  if (size < 100) return []; // tee and basket too close together to tell which way the hole runs
  const [mx, my] = [hole.basket[0] - hole.tee[0], hole.basket[1] - hole.tee[1]];
  const [turn, skew] = [(mx * bx + my * by) / size, (my * bx - mx * by) / size];
  return spots.map((s) => {
    const [x, y] = flat(s);
    return [hole.tee[0] + x * turn - y * skew, hole.tee[1] + x * skew + y * turn].map(Math.round);
  });
}

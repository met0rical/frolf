// Wind relative to a hole, plus a short caddy tip. Shared by the pages and the tests.
//
// Weather reports the direction the wind comes FROM, in degrees clockwise from north.
// A hole heading is the direction of play, same units.

const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

const rad = (degrees) => (degrees * Math.PI) / 180;
const deg = (radians) => (radians * 180) / Math.PI;
const wrap = (degrees) => ((degrees % 360) + 360) % 360;

/** Compass point for a bearing, or CALM when there is no direction. */
export function compass(degrees) {
  if (degrees == null || !Number.isFinite(degrees)) return 'CALM';
  return CARDINALS[Math.round(wrap(degrees) / 22.5) % 16];
}

/** Bearing of a compass point such as NNW, or null for CALM. */
export function fromCompass(point) {
  if (!point || point === 'CALM' || point === '-') return null;
  const i = CARDINALS.indexOf(String(point).toUpperCase());
  return i < 0 ? null : i * 22.5;
}

/** Direction of play, in degrees clockwise from north. */
export function bearing(from, to) {
  const y = Math.sin(rad(to.lng - from.lng)) * Math.cos(rad(to.lat));
  const x = Math.cos(rad(from.lat)) * Math.sin(rad(to.lat))
    - Math.sin(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.cos(rad(to.lng - from.lng));
  return wrap(deg(Math.atan2(y, x)));
}

/**
 * How the wind sits on this hole.
 * `from` is the meteorological direction. `heading` is the direction of play.
 */
export function windOnHole({ speedKmh, gustKmh, fromDeg, heading }) {
  const speed = Number(speedKmh) || 0;
  const gust = gustKmh == null || gustKmh === '' ? null : Number(gustKmh);
  if (speed < 1 || fromDeg == null) {
    return { kind: 'calm', label: 'Calm', from: 'CALM', speedKmh: speed, gustKmh: gust, blowDeg: null, tip: 'Wind is light. Play your usual line.' };
  }
  const from = wrap(fromDeg);
  const blowDeg = wrap(from + 180);
  if (heading == null) {
    return {
      kind: 'unknown', label: `From the ${compass(from)}`, from: compass(from),
      speedKmh: speed, gustKmh: gust, blowDeg, tip: null,
    };
  }
  // 0: wind in the player's face. ±90: from the right / left. 180: from behind.
  const relative = ((from - heading + 540) % 360) - 180;
  const abs = Math.abs(relative);
  const side = relative > 0 ? 'right' : 'left';
  let kind;
  let label;
  if (abs <= 30) {
    kind = 'head';
    label = 'Headwind';
  } else if (abs >= 150) {
    kind = 'tail';
    label = 'Tailwind';
  } else if (abs <= 60) {
    kind = 'quarter-head';
    label = `Quartering headwind from the ${side}`;
  } else if (abs >= 120) {
    kind = 'quarter-tail';
    label = `Quartering tailwind from the ${side}`;
  } else {
    kind = 'cross';
    label = `Crosswind from the ${side}`;
  }
  return { kind, label, from: compass(from), speedKmh: speed, gustKmh: gust, blowDeg, relative, tip: caddyTip(kind, side, speed) };
}

/** A short, optional tip. Kept to one line so it fits on a phone. */
export function caddyTip(kind, side, speedKmh) {
  if (speedKmh < 8) return 'Wind is light. Play your usual line.';
  if (kind === 'head') return 'Play a more stable disc into the headwind.';
  if (kind === 'tail') return 'A less stable disc holds the line better downwind.';
  if (kind === 'cross' || kind === 'quarter-head' || kind === 'quarter-tail') {
    return side === 'left'
      ? 'Wind from the left will push the disc right. Aim a little left.'
      : 'Wind from the right will push the disc left. Aim a little right.';
  }
  return null;
}

/**
 * Turns a geographic wind-travel bearing into a map vector.
 * Needs a GPS tee and basket so the drawn hole can be lined up with north.
 */
export function windOnMap(hole, teeGps, wind) {
  if (!hole?.pin || !teeGps || wind?.blowDeg == null) return null;
  const play = bearing(teeGps, hole.pin);
  const mapPlay = Math.atan2(hole.basket[0] - hole.tee[0], hole.tee[1] - hole.basket[1]);
  const turn = mapPlay - rad(play);
  const blow = rad(wind.blowDeg);
  // Map y grows downwards, so north is -y before the hole is turned.
  const east = Math.sin(blow);
  const north = Math.cos(blow);
  return {
    dx: east * Math.cos(turn) - north * Math.sin(turn),
    dy: -(east * Math.sin(turn) + north * Math.cos(turn)),
  };
}

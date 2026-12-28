export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const bad = (message) => new HttpError(400, message);

export const COLORS = ['tangerine', 'marigold', 'lime', 'mint', 'sky', 'violet', 'pink', 'bone'];
export const STAMPS = ['rings', 'burst', 'swirl', 'chains', 'halves', 'bolt'];
export const FEATURES = ['trees', 'water', 'clubhouse', 'parking'];

export function text(value, label, { max = 60, min = 1 } = {}) {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : null;
  if (clean === null || clean.length < min) throw bad(`${label} is missing.`);
  if (clean.length > max) throw bad(`${label} can be at most ${max} characters.`);
  return clean;
}

export function password(value) {
  if (typeof value !== 'string' || value.length < 6) throw bad('Use a password of at least 6 characters.');
  if (value.length > 200) throw bad('That password is too long.');
  return value;
}

export function int(value, label, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) throw bad(`${label} must be a whole number from ${min} to ${max}.`);
  return value;
}

export function num(value, label, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw bad(`${label} is out of range.`);
  return value;
}

export function oneOf(value, label, options) {
  if (!options.includes(value)) throw bad(`${label} must be one of: ${options.join(', ')}.`);
  return value;
}

/** A GPS position. */
export function spot(value, label) {
  if (!value || typeof value !== 'object') throw bad(`${label} is not valid.`);
  return {
    lat: num(value.lat, `${label} latitude`, -90, 90),
    lng: num(value.lng, `${label} longitude`, -180, 180),
    acc: num(value.acc, `${label} accuracy`, 0, 100),
    at: num(value.at, `${label} time`, 0, Number.MAX_SAFE_INTEGER),
  };
}

/** A player's throws on a hole: the tee, then where each throw landed. */
export function spots(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 21) throw bad('Throws need 1 to 21 spots.');
  return value.map((s, i) => {
    const clean = spot(s, `Spot ${i + 1}`);
    if (s.holed !== true) return clean;
    if (i === 0 || i !== value.length - 1) throw bad('Only the last throw can be in the basket.');
    return { ...clean, holed: true };
  });
}

export function course(body) {
  const height = num(body.height, 'Map height', 200, 4000);
  const point = (p, label) => {
    if (!Array.isArray(p) || p.length !== 2) throw bad(`${label} has no position.`);
    return [num(p[0], label, 0, 1000), num(p[1], label, 0, height)];
  };
  if (!Array.isArray(body.holes) || body.holes.length < 1 || body.holes.length > 36) throw bad('A course needs 1 to 36 holes.');
  if (!Array.isArray(body.features) || body.features.length > 200) throw bad('The map can have up to 200 pieces of scenery.');
  return {
    height,
    holes: body.holes.map((h, i) => {
      const label = `Hole ${i + 1}`;
      if (!h || typeof h !== 'object') throw bad(`${label} is not valid.`);
      return {
        id: Number.isInteger(h.id) ? h.id : null,
        name: text(h.name ?? '', `${label} name`, { min: 0, max: 30 }),
        par: int(h.par, `${label} par`, 2, 7),
        distance: num(h.distance, `${label} distance`, 0, 1000),
        ctp: h.ctp === true,
        ld: h.ld === true,
        tee: point(h.tee, `${label} tee`),
        bend: point(h.bend, `${label} bend`),
        basket: point(h.basket, `${label} basket`),
        ...(h.pin && { pin: spot(h.pin, `${label} basket position`) }),
      };
    }),
    features: body.features.map((f) => {
      const [x, y] = point([f?.x, f?.y], 'Scenery');
      return { kind: oneOf(f.kind, 'Scenery', FEATURES), x, y, size: num(f.size, 'Scenery size', 15, 250) };
    }),
  };
}

/** Applies the fields that were sent to a tournament's details. */
export function event(body, current) {
  const next = { ...current };
  if (body.name !== undefined) next.name = text(body.name, 'Tournament name', { max: 40 });
  if (body.place !== undefined) next.place = text(body.place, 'Place', { min: 0, max: 60 });
  if (body.date !== undefined) {
    if (body.date !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) throw bad('That date is not valid.');
    next.date = body.date;
  }
  if (body.units !== undefined) next.units = oneOf(body.units, 'Units', ['ft', 'm']);
  if (body.status !== undefined) next.status = oneOf(body.status, 'Status', ['upcoming', 'live', 'finished']);
  if (body.rounds !== undefined) next.rounds = int(body.rounds, 'Rounds', 1, 6);
  if (body.currentRound !== undefined) next.currentRound = int(body.currentRound, 'Current round', 1, 6);
  next.currentRound = Math.min(next.currentRound, next.rounds);
  return next;
}

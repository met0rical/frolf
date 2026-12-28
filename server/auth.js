import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SESSION_MS = 90 * 24 * 60 * 60 * 1000;
export const COOKIE = 'frolf_session';

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 32);
  return `${salt.toString('base64')}:${key.toString('base64')}`;
}

export async function checkPassword(password, stored) {
  // Hash even when there is nothing to compare, so a missing player takes as
  // long to refuse as a wrong password.
  const [salt, key] = (stored || 'AAAA:').split(':').map((part) => Buffer.from(part, 'base64'));
  const attempt = await scryptAsync(password, salt, 32);
  return key.length === attempt.length && timingSafeEqual(key, attempt);
}

const digest = (token) => createHash('sha256').update(token).digest('hex');

export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  db.run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', digest(token), userId, Date.now() + SESSION_MS);
  return token;
}

export function tokenFrom(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE) return value;
  }
  return null;
}

export function userFrom(db, req) {
  const token = tokenFrom(req);
  if (!token) return null;
  return db.get(
    'SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires_at > ?',
    digest(token), Date.now(),
  ) ?? null;
}

export function endSession(db, req) {
  const token = tokenFrom(req);
  if (token) db.run('DELETE FROM sessions WHERE token = ?', digest(token));
}

export function sessionCookie(req, token) {
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  const age = token ? Math.floor(SESSION_MS / 1000) : 0;
  return `${COOKIE}=${token || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
}

/** Counts failed attempts per key and refuses once there are too many. */
export function createLimiter({ max, windowMs }) {
  const failures = new Map();
  const live = (key) => {
    const entry = failures.get(key);
    if (entry && entry.until < Date.now()) failures.delete(key);
    return failures.get(key);
  };
  return {
    blocked: (key) => (live(key)?.count ?? 0) >= max,
    fail(key) {
      if (failures.size > 5000) for (const k of [...failures.keys()]) live(k);
      const entry = live(key) ?? { count: 0, until: Date.now() + windowMs };
      entry.count += 1;
      failures.set(key, entry);
    },
    clear: (key) => failures.delete(key),
  };
}

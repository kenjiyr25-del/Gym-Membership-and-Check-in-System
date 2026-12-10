// Member portal login: hashed PINs, login sessions and a simple lockout.
const crypto = require('crypto');

const PIN_PATTERN = /^\d{4,6}$/;
const SESSION_DAYS = 30;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

// PINs are stored as "scrypt$<salt>$<hash>", never as plain text.
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPin(pin, stored) {
  if (!stored || typeof pin !== 'string') return false;
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(pin, salt, expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Random 6-digit PIN for when staff do not type one.
function generatePin() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function setMemberPin(db, memberId, pin) {
  db.transaction(() => {
    db.run('UPDATE members SET pin_hash = ? WHERE id = ?', [hashPin(pin), memberId]);
    db.run('DELETE FROM member_sessions WHERE member_id = ?', [memberId]); // log out everywhere
  });
}

function createSession(db, memberId, now) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400000);
  db.transaction(() => {
    db.run('DELETE FROM member_sessions WHERE expires_at < ?', [now.toISOString()]);
    db.run(
      'INSERT INTO member_sessions (token_hash, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      [sha256(token), memberId, now.toISOString(), expires.toISOString()],
    );
  });
  return { token, expires_at: expires.toISOString() };
}

// Returns the member id for a valid, unexpired token, or null.
function memberIdForToken(db, token, now) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  const row = db.get('SELECT member_id, expires_at FROM member_sessions WHERE token_hash = ?', [sha256(token)]);
  if (!row || row.expires_at < now.toISOString()) return null;
  return row.member_id;
}

function endSession(db, token) {
  if (token) db.run('DELETE FROM member_sessions WHERE token_hash = ?', [sha256(String(token))]);
}

// Lockout after too many wrong PINs, per member, kept in memory.
function createLockout() {
  const fails = new Map();
  return {
    isLocked(id, now) {
      const f = fails.get(id);
      return Boolean(f && f.until && f.until > now.getTime());
    },
    fail(id, now) {
      const f = fails.get(id) || { count: 0, until: 0 };
      if (f.until && f.until <= now.getTime()) { f.count = 0; f.until = 0; }
      f.count += 1;
      if (f.count >= MAX_FAILS) f.until = now.getTime() + LOCK_MINUTES * 60000;
      fails.set(id, f);
    },
    reset(id) { fails.delete(id); },
  };
}

module.exports = {
  PIN_PATTERN, LOCK_MINUTES, hashPin, verifyPin, generatePin, setMemberPin,
  createSession, memberIdForToken, endSession, createLockout,
};

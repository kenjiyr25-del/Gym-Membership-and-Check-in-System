// Member portal API. Members log in with their member code and PIN and
// can only ever see their own pass, payments and check-ins.
const express = require('express');
const QRCode = require('qrcode');
const { findMemberByCode, getMemberById } = require('../services/members');
const {
  PIN_PATTERN, LOCK_MINUTES, verifyPin, setMemberPin, createSession, memberIdForToken, endSession,
} = require('../services/memberAuth');
const { validateBody } = require('../middleware/validate');
const { httpError } = require('../middleware/common');
const { ctx } = require('./context');
const { PLANS } = require('../services/membership');
const { startCheckout } = require('./stripe');

const router = express.Router();
const WRONG = 'Wrong member ID or PIN';

// Fields a member may see about themselves (no internal ids or hashes).
function publicMember(m) {
  return {
    member_code: m.member_code,
    full_name: m.full_name,
    phone: m.phone,
    email: m.email,
    created_at: m.created_at,
    current_plan: m.current_plan,
    current_start: m.current_start,
    expiry_date: m.expiry_date,
    status: m.status,
    days_left: m.days_left,
    battery_percent: m.battery_percent,
    battery_level: m.battery_level,
    last_checkin: m.last_checkin,
  };
}

// Attaches req.memberId from the x-member-token header, or answers 401.
function requireMember(req, res, next) {
  const { db, now } = ctx(req);
  const id = memberIdForToken(db, req.get('x-member-token'), now);
  if (!id) return res.status(401).json({ error: 'Please log in with your member ID and PIN.' });
  req.memberId = id;
  return next();
}

// POST /api/member/login { code, pin } -> { token, member }
router.post('/login', (req, res) => {
  const { db, now, today } = ctx(req);
  const lockout = req.app.locals.memberLockout;
  const code = String((req.body && req.body.code) || '').trim();
  const pin = String((req.body && req.body.pin) || '').trim();
  if (!code || !pin) throw httpError(400, 'Enter your member ID and PIN');

  const member = findMemberByCode(db, code, today);
  if (member && lockout.isLocked(member.id, now)) {
    throw httpError(429, `Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes or ask the front desk.`);
  }
  const row = member && db.get('SELECT pin_hash FROM members WHERE id = ?', [member.id]);
  if (!member || !row.pin_hash) {
    if (member) throw httpError(401, 'No PIN set yet. Ask the front desk to set your member PIN.');
    throw httpError(401, WRONG);
  }
  if (!verifyPin(pin, row.pin_hash)) {
    lockout.fail(member.id, now);
    throw httpError(401, WRONG);
  }
  lockout.reset(member.id);
  const session = createSession(db, member.id, now);
  res.json({ ...session, member: publicMember(member) });
});

// POST /api/member/logout
router.post('/logout', (req, res) => {
  const { db } = ctx(req);
  endSession(db, req.get('x-member-token'));
  res.json({ ok: true });
});

// GET /api/member/me -> pass, QR, payments, check-ins
router.get('/me', requireMember, async (req, res, next) => {
  try {
    const { db, today } = ctx(req);
    const m = getMemberById(db, req.memberId, today);
    if (!m) throw httpError(401, 'Please log in again.');
    const payments = db.all(
      `SELECT plan, amount, method, start_date, expiry_date, paid_at FROM payments
       WHERE member_id = ? ORDER BY paid_at DESC, id DESC`, [m.id],
    );
    const checkins = db.all(
      'SELECT checked_in_at, local_date, method FROM checkins WHERE member_id = ? ORDER BY checked_in_at DESC LIMIT 60',
      [m.id],
    );
    const { total } = db.get('SELECT COUNT(*) AS total FROM checkins WHERE member_id = ?', [m.id]);
    const { month } = db.get(
      'SELECT COUNT(*) AS month FROM checkins WHERE member_id = ? AND local_date >= ?', [m.id, `${today.slice(0, 7)}-01`],
    );
    const qr = await QRCode.toDataURL(m.member_code, { width: 320, margin: 2 });
    res.json({
      member: publicMember(m), qr, payments, checkins, visits: { total, this_month: month }, today,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/member/pin { current_pin, new_pin } -> member changes their own PIN
router.put(
  '/pin',
  requireMember,
  validateBody({
    current_pin: { type: 'string', required: true, label: 'Current PIN' },
    new_pin: {
      type: 'string', required: true, label: 'New PIN', pattern: PIN_PATTERN, patternMessage: 'New PIN must be 4 to 6 digits',
    },
  }),
  (req, res) => {
    const { db, now } = ctx(req);
    const row = db.get('SELECT pin_hash FROM members WHERE id = ?', [req.memberId]);
    if (!verifyPin(req.valid.current_pin, row && row.pin_hash)) throw httpError(400, 'Current PIN is wrong');
    setMemberPin(db, req.memberId, req.valid.new_pin);
    const session = createSession(db, req.memberId, now); // other devices are logged out
    res.json({ ok: true, ...session });
  },
);

// POST /api/member/checkout { plan } -> { url } of a Stripe Checkout page for the member's own renewal
router.post(
  '/checkout',
  requireMember,
  validateBody({ plan: { type: 'string', required: true, enum: Object.keys(PLANS), label: 'Plan' } }),
  async (req, res, next) => {
    try {
      const checkout = await startCheckout(req, req.memberId, req.valid.plan, { successPath: '/member', cancelPath: '/member' });
      res.status(201).json(checkout);
    } catch (err) {
      next(err);
    }
  },
);

module.exports = { router, requireMember, memberIdForRequest: (req) => memberIdForToken(ctx(req).db, req.get('x-member-token'), ctx(req).now) };

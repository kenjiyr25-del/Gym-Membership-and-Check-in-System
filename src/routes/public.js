// Health, settings and plans need no login. The member pass needs staff or the member's own login.
const express = require('express');
const QRCode = require('qrcode');
const { PLANS } = require('../services/membership');
const { findMemberByCode } = require('../services/members');
const { httpError } = require('../middleware/common');
const { ctx } = require('./context');
const { getTimeZone } = require('../utils/dates');
const { memberIdForRequest } = require('./member');

const router = express.Router();

router.get('/health', (_req, res) => res.json({ ok: true }));

// Settings the browser needs (times are shown in the gym's time zone)
router.get('/config', (_req, res) => res.json({ timeZone: getTimeZone() }));

router.get('/plans', (_req, res) => res.json({ plans: Object.values(PLANS) }));

// GET /api/card/GYM-0001 -> printable pass with QR (data URL).
// Needs a staff PIN (any member) or that member's own portal login.
router.get('/card/:code', async (req, res, next) => {
  try {
    const { db, today } = ctx(req);
    const m = findMemberByCode(db, req.params.code, today);
    const ownId = memberIdForRequest(req);
    if (!req.role && !ownId) throw httpError(401, 'Log in to see this member pass.');
    if (!req.role && (!m || m.id !== ownId)) throw httpError(403, 'You can only see your own member pass.');
    if (!m) throw httpError(404, 'Member not found');
    const qr = await QRCode.toDataURL(m.member_code, { width: 320, margin: 2 });
    res.json({
      member_code: m.member_code,
      full_name: m.full_name,
      current_plan: m.current_plan,
      expiry_date: m.expiry_date,
      status: m.status,
      days_left: m.days_left,
      battery_percent: m.battery_percent,
      battery_level: m.battery_level,
      qr,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

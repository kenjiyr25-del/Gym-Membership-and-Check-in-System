const express = require('express');
const QRCode = require('qrcode');
const { requireRole } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { httpError } = require('../middleware/common');
const { PLANS } = require('../services/membership');
const { listMembers, getMemberById, createMember } = require('../services/members');
const { recordPayment } = require('../services/payments');
const {
  PIN_PATTERN, hashPin, generatePin, setMemberPin,
} = require('../services/memberAuth');
const { ctx } = require('./context');
const { startCheckout } = require('./stripe');

const router = express.Router();
const PLAN_CODES = Object.keys(PLANS);
const METHODS = ['cash', 'gcash', 'card', 'bank'];

const memberFields = {
  full_name: { type: 'string', required: true, min: 2, max: 100, label: 'Full name' },
  phone: {
    type: 'string', max: 20, label: 'Phone',
    pattern: /^[0-9+\-\s()]{7,20}$/, patternMessage: 'Phone number is not valid',
  },
  email: {
    type: 'string', max: 100, label: 'Email',
    pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, patternMessage: 'Email address is not valid',
  },
};

const pinField = {
  member_pin: {
    type: 'string', label: 'Member PIN', pattern: PIN_PATTERN, patternMessage: 'Member PIN must be 4 to 6 digits',
  },
};

// Express 4 does not catch errors from async handlers; this passes them on.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const qrFor = (m) => QRCode.toDataURL(m.member_code, { width: 320, margin: 2 });

const paymentFields = {
  plan: { type: 'string', required: true, enum: PLAN_CODES, label: 'Plan' },
  amount: { type: 'number', min: 0, label: 'Amount' },
  method: { type: 'string', enum: METHODS, label: 'Payment method' },
};

function loadMember(req) {
  const { db, today } = ctx(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw httpError(400, 'Member ID must be a positive number');
  const member = getMemberById(db, id, today);
  if (!member) throw httpError(404, 'Member not found');
  return member;
}

// GET /api/members?q=juan&status=expired
router.get('/', requireRole('staff'), (req, res) => {
  const { db, today } = ctx(req);
  const members = listMembers(db, today, { q: req.query.q, status: req.query.status });
  res.json({ count: members.length, members });
});

// GET /api/members/:id  (with payment and check-in history)
router.get('/:id', requireRole('staff'), wrap(async (req, res) => {
  const member = loadMember(req);
  const { db } = ctx(req);
  const payments = db.all('SELECT * FROM payments WHERE member_id = ? ORDER BY id DESC', [member.id]);
  const checkins = db.all(
    'SELECT * FROM checkins WHERE member_id = ? ORDER BY checked_in_at DESC LIMIT 20',
    [member.id],
  );
  res.json({ member, payments, checkins, qr: await qrFor(member) });
}));

// POST /api/members  { full_name, phone, email, member_pin?, plan?, amount?, method? }
// Registers a member and (optionally) records the first payment in one step.
// Without member_pin a random 6-digit PIN is made. The PIN is returned once
// so the front desk can give it to the member; only its hash is stored.
router.post(
  '/',
  requireRole('staff'),
  validateBody({
    ...memberFields, ...pinField, ...paymentFields, plan: { ...paymentFields.plan, required: false },
  }),
  wrap(async (req, res) => {
    const { db, now, today } = ctx(req);
    const v = req.valid;
    const pin = v.member_pin || generatePin();
    const result = db.transaction(() => {
      const id = createMember(db, v, now.toISOString(), hashPin(pin));
      const payment = v.plan ? recordPayment(db, id, v, now) : null;
      return { id, payment };
    });
    const member = getMemberById(db, result.id, today);
    res.status(201).json({
      member, payment: result.payment, member_pin: pin, qr: await qrFor(member),
    });
  }),
);

// PUT /api/members/:id  { full_name, phone, email }
router.put('/:id', requireRole('staff'), validateBody(memberFields), (req, res) => {
  const member = loadMember(req);
  const { db, today } = ctx(req);
  const v = req.valid;
  db.run('UPDATE members SET full_name = ?, phone = ?, email = ? WHERE id = ?', [
    v.full_name, v.phone, v.email, member.id,
  ]);
  res.json({ member: getMemberById(db, member.id, today) });
});

// DELETE /api/members/:id  (owner only; removes payments and check-ins too)
router.delete('/:id', requireRole('owner'), (req, res) => {
  const member = loadMember(req);
  const { db } = ctx(req);
  db.run('DELETE FROM members WHERE id = ?', [member.id]);
  res.json({ deleted: true, id: member.id });
});

// POST /api/members/:id/pin  { member_pin? } -> set or reset the portal PIN.
// Logs the member out of every device. Returns the new PIN once.
router.post('/:id/pin', requireRole('staff'), validateBody(pinField), (req, res) => {
  const member = loadMember(req);
  const { db } = ctx(req);
  const pin = req.valid.member_pin || generatePin();
  setMemberPin(db, member.id, pin);
  res.json({ member_code: member.member_code, member_pin: pin });
});

// POST /api/members/:id/payments  { plan, amount?, method? }  -> renew
router.post('/:id/payments', requireRole('staff'), validateBody(paymentFields), (req, res) => {
  const member = loadMember(req);
  const { db, now, today } = ctx(req);
  const payment = recordPayment(db, member.id, req.valid, now);
  res.status(201).json({ payment, member: getMemberById(db, member.id, today) });
});

// POST /api/members/:id/checkout  { plan }  -> Stripe Checkout link + QR code.
// The member scans the QR and pays on their own phone, or the desk opens the link.
router.post(
  '/:id/checkout',
  requireRole('staff'),
  validateBody({ plan: paymentFields.plan }),
  wrap(async (req, res) => {
    const member = loadMember(req);
    const checkout = await startCheckout(req, member.id, req.valid.plan, { successPath: '/member', cancelPath: '/member' });
    const qr = await QRCode.toDataURL(checkout.url, { width: 360, margin: 2 });
    res.status(201).json({ ...checkout, qr });
  }),
);

module.exports = router;

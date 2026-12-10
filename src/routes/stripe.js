// Stripe endpoints that are not tied to one member:
//   GET  /api/stripe/config            is Stripe on, and in test or live mode
//   GET  /api/stripe/confirm?session_id=cs_...   check a Checkout Session and record it if paid
//   POST /api/stripe/webhook           Stripe -> app (registered in app.js with a raw body)
const express = require('express');
const { fulfillSession, createCheckout } = require('../services/stripe');
const { getMemberById } = require('../services/members');
const { httpError } = require('../middleware/common');
const { ctx } = require('./context');

const router = express.Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function stripeFor(req) {
  const { stripe } = req.app.locals;
  if (!stripe) throw httpError(503, 'Online payments are not set up. Add STRIPE_SECRET_KEY to turn on Stripe.');
  return stripe;
}

// The address Stripe sends the member back to after paying.
function baseUrl(req) {
  const fromEnv = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  return fromEnv || `${req.protocol}://${req.get('host')}`;
}

// Starts a Stripe Checkout for one member and plan; used by the staff and member routes.
async function startCheckout(req, memberId, plan, { successPath, cancelPath }) {
  const stripe = stripeFor(req);
  const { db, today } = ctx(req);
  const member = getMemberById(db, memberId, today);
  if (!member) throw httpError(404, 'Member not found');
  const session = await createCheckout(stripe, {
    member, plan, baseUrl: baseUrl(req), successPath, cancelPath,
  });
  return { session_id: session.id, url: session.url };
}

router.get('/config', (req, res) => {
  res.json({ enabled: Boolean(req.app.locals.stripe), mode: req.app.locals.stripeMode || null });
});

// Called by the success page (and polled by the front desk while a member pays).
// It asks Stripe for the session, so it cannot be faked by the browser.
router.get('/confirm', wrap(async (req, res) => {
  const stripe = stripeFor(req);
  const id = String(req.query.session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) throw httpError(400, 'session_id is not a Stripe Checkout Session ID');
  const { db, now, today } = ctx(req);

  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(id);
  } catch (err) {
    throw httpError(404, 'Stripe payment not found');
  }
  const result = fulfillSession(db, session, now);
  if (!result) {
    return res.json({ status: session.status === 'expired' ? 'expired' : 'pending' });
  }
  const m = getMemberById(db, result.payment.member_id, today);
  return res.json({
    status: 'paid',
    recorded_now: result.created,
    plan: result.payment.plan,
    amount: result.payment.amount,
    start_date: result.payment.start_date,
    expiry_date: result.payment.expiry_date,
    member: m && {
      member_code: m.member_code, full_name: m.full_name, expiry_date: m.expiry_date, battery_percent: m.battery_percent,
    },
  });
}));

// Stripe -> app. Needs the raw request body to check Stripe's signature.
function webhookHandler(req, res) {
  const { stripe } = req.app.locals;
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return res.status(503).json({ error: 'Stripe webhook is not set up' });

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), secret);
  } catch (err) {
    return res.status(400).json({ error: `Webhook signature check failed: ${err.message}` });
  }

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const { db, now } = ctx(req);
    try {
      const result = fulfillSession(db, event.data.object, now);
      if (result && result.created) console.log(`[stripe] Recorded ${result.payment.plan} plan for member ${result.payment.member_id}`);
    } catch (err) {
      console.error('[stripe]', err.message);
      return res.status(500).json({ error: 'Could not record payment' }); // Stripe retries
    }
  }
  return res.json({ received: true });
}

module.exports = { router, webhookHandler, startCheckout };

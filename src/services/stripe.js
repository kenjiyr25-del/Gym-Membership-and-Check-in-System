// Online payments with Stripe Checkout.
//   1. The app creates a Checkout Session for a member and plan.
//   2. The member pays on Stripe's hosted page (card, and any wallet you turn on in Stripe).
//   3. Stripe tells the app it was paid (webhook), or the success page asks the app to
//      confirm it. Either way the session is checked with Stripe and the plan is
//      recorded once, using the same dates as a front-desk payment.
//
// Keys starting with sk_test_ run in Stripe TEST mode (no real money; use card
// 4242 4242 4242 4242). Keys starting with sk_live_ take real payments.
const Stripe = require('stripe');
const { getPlan } = require('./membership');
const { recordPayment } = require('./payments');

const CURRENCY = 'php';

function createStripeClient(secretKey = process.env.STRIPE_SECRET_KEY) {
  if (!secretKey) return null;
  return Stripe(secretKey);
}

// 'test', 'live' or null (Stripe not set up)
function stripeMode(secretKey = process.env.STRIPE_SECRET_KEY) {
  if (!secretKey) return null;
  return /^(sk|rk)_live_/.test(secretKey) ? 'live' : 'test';
}

// Pesos -> centavos, the smallest unit Stripe charges in
const toCentavos = (pesos) => Math.round(Number(pesos) * 100);

async function createCheckout(stripe, { member, plan, baseUrl, successPath, cancelPath }) {
  const planInfo = getPlan(plan);
  if (!planInfo) throw new Error(`Unknown plan: ${plan}`);
  const sep = (p) => (p.includes('?') ? '&' : '?');
  const params = {
    mode: 'payment',
    line_items: [{
      quantity: 1,
      price_data: {
        currency: CURRENCY,
        unit_amount: toCentavos(planInfo.price),
        product_data: {
          name: `ChargeUp Gym · ${planInfo.name}`,
          description: `Membership for ${member.full_name} (${member.member_code})`,
        },
      },
    }],
    client_reference_id: member.member_code,
    metadata: { member_id: String(member.id), member_code: member.member_code, plan },
    success_url: `${baseUrl}${successPath}${sep(successPath)}paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}${cancelPath}${sep(cancelPath)}canceled=1`,
  };
  if (member.email) params.customer_email = member.email;
  return stripe.checkout.sessions.create(params);
}

// Records the plan for a paid Checkout Session. Safe to call many times:
// a session is only ever recorded once. Returns { payment, created } or null when not paid.
function fulfillSession(db, session, now) {
  if (!session || session.payment_status !== 'paid') return null;
  const existing = db.get('SELECT * FROM payments WHERE stripe_session_id = ?', [session.id]);
  if (existing) return { payment: existing, created: false };

  const meta = session.metadata || {};
  const memberId = Number(meta.member_id);
  const plan = meta.plan;
  if (!getPlan(plan) || !Number.isInteger(memberId)) {
    throw new Error(`Stripe session ${session.id} has no valid member or plan`);
  }
  const member = db.get('SELECT id FROM members WHERE id = ?', [memberId]);
  if (!member) throw new Error(`Stripe session ${session.id} is for a member that no longer exists`);

  const payment = recordPayment(db, memberId, {
    plan,
    amount: (session.amount_total || 0) / 100,
    method: 'stripe',
    stripeSessionId: session.id,
  }, now);
  return { payment, created: true };
}

module.exports = {
  CURRENCY, createStripeClient, stripeMode, createCheckout, fulfillSession,
};

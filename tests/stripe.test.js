process.env.NODE_ENV = 'test';
process.env.OWNER_PIN = '9999';
process.env.STAFF_PIN = '1234';
process.env.APP_TZ = 'Asia/Manila';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.PUBLIC_URL = 'https://gym.example.com/';

const request = require('supertest');
const Stripe = require('stripe');
const { createDatabase } = require('../src/db');
const { createApp } = require('../src/app');
const { stripeMode } = require('../src/services/stripe');

const STAFF = { 'x-staff-pin': '1234' };
const realStripe = Stripe('sk_test_dummy'); // only used to sign webhook payloads, never calls Stripe

// Fake Stripe: remembers created sessions; tests mark them paid.
function fakeStripe() {
  const sessions = new Map();
  let n = 0;
  return {
    sessions,
    webhooks: realStripe.webhooks,
    checkout: {
      sessions: {
        create: jest.fn(async (params) => {
          n += 1;
          const s = {
            id: `cs_test_${n}`,
            url: `https://checkout.stripe.com/c/pay/cs_test_${n}`,
            status: 'open',
            payment_status: 'unpaid',
            amount_total: params.line_items[0].price_data.unit_amount,
            metadata: params.metadata,
            params,
          };
          sessions.set(s.id, s);
          return s;
        }),
        retrieve: jest.fn(async (id) => {
          if (!sessions.has(id)) throw new Error('No such checkout.session');
          return sessions.get(id);
        }),
      },
    },
    pay(id) {
      Object.assign(sessions.get(id), { status: 'complete', payment_status: 'paid' });
      return sessions.get(id);
    },
  };
}

let db;
let app;
let stripe;
const clock = new Date('2026-11-24T02:30:00Z'); // 2026-11-24 in Manila

beforeEach(async () => {
  db = await createDatabase(':memory:');
  stripe = fakeStripe();
  app = createApp({ db, now: () => clock, stripe, mode: 'test' });
});
afterEach(() => db.close());

async function registerMember(pin = '2468') {
  const res = await request(app).post('/api/members').set(STAFF)
    .send({ full_name: 'Maria Santos', email: 'maria@example.com', member_pin: pin }).expect(201);
  return res.body.member;
}

async function memberToken(code) {
  const res = await request(app).post('/api/member/login').send({ code, pin: '2468' }).expect(200);
  return res.body.token;
}

function signedWebhook(event) {
  const payload = JSON.stringify(event);
  const header = realStripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_secret' });
  return request(app).post('/api/stripe/webhook')
    .set('Content-Type', 'application/json').set('stripe-signature', header).send(payload);
}

describe('stripe mode', () => {
  test('mode comes from the secret key', () => {
    expect(stripeMode('sk_test_abc')).toBe('test');
    expect(stripeMode('sk_live_abc')).toBe('live');
    expect(stripeMode('')).toBeNull();
  });

  test('config reports enabled and test mode', async () => {
    const res = await request(app).get('/api/stripe/config').expect(200);
    expect(res.body).toEqual({ enabled: true, mode: 'test' });
  });

  test('without a key, Stripe is off and checkout answers 503', async () => {
    app = createApp({ db, now: () => clock, stripe: null });
    const m = await registerMember();
    expect((await request(app).get('/api/stripe/config')).body).toEqual({ enabled: false, mode: null });
    const res = await request(app).post(`/api/members/${m.id}/checkout`).set(STAFF).send({ plan: 'monthly' }).expect(503);
    expect(res.body.error).toMatch(/STRIPE_SECRET_KEY/);
  });
});

describe('staff checkout', () => {
  test('creates a PHP Checkout Session for the plan price with a QR code', async () => {
    const m = await registerMember();
    const res = await request(app).post(`/api/members/${m.id}/checkout`).set(STAFF).send({ plan: 'monthly' }).expect(201);
    expect(res.body.url).toMatch(/^https:\/\/checkout\.stripe\.com/);
    expect(res.body.qr).toMatch(/^data:image\/png;base64,/);
    const { params } = stripe.sessions.get(res.body.session_id);
    expect(params.line_items[0].price_data).toMatchObject({ currency: 'php', unit_amount: 120000 });
    expect(params.metadata).toEqual({ member_id: String(m.id), member_code: m.member_code, plan: 'monthly' });
    expect(params.customer_email).toBe('maria@example.com');
    expect(params.success_url).toBe('https://gym.example.com/member?paid={CHECKOUT_SESSION_ID}');
  });

  test('needs a staff PIN and a valid plan', async () => {
    const m = await registerMember();
    await request(app).post(`/api/members/${m.id}/checkout`).send({ plan: 'monthly' }).expect(401);
    await request(app).post(`/api/members/${m.id}/checkout`).set(STAFF).send({ plan: 'weekly' }).expect(400);
    await request(app).post('/api/members/999/checkout').set(STAFF).send({ plan: 'monthly' }).expect(404);
  });
});

describe('member checkout and confirm', () => {
  test('member pays online; confirm records the plan once', async () => {
    const m = await registerMember();
    const token = await memberToken(m.member_code);
    await request(app).post('/api/member/checkout').send({ plan: 'annual' }).expect(401);
    const co = await request(app).post('/api/member/checkout').set('x-member-token', token).send({ plan: 'annual' }).expect(201);

    const pending = await request(app).get(`/api/stripe/confirm?session_id=${co.body.session_id}`).expect(200);
    expect(pending.body).toEqual({ status: 'pending' });

    stripe.pay(co.body.session_id);
    const paid = await request(app).get(`/api/stripe/confirm?session_id=${co.body.session_id}`).expect(200);
    expect(paid.body).toMatchObject({
      status: 'paid', recorded_now: true, plan: 'annual', amount: 12000, start_date: '2026-11-24', expiry_date: '2027-11-23',
    });
    const again = await request(app).get(`/api/stripe/confirm?session_id=${co.body.session_id}`).expect(200);
    expect(again.body.recorded_now).toBe(false);

    const rows = db.all('SELECT * FROM payments WHERE member_id = ?', [m.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ method: 'stripe', stripe_session_id: co.body.session_id });
  });

  test('confirm rejects bad or unknown session IDs', async () => {
    await request(app).get('/api/stripe/confirm?session_id=nope').expect(400);
    await request(app).get('/api/stripe/confirm?session_id=cs_test_unknown').expect(404);
  });
});

describe('webhook', () => {
  test('signed checkout.session.completed records the payment; a retry does not double it', async () => {
    const m = await registerMember();
    const co = await request(app).post(`/api/members/${m.id}/checkout`).set(STAFF).send({ plan: 'daily' }).expect(201);
    const session = stripe.pay(co.body.session_id);
    const event = { id: 'evt_1', type: 'checkout.session.completed', data: { object: session } };

    await signedWebhook(event).expect(200);
    await signedWebhook(event).expect(200);
    const rows = db.all('SELECT * FROM payments WHERE member_id = ?', [m.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ plan: 'daily', amount: 100, method: 'stripe' });

    // The confirm page after the webhook sees it already recorded
    const res = await request(app).get(`/api/stripe/confirm?session_id=${session.id}`).expect(200);
    expect(res.body).toMatchObject({ status: 'paid', recorded_now: false });
  });

  test('unsigned or wrongly signed webhooks are rejected', async () => {
    await request(app).post('/api/stripe/webhook').set('Content-Type', 'application/json')
      .set('stripe-signature', 't=1,v1=bad').send('{"type":"checkout.session.completed"}').expect(400);
    expect(db.get('SELECT COUNT(*) AS n FROM payments').n).toBe(0);
  });

  test('unpaid sessions are ignored', async () => {
    const m = await registerMember();
    const co = await request(app).post(`/api/members/${m.id}/checkout`).set(STAFF).send({ plan: 'daily' }).expect(201);
    const session = stripe.sessions.get(co.body.session_id);
    await signedWebhook({ id: 'evt_2', type: 'checkout.session.completed', data: { object: session } }).expect(200);
    expect(db.get('SELECT COUNT(*) AS n FROM payments').n).toBe(0);
  });
});

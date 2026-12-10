// Builds the Express app. The database and clock are passed in so tests
// can use an in-memory database and a fixed date.
const path = require('path');
const express = require('express');
const { identify } = require('./middleware/auth');
const { createLockout } = require('./services/memberAuth');
const { createStripeClient, stripeMode } = require('./services/stripe');
const { webhookHandler } = require('./routes/stripe');
const {
  requestLogger, securityHeaders, apiNotFound, errorHandler,
} = require('./middleware/common');

// `stripe` defaults to a client made from STRIPE_SECRET_KEY (or null when it is not set).
function createApp({
  db, now = () => new Date(), stripe = createStripeClient(), mode = stripeMode(),
}) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.locals.db = db;
  app.locals.now = now;
  app.locals.memberLockout = createLockout();
  app.locals.stripe = stripe;
  app.locals.stripeMode = stripe ? (mode || 'test') : null;

  app.use(requestLogger);
  app.use(securityHeaders);
  // Stripe signs the exact bytes it sends, so the webhook reads the raw body (before express.json).
  app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), webhookHandler);
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', identify);
  app.use('/api', require('./routes/public'));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/member', require('./routes/member').router);
  app.use('/api/members', require('./routes/members'));
  app.use('/api/payments', require('./routes/payments'));
  app.use('/api/checkins', require('./routes/checkins'));
  app.use('/api/stats', require('./routes/stats'));
  app.use('/api/stripe', require('./routes/stripe').router);
  app.use('/api', apiNotFound);

  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
  app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };

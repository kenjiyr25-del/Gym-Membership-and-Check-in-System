const express = require('express');
const { requireRole } = require('../middleware/auth');
const { httpError } = require('../middleware/common');
const { listMembers } = require('../services/members');
const { addDays, startOfMonth, parseDate } = require('../utils/dates');
const { ctx } = require('./context');

const router = express.Router();

function hourLabel(h) {
  const suffix = h < 12 ? 'AM' : 'PM';
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve} ${suffix}`;
}

// ?days=N for the statistics panel (default 30)
function readDays(req) {
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    throw httpError(400, 'days must be a whole number from 1 to 365');
  }
  return days;
}

// GET /api/stats/summary
router.get('/summary', requireRole('staff'), (req, res) => {
  const { db, today } = ctx(req);
  const members = listMembers(db, today);
  const counts = { active: 0, expiring: 0, expired: 0, none: 0 };
  members.forEach((m) => { counts[m.status] += 1; });

  const { n: checkinsToday } = db.get('SELECT COUNT(*) AS n FROM checkins WHERE local_date = ?', [today]);
  const summary = { today, totalMembers: members.length, ...counts, checkinsToday };

  if (req.role === 'owner') {
    const { total } = db.get(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE paid_date BETWEEN ? AND ?',
      [startOfMonth(today), today],
    );
    summary.revenueThisMonth = total;
  }
  res.json(summary);
});

// GET /api/stats/alerts -> expired and soon-to-expire members
router.get('/alerts', requireRole('staff'), (req, res) => {
  const { db, today } = ctx(req);
  const members = listMembers(db, today);
  const expired = members
    .filter((m) => m.status === 'expired')
    .sort((a, b) => (a.expiry_date < b.expiry_date ? 1 : -1));
  const expiring = members
    .filter((m) => m.status === 'expiring')
    .sort((a, b) => a.days_left - b.days_left);
  res.json({ today, expired, expiring });
});

// GET /api/stats/peak-hours?days=30
router.get('/peak-hours', requireRole('staff'), (req, res) => {
  const { db, today } = ctx(req);
  const days = readDays(req);
  const from = addDays(today, -(days - 1));

  const totals = new Array(24).fill(0);
  const todayCounts = new Array(24).fill(0);

  db.all(
    'SELECT local_hour AS hour, COUNT(*) AS n FROM checkins WHERE local_date BETWEEN ? AND ? GROUP BY local_hour',
    [from, today],
  ).forEach((r) => { totals[r.hour] = r.n; });

  db.all(
    'SELECT local_hour AS hour, COUNT(*) AS n FROM checkins WHERE local_date = ? GROUP BY local_hour',
    [today],
  ).forEach((r) => { todayCounts[r.hour] = r.n; });

  const averages = totals.map((n) => Math.round((n / days) * 10) / 10);
  const max = Math.max(...totals);
  const peakHour = max > 0 ? totals.indexOf(max) : null;

  res.json({
    from,
    to: today,
    days,
    labels: totals.map((_, h) => hourLabel(h)),
    totals,
    averages,
    today: todayCounts,
    peakHour,
    peakLabel: peakHour === null ? null : `${hourLabel(peakHour)} - ${hourLabel((peakHour + 1) % 24)}`,
  });
});

// GET /api/stats/visits?days=30 -> visits per weekday, QR vs manual, change vs the period before
router.get('/visits', requireRole('staff'), (req, res) => {
  const { db, today } = ctx(req);
  const days = readDays(req);
  const from = addDays(today, -(days - 1));
  const rows = db.all(
    'SELECT local_date, method, COUNT(*) AS n FROM checkins WHERE local_date BETWEEN ? AND ? GROUP BY local_date, method',
    [from, today],
  );
  const { n: previous } = db.get(
    'SELECT COUNT(*) AS n FROM checkins WHERE local_date BETWEEN ? AND ?',
    [addDays(from, -days), addDays(from, -1)],
  );
  const weekdays = new Array(7).fill(0); // Monday first
  const methods = { qr: 0, manual: 0 };
  let total = 0;
  rows.forEach((r) => {
    weekdays[(parseDate(r.local_date).getUTCDay() + 6) % 7] += r.n;
    methods[r.method] = (methods[r.method] || 0) + r.n;
    total += r.n;
  });
  const todayVisits = rows.reduce((sum, r) => sum + (r.local_date === today ? r.n : 0), 0);
  const change = previous ? Math.round(((total - previous) / previous) * 100) : null;
  res.json({ from, to: today, days, weekdays, methods, total, previous, change, today: todayVisits });
});

// GET /api/stats/sales?days=30 (owner only) -> daily bars up to 31 days, monthly bars beyond
router.get('/sales', requireRole('owner'), (req, res) => {
  const { db, today } = ctx(req);
  const days = readDays(req);
  const from = addDays(today, -(days - 1));
  const unit = days <= 31 ? 'day' : 'month';
  const keyOf = (date) => (unit === 'day' ? date : date.slice(0, 7));
  const buckets = new Map();
  for (let d = from; d <= today; d = addDays(d, 1)) buckets.set(keyOf(d), 0);

  const byPlan = {};
  const byMethod = {};
  let total = 0;
  let todayAmount = 0;
  db.all('SELECT plan, method, amount, paid_date FROM payments WHERE paid_date BETWEEN ? AND ?', [from, today])
    .forEach((p) => {
      buckets.set(keyOf(p.paid_date), buckets.get(keyOf(p.paid_date)) + p.amount);
      byPlan[p.plan] = (byPlan[p.plan] || 0) + p.amount;
      byMethod[p.method] = (byMethod[p.method] || 0) + p.amount;
      total += p.amount;
      if (p.paid_date === today) todayAmount += p.amount;
    });
  const series = Array.from(buckets, ([key, amount]) => ({ key, amount }));
  res.json({ from, to: today, days, unit, series, byPlan, byMethod, total, todayAmount });
});

module.exports = router;

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const accessLog = require('./accessLog');
const { requireAuth, requireRole } = require('./auth');
const authController = require('./controllers/authController');
const betController = require('./controllers/betController');
const fixtureController = require('./controllers/fixtureController');
const wagerController = require('./controllers/wagerController');

const app = express();

// In the cluster the browser reaches the API through the frontend's nginx
// (same origin), so CORS is only needed for local dev. Restrict it by default.
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '10kb' }));
app.use(accessLog);

// Express 4 doesn't catch rejected promises from async handlers
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// --- Probes ---
// Liveness: the process is up and serving HTTP
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'transaction-api', pod: process.env.HOSTNAME || 'local' });
});
// Readiness: only take traffic while connected to MongoDB
app.get('/api/ready', (_req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ ready });
});

// --- Authentication ---
app.post('/api/auth/register', wrap(authController.register));
app.post('/api/auth/login', wrap(authController.login));
app.get('/api/me', requireAuth, wrap(authController.me));

// --- Original single-bet demo (used by the current frontend) ---
app.post('/api/bet', requireAuth, wrap(betController.placeSingleBet));

// --- Fixtures and wagers (any signed-in user) ---
app.get('/api/fixtures', requireAuth, wrap(fixtureController.listFixtures));
app.post('/api/wagers', requireAuth, wrap(wagerController.placeWager));
app.get('/api/wagers/me', requireAuth, wrap(wagerController.myWagers));

// --- Admin only (authorization) ---
const adminOnly = [requireAuth, requireRole('admin')];
app.post('/api/admin/fixtures', adminOnly, wrap(fixtureController.createFixture));
app.post('/api/admin/fixtures/:id/lock', adminOnly, wrap(fixtureController.lockFixture));
app.post('/api/admin/fixtures/:id/settle', adminOnly, wrap(fixtureController.settleFixture));

// --- Fallbacks ---
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  console.error('unhandled error:', err);
  return res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;

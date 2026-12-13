const crypto = require('crypto');
const { promisify } = require('util');
const { User } = require('./models');

const scrypt = promisify(crypto.scrypt);

const DEV_SECRET = 'dev-secret-change-in-production';
const AUTH_SECRET = process.env.AUTH_SECRET || DEV_SECRET;
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24;

if (process.env.NODE_ENV === 'production' && AUTH_SECRET === DEV_SECRET) {
  console.error('AUTH_SECRET must be set in production. Refusing to start.');
  process.exit(1);
}

// --- Passwords (async scrypt so logins don't block the event loop) ---
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const [salt, key] = String(storedHash || '').split(':');
  if (!salt || !key) return false;
  const derived = await scrypt(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// --- Tokens: base64url(JSON payload) + "." + HMAC-SHA256 signature ---
function sign(payload) {
  return crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
}

function signToken(userId) {
  const payload = Buffer.from(
    JSON.stringify({ sub: String(userId), exp: Date.now() + TOKEN_TTL_MS })
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(sign(payload));
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.sub || !data.exp || Date.now() > data.exp) return null;
    return data.sub;
  } catch {
    return null;
  }
}

// --- Middleware ---

// Authentication: who are you? Requires a valid Bearer token.
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const userId = verifyToken(token);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized: valid sign-in token required' });
    }
    const user = await User.findById(userId);
    if (!user) {
      return res.status(401).json({ error: 'User no longer exists' });
    }
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// Authorization: are you allowed to do this? The role is read from the
// database on every request, so demoting a user takes effect immediately.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient role' });
    }
    return next();
  };
}

// Create (or promote) the admin account from env vars on startup, so a fresh
// cluster always has an admin without any manual database edits.
async function ensureAdmin() {
  const username = (process.env.ADMIN_USERNAME || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const email = (process.env.ADMIN_EMAIL || `${username}@free-bet.local`).trim().toLowerCase();
  if (!username || !password) {
    console.log('ADMIN_USERNAME/ADMIN_PASSWORD not set; no admin account bootstrapped');
    return;
  }

  const existing = await User.findOne({ username });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
      console.log(`Promoted existing user "${username}" to admin`);
    }
    return;
  }

  try {
    await User.create({
      username,
      email,
      passwordHash: await hashPassword(password),
      role: 'admin'
    });
    console.log(`Created admin account "${username}"`);
  } catch (err) {
    // Another replica created it at the same moment; that's fine.
    if (err.code !== 11000) throw err;
  }
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  requireAuth,
  requireRole,
  ensureAdmin
};

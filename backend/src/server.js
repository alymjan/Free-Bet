const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const MONGO_URI =
  process.env.MONGO_URI || 'mongodb://localhost:27017/free_bet_v2?replicaSet=rs0';
const AUTH_SECRET = process.env.AUTH_SECRET || 'dev-secret-change-in-production';
const STARTING_BALANCE = Number(process.env.STARTING_BALANCE || 1000);

// --- User Schema (Credentials, Balance, Single Bet) ---
const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true
    },
    passwordHash: {
      type: String,
      required: true
    },
    balance: {
      type: Number,
      required: true,
      default: STARTING_BALANCE,
      min: 0
    },
    hasPlacedBet: {
      type: Boolean,
      default: false
    },
    bet: {
      // Placeholder structure until you decide on the exact bet fields later
      pick: { type: String, default: null },
      stake: { type: Number, default: 0 },
      placedAt: { type: Date, default: null }
    }
  },
  { timestamps: true }
);

// Strip passwordHash from JSON responses automatically
userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    return ret;
  }
});

const User = mongoose.model('User', userSchema);

// --- Password & Token Helpers ---
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signToken(userId) {
  const payload = Buffer.from(
    JSON.stringify({ sub: String(userId), exp: Date.now() + 1000 * 60 * 60 * 24 })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (!data.sub || !data.exp || Date.now() > data.exp) return null;
  return data.sub;
}

// Middleware to require a valid Bearer token
async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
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
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// --- Routes ---
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'free-bet-auth-api' });
});

// Register new user with credentials and starting balance
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;
    if (!username || !email || !password || String(password).length < 6) {
      return res.status(400).json({
        error: 'username, email, and password (min 6 chars) are required'
      });
    }

    const existing = await User.findOne({
      $or: [{ username: String(username).toLowerCase() }, { email: String(email).toLowerCase() }]
    });
    if (existing) {
      return res.status(409).json({ error: 'Username or email is already taken' });
    }

    const user = await User.create({
      username,
      email,
      passwordHash: hashPassword(String(password)),
      balance: STARTING_BALANCE,
      hasPlacedBet: false
    });

    const token = signToken(user._id);
    return res.status(201).json({ message: 'Account created', token, user });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Sign in with username/email and password
app.post('/api/auth/login', async (req, res) => {
  try {
    const { identifier, password } = req.body; // identifier can be username or email
    if (!identifier || !password) {
      return res.status(400).json({ error: 'identifier and password are required' });
    }

    const normalized = String(identifier).trim().toLowerCase();
    const user = await User.findOne({
      $or: [{ username: normalized }, { email: normalized }]
    });

    if (!user || !verifyPassword(String(password), user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = signToken(user._id);
    return res.json({ message: 'Signed in', token, user });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Get signed-in user profile, balance, and single-bet status
app.get('/api/me', requireAuth, async (req, res) => {
  return res.json({ user: req.user });
});

// Placeholder single-bet endpoint (one bet per user, deducts stake from balance atomically)
app.post('/api/bet', requireAuth, async (req, res) => {
  try {
    const stake = Number(req.body.stake);
    const pick = req.body.pick ? String(req.body.pick) : 'DEFAULT_PICK';

    if (!Number.isFinite(stake) || stake <= 0) {
      return res.status(400).json({ error: 'stake must be a positive number' });
    }

    const updatedUser = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        hasPlacedBet: false,
        balance: { $gte: stake }
      },
      {
        $set: {
          hasPlacedBet: true,
          bet: {
            pick,
            stake,
            placedAt: new Date()
          }
        },
        $inc: {
          balance: -stake
        }
      },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(409).json({
        error: 'Bet rejected: you may have already used your single bet or have insufficient balance'
      });
    }

    return res.status(201).json({ message: 'Single bet placed', user: updatedUser });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    app.listen(PORT, () => console.log(`API listening on port ${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });

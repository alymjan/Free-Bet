const { User, STARTING_BALANCE } = require('../models');
const { hashPassword, verifyPassword, signToken } = require('../auth');

const MAX_PASSWORD_LENGTH = 128;

exports.register = async (req, res) => {
  const { username, email, password } = req.body || {};
  const pwd = String(password || '');
  if (!username || !email || pwd.length < 6 || pwd.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({
      error: `username, email, and password (${6}-${MAX_PASSWORD_LENGTH} chars) are required`
    });
  }

  try {
    const user = await User.create({
      username: String(username),
      email: String(email),
      passwordHash: await hashPassword(pwd),
      balance: STARTING_BALANCE
      // role is never taken from the request body: new accounts are always "user"
    });
    return res.status(201).json({ message: 'Account created', token: signToken(user._id), user });
  } catch (err) {
    // The unique indexes on username/email are the real duplicate check,
    // so two simultaneous sign-ups can't both succeed.
    if (err.code === 11000) {
      return res.status(409).json({ error: 'Username or email is already taken' });
    }
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: err.message });
    }
    console.error('register failed:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

exports.login = async (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password || String(password).length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ error: 'identifier and password are required' });
  }

  try {
    const normalized = String(identifier).trim().toLowerCase();
    const user = await User.findOne({ $or: [{ username: normalized }, { email: normalized }] });
    if (!user || !(await verifyPassword(String(password), user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    return res.json({ message: 'Signed in', token: signToken(user._id), user });
  } catch (err) {
    console.error('login failed:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

exports.me = async (req, res) => res.json({ user: req.user });

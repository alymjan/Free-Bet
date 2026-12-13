const mongoose = require('mongoose');
const { Schema } = mongoose;

const STARTING_BALANCE = Number(process.env.STARTING_BALANCE || 1000);
const DAILY_WAGER_LIMIT = Number(process.env.DAILY_WAGER_LIMIT || STARTING_BALANCE);

// 1. User: credentials, role, virtual bankroll and harm-reduction metrics
const userSchema = new Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    balance: { type: Number, required: true, default: STARTING_BALANCE, min: 0 },

    // Original "single bet" demo flow (POST /api/bet), kept so the current frontend works
    hasPlacedBet: { type: Boolean, default: false },
    bet: {
      pick: { type: String, default: null },
      stake: { type: Number, default: 0 },
      placedAt: { type: Date, default: null }
    },

    harmReduction: {
      totalStaked: { type: Number, default: 0 },
      netVirtualLoss: { type: Number, default: 0 },
      dailyWagerLimit: { type: Number, default: DAILY_WAGER_LIMIT }
    }
  },
  { timestamps: true }
);

// Never send password hashes to clients
userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    return ret;
  }
});

// 2. Fixture: a match users can wager on, with decimal odds
const fixtureSchema = new Schema(
  {
    homeTeam: { type: String, required: true, trim: true },
    awayTeam: { type: String, required: true, trim: true },
    sport: { type: String, default: 'NFL' },
    startsAt: { type: Date, default: null },
    odds: {
      homeDecimal: { type: Number, required: true, min: 1.01 },
      awayDecimal: { type: Number, required: true, min: 1.01 }
    },
    status: {
      type: String,
      enum: ['OPEN', 'LOCKED', 'SETTLED'],
      default: 'OPEN',
      index: true
    },
    winner: {
      type: String,
      enum: ['HOME', 'AWAY', 'PUSH', null],
      default: null
    },
    settledAt: { type: Date, default: null }
  },
  { timestamps: true }
);

// 3. Wager: one transactional bet record
const wagerSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    fixtureId: { type: Schema.Types.ObjectId, ref: 'Fixture', required: true },
    selection: { type: String, enum: ['HOME', 'AWAY'], required: true },
    stake: { type: Number, required: true, min: 1 },
    oddsTaken: { type: Number, required: true },
    potentialPayout: { type: Number, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'WON', 'LOST', 'REFUNDED'],
      default: 'PENDING'
    }
  },
  { timestamps: true }
);

// Settlement scans and per-user history
wagerSchema.index({ fixtureId: 1, status: 1 });
wagerSchema.index({ userId: 1, createdAt: -1 });

module.exports = {
  STARTING_BALANCE,
  User: mongoose.model('User', userSchema),
  Fixture: mongoose.model('Fixture', fixtureSchema),
  Wager: mongoose.model('Wager', wagerSchema)
};

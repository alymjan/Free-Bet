const mongoose = require('mongoose');
const { User, Fixture, Wager } = require('../models');

const DAY_MS = 24 * 60 * 60 * 1000;

class WagerError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// POST /api/wagers { fixtureId, selection: HOME|AWAY, stake }
// The user always comes from the token, never from the request body.
// Everything happens in one multi-document transaction, so concurrent requests
// can never overdraw a balance or slip past the daily wager limit: they all
// update the same user document, MongoDB detects the write conflict, and
// withTransaction() retries the loser against fresh data.
exports.placeWager = async (req, res) => {
  const { fixtureId, selection } = req.body || {};
  const stake = Number(req.body?.stake);

  if (
    !mongoose.isValidObjectId(fixtureId) ||
    !['HOME', 'AWAY'].includes(selection) ||
    !Number.isFinite(stake) ||
    stake < 1
  ) {
    return res.status(400).json({
      error: 'fixtureId, selection (HOME or AWAY) and stake (>= 1) are required'
    });
  }

  const userId = req.user._id;
  const session = await mongoose.startSession();
  let createdWager = null;
  let remainingBalance = null;

  try {
    await session.withTransaction(async () => {
      const fixture = await Fixture.findOne({ _id: fixtureId, status: 'OPEN' }).session(session);
      if (!fixture) {
        throw new WagerError('FIXTURE_UNAVAILABLE', 409, 'Fixture is not open for wagers');
      }

      // Harm reduction: cap how much a user can stake in a rolling 24 hours
      const user = await User.findById(userId).session(session);
      const [{ total = 0 } = {}] = await Wager.aggregate([
        { $match: { userId: user._id, createdAt: { $gte: new Date(Date.now() - DAY_MS) } } },
        { $group: { _id: null, total: { $sum: '$stake' } } }
      ]).session(session);
      if (total + stake > user.harmReduction.dailyWagerLimit) {
        throw new WagerError(
          'DAILY_LIMIT_REACHED',
          429,
          `Daily wager limit of ${user.harmReduction.dailyWagerLimit} reached (staked ${total} in the last 24h)`
        );
      }

      const updatedUser = await User.findOneAndUpdate(
        { _id: userId, balance: { $gte: stake } },
        { $inc: { balance: -stake, 'harmReduction.totalStaked': stake } },
        { new: true, session }
      );
      if (!updatedUser) {
        throw new WagerError('INSUFFICIENT_BALANCE', 400, 'Insufficient virtual balance');
      }

      const oddsTaken = selection === 'HOME' ? fixture.odds.homeDecimal : fixture.odds.awayDecimal;
      const [wager] = await Wager.create(
        [
          {
            userId,
            fixtureId,
            selection,
            stake,
            oddsTaken,
            potentialPayout: Number((stake * oddsTaken).toFixed(2))
          }
        ],
        { session }
      );

      createdWager = wager;
      remainingBalance = updatedUser.balance;
    });

    return res.status(201).json({ message: 'Wager placed', remainingBalance, wager: createdWager });
  } catch (err) {
    if (err instanceof WagerError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    console.error('place wager failed:', err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    await session.endSession();
  }
};

// GET /api/wagers/me - the signed-in user's wager history
exports.myWagers = async (req, res) => {
  const wagers = await Wager.find({ userId: req.user._id })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('fixtureId', 'homeTeam awayTeam status winner');
  return res.json({ balance: req.user.balance, wagerCount: wagers.length, wagers });
};

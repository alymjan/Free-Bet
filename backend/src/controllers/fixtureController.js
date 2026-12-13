const mongoose = require('mongoose');
const { User, Fixture, Wager } = require('../models');

function badId(id) {
  return !mongoose.isValidObjectId(id);
}

// GET /api/fixtures?status=OPEN  (any signed-in user)
exports.listFixtures = async (req, res) => {
  const filter = {};
  if (['OPEN', 'LOCKED', 'SETTLED'].includes(req.query.status)) {
    filter.status = req.query.status;
  }
  const fixtures = await Fixture.find(filter).sort({ createdAt: -1 }).limit(100);
  return res.json({ fixtures });
};

// POST /api/admin/fixtures  (admin only)
exports.createFixture = async (req, res) => {
  const { homeTeam, awayTeam, sport, startsAt, homeDecimal, awayDecimal } = req.body || {};
  try {
    const fixture = await Fixture.create({
      homeTeam,
      awayTeam,
      sport,
      startsAt: startsAt ? new Date(startsAt) : null,
      odds: { homeDecimal: Number(homeDecimal), awayDecimal: Number(awayDecimal) }
    });
    return res.status(201).json({ fixture });
  } catch (err) {
    if (err.name === 'ValidationError' || err.name === 'CastError') {
      return res.status(400).json({ error: err.message });
    }
    console.error('create fixture failed:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// POST /api/admin/fixtures/:id/lock  (admin only) - stop new wagers, e.g. at kick-off
exports.lockFixture = async (req, res) => {
  if (badId(req.params.id)) return res.status(400).json({ error: 'Invalid fixture id' });
  const fixture = await Fixture.findOneAndUpdate(
    { _id: req.params.id, status: 'OPEN' },
    { $set: { status: 'LOCKED' } },
    { new: true }
  );
  if (!fixture) return res.status(409).json({ error: 'Fixture not found or not OPEN' });
  return res.json({ fixture });
};

// POST /api/admin/fixtures/:id/settle { winner: HOME|AWAY|PUSH }  (admin only)
// Marks the fixture settled and pays out every pending wager in ONE transaction:
// either every balance is updated or none is.
exports.settleFixture = async (req, res) => {
  const { winner } = req.body || {};
  if (badId(req.params.id)) return res.status(400).json({ error: 'Invalid fixture id' });
  if (!['HOME', 'AWAY', 'PUSH'].includes(winner)) {
    return res.status(400).json({ error: 'winner must be HOME, AWAY or PUSH' });
  }

  const session = await mongoose.startSession();
  let summary = null;
  try {
    await session.withTransaction(async () => {
      const fixture = await Fixture.findOneAndUpdate(
        { _id: req.params.id, status: { $in: ['OPEN', 'LOCKED'] } },
        { $set: { status: 'SETTLED', winner, settledAt: new Date() } },
        { new: true, session }
      );
      if (!fixture) throw new Error('FIXTURE_NOT_SETTLEABLE');

      const wagers = await Wager.find({ fixtureId: fixture._id, status: 'PENDING' }).session(session);
      const wagerOps = [];
      const userOps = [];
      summary = { fixture, won: 0, lost: 0, refunded: 0, paidOut: 0 };

      for (const w of wagers) {
        if (winner === 'PUSH') {
          wagerOps.push({ updateOne: { filter: { _id: w._id }, update: { $set: { status: 'REFUNDED' } } } });
          userOps.push({ updateOne: { filter: { _id: w.userId }, update: { $inc: { balance: w.stake } } } });
          summary.refunded += 1;
        } else if (w.selection === winner) {
          wagerOps.push({ updateOne: { filter: { _id: w._id }, update: { $set: { status: 'WON' } } } });
          userOps.push({
            updateOne: {
              filter: { _id: w.userId },
              update: {
                $inc: {
                  balance: w.potentialPayout,
                  'harmReduction.netVirtualLoss': -(w.potentialPayout - w.stake)
                }
              }
            }
          });
          summary.won += 1;
          summary.paidOut += w.potentialPayout;
        } else {
          wagerOps.push({ updateOne: { filter: { _id: w._id }, update: { $set: { status: 'LOST' } } } });
          userOps.push({
            updateOne: {
              filter: { _id: w.userId },
              update: { $inc: { 'harmReduction.netVirtualLoss': w.stake } }
            }
          });
          summary.lost += 1;
        }
      }

      if (wagerOps.length) {
        await Wager.bulkWrite(wagerOps, { session });
        await User.bulkWrite(userOps, { session });
      }
    });

    return res.json({ message: 'Fixture settled', ...summary });
  } catch (err) {
    if (err.message === 'FIXTURE_NOT_SETTLEABLE') {
      return res.status(409).json({ error: 'Fixture not found or already settled' });
    }
    console.error('settle failed:', err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    await session.endSession();
  }
};

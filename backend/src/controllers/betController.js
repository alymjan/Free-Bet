const { User } = require('../models');

// Original "single bet" demo used by the current frontend: one bet per user,
// stake deducted atomically in a single conditional update.
exports.placeSingleBet = async (req, res) => {
  const stake = Number(req.body?.stake);
  const pick = req.body?.pick ? String(req.body.pick).slice(0, 100) : 'DEFAULT_PICK';

  if (!Number.isFinite(stake) || stake <= 0) {
    return res.status(400).json({ error: 'stake must be a positive number' });
  }

  try {
    const updatedUser = await User.findOneAndUpdate(
      { _id: req.user._id, hasPlacedBet: false, balance: { $gte: stake } },
      {
        $set: { hasPlacedBet: true, bet: { pick, stake, placedAt: new Date() } },
        $inc: { balance: -stake, 'harmReduction.totalStaked': stake }
      },
      { new: true }
    );

    if (!updatedUser) {
      // Work out which condition failed so the client can tell the cases apart
      const current = await User.findById(req.user._id);
      if (current?.hasPlacedBet) {
        return res.status(409).json({ error: 'Bet rejected: you have already used your single bet' });
      }
      return res.status(400).json({ error: 'Bet rejected: insufficient balance' });
    }

    return res.status(201).json({ message: 'Single bet placed', user: updatedUser });
  } catch (err) {
    console.error('single bet failed:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

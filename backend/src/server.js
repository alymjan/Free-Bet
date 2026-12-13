const mongoose = require('mongoose');
const app = require('./app');
const { ensureAdmin } = require('./auth');

const PORT = Number(process.env.PORT || 3000);
const MONGO_URI =
  process.env.MONGO_URI || 'mongodb://localhost:27017/free_bet_v2?replicaSet=rs0';

async function start() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');

  // Make sure unique indexes exist before taking traffic, so duplicate
  // usernames/emails are rejected even on a brand-new database.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await ensureAdmin();

  const server = app.listen(PORT, () => console.log(`API listening on port ${PORT}`));

  // Kubernetes sends SIGTERM before killing a pod: finish in-flight requests first
  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => {
      mongoose.connection.close(false).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('Startup failed:', err);
  process.exit(1);
});

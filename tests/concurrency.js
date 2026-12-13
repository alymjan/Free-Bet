// Fires many simultaneous wagers from one user at the replicated API and checks
// that the MongoDB transactions never let the balance go negative.
//
// With a starting balance of 1000 and 10 parallel stakes of 300, exactly 3
// wagers can succeed and the final balance must be 100. The requests are spread
// across all transaction-api replicas by the Service, so this also shows that
// correctness doesn't depend on which pod handles a request.
//
// Usage:
//   API_URL=http://<node-ip>:30080/api ADMIN_USERNAME=... ADMIN_PASSWORD=... node tests/concurrency.js

const { API_URL, call, check, requireAdminEnv, newUser, finish } = require('./lib');

const PARALLEL = Number(process.env.PARALLEL || 10);
const STAKE = Number(process.env.STAKE || 300);

async function run() {
  const admin = requireAdminEnv();
  console.log(`Target: ${API_URL}\n`);

  const login = await call('POST', '/auth/login', {
    body: { identifier: admin.username, password: admin.password }
  });
  if (login.status !== 200) throw new Error(`admin login failed: ${login.status}`);

  const fixture = await call('POST', '/admin/fixtures', {
    token: login.data.token,
    body: { homeTeam: 'Concurrency FC', awayTeam: 'Race Condition United', homeDecimal: 2, awayDecimal: 2 }
  });
  const fixtureId = fixture.data.fixture._id;

  const player = await newUser('racer');
  const start = player.user.balance;
  const expectedWins = Math.min(PARALLEL, Math.floor(start / STAKE));
  console.log(`Player ${player.username} starts with ${start}.`);
  console.log(`Firing ${PARALLEL} simultaneous wagers of ${STAKE}...\n`);

  const results = await Promise.all(
    Array.from({ length: PARALLEL }, () =>
      call('POST', '/wagers', { token: player.token, body: { fixtureId, selection: 'HOME', stake: STAKE } })
    )
  );

  const ok = results.filter((r) => r.status === 201).length;
  const byStatus = results.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  console.log('Responses by status:', byStatus);

  const state = await call('GET', '/wagers/me', { token: player.token });
  console.log(`Final balance: ${state.data.balance}, wagers recorded: ${state.data.wagerCount}\n`);

  check(`exactly ${expectedWins} wagers succeeded`, ok === expectedWins, `${ok}`);
  check('no 500 errors', !byStatus[500], JSON.stringify(byStatus));
  check(`wagers recorded = ${expectedWins}`, state.data.wagerCount === expectedWins, `${state.data.wagerCount}`);
  check(
    `final balance = ${start - expectedWins * STAKE}`,
    state.data.balance === start - expectedWins * STAKE,
    `${state.data.balance}`
  );
  check('balance never negative', state.data.balance >= 0, `${state.data.balance}`);

  finish();
}

run().catch((err) => {
  console.error('Test run crashed:', err.message);
  process.exit(1);
});

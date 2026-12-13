// End-to-end test of the full flow through the single external entry point
// (frontend nginx NodePort -> transaction-api -> MongoDB).
//
// Usage:
//   API_URL=http://<node-ip>:30080/api ADMIN_USERNAME=... ADMIN_PASSWORD=... node tests/e2e.js

const { API_URL, call, check, requireAdminEnv, newUser, finish } = require('./lib');

async function run() {
  const admin = requireAdminEnv();
  console.log(`Target: ${API_URL}\n`);

  console.log('1. Health and readiness');
  let r = await call('GET', '/health');
  check('GET /health returns 200', r.status === 200, JSON.stringify(r.data));
  r = await call('GET', '/ready');
  check('GET /ready returns 200 (connected to MongoDB)', r.status === 200, JSON.stringify(r.data));

  console.log('\n2. Authentication');
  const player = await newUser('player');
  check('register returns a token', Boolean(player.token));
  const startBalance = player.user.balance;
  check('new account has a starting balance', startBalance > 0, String(startBalance));

  r = await call('POST', '/auth/register', {
    body: { username: player.username, email: `other_${player.username}@example.com`, password: 'password123' }
  });
  check('duplicate username is rejected with 409', r.status === 409, `${r.status}`);

  r = await call('POST', '/auth/login', { body: { identifier: player.username, password: 'wrong-password' } });
  check('wrong password is rejected with 401', r.status === 401, `${r.status}`);

  r = await call('POST', '/auth/login', { body: { identifier: player.username, password: 'password123' } });
  check('login returns a token', r.status === 200 && Boolean(r.data.token), `${r.status}`);

  r = await call('GET', '/me');
  check('/me without a token is rejected with 401', r.status === 401, `${r.status}`);

  console.log('\n3. Authorization');
  r = await call('POST', '/admin/fixtures', {
    token: player.token,
    body: { homeTeam: 'A', awayTeam: 'B', homeDecimal: 2, awayDecimal: 2 }
  });
  check('regular user cannot create fixtures (403)', r.status === 403, `${r.status}`);

  r = await call('POST', '/auth/login', { body: { identifier: admin.username, password: admin.password } });
  check('admin can sign in', r.status === 200, `${r.status} ${JSON.stringify(r.data)}`);
  const adminToken = r.data.token;

  r = await call('POST', '/admin/fixtures', {
    token: adminToken,
    body: {
      homeTeam: 'Philadelphia Eagles',
      awayTeam: 'Dallas Cowboys',
      sport: 'NFL',
      homeDecimal: 1.85,
      awayDecimal: 2.05
    }
  });
  check('admin creates a fixture (201)', r.status === 201, `${r.status} ${JSON.stringify(r.data)}`);
  const fixtureId = r.data.fixture?._id;

  console.log('\n4. Wagers');
  r = await call('GET', '/fixtures?status=OPEN', { token: player.token });
  check(
    'new fixture is listed as OPEN',
    r.status === 200 && r.data.fixtures?.some((f) => f._id === fixtureId),
    `${r.status}`
  );

  r = await call('POST', '/wagers', {
    token: player.token,
    body: { fixtureId, selection: 'HOME', stake: 100 }
  });
  check('wager on HOME for 100 accepted (201)', r.status === 201, `${r.status} ${JSON.stringify(r.data)}`);
  check('balance reduced by the stake', r.data.remainingBalance === startBalance - 100, `${r.data.remainingBalance}`);
  check('payout uses odds taken (100 x 1.85 = 185)', r.data.wager?.potentialPayout === 185, `${r.data.wager?.potentialPayout}`);

  r = await call('POST', '/wagers', {
    token: player.token,
    body: { fixtureId, selection: 'AWAY', stake: startBalance * 10 }
  });
  check('stake above balance or daily limit is rejected', [400, 429].includes(r.status), `${r.status}`);

  r = await call('POST', '/wagers', { token: player.token, body: { fixtureId, selection: 'DRAW', stake: 10 } });
  check('invalid selection is rejected (400)', r.status === 400, `${r.status}`);

  console.log('\n5. Settlement');
  r = await call('POST', `/admin/fixtures/${fixtureId}/lock`, { token: adminToken });
  check('admin locks the fixture', r.status === 200, `${r.status}`);

  r = await call('POST', '/wagers', { token: player.token, body: { fixtureId, selection: 'HOME', stake: 10 } });
  check('wagers on a locked fixture are rejected (409)', r.status === 409, `${r.status}`);

  r = await call('POST', `/admin/fixtures/${fixtureId}/settle`, { token: adminToken, body: { winner: 'HOME' } });
  check('admin settles the fixture with HOME winning', r.status === 200 && r.data.won === 1, `${r.status} ${JSON.stringify(r.data)}`);

  r = await call('POST', `/admin/fixtures/${fixtureId}/settle`, { token: adminToken, body: { winner: 'AWAY' } });
  check('settling twice is rejected (409)', r.status === 409, `${r.status}`);

  r = await call('GET', '/wagers/me', { token: player.token });
  check('wager history shows the wager as WON', r.data.wagers?.[0]?.status === 'WON', JSON.stringify(r.data.wagers?.[0]));
  check(
    'balance = start - 100 + 185',
    r.data.balance === startBalance - 100 + 185,
    `${r.data.balance}`
  );

  finish();
}

run().catch((err) => {
  console.error('Test run crashed:', err.message);
  process.exit(1);
});

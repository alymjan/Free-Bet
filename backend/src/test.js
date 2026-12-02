const BASE = 'http://localhost:3000/api';

async function run() {
  const unique = Date.now();
  console.log('1. Registering user...');
  const regRes = await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: `player_${unique}`,
      email: `player_${unique}@example.com`,
      password: 'password123'
    })
  });
  const regData = await regRes.json();
  console.log('Register:', regRes.status, regData.user?.username, 'Balance:', regData.user?.balance);

  console.log('2. Signing in...');
  const loginRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: `player_${unique}`,
      password: 'password123'
    })
  });
  const { token } = await loginRes.json();
  console.log('Login:', loginRes.status, 'Token received:', Boolean(token));

  console.log('3. Placing single bet (stake: 250)...');
  const bet1Res = await fetch(`${BASE}/bet`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ pick: 'TBD', stake: 250 })
  });
  const bet1Data = await bet1Res.json();
  console.log('First bet:', bet1Res.status, 'New balance:', bet1Data.user?.balance, 'hasPlacedBet:', bet1Data.user?.hasPlacedBet);

  console.log('4. Attempting second bet (should fail with 409)...');
  const bet2Res = await fetch(`${BASE}/bet`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ pick: 'TBD', stake: 100 })
  });
  const bet2Data = await bet2Res.json();
  console.log('Second bet:', bet2Res.status, bet2Data.error);
}

run().catch(console.error);

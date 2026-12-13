// Shared helpers for the end-to-end and concurrency tests (Node 20+, no dependencies).

const API_URL = (process.env.API_URL || 'http://localhost:30080/api').replace(/\/$/, '');

let failures = 0;

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: res.status, data };
}

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}${detail ? `  -> ${detail}` : ''}`);
  }
}

function requireAdminEnv() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    console.error('Set ADMIN_USERNAME and ADMIN_PASSWORD (same values as the free-bet-secrets Secret).');
    process.exit(2);
  }
  return { username, password };
}

async function newUser(prefix = 'player') {
  const unique = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const username = `${prefix}_${unique}`;
  const { status, data } = await call('POST', '/auth/register', {
    body: { username, email: `${username}@example.com`, password: 'password123' }
  });
  if (status !== 201) throw new Error(`register failed: ${status} ${JSON.stringify(data)}`);
  return { username, token: data.token, user: data.user };
}

function finish() {
  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

module.exports = { API_URL, call, check, requireAdminEnv, newUser, finish };

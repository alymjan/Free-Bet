import { useEffect, useState } from 'react';
import './App.css';

const API_BASE = 'http://localhost:3000/api';
const TOKEN_STORAGE_KEY = 'free_bet_session_token';

function extractUser(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.user && typeof data.user === 'object') return data.user;
  return data;
}

function App() {
  const [view, setView] = useState('landing'); // 'landing' | 'auth' | 'dashboard'
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '');

  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [stake, setStake] = useState('50');
  const [pick, setPick] = useState('Team A');

  const [user, setUser] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);

  async function fetchCurrentUser(authToken) {
    if (!authToken) return;
    setLoading(true);
    setErrorMessage('');
    try {
      const res = await fetch(`${API_BASE}/me`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken('');
        setUser(null);
        setView('landing');
        return;
      }
      setUser(extractUser(data));
      setView('dashboard');
    } catch {
      setErrorMessage('Could not reach the backend API at http://localhost:3000/api.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token) {
      fetchCurrentUser(token);
    }
  }, []);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setErrorMessage('');
    setStatusMessage('');

    const endpoint = mode === 'register' ? '/auth/register' : '/auth/login';
    const payload =
      mode === 'register'
        ? { username: username.trim(), email: email.trim(), password }
        : { identifier: identifier.trim(), password };

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMessage(data.error || data.message || `Request failed (${res.status})`);
        return;
      }

      const nextToken = data.token || '';
      if (nextToken) {
        localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
        setToken(nextToken);
      }

      const resolvedUser = extractUser(data);
      if (resolvedUser && (resolvedUser.username || resolvedUser.email || resolvedUser.balance !== undefined)) {
        setUser(resolvedUser);
        setView('dashboard');
      } else if (nextToken) {
        await fetchCurrentUser(nextToken);
      } else {
        setView('dashboard');
      }

      setPassword('');
      setStatusMessage(mode === 'register' ? 'Account created.' : 'Signed in.');
    } catch {
      setErrorMessage('Network error talking to transaction-api on port 3000.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePlaceBet(e) {
    e.preventDefault();
    if (!token) {
      setErrorMessage('Sign in first to place a bet.');
      setView('auth');
      return;
    }

    setLoading(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const res = await fetch(`${API_BASE}/bet`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          stake: Number(stake),
          pick,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErrorMessage(data.error || data.message || `Bet failed (${res.status})`);
        if (res.status === 409 && user) {
          setUser({ ...user, hasPlacedBet: true });
        }
        return;
      }

      const updatedUser = extractUser(data);
      if (updatedUser && updatedUser.balance !== undefined) {
        setUser(updatedUser);
      } else {
        await fetchCurrentUser(token);
      }
      setStatusMessage('Single bet placed successfully.');
    } catch {
      setErrorMessage('Network error while placing bet.');
    } finally {
      setLoading(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken('');
    setUser(null);
    setStatusMessage('Signed out.');
    setErrorMessage('');
    setView('landing');
  }

  const balance = user?.balance ?? 0;
  const hasPlacedBet = Boolean(user?.hasPlacedBet);

  return (
    <main style={{ maxWidth: 640, margin: '48px auto', padding: '0 20px', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 style={{ margin: 0 }}>Free-Bet</h1>
        <nav style={{ display: 'flex', gap: 12 }}>
          <button type="button" onClick={() => setView('landing')}>Landing</button>
          {!token ? (
            <button type="button" onClick={() => setView('auth')}>Sign In / Register</button>
          ) : (
            <>
              <button type="button" onClick={() => setView('dashboard')}>Dashboard</button>
              <button type="button" onClick={handleLogout}>Sign Out</button>
            </>
          )}
        </nav>
      </header>

      {statusMessage && (
        <p style={{ padding: 12, background: '#e8f5e9', color: '#1b5e20', borderRadius: 6 }}>
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p style={{ padding: 12, background: '#ffebee', color: '#b71c1c', borderRadius: 6 }}>
          {errorMessage}
        </p>
      )}

      {view === 'landing' && (
        <section style={{ border: '1px solid #ddd', borderRadius: 8, padding: 24 }}>
          <h2>Simulated Single-Bet Arena</h2>
          <p>
            Free-to-play virtual currency betting built for local Docker testing and multi-node Kubernetes deployment.
          </p>
          <ul>
            <li>Full credentials with salted/hashed passwords and session tokens</li>
            <li>Atomic single-bet enforcement (one bet per user, 409 Conflict on duplicates)</li>
            <li>Live balance tracking backed by MongoDB replica set (rs0)</li>
          </ul>
          <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setView('auth');
              }}
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setView('auth');
              }}
            >
              Sign In
            </button>
          </div>
        </section>
      )}

      {view === 'auth' && (
        <section style={{ border: '1px solid #ddd', borderRadius: 8, padding: 24 }}>
          <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMessage('');
              }}
              disabled={mode === 'login'}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMessage('');
              }}
              disabled={mode === 'register'}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} style={{ display: 'grid', gap: 12 }}>
            {mode === 'login' ? (
              <label style={{ display: 'grid', gap: 4 }}>
                <span>Username or Email</span>
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  placeholder="alymjan or user@example.com"
                />
              </label>
            ) : (
              <>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span>Username</span>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    placeholder="alymjan"
                  />
                </label>

                <label style={{ display: 'grid', gap: 4 }}>
                  <span>Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="user@example.com"
                  />
                </label>
              </>
            )}

            <label style={{ display: 'grid', gap: 4 }}>
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••"
              />
            </label>

            <button type="submit" disabled={loading}>
              {loading ? 'Submitting...' : mode === 'register' ? 'Register' : 'Sign In'}
            </button>
          </form>
        </section>
      )}

      {view === 'dashboard' && (
        <section style={{ border: '1px solid #ddd', borderRadius: 8, padding: 24 }}>
          <h2>Account &amp; Single Bet</h2>
          <p>
            <strong>User:</strong> {user?.username || 'Authenticated User'}{' '}
            {user?.email ? `(${user.email})` : ''}
          </p>
          <p>
            <strong>Balance:</strong> {balance}
          </p>
          <p>
            <strong>Bet Status:</strong> {hasPlacedBet ? 'Single bet already placed' : 'Eligible (0 / 1 bets placed)'}
          </p>
          {user?.bet?.pick && (
            <p>
              <strong>Recorded Bet:</strong> {user.bet.pick} (Stake: {user.bet.stake})
            </p>
          )}

          <form onSubmit={handlePlaceBet} style={{ display: 'grid', gap: 12, marginTop: 16 }}>
            <label style={{ display: 'grid', gap: 4 }}>
              <span>Pick</span>
              <select
                value={pick}
                onChange={(e) => setPick(e.target.value)}
                disabled={hasPlacedBet || loading}
              >
                <option value="Team A">Team A</option>
                <option value="Team B">Team B</option>
              </select>
            </label>

            <label style={{ display: 'grid', gap: 4 }}>
              <span>Stake</span>
              <input
                type="number"
                min="1"
                step="1"
                value={stake}
                onChange={(e) => setStake(e.target.value)}
                disabled={hasPlacedBet || loading}
                required
              />
            </label>

            <button type="submit" disabled={hasPlacedBet || loading}>
              {hasPlacedBet ? 'Bet Locked (Single Bet Used)' : loading ? 'Placing Bet...' : 'Place Single Bet'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}

export default App;
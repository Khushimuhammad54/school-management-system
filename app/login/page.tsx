'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Portal = 'admin' | 'teacher' | 'student';

const PORTALS: { id: Portal; label: string; hint: string }[] = [
  { id: 'admin', label: 'Administrator', hint: 'Selected portal: Administrator' },
  { id: 'teacher', label: 'Teacher', hint: 'Selected portal: Teacher' },
  { id: 'student', label: 'Student / Parent Panel', hint: 'Selected portal: Student / Parent Panel' },
];

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [portal, setPortal] = useState<Portal | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const setupRes = await fetch('/api/auth/setup');
        const setupData = await setupRes.json();
        if (!cancelled && setupData && setupData.hasAdmin === false) {
          router.replace('/setup');
          return;
        }
        const meRes = await fetch('/api/auth/me');
        if (!cancelled && meRes.ok) router.replace('/dashboard');
      } catch {
        // Stay on the login screen if the check fails.
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'Login failed. Please try again.');
        return;
      }
      router.replace('/dashboard');
      router.refresh();
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h1>School Management System</h1>
          <p className="muted" style={{ textAlign: 'center' }}>Loading…</p>
        </div>
      </div>
    );
  }

  const selected = PORTALS.find((p) => p.id === portal);

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1>School Management System</h1>
        <form onSubmit={onSubmit}>
          <label className="label" htmlFor="username">Username</label>
          <input
            id="username"
            className="input"
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <label className="label" htmlFor="password">Password</label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && <div className="error">{error}</div>}
          <div className="btn-row">
            <button className="btn" type="submit" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'Logging in…' : 'Log In'}
            </button>
          </div>
        </form>
        <div className="role-picker">
          {PORTALS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`role-btn${portal === p.id ? ' selected' : ''}`}
              onClick={() => setPortal(p.id)}
              aria-pressed={portal === p.id}
            >
              {p.label}
            </button>
          ))}
        </div>
        {selected && <p className="muted" style={{ textAlign: 'center', marginTop: 10 }}>{selected.hint}</p>}
      </div>
    </div>
  );
}

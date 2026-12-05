'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Portal = 'admin' | 'teacher' | 'student';

interface Person {
  username: string;
  displayName: string;
  role: string;
}

const PORTALS: { id: Portal; label: string }[] = [
  { id: 'admin', label: 'Administrator' },
  { id: 'teacher', label: 'Teacher' },
  { id: 'student', label: 'Student / Parent Panel' },
];

const ROLE_LABELS: Record<string, string> = {
  student: 'Student',
  parent: 'Parent',
  teacher: 'Teacher',
  admin: 'Administrator',
};

/**
 * No-password entry — the three portal buttons open the panels directly.
 * Tapping a portal creates a real session for that identity (POST
 * /api/auth/guest-login), so the dashboard and all APIs work unchanged.
 * The Student / Parent Panel button shows a picker when more than one
 * person can use it. To bring password login back, restore the
 * username/password form here and delete /api/auth/guest-login.
 */
export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [picker, setPicker] = useState<{ portal: Portal; people: Person[] } | null>(null);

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

  async function openPortal(portal: Portal, username?: string) {
    setError('');
    setLoading(true);
    setPicker(null);
    try {
      const res = await fetch('/api/auth/guest-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ portal, username }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not open this panel. Please try again.');
        return;
      }
      if (data.needsPicker) {
        setPicker({ portal, people: data.people });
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

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1>School Management System</h1>
        <p className="muted" style={{ textAlign: 'center' }}>Tap a panel to open it — no login needed.</p>
        {error && <div className="error">{error}</div>}
        <div className="role-picker">
          {PORTALS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="role-btn"
              onClick={() => openPortal(p.id)}
              disabled={loading}
            >
              {p.label}
            </button>
          ))}
        </div>
        {picker && (
          <div style={{ marginTop: 18 }}>
            <p className="muted" style={{ textAlign: 'center' }}>Choose who to open the panel for:</p>
            <div className="btn-row" style={{ flexDirection: 'column' }}>
              {picker.people.map((person) => (
                <button
                  key={person.username}
                  type="button"
                  className="btn"
                  onClick={() => openPortal(picker.portal, person.username)}
                  disabled={loading}
                  style={{ width: '100%' }}
                >
                  {person.displayName} — {ROLE_LABELS[person.role] ?? person.role}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { SessionUser } from '@/lib/auth';
import Assistant from '@/components/Assistant';

// Heavy role panels are code-split so the initial bundle stays small.
// They are built by other agents; the loader accepts either a named or a
// default export.
const AdminPanel = dynamic<{ user: SessionUser }>(
  () => import('@/components/admin/AdminPanel').then((m: any) => m.AdminPanel ?? m.default),
  { loading: () => <div className="card"><p className="muted">Loading…</p></div> }
);
const TeacherPanel = dynamic<{ user: SessionUser }>(
  () => import('@/components/teacher/TeacherPanel').then((m: any) => m.TeacherPanel ?? m.default),
  { loading: () => <div className="card"><p className="muted">Loading…</p></div> }
);
const StudentPanel = dynamic<{ user: SessionUser }>(
  () => import('@/components/student/StudentPanel').then((m: any) => m.StudentPanel ?? m.default),
  { loading: () => <div className="card"><p className="muted">Loading…</p></div> }
);

const ROLE_LABELS: Record<SessionUser['role'], string> = {
  admin: 'Administrator',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
};

export default function DashboardShell({ user }: { user: SessionUser }) {
  const router = useRouter();
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwLoading, setPwLoading] = useState(false);

  async function logout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (newPassword.length < 6) {
      setPwError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    setPwLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPwError(data.error || 'Could not change the password. Please try again.');
        return;
      }
      setPwSuccess('Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      setPwError('Could not reach the server. Please try again.');
    } finally {
      setPwLoading(false);
    }
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <h2>School Management System</h2>
        <div className="role-tag">{ROLE_LABELS[user.role]}</div>
        <button type="button" className="side-link active">Dashboard</button>
        <button type="button" className="side-link" onClick={logout}>Log Out</button>
      </aside>

      <main className="content">
        <div className="topbar">
          <div>
            <h1>{user.displayName || user.username}</h1>
            <span className="badge badge-blue">{ROLE_LABELS[user.role]}</span>
          </div>
          <div className="btn-row" style={{ margin: 0 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowPasswordForm((v) => !v)}
            >
              Change Password
            </button>
            <button type="button" className="btn btn-sm" onClick={logout}>
              Log Out
            </button>
          </div>
        </div>

        {showPasswordForm && (
          <div className="card">
            <h2>Change Password</h2>
            <form onSubmit={changePassword}>
              <label className="label" htmlFor="current-password">Current Password</label>
              <input
                id="current-password"
                className="input"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <label className="label" htmlFor="new-password">New Password</label>
              <input
                id="new-password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={6}
              />
              <label className="label" htmlFor="confirm-password">Confirm New Password</label>
              <input
                id="confirm-password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={6}
              />
              {pwError && <div className="error">{pwError}</div>}
              {pwSuccess && <div className="success">{pwSuccess}</div>}
              <div className="btn-row">
                <button className="btn btn-sm" type="submit" disabled={pwLoading}>
                  {pwLoading ? 'Saving…' : 'Save New Password'}
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  type="button"
                  onClick={() => setShowPasswordForm(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {user.role === 'admin' && <AdminPanel user={user} />}
        {user.role === 'teacher' && <TeacherPanel user={user} />}
        {(user.role === 'student' || user.role === 'parent') && <StudentPanel user={user} />}

        <Assistant user={user} />
      </main>
    </div>
  );
}

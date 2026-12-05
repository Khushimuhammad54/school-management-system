'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

interface LoginUser {
  id: number;
  username: string;
  role: string;
  ref_id: number | null;
  display_name: string;
  phone: string;
  is_active: number;
  teacher_name: string | null;
  student_name: string | null;
}

interface LinkRow {
  id: number;
  parent_user_id: number;
  student_id: number;
  parent_username: string;
  parent_name: string;
  student_name: string;
}

interface Person {
  id: number;
  name: string;
}

function roleLabel(role: string): string {
  if (role === 'admin') return 'Administrator';
  if (role === 'teacher') return 'Teacher';
  if (role === 'parent') return 'Parent';
  return 'Student / Parent Panel';
}

export default function LoginsTab({ user }: { user: SessionUser }) {
  const [users, setUsers] = useState<LoginUser[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [teachers, setTeachers] = useState<Person[]>([]);
  const [students, setStudents] = useState<Person[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('student');
  const [refId, setRefId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');

  const [parentId, setParentId] = useState('');
  const [childId, setChildId] = useState('');
  const [parentUsername, setParentUsername] = useState('');
  const [parentPassword, setParentPassword] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [resetId, setResetId] = useState<number | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [allPw, setAllPw] = useState('');
  const [allPwConfirm, setAllPwConfirm] = useState('');
  const [allPwArmed, setAllPwArmed] = useState(false);
  const [allPwBusy, setAllPwBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [uRes, tRes, sRes] = await Promise.all([
        fetch('/api/logins'),
        fetch('/api/teachers?limit=100'),
        fetch('/api/students?limit=100'),
      ]);
      const uData = await uRes.json();
      if (!uData.ok) throw new Error(uData.error || 'Could not load portal accounts.');
      setUsers(uData.users || []);
      setLinks(uData.links || []);
      const tData = await tRes.json();
      if (tData.ok) setTeachers((tData.rows || []).map((t: Person) => ({ id: t.id, name: t.name })));
      const sData = await sRes.json();
      if (sData.ok) setStudents((sData.rows || []).map((s: Person) => ({ id: s.id, name: s.name })));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load portal accounts.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function postJson(url: string, body: Record<string, unknown>) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  async function createLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await postJson('/api/logins', { username, password, role, refId: refId ? Number(refId) : null, displayName, phone });
      setMsg('Login created successfully.');
      setUsername('');
      setPassword('');
      setDisplayName('');
      setPhone('');
      setRefId('');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create login.');
    }
  }

  async function createParent(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await postJson('/api/logins', {
        username: parentUsername,
        password: parentPassword,
        role: 'parent',
        displayName: parentName,
        phone: parentPhone,
      });
      setMsg('Parent account created. Now link children to it below.');
      setParentUsername('');
      setParentPassword('');
      setParentName('');
      setParentPhone('');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create parent account.');
    }
  }

  async function linkChild(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await postJson('/api/parent?action=link', { parentUserId: Number(parentId), studentId: Number(childId) });
      setMsg('Child linked to parent.');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not link child.');
    }
  }

  async function unlink(id: number, parentUserId: number, studentId: number) {
    if (!window.confirm('Remove this link?')) return;
    setError('');
    try {
      await postJson('/api/parent?action=unlink', { parentUserId, studentId });
      setLinks(links.filter((l) => l.id !== id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove link.');
    }
  }

  async function toggleAccount(u: LoginUser) {
    setError('');
    try {
      await postJson('/api/logins', { action: 'toggle', id: u.id, isActive: !u.is_active });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update account.');
    }
  }

  async function resetPassword(id: number) {
    setError('');
    setMsg('');
    try {
      await postJson('/api/logins', { action: 'reset-password', id, newPassword: resetPw });
      setMsg('Password reset successfully.');
      setResetId(null);
      setResetPw('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reset password.');
    }
  }

  async function resetAllPasswords() {
    setError('');
    setMsg('');
    if (allPw.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (allPw !== allPwConfirm) {
      setError('Passwords do not match.');
      return;
    }
    if (!allPwArmed) {
      setAllPwArmed(true);
      return;
    }
    setAllPwBusy(true);
    try {
      const data = await postJson('/api/admin/reset-all-passwords', {
        password: allPw,
        confirmPassword: allPwConfirm,
      });
      setMsg(`Password reset for ${data.updated} portal account${data.updated === 1 ? '' : 's'}.`);
      setAllPw('');
      setAllPwConfirm('');
      setAllPwArmed(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reset passwords.');
      setAllPwArmed(false);
    } finally {
      setAllPwBusy(false);
    }
  }

  async function deleteAccount(id: number) {
    if (!window.confirm('Delete this login? This cannot be undone.')) return;
    setError('');
    try {
      const res = await fetch(`/api/logins?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not delete login.');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete login.');
    }
  }

  const parents = users.filter((u) => u.role === 'parent');

  return (
    <div>
      <h2>Portal Logins</h2>
      <p className="muted">
        Create logins for teachers and students. Students sign in to the Student / Parent Panel — parents use the
        same panel through their own parent account (see Parent Linking below).
      </p>
      {error && <p className="error">{error}</p>}
      {msg && <p className="success">{msg}</p>}

      <div className="card">
        <h3>Create a Login</h3>
        <form onSubmit={createLogin}>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="lg-username">Username</label>
              <input id="lg-username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="lg-password">Password (min 6 characters)</label>
              <input id="lg-password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          </div>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="lg-role">Role</label>
              <select id="lg-role" className="select" value={role} onChange={(e) => { setRole(e.target.value); setRefId(''); }}>
                <option value="student">Student / Parent Panel</option>
                <option value="teacher">Teacher</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            {role === 'teacher' && (
              <div>
                <label className="label" htmlFor="lg-ref">Teacher</label>
                <select id="lg-ref" className="select" value={refId} onChange={(e) => setRefId(e.target.value)} required>
                  <option value="">Select teacher…</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}
            {role === 'student' && (
              <div>
                <label className="label" htmlFor="lg-ref">Student</label>
                <select id="lg-ref" className="select" value={refId} onChange={(e) => setRefId(e.target.value)} required>
                  <option value="">Select student…</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="label" htmlFor="lg-display">Display Name</label>
              <input id="lg-display" className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Optional" />
            </div>
            <div>
              <label className="label" htmlFor="lg-phone">Phone</label>
              <input id="lg-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Optional" />
            </div>
          </div>
          <div className="btn-row">
            <button className="btn" type="submit">Create Login</button>
          </div>
        </form>
      </div>

      <div className="card">
        <h3>Portal Accounts</h3>
        {users.length === 0 ? (
          <p className="muted">No portal accounts yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Linked To</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.username}</td>
                    <td>{roleLabel(u.role)}</td>
                    <td>{u.teacher_name || u.student_name || u.display_name || '—'}</td>
                    <td>{u.phone || '—'}</td>
                    <td>
                      <span className={`badge ${u.is_active ? 'badge-green' : 'badge-grey'}`}>
                        {u.is_active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <div className="btn-row" style={{ margin: 0 }}>
                        <button className="btn btn-sm btn-secondary" type="button" onClick={() => toggleAccount(u)}>
                          {u.is_active ? 'Disable' : 'Enable'}
                        </button>
                        <button className="btn btn-sm btn-secondary" type="button" onClick={() => setResetId(resetId === u.id ? null : u.id)}>
                          Reset Password
                        </button>
                        {u.id !== user.id && (
                          <button className="btn btn-sm btn-danger" type="button" onClick={() => deleteAccount(u.id)}>
                            Delete
                          </button>
                        )}
                      </div>
                      {resetId === u.id && (
                        <form
                          onSubmit={(e) => { e.preventDefault(); resetPassword(u.id); }}
                          style={{ marginTop: 8, display: 'flex', gap: 8 }}
                        >
                          <input
                            className="input"
                            type="password"
                            placeholder="New password (min 6 characters)"
                            value={resetPw}
                            onChange={(e) => setResetPw(e.target.value)}
                            required
                          />
                          <button className="btn btn-sm" type="submit">Save</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ borderColor: '#dc2626' }}>
        <h3>Reset All Passwords</h3>
        <p className="muted">
          Set one shared password for every portal account (Administrator, Teacher and Student / Parent Panel).
          Everyone will sign in with this password from now on. Accounts already signed in stay signed in until
          they log out. This cannot be undone — make sure you share the new password with everyone who needs it.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resetAllPasswords();
          }}
        >
          <div className="form-row">
            <div>
              <label className="label" htmlFor="ra-password">New Password (min 6 characters)</label>
              <input
                id="ra-password"
                className="input"
                type="password"
                value={allPw}
                onChange={(e) => {
                  setAllPw(e.target.value);
                  setAllPwArmed(false);
                }}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="ra-confirm">Confirm New Password</label>
              <input
                id="ra-confirm"
                className="input"
                type="password"
                value={allPwConfirm}
                onChange={(e) => {
                  setAllPwConfirm(e.target.value);
                  setAllPwArmed(false);
                }}
                required
              />
            </div>
          </div>
          <div className="btn-row">
            <button className="btn btn-danger" type="submit" disabled={allPwBusy}>
              {allPwBusy ? 'Resetting…' : allPwArmed ? 'Click Again to Confirm Reset' : 'Reset All Passwords'}
            </button>
            {allPwArmed && (
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => setAllPwArmed(false)}
                disabled={allPwBusy}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="card">
        <h3>Parent Linking</h3>
        <p className="muted">
          One parent login can link multiple children (a child can link to both parents). The parent signs in with
          their own username and password and sees a summary card for each linked child.
        </p>
        <form onSubmit={createParent}>
          <h3>Create Parent Account</h3>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="pg-username">Username</label>
              <input id="pg-username" className="input" value={parentUsername} onChange={(e) => setParentUsername(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="pg-password">Password (min 6 characters)</label>
              <input id="pg-password" className="input" type="password" value={parentPassword} onChange={(e) => setParentPassword(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="pg-name">Parent Name</label>
              <input id="pg-name" className="input" value={parentName} onChange={(e) => setParentName(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="pg-phone">Phone</label>
              <input id="pg-phone" className="input" value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} />
            </div>
          </div>
          <div className="btn-row">
            <button className="btn" type="submit">Create Parent Account</button>
          </div>
        </form>
        <hr className="hr" />
        <form onSubmit={linkChild}>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="lk-parent">Parent Account</label>
              <select id="lk-parent" className="select" value={parentId} onChange={(e) => setParentId(e.target.value)} required>
                <option value="">Select parent…</option>
                {parents.map((p) => (
                  <option key={p.id} value={p.id}>{p.display_name || p.username} ({p.username})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="lk-child">Child (Student)</label>
              <select id="lk-child" className="select" value={childId} onChange={(e) => setChildId(e.target.value)} required>
                <option value="">Select student…</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="btn-row">
            <button className="btn" type="submit">Link Child to Parent</button>
          </div>
        </form>
        {links.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Parent</th>
                  <th>Child</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {links.map((l) => (
                  <tr key={l.id}>
                    <td>{l.parent_name || l.parent_username}</td>
                    <td>{l.student_name}</td>
                    <td>
                      <button className="btn btn-sm btn-danger" type="button" onClick={() => unlink(l.id, l.parent_user_id, l.student_id)}>
                        Unlink
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

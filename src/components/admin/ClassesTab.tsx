'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { formatPKR } from '@/lib/utils';

const PAGE_LIMIT = 25;

interface ClassRow {
  id: number;
  name: string;
  section: string;
  monthly_fee: number;
  teacher_id: number | null;
  teacher_name: string | null;
  student_count: number;
}

interface TeacherOption {
  id: number;
  name: string;
  subject: string;
}

const EMPTY_FORM = {
  name: '',
  section: 'A',
  monthly_fee: '',
  teacher_id: '',
};

export default function ClassesTab({ user }: { user: SessionUser }) {
  void user;
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ClassRow | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (p: number) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/classes?page=${p}&limit=${PAGE_LIMIT}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load classes.');
      setClasses(data.rows || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load classes.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTeachers = useCallback(async () => {
    try {
      const res = await fetch('/api/teachers?page=1&limit=100');
      const data = await res.json();
      if (data.ok) setTeachers(data.rows || []);
    } catch {
      // Teacher list is optional for the form; ignore failures here.
    }
  }, []);

  useEffect(() => {
    load(page);
  }, [load, page]);

  useEffect(() => {
    loadTeachers();
  }, [loadTeachers]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  function openEdit(c: ClassRow) {
    setEditing(c);
    setForm({
      name: c.name,
      section: c.section || 'A',
      monthly_fee: c.monthly_fee ? String(c.monthly_fee) : '',
      teacher_id: c.teacher_id ? String(c.teacher_id) : '',
    });
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        section: form.section.trim() || 'A',
        monthly_fee: form.monthly_fee === '' ? 0 : Number(form.monthly_fee),
        teacher_id: form.teacher_id ? Number(form.teacher_id) : null,
      };
      const url = editing ? `/api/classes/${editing.id}` : '/api/classes';
      const res = await fetch(url, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not save the class.');
      setSuccess(editing ? 'Class updated successfully.' : 'Class added successfully.');
      setShowForm(false);
      setEditing(null);
      await load(page);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not save the class.');
    } finally {
      setSaving(false);
    }
  }

  async function removeClass(c: ClassRow) {
    if (!window.confirm(`Delete class "${c.name} — ${c.section}"? This cannot be undone.`)) return;
    setError('');
    try {
      const res = await fetch(`/api/classes/${c.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not delete the class.');
      setSuccess('Class deleted.');
      await load(page);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the class.');
    }
  }

  return (
    <div>
      <div className="topbar">
        <h2>Classes ({total})</h2>
        <button type="button" className="btn" onClick={openAdd}>
          Add Class
        </button>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      {showForm && (
        <div className="card">
          <h3>{editing ? `Edit Class — ${editing.name} ${editing.section}` : 'Add Class'}</h3>
          <form onSubmit={save}>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="cl-name">Class Name *</label>
                <input id="cl-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div>
                <label className="label" htmlFor="cl-section">Section</label>
                <input id="cl-section" className="input" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="cl-fee">Monthly Fee (Rs)</label>
                <input id="cl-fee" className="input" type="number" min="0" value={form.monthly_fee} onChange={(e) => setForm({ ...form, monthly_fee: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="cl-teacher">Class Teacher</label>
                <select id="cl-teacher" className="select" value={form.teacher_id} onChange={(e) => setForm({ ...form, teacher_id: e.target.value })}>
                  <option value="">— No class teacher —</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.subject ? ` (${t.subject})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="btn-row">
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Update Class' : 'Add Class'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <p className="muted">Loading classes…</p>
      ) : classes.length === 0 ? (
        <p className="muted">No classes found. Add your first class to get started.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Class</th>
                <th>Section</th>
                <th>Monthly Fee</th>
                <th>Class Teacher</th>
                <th>Students</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.section}</td>
                  <td>{formatPKR(c.monthly_fee)}</td>
                  <td>{c.teacher_name || '—'}</td>
                  <td>
                    <span className="badge badge-blue">{c.student_count}</span>
                  </td>
                  <td>
                    <div className="btn-row" style={{ margin: 0 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(c)}>
                        Edit
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => removeClass(c)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="btn-row">
        <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span className="muted" style={{ alignSelf: 'center' }}>
          Page {page} of {pages} ({total} classes)
        </span>
        <button type="button" className="btn btn-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

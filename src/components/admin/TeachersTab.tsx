'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { formatPKR } from '@/lib/utils';
import DocumentsTab from './DocumentsTab';

const PAGE_LIMIT = 25;

interface ClassRef {
  id: number;
  name: string;
  section: string;
}

interface LectureRef {
  class_id: number;
  class_name: string;
  section: string;
  subject: string;
}

interface TeacherRow {
  id: number;
  name: string;
  subject: string;
  phone: string;
  email: string;
  qualification: string;
  salary: number;
  join_date: string;
  address: string;
  status: string;
  classTeacherClasses: ClassRef[];
  lectureClasses: LectureRef[];
}

const EMPTY_FORM = {
  name: '',
  subject: '',
  phone: '',
  email: '',
  qualification: '',
  salary: '',
  join_date: '',
  address: '',
  status: 'active',
};

export default function TeachersTab({ user }: { user: SessionUser }) {
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<TeacherRow | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [docTeacher, setDocTeacher] = useState<TeacherRow | null>(null);

  const load = useCallback(async (p: number, q: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/teachers?page=${p}&limit=${PAGE_LIMIT}&search=${encodeURIComponent(q)}`
      );
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load teachers.');
      setTeachers(data.rows || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load teachers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(page, search);
  }, [load, page, search]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  function openEdit(t: TeacherRow) {
    setEditing(t);
    setForm({
      name: t.name,
      subject: t.subject || '',
      phone: t.phone || '',
      email: t.email || '',
      qualification: t.qualification || '',
      salary: t.salary ? String(t.salary) : '',
      join_date: t.join_date || '',
      address: t.address || '',
      status: t.status || 'active',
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
        subject: form.subject.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        qualification: form.qualification.trim(),
        salary: form.salary === '' ? 0 : Number(form.salary),
        join_date: form.join_date,
        address: form.address.trim(),
        status: form.status,
      };
      const url = editing ? `/api/teachers/${editing.id}` : '/api/teachers';
      const res = await fetch(url, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not save the teacher.');
      setSuccess(editing ? 'Teacher updated successfully.' : 'Teacher added successfully.');
      setShowForm(false);
      setEditing(null);
      await load(page, search);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not save the teacher.');
    } finally {
      setSaving(false);
    }
  }

  async function removeTeacher(t: TeacherRow) {
    if (!window.confirm(`Delete teacher "${t.name}"? Their class-teacher assignments and timetable entries will be cleared. This cannot be undone.`)) return;
    setError('');
    try {
      const res = await fetch(`/api/teachers/${t.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not delete the teacher.');
      setSuccess('Teacher deleted.');
      await load(page, search);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the teacher.');
    }
  }

  return (
    <div>
      <div className="topbar">
        <h2>Teachers ({total})</h2>
        <button type="button" className="btn" onClick={openAdd}>
          Add Teacher
        </button>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setSearch(searchInput.trim());
        }}
      >
        <div className="form-row">
          <div>
            <input
              className="input"
              type="search"
              placeholder="Search by name, subject or phone"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <div style={{ flex: '0 0 auto' }}>
            <button type="submit" className="btn btn-secondary">
              Search
            </button>
          </div>
        </div>
      </form>

      {showForm && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>{editing ? `Edit Teacher — ${editing.name}` : 'Add Teacher'}</h3>
          <form onSubmit={save}>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="tc-name">Teacher Name *</label>
                <input id="tc-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div>
                <label className="label" htmlFor="tc-subject">Subject</label>
                <input id="tc-subject" className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="tc-phone">Phone</label>
                <input id="tc-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="tc-email">Email</label>
                <input id="tc-email" className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="tc-qual">Qualification</label>
                <input id="tc-qual" className="input" value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="tc-salary">Monthly Salary (Rs)</label>
                <input id="tc-salary" className="input" type="number" min="0" value={form.salary} onChange={(e) => setForm({ ...form, salary: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="tc-join">Join Date</label>
                <input id="tc-join" className="input" type="date" value={form.join_date} onChange={(e) => setForm({ ...form, join_date: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="tc-address">Address</label>
                <input id="tc-address" className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="tc-status">Status</label>
                <select id="tc-status" className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div className="btn-row">
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Update Teacher' : 'Add Teacher'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <p className="muted">Loading teachers…</p>
      ) : teachers.length === 0 ? (
        <p className="muted">No teachers found.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Subject</th>
                <th>Phone</th>
                <th>Qualification</th>
                <th>Salary</th>
                <th>Class Teacher Of</th>
                <th>Lecture Classes</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {teachers.map((t) => (
                <tr key={t.id}>
                  <td>{t.name}</td>
                  <td>{t.subject || '—'}</td>
                  <td>{t.phone || '—'}</td>
                  <td>{t.qualification || '—'}</td>
                  <td>{formatPKR(t.salary)}</td>
                  <td>
                    {t.classTeacherClasses.length === 0
                      ? '—'
                      : t.classTeacherClasses.map((c) => `${c.name} — ${c.section}`).join(', ')}
                  </td>
                  <td>
                    {t.lectureClasses.length === 0
                      ? '—'
                      : t.lectureClasses.map((l) => `${l.class_name} — ${l.section} (${l.subject})`).join(', ')}
                  </td>
                  <td>
                    <span className={t.status === 'active' ? 'badge badge-green' : 'badge badge-grey'}>
                      {t.status === 'active' ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <div className="btn-row" style={{ margin: 0 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(t)}>
                        Edit
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDocTeacher(t)}>
                        Documents
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => removeTeacher(t)}>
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
          Page {page} of {pages} ({total} teachers)
        </span>
        <button type="button" className="btn btn-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>

      {docTeacher && (
        <div className="card" style={{ marginTop: 14 }}>
          <DocumentsTab user={user} ownerType="teacher" ownerId={docTeacher.id} ownerName={docTeacher.name} />
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={() => setDocTeacher(null)}>
              Close Documents
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

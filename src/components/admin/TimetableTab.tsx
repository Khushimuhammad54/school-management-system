'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface TimetableRow {
  id: number;
  class_id: number;
  class_name: string | null;
  class_section: string | null;
  day: string;
  period: number;
  start_time: string;
  end_time: string;
  subject: string;
  teacher_id: number | null;
  teacher_name: string | null;
}

interface ClassRow {
  id: number;
  name: string;
  section: string;
}

interface TeacherOption {
  id: number;
  name: string;
  subject: string;
}

const EMPTY_FORM = {
  day: 'Monday',
  period: '1',
  start_time: '08:00',
  end_time: '08:45',
  subject: '',
  teacher_id: '',
};

export default function TimetableTab({ user }: { user: SessionUser }) {
  void user;
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [classId, setClassId] = useState('');
  const [rows, setRows] = useState<TimetableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (cid: string) => {
    setLoading(true);
    setError('');
    try {
      const q = cid ? `?classId=${cid}` : '';
      const res = await fetch(`/api/timetable${q}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load the timetable.');
      setRows(data.rows || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the timetable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/classes?page=1&limit=100');
        const data = await res.json();
        if (data.ok) {
          setClasses(data.rows || []);
          if (data.rows?.length) setClassId(String(data.rows[0].id));
        }
      } catch {
        setError('Could not load classes.');
      }
      try {
        const res = await fetch('/api/teachers?page=1&limit=100');
        const data = await res.json();
        if (data.ok) setTeachers(data.rows || []);
      } catch {
        // Teacher list is optional for the form; ignore failures here.
      }
    })();
  }, []);

  useEffect(() => {
    if (classId) load(classId);
  }, [classId, load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!classId) {
      setError('Please select a class first.');
      return;
    }
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const res = await fetch('/api/timetable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          class_id: Number(classId),
          day: form.day,
          period: Number(form.period),
          start_time: form.start_time,
          end_time: form.end_time,
          subject: form.subject.trim(),
          teacher_id: form.teacher_id ? Number(form.teacher_id) : null,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not save the period.');
      setSuccess('Period saved successfully.');
      setForm({ ...form, subject: '' });
      await load(classId);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not save the period.');
    } finally {
      setSaving(false);
    }
  }

  async function removeRow(row: TimetableRow) {
    if (!window.confirm(`Delete the ${row.day} period ${row.period} (${row.subject || 'no subject'})?`)) return;
    setError('');
    try {
      const res = await fetch(`/api/timetable?id=${row.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not delete the period.');
      setSuccess('Period deleted.');
      await load(classId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the period.');
    }
  }

  const selectedClass = classes.find((c) => String(c.id) === classId);

  return (
    <div>
      <div className="topbar">
        <h2>Timetable</h2>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      <div className="form-row">
        <div>
          <label className="label" htmlFor="tt-class">Class</label>
          <select id="tt-class" className="select" value={classId} onChange={(e) => setClassId(e.target.value)}>
            {classes.length === 0 && <option value="">— No classes —</option>}
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.section}
              </option>
            ))}
          </select>
        </div>
      </div>

      {classId && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>Add Period — {selectedClass ? `${selectedClass.name} — ${selectedClass.section}` : ''}</h3>
          <p className="muted">Saving a period in a slot that already has one will replace it.</p>
          <form onSubmit={save}>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="tt-day">Day</label>
                <select id="tt-day" className="select" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })}>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="tt-period">Period</label>
                <input id="tt-period" className="input" type="number" min="1" max="12" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })} required />
              </div>
              <div>
                <label className="label" htmlFor="tt-start">Start Time</label>
                <input id="tt-start" className="input" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="tt-end">End Time</label>
                <input id="tt-end" className="input" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="tt-subject">Subject</label>
                <input id="tt-subject" className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="tt-teacher">Teacher</label>
                <select id="tt-teacher" className="select" value={form.teacher_id} onChange={(e) => setForm({ ...form, teacher_id: e.target.value })}>
                  <option value="">— No teacher —</option>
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
                {saving ? 'Saving…' : 'Add Period'}
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <p className="muted">Loading timetable…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No periods scheduled for this class yet.</p>
      ) : (
        DAYS.map((day) => {
          const dayRows = rows.filter((r) => r.day === day).sort((a, b) => a.period - b.period);
          if (dayRows.length === 0) return null;
          return (
            <div key={day} className="card">
              <h3>{day}</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Time</th>
                      <th>Subject</th>
                      <th>Teacher</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dayRows.map((r) => (
                      <tr key={r.id}>
                        <td>{r.period}</td>
                        <td>
                          {r.start_time || '—'}
                          {r.end_time ? ` – ${r.end_time}` : ''}
                        </td>
                        <td>{r.subject || '—'}</td>
                        <td>{r.teacher_name || '—'}</td>
                        <td>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => removeRow(r)}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

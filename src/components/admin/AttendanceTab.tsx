'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { monthKey, todayISO } from '@/lib/utils';

interface ClassRow {
  id: number;
  name: string;
  section: string;
}

interface AttRow {
  studentId: number;
  studentName: string;
  rollNo: string;
  status: string;
  method: string;
}

interface Summary {
  present: number;
  absent: number;
  leave: number;
  late: number;
  total: number;
  pct: number;
}

const STATUSES = ['present', 'absent', 'leave', 'late'];

export default function AttendanceTab({ user }: { user: SessionUser }) {
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [classId, setClassId] = useState<number>(0);
  const [date, setDate] = useState(todayISO());
  const [rows, setRows] = useState<AttRow[]>([]);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [summaryStudent, setSummaryStudent] = useState<number>(0);
  const [summaryMonth, setSummaryMonth] = useState(monthKey());
  const [summary, setSummary] = useState<Summary | null>(null);
  void user;

  useEffect(() => {
    fetch('/api/classes?limit=100')
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.rows)) {
          setClasses(data.rows);
          if (data.rows.length > 0) setClassId(data.rows[0].id);
        }
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async (cid: number, d: string) => {
    if (!cid) return;
    setLoading(true);
    setErrMsg('');
    try {
      const res = await fetch(`/api/attendance?classId=${cid}&date=${d}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load attendance.');
      const list: AttRow[] = data.rows || [];
      setRows(list);
      const m: Record<number, string> = {};
      for (const r of list) m[r.studentId] = r.status || 'present';
      setMarks(m);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load attendance.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(classId, date);
  }, [classId, date, load]);

  async function save() {
    setSaving(true);
    setMsg('');
    setErrMsg('');
    const records = rows.map((r) => ({ studentId: r.studentId, status: marks[r.studentId] || 'present' }));
    const res = await fetch('/api/attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId, date, records }),
    });
    const data = await res.json();
    setSaving(false);
    if (!data.ok) {
      setErrMsg(data.error || 'Attendance could not be saved.');
      return;
    }
    setMsg(`Saved attendance for ${data.saved} student(s). ${data.alertsQueued || 0} absent alert SMS queued.`);
    load(classId, date);
  }

  async function loadSummary() {
    if (!summaryStudent) {
      setErrMsg('Please select a student for the monthly summary.');
      return;
    }
    setErrMsg('');
    const res = await fetch(`/api/attendance?action=summary&studentId=${summaryStudent}&month=${summaryMonth}`);
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Could not load the summary.');
      return;
    }
    setSummary(data);
  }

  const absentCount = rows.filter((r) => (marks[r.studentId] || r.status) === 'absent').length;

  return (
    <div>
      <h2>Attendance</h2>
      <p className="muted">Mark daily attendance. Parents of newly absent students receive an automatic SMS alert when absent alerts are on.</p>
      {msg && <p className="success">{msg}</p>}
      {errMsg && <p className="error">{errMsg}</p>}

      <div className="card">
        <div className="form-row">
          <div>
            <label className="label" htmlFor="att-class">Class</label>
            <select id="att-class" className="select" value={classId} onChange={(e) => setClassId(Number(e.target.value))}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.section ? ` (${c.section})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="att-date">Date</label>
            <input id="att-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
      </div>

      {loading ? (
        <p className="muted">Loading students…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No students found in this class.</p>
      ) : (
        <>
          {absentCount > 0 && (
            <p className="muted">
              {absentCount} student(s) marked absent — an SMS alert will be queued for each newly absent student when you save.
            </p>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Roll No</th>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Method</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.studentId}>
                    <td>{r.rollNo || '—'}</td>
                    <td>{r.studentName}</td>
                    <td>
                      <select
                        className="select"
                        style={{ width: 160 }}
                        value={marks[r.studentId] || 'present'}
                        onChange={(e) => setMarks((prev) => ({ ...prev, [r.studentId]: e.target.value }))}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s.charAt(0).toUpperCase() + s.slice(1)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{r.method || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="btn-row">
            <button className="btn" type="button" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save Attendance'}
            </button>
          </div>
        </>
      )}

      <hr className="hr" />
      <h3>Monthly Summary</h3>
      <div className="card">
        <div className="form-row">
          <div>
            <label className="label" htmlFor="att-sum-student">Student</label>
            <select
              id="att-sum-student"
              className="select"
              value={summaryStudent}
              onChange={(e) => setSummaryStudent(Number(e.target.value))}
            >
              <option value={0}>Select a student</option>
              {rows.map((r) => (
                <option key={r.studentId} value={r.studentId}>
                  {r.studentName} (Roll {r.rollNo || '—'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="att-sum-month">Month</label>
            <input id="att-sum-month" className="input" type="month" value={summaryMonth} onChange={(e) => setSummaryMonth(e.target.value)} />
          </div>
        </div>
        <div className="btn-row">
          <button className="btn btn-secondary" type="button" onClick={loadSummary}>
            View Summary
          </button>
        </div>
        {summary && (
          <div className="grid4">
            <div className="stat">
              <div className="num">{summary.present}</div>
              <div className="lbl">Present</div>
            </div>
            <div className="stat">
              <div className="num">{summary.absent}</div>
              <div className="lbl">Absent</div>
            </div>
            <div className="stat">
              <div className="num">{summary.leave}</div>
              <div className="lbl">Leave</div>
            </div>
            <div className="stat">
              <div className="num">{summary.pct}%</div>
              <div className="lbl">Attendance ({summary.total} days)</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

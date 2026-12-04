'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { todayISO } from '@/lib/utils';

interface StudentLeave {
  id: number;
  student_id: number;
  from_date: string;
  to_date: string;
  leave_type: string;
  reason: string;
  status: string;
  reviewer_note: string;
  student_name: string;
  roll_no: string;
  class_name: string | null;
  class_section: string | null;
}

interface TeacherLeave {
  id: number;
  teacher_id: number;
  from_date: string;
  to_date: string;
  leave_type: string;
  reason: string;
  status: string;
  reviewer_note: string;
  teacher_name: string;
}

interface StudentRow {
  id: number;
  name: string;
  roll_no: string;
}

const LEAVE_TYPES = ['sick', 'personal', 'family', 'emergency', 'other'];

export default function LeavesTab({ user }: { user: SessionUser }) {
  const [leaves, setLeaves] = useState<StudentLeave[]>([]);
  const [teacherLeaves, setTeacherLeaves] = useState<TeacherLeave[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const [reviewId, setReviewId] = useState<number | null>(null);
  const [reviewType, setReviewType] = useState<'student' | 'teacher'>('student');
  const [reviewNote, setReviewNote] = useState('');

  // Apply form (student/parent/teacher self-application)
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [applyStudentId, setApplyStudentId] = useState<number>(0);
  const [fromDate, setFromDate] = useState(todayISO());
  const [toDate, setToDate] = useState(todayISO());
  const [leaveType, setLeaveType] = useState('sick');
  const [reason, setReason] = useState('');

  const canReview = user.role === 'admin' || user.role === 'teacher';

  const load = useCallback(async (p: number, status: string) => {
    setLoading(true);
    setErrMsg('');
    try {
      const res = await fetch(`/api/leaves?page=${p}&limit=25${status ? `&status=${status}` : ''}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load leave applications.');
      setLeaves(data.leaves || []);
      setTeacherLeaves(data.teacherLeaves || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load leave applications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(page, statusFilter);
  }, [page, statusFilter, load]);

  useEffect(() => {
    if (user.role === 'parent') {
      fetch('/api/parent')
        .then((r) => r.json())
        .then((data) => {
          if (data.ok && Array.isArray(data.children)) {
            const kids = data.children.map((c: { id: number; name: string; roll_no: string }) => ({
              id: c.id,
              name: c.name,
              roll_no: c.roll_no,
            }));
            setStudents(kids);
            if (kids.length > 0) setApplyStudentId(kids[0].id);
          }
        })
        .catch(() => {});
    }
  }, [user.role]);

  async function review(leaveId: number, applicantType: 'student' | 'teacher', status: 'approved' | 'rejected') {
    if (status === 'rejected' && !reviewNote.trim()) {
      setErrMsg('A reason is required when rejecting a leave application. Please write it in the reason box first.');
      return;
    }
    setMsg('');
    setErrMsg('');
    const res = await fetch('/api/leaves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review', leaveId, applicantType, status, reviewerNote: reviewNote }),
    });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Leave could not be reviewed.');
      return;
    }
    setMsg(`Leave application ${status}.`);
    setReviewId(null);
    setReviewNote('');
    load(page, statusFilter);
  }

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    const isTeacher = user.role === 'teacher';
    const res = await fetch('/api/leaves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'apply',
        applicantType: isTeacher ? 'teacher' : 'student',
        studentId: isTeacher ? undefined : applyStudentId || undefined,
        fromDate,
        toDate,
        leaveType,
        reason,
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Leave application could not be submitted.');
      return;
    }
    setMsg('Leave application submitted.');
    setReason('');
    load(page, statusFilter);
  }

  const statusBadge = (s: string) => (s === 'approved' ? 'badge-green' : s === 'rejected' ? 'badge-red' : 'badge-amber');

  return (
    <div>
      <h2>Leaves</h2>
      <p className="muted">
        Review leave applications. Approved student leave is marked as leave in attendance automatically. Rejection requires a reason, which the applicant can see.
      </p>
      {msg && <p className="success">{msg}</p>}
      {errMsg && <p className="error">{errMsg}</p>}

      <div className="card">
        <div className="form-row">
          <div>
            <label className="label" htmlFor="leave-status">Status</label>
            <select
              id="leave-status"
              className="select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <p className="muted">Loading leave applications…</p>
      ) : leaves.length === 0 && teacherLeaves.length === 0 ? (
        <p className="muted">No leave applications found.</p>
      ) : (
        <>
          {leaves.length > 0 && (
            <>
              <h3>Student Leaves</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Class</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Type</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Reviewer Note</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaves.map((l) => (
                      <tr key={l.id}>
                        <td>
                          {l.student_name}
                          <br />
                          <span className="muted">Roll {l.roll_no || '—'}</span>
                        </td>
                        <td>
                          {l.class_name || '—'}
                          {l.class_section ? ` (${l.class_section})` : ''}
                        </td>
                        <td>{l.from_date}</td>
                        <td>{l.to_date}</td>
                        <td>{l.leave_type}</td>
                        <td>{l.reason}</td>
                        <td>
                          <span className={`badge ${statusBadge(l.status)}`}>{l.status.toUpperCase()}</span>
                        </td>
                        <td>{l.reviewer_note || '—'}</td>
                        <td>
                          {canReview && l.status === 'pending' && (
                            <span className="btn-row" style={{ margin: 0 }}>
                              <button className="btn btn-sm btn-green" type="button" onClick={() => review(l.id, 'student', 'approved')}>
                                Approve
                              </button>
                              <button
                                className="btn btn-sm btn-danger"
                                type="button"
                                onClick={() => {
                                  setReviewId(l.id);
                                  setReviewType('student');
                                  setReviewNote('');
                                }}
                              >
                                Reject
                              </button>
                            </span>
                          )}
                          {reviewId === l.id && reviewType === 'student' && (
                            <span>
                              <textarea
                                className="textarea"
                                style={{ minHeight: 60, marginTop: 8 }}
                                placeholder="Reason for rejection (required)"
                                value={reviewNote}
                                onChange={(e) => setReviewNote(e.target.value)}
                              />
                              <span className="btn-row" style={{ margin: '8px 0 0' }}>
                                <button className="btn btn-sm btn-danger" type="button" onClick={() => review(l.id, 'student', 'rejected')}>
                                  Confirm Rejection
                                </button>
                                <button className="btn btn-sm btn-secondary" type="button" onClick={() => setReviewId(null)}>
                                  Cancel
                                </button>
                              </span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {teacherLeaves.length > 0 && (
            <>
              <h3>Teacher Leaves</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Teacher</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Type</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Reviewer Note</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teacherLeaves.map((l) => (
                      <tr key={l.id}>
                        <td>{l.teacher_name}</td>
                        <td>{l.from_date}</td>
                        <td>{l.to_date}</td>
                        <td>{l.leave_type}</td>
                        <td>{l.reason}</td>
                        <td>
                          <span className={`badge ${statusBadge(l.status)}`}>{l.status.toUpperCase()}</span>
                        </td>
                        <td>{l.reviewer_note || '—'}</td>
                        <td>
                          {user.role === 'admin' && l.status === 'pending' && (
                            <span className="btn-row" style={{ margin: 0 }}>
                              <button className="btn btn-sm btn-green" type="button" onClick={() => review(l.id, 'teacher', 'approved')}>
                                Approve
                              </button>
                              <button
                                className="btn btn-sm btn-danger"
                                type="button"
                                onClick={() => {
                                  setReviewId(l.id);
                                  setReviewType('teacher');
                                  setReviewNote('');
                                }}
                              >
                                Reject
                              </button>
                            </span>
                          )}
                          {reviewId === l.id && reviewType === 'teacher' && (
                            <span>
                              <textarea
                                className="textarea"
                                style={{ minHeight: 60, marginTop: 8 }}
                                placeholder="Reason for rejection (required)"
                                value={reviewNote}
                                onChange={(e) => setReviewNote(e.target.value)}
                              />
                              <span className="btn-row" style={{ margin: '8px 0 0' }}>
                                <button className="btn btn-sm btn-danger" type="button" onClick={() => review(l.id, 'teacher', 'rejected')}>
                                  Confirm Rejection
                                </button>
                                <button className="btn btn-sm btn-secondary" type="button" onClick={() => setReviewId(null)}>
                                  Cancel
                                </button>
                              </span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="btn-row">
            <span className="muted">
              Page {page} of {pages} — {total} application(s)
            </span>
            <button className="btn btn-sm btn-secondary" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button className="btn btn-sm btn-secondary" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}

      {(user.role === 'student' || user.role === 'parent' || user.role === 'teacher') && (
        <div className="card">
          <h3>Apply for Leave</h3>
          <form onSubmit={apply}>
            {user.role === 'parent' && (
              <div>
                <label className="label" htmlFor="leave-child">Child</label>
                <select id="leave-child" className="select" value={applyStudentId} onChange={(e) => setApplyStudentId(Number(e.target.value))}>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (Roll {s.roll_no || '—'})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="form-row">
              <div>
                <label className="label" htmlFor="leave-from">From Date</label>
                <input id="leave-from" className="input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} required />
              </div>
              <div>
                <label className="label" htmlFor="leave-to">To Date</label>
                <input id="leave-to" className="input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} required />
              </div>
              <div>
                <label className="label" htmlFor="leave-type">Leave Type</label>
                <select id="leave-type" className="select" value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
                  {LEAVE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="label" htmlFor="leave-reason">Reason</label>
            <textarea id="leave-reason" className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} required />
            <div className="btn-row">
              <button className="btn" type="submit">
                Submit Application
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { gradeFromPct, pctOf, todayISO } from '@/lib/utils';

const PhotoCheckin = dynamic(() => import('@/components/teacher/PhotoCheckin'), { ssr: false });
const CardScan = dynamic(() => import('@/components/teacher/CardScan'), { ssr: false });
const DocumentsTab = dynamic(() => import('@/components/admin/DocumentsTab'), { ssr: false });

const PAGE_SIZE = 25;

interface TeacherClass {
  id: number;
  name: string;
  section: string;
  role: 'classTeacher' | 'lecture';
  subjects: string[];
}
interface TeacherStudent {
  id: number;
  name: string;
  fatherName: string;
  parentName: string;
  parentPhone: string;
  classId: number | null;
  className: string;
  rollNo: string;
  photoPath: string;
  cardCode: string;
  status: string;
  role: 'classTeacher' | 'lecture';
}
interface LeaveItem {
  id: number;
  kind: 'student' | 'teacher';
  studentId: number | null;
  studentName: string;
  teacherId: number | null;
  fromDate: string;
  toDate: string;
  leaveType: string;
  reason: string;
  status: string;
  reviewerNote: string;
  createdAt: string;
}
interface MyLeave {
  id: number;
  fromDate: string;
  toDate: string;
  leaveType: string;
  reason: string;
  status: string;
  reviewerNote: string;
  createdAt: string;
}
interface Period {
  id: number;
  classId: number;
  className: string;
  section: string;
  day: string;
  period: number;
  startTime: string;
  endTime: string;
  subject: string;
}
interface TeacherData {
  teacher: { id: number; name: string; subject: string; phone: string; email: string; qualification: string; status: string };
  classes: TeacherClass[];
  students: TeacherStudent[];
  pendingLeaves: LeaveItem[];
  myLeaves: MyLeave[];
  timetable: Period[];
  stats: { totalClasses: number; totalStudents: number; pendingLeaves: number; myLeavesPending: number; periodsPerWeek: number };
}
interface Exam {
  id: number;
  title: string;
  classId: number | null;
  subject: string;
  examType: string;
  examDate: string;
  totalMarks: number;
}
interface OnlineClass {
  id: number;
  title: string;
  classId: number | null;
  subject: string;
  classDate: string;
  classTime: string;
  meetLink: string;
  type: string;
  videoUrl: string;
  videoPath: string;
  status: string;
}

type Tab = 'home' | 'classes' | 'attendance' | 'exams' | 'leaves' | 'timetable' | 'documents' | 'online';

const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'classes', label: 'My Classes' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'exams', label: 'Exams & Marks' },
  { id: 'leaves', label: 'Leaves' },
  { id: 'timetable', label: 'Timetable' },
  { id: 'documents', label: 'My Documents' },
  { id: 'online', label: 'Online Classes' },
];

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="btn-row">
      <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="muted">
        Page {page} of {pages}
      </span>
      <button type="button" className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

function paginate<T>(rows: T[], page: number): { pageRows: T[]; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), pages);
  return { pageRows: rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), pages };
}

export default function TeacherPanel({
  user,
  viewAs,
}: {
  user: SessionUser;
  /**
   * Admin view-as mode: show this teacher's panel read-only. Data is loaded
   * from the admin view-as endpoint instead of /api/teacher, and every
   * action that changes data is hidden or disabled.
   */
  viewAs?: { teacherId: number };
}) {
  const readOnly = Boolean(viewAs);
  const [tab, setTab] = useState<Tab>('home');
  const [data, setData] = useState<TeacherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Attendance tab
  const [attClassId, setAttClassId] = useState<number | null>(null);
  const [attDate, setAttDate] = useState(todayISO());
  const [attMode, setAttMode] = useState<'manual' | 'photo' | 'card'>('manual');
  const [attMarks, setAttMarks] = useState<Record<number, string>>({});
  const [attSaving, setAttSaving] = useState(false);
  const [attLoaded, setAttLoaded] = useState(false);

  // Exams tab
  const [examClassId, setExamClassId] = useState<number | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [examId, setExamId] = useState<number | null>(null);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const [marksSaving, setMarksSaving] = useState(false);

  // Leaves tab
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [leaveForm, setLeaveForm] = useState({ fromDate: todayISO(), toDate: todayISO(), leaveType: 'personal', reason: '' });

  // Online classes tab
  const [onlineClasses, setOnlineClasses] = useState<OnlineClass[]>([]);
  const [onlineForm, setOnlineForm] = useState({ title: '', classId: '', subject: '', classDate: todayISO(), classTime: '', meetLink: '' });

  // Pagination
  const [classPage, setClassPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(viewAs ? `/api/admin/view-as?type=teacher&id=${viewAs.teacherId}` : '/api/teacher');
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not load your teacher portal.');
      setData(d as TeacherData);
      if (d.classes?.length && attClassId === null) {
        setAttClassId(d.classes[0].id);
        setExamClassId(d.classes[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your teacher portal.');
    } finally {
      setLoading(false);
    }
  }, [attClassId, viewAs?.teacherId]);

  useEffect(() => {
    load();
  }, [load]);

  const loadAttendance = useCallback(async () => {
    if (!attClassId) return;
    setAttLoaded(false);
    try {
      const res = await fetch(`/api/attendance?classId=${attClassId}&date=${attDate}`);
      const d = await res.json();
      const rows = (d.rows || d.attendance || []) as { studentId?: number; student_id?: number; status?: string }[];
      const next: Record<number, string> = {};
      for (const r of rows) {
        const sid = r.studentId ?? r.student_id;
        if (sid && r.status) next[sid] = r.status;
      }
      setAttMarks(next);
    } catch {
      // No saved attendance yet — start with an empty grid.
      setAttMarks({});
    } finally {
      setAttLoaded(true);
    }
  }, [attClassId, attDate]);

  useEffect(() => {
    if (tab === 'attendance') loadAttendance();
  }, [tab, loadAttendance]);

  const loadExams = useCallback(async () => {
    if (!examClassId) return;
    try {
      const res = await fetch(`/api/exams?classId=${examClassId}`);
      const d = await res.json();
      const raw = (d.rows || d.exams || []) as {
        id: number; title: string; class_id: number | null; subject: string;
        exam_type: string; exam_date: string; total_marks: number;
      }[];
      const list: Exam[] = raw.map((e) => ({
        id: e.id, title: e.title, classId: e.class_id, subject: e.subject,
        examType: e.exam_type, examDate: e.exam_date, totalMarks: e.total_marks,
      }));
      setExams(list);
      if (list.length) setExamId(list[0].id);
      else setExamId(null);
    } catch {
      setExams([]);
    }
  }, [examClassId]);

  useEffect(() => {
    if (tab === 'exams') loadExams();
  }, [tab, loadExams]);

  const loadOnline = useCallback(async () => {
    try {
      const res = await fetch('/api/online-classes');
      const d = await res.json();
      const raw = (d.rows || d.classes || d.onlineClasses || []) as {
        id: number; title: string; class_id: number | null; subject: string;
        class_date: string; class_time: string; meet_link: string; type: string;
        video_url: string; video_path: string; status: string;
      }[];
      setOnlineClasses(
        raw.map((c) => ({
          id: c.id, title: c.title, classId: c.class_id, subject: c.subject,
          classDate: c.class_date, classTime: c.class_time, meetLink: c.meet_link,
          type: c.type, videoUrl: c.video_url, videoPath: c.video_path, status: c.status,
        }))
      );
    } catch {
      setOnlineClasses([]);
    }
  }, []);

  useEffect(() => {
    if (tab === 'online') loadOnline();
  }, [tab, loadOnline]);

  // Existing marks for the selected exam.
  useEffect(() => {
    if (!examId) {
      setMarks({});
      return;
    }
    fetch(`/api/results?examId=${examId}`)
      .then((r) => r.json())
      .then((d) => {
        const rows = (d.rows || d.results || []) as { studentId?: number; student_id?: number; obtained?: number | null; obtainedMarks?: number; obtained_marks?: number }[];
        const next: Record<number, string> = {};
        for (const r of rows) {
          const sid = r.studentId ?? r.student_id;
          const val = r.obtained ?? r.obtainedMarks ?? r.obtained_marks;
          if (sid !== undefined && val !== undefined && val !== null) next[sid] = String(val);
        }
        setMarks(next);
      })
      .catch(() => setMarks({}));
  }, [examId]);

  const attStudents = useMemo(
    () => (data?.students ?? []).filter((s) => s.classId === attClassId),
    [data, attClassId]
  );
  const examStudents = useMemo(
    () => (data?.students ?? []).filter((s) => s.classId === examClassId),
    [data, examClassId]
  );
  const selectedExam = exams.find((e) => e.id === examId) ?? null;
  const myOnline = useMemo(
    () => onlineClasses.filter((c) => !c.classId || (data?.classes ?? []).some((cl) => cl.id === c.classId)),
    [onlineClasses, data]
  );

  async function saveAttendance() {
    if (!attClassId) return;
    setAttSaving(true);
    setError('');
    setNotice('');
    try {
      const records = attStudents.map((s) => ({ studentId: s.id, status: attMarks[s.id] || 'present' }));
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: attClassId, date: attDate, records }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not save attendance.');
      setNotice(`Attendance saved for ${attDate}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save attendance.');
    } finally {
      setAttSaving(false);
    }
  }

  async function saveMark(studentId: number) {
    if (!examId) return;
    const raw = marks[studentId];
    if (raw === undefined || raw === '') return;
    setMarksSaving(true);
    setError('');
    try {
      const res = await fetch('/api/results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examId, studentId, obtainedMarks: Number(raw) }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not save marks.');
      setNotice('Marks saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save marks.');
    } finally {
      setMarksSaving(false);
    }
  }

  async function reviewLeave(id: number, status: 'approved' | 'rejected') {
    if (status === 'rejected' && !rejectNote.trim()) {
      setError('A rejection reason is required. Please enter the reason before rejecting.');
      return;
    }
    setError('');
    try {
      const res = await fetch('/api/leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'review', leaveId: id, applicantType: 'student', status, reviewerNote: rejectNote }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not update the leave.');
      setNotice(`Leave ${status}.`);
      setRejectId(null);
      setRejectNote('');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the leave.');
    }
  }

  async function applyMyLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!leaveForm.reason.trim()) {
      setError('Please enter a reason for your leave.');
      return;
    }
    setError('');
    try {
      const res = await fetch('/api/leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          applicantType: 'teacher',
          fromDate: leaveForm.fromDate,
          toDate: leaveForm.toDate,
          leaveType: leaveForm.leaveType,
          reason: leaveForm.reason,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not submit your leave.');
      setNotice('Your leave application has been submitted.');
      setLeaveForm({ fromDate: todayISO(), toDate: todayISO(), leaveType: 'personal', reason: '' });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit your leave.');
    }
  }

  async function scheduleOnline(e: React.FormEvent) {
    e.preventDefault();
    if (!onlineForm.title.trim() || !onlineForm.classId || !onlineForm.meetLink.trim()) {
      setError('Please enter a title, class and meeting link for the live class.');
      return;
    }
    setError('');
    try {
      const res = await fetch('/api/online-classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: onlineForm.title,
          classId: Number(onlineForm.classId),
          subject: onlineForm.subject,
          classDate: onlineForm.classDate,
          classTime: onlineForm.classTime,
          meetLink: onlineForm.meetLink,
          type: 'live',
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not schedule the live class.');
      setNotice('Live class scheduled.');
      setOnlineForm({ title: '', classId: '', subject: '', classDate: todayISO(), classTime: '', meetLink: '' });
      loadOnline();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not schedule the live class.');
    }
  }

  async function setOnlineStatus(id: number, action: 'start' | 'end') {
    setError('');
    try {
      const res = await fetch('/api/online-classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not update the class.');
      setNotice(action === 'start' ? 'Live class started.' : 'Live class ended.');
      loadOnline();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the class.');
    }
  }

  if (loading) return <p className="muted">Loading your teacher portal…</p>;
  if (!data) return <div className="error">{error || 'Could not load your teacher portal.'}</div>;

  const grouped = new Map<string, TeacherStudent[]>();
  for (const s of data.students) {
    const key = `${s.className} — Section ${data.classes.find((c) => c.id === s.classId)?.section ?? ''}`;
    const arr = grouped.get(key) ?? [];
    arr.push(s);
    grouped.set(key, arr);
  }
  const { pageRows: classPageRows, pages: classPages } = paginate(data.classes, classPage);

  return (
    <div>
      <div className="topbar">
        <div>
          <h1>Welcome, {data.teacher.name}</h1>
          <p className="muted">
            {data.teacher.subject} · {user.username}
          </p>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {notice && <div className="success">{notice}</div>}

      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'home' && (
        <div>
          <div className="grid4">
            <div className="stat">
              <div className="num">{data.stats.totalClasses}</div>
              <div className="lbl">My Classes</div>
            </div>
            <div className="stat">
              <div className="num">{data.stats.totalStudents}</div>
              <div className="lbl">Students</div>
            </div>
            <div className="stat">
              <div className="num">{data.stats.pendingLeaves}</div>
              <div className="lbl">Pending Leaves</div>
            </div>
            <div className="stat">
              <div className="num">{data.stats.periodsPerWeek}</div>
              <div className="lbl">Periods per Week</div>
            </div>
          </div>
          <div className="card">
            <h2>My Classes</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Section</th>
                    <th>Role</th>
                    <th>Subjects</th>
                  </tr>
                </thead>
                <tbody>
                  {classPageRows.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>{c.section}</td>
                      <td>
                        {c.role === 'classTeacher' ? (
                          <span className="badge badge-blue">Class Teacher</span>
                        ) : (
                          <span className="badge badge-grey">Lecture</span>
                        )}
                      </td>
                      <td>{c.subjects.join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={classPage} pages={classPages} onPage={setClassPage} />
          </div>
        </div>
      )}

      {tab === 'classes' && (
        <div>
          {[...grouped.entries()].map(([classLabel, list]) => (
            <div className="card" key={classLabel}>
              <h2>
                {classLabel} ({list.length} students)
              </h2>
              <p className="muted">
                Your role:{' '}
                {list[0]?.role === 'classTeacher' ? 'Class Teacher' : 'Lecture Teacher'}
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Roll No</th>
                      <th>Father Name</th>
                      <th>Parent Phone</th>
                      <th>Card Code</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((s) => (
                      <tr key={s.id}>
                        <td>{s.name}</td>
                        <td>{s.rollNo}</td>
                        <td>{s.fatherName}</td>
                        <td>{s.parentPhone}</td>
                        <td>{s.cardCode || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {grouped.size === 0 && <p className="muted">No classes assigned yet.</p>}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="card">
          <h2>Attendance</h2>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="att-class">
                Class
              </label>
              <select
                id="att-class"
                className="select"
                value={attClassId ?? ''}
                onChange={(e) => setAttClassId(e.target.value ? Number(e.target.value) : null)}
              >
                {data.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — Section {c.section}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="att-date">
                Date
              </label>
              <input id="att-date" type="date" className="input" value={attDate} onChange={(e) => setAttDate(e.target.value)} />
            </div>
          </div>
          {!readOnly && (
            <div className="tabs">
              {(
                [
                  ['manual', 'Manual Marking'],
                  ['photo', 'Photo Check-in'],
                  ['card', 'Card Scan'],
                ] as const
              ).map(([mode, label]) => (
                <button key={mode} type="button" className={`tab${attMode === mode ? ' active' : ''}`} onClick={() => setAttMode(mode)}>
                  {label}
                </button>
              ))}
            </div>
          )}

          {attMode === 'manual' && (
            <div>
              {!attLoaded && <p className="muted">Loading saved attendance…</p>}
              {attLoaded && attStudents.length === 0 && <p className="muted">No students in this class.</p>}
              {attStudents.length > 0 && (
                <div>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Roll No</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attStudents.map((s) => (
                          <tr key={s.id}>
                            <td>{s.name}</td>
                            <td>{s.rollNo}</td>
                            <td>
                              <select
                                className="select"
                                value={attMarks[s.id] || 'present'}
                                disabled={readOnly}
                                onChange={(e) => setAttMarks((prev) => ({ ...prev, [s.id]: e.target.value }))}
                              >
                                <option value="present">Present</option>
                                <option value="absent">Absent</option>
                                <option value="leave">Leave</option>
                                <option value="late">Late</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!readOnly && (
                    <div className="btn-row">
                      <button type="button" className="btn" onClick={saveAttendance} disabled={attSaving}>
                        {attSaving ? 'Saving…' : 'Save Attendance'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {attMode === 'photo' && (
            <PhotoCheckin user={user} classId={attClassId} date={attDate} onMarked={loadAttendance} />
          )}
          {attMode === 'card' && <CardScan user={user} classId={attClassId} date={attDate} onMarked={loadAttendance} />}
        </div>
      )}

      {tab === 'exams' && (
        <div className="card">
          <h2>Exams &amp; Marks</h2>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="exam-class">
                Class
              </label>
              <select
                id="exam-class"
                className="select"
                value={examClassId ?? ''}
                onChange={(e) => setExamClassId(e.target.value ? Number(e.target.value) : null)}
              >
                {data.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — Section {c.section}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="exam-select">
                Exam
              </label>
              <select
                id="exam-select"
                className="select"
                value={examId ?? ''}
                onChange={(e) => setExamId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Select an exam</option>
                {exams.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title} — {e.subject} ({e.examDate})
                  </option>
                ))}
              </select>
            </div>
          </div>
          {selectedExam && (
            <div>
              <p className="muted">
                {selectedExam.title} · {selectedExam.subject} · Total marks {selectedExam.totalMarks}
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Roll No</th>
                      <th>Obtained Marks</th>
                      <th>Grade</th>
                      <th>Comment</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {examStudents.map((s) => {
                      const val = marks[s.id] ?? '';
                      const pct = val !== '' ? pctOf(Number(val), selectedExam.totalMarks) : null;
                      return (
                        <tr key={s.id}>
                          <td>{s.name}</td>
                          <td>{s.rollNo}</td>
                          <td>
                            <input
                              type="number"
                              className="input"
                              min={0}
                              max={selectedExam.totalMarks}
                              value={val}
                              disabled={readOnly}
                              onChange={(e) => setMarks((prev) => ({ ...prev, [s.id]: e.target.value }))}
                            />
                          </td>
                          <td>{pct !== null ? gradeFromPct(pct) : '—'}</td>
                          <td className="muted">{pct !== null ? `${pct}%` : '—'}</td>
                          <td>
                            {!readOnly && (
                              <button type="button" className="btn btn-sm" onClick={() => saveMark(s.id)} disabled={marksSaving || val === ''}>
                                Save
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {!selectedExam && <p className="muted">No exam selected. Exams for this class are created by the admin.</p>}
        </div>
      )}

      {tab === 'leaves' && (
        <div>
          <div className="card">
            <h2>Student Leave Requests</h2>
            {data.pendingLeaves.filter((l) => l.kind === 'student').length === 0 && (
              <p className="muted">No pending student leave requests.</p>
            )}
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Dates</th>
                    <th>Type</th>
                    <th>Reason</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pendingLeaves
                    .filter((l) => l.kind === 'student')
                    .map((l) => (
                      <tr key={l.id}>
                        <td>{l.studentName}</td>
                        <td>
                          {l.fromDate} to {l.toDate}
                        </td>
                        <td>{l.leaveType}</td>
                        <td>{l.reason}</td>
                        <td>
                          {!readOnly && (
                            <div className="btn-row">
                              <button type="button" className="btn btn-green btn-sm" onClick={() => reviewLeave(l.id, 'approved')}>
                                Approve
                              </button>
                              <button type="button" className="btn btn-danger btn-sm" onClick={() => setRejectId(l.id)}>
                                Reject
                              </button>
                            </div>
                          )}
                          {readOnly && <span className="muted">Pending</span>}
                          {rejectId === l.id && (
                            <div>
                              <label className="label" htmlFor={`reject-note-${l.id}`}>
                                Rejection Reason (required)
                              </label>
                              <textarea
                                id={`reject-note-${l.id}`}
                                className="textarea"
                                value={rejectNote}
                                onChange={(e) => setRejectNote(e.target.value)}
                                placeholder="Please explain why this leave is rejected."
                              />
                              <div className="btn-row">
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => reviewLeave(l.id, 'rejected')}
                                  disabled={!rejectNote.trim()}
                                >
                                  Confirm Rejection
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setRejectId(null);
                                    setRejectNote('');
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          {!readOnly && (
            <div className="card">
              <h2>Apply for Leave</h2>
              <form onSubmit={applyMyLeave}>
              <div className="form-row">
                <div>
                  <label className="label" htmlFor="my-leave-from">
                    From
                  </label>
                  <input
                    id="my-leave-from"
                    type="date"
                    className="input"
                    value={leaveForm.fromDate}
                    onChange={(e) => setLeaveForm((f) => ({ ...f, fromDate: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="my-leave-to">
                    To
                  </label>
                  <input
                    id="my-leave-to"
                    type="date"
                    className="input"
                    value={leaveForm.toDate}
                    onChange={(e) => setLeaveForm((f) => ({ ...f, toDate: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="my-leave-type">
                    Type
                  </label>
                  <select
                    id="my-leave-type"
                    className="select"
                    value={leaveForm.leaveType}
                    onChange={(e) => setLeaveForm((f) => ({ ...f, leaveType: e.target.value }))}
                  >
                    <option value="personal">Personal</option>
                    <option value="sick">Sick</option>
                    <option value="emergency">Emergency</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <label className="label" htmlFor="my-leave-reason">
                Reason
              </label>
              <textarea
                id="my-leave-reason"
                className="textarea"
                value={leaveForm.reason}
                onChange={(e) => setLeaveForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Please describe the reason for your leave."
              />
              <div className="btn-row">
                <button type="submit" className="btn">
                  Submit Leave Application
                </button>
              </div>
            </form>
            </div>
          )}

          <div className="card">
            <h2>My Leaves</h2>
            {data.myLeaves.length === 0 && <p className="muted">You have not applied for any leave yet.</p>}
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Dates</th>
                    <th>Type</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Reviewer Note</th>
                  </tr>
                </thead>
                <tbody>
                  {data.myLeaves.map((l) => (
                    <tr key={l.id}>
                      <td>
                        {l.fromDate} to {l.toDate}
                      </td>
                      <td>{l.leaveType}</td>
                      <td>{l.reason}</td>
                      <td>
                        {l.status === 'approved' ? (
                          <span className="badge badge-green">Approved</span>
                        ) : l.status === 'rejected' ? (
                          <span className="badge badge-red">Rejected</span>
                        ) : (
                          <span className="badge badge-amber">Pending</span>
                        )}
                      </td>
                      <td>{l.reviewerNote || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'timetable' && (
        <div className="card">
          <h2>My Timetable</h2>
          {data.timetable.length === 0 && <p className="muted">No periods assigned yet.</p>}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Period</th>
                  <th>Time</th>
                  <th>Subject</th>
                  <th>Class</th>
                </tr>
              </thead>
              <tbody>
                {data.timetable.map((p) => (
                  <tr key={p.id}>
                    <td>{p.day}</td>
                    <td>{p.period}</td>
                    <td>
                      {p.startTime} — {p.endTime}
                    </td>
                    <td>{p.subject}</td>
                    <td>
                      {p.className} — Section {p.section}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div className="card">
          <h2>My Documents</h2>
          <DocumentsTab user={user} ownerType="teacher" ownerId={data.teacher.id} ownerName={data.teacher.name} readOnly={readOnly} />
        </div>
      )}

      {tab === 'online' && (
        <div>
          {!readOnly && (
            <div className="card">
              <h2>Schedule a Live Class</h2>
              <form onSubmit={scheduleOnline}>
              <div className="form-row">
                <div>
                  <label className="label" htmlFor="oc-title">
                    Title
                  </label>
                  <input
                    id="oc-title"
                    className="input"
                    value={onlineForm.title}
                    onChange={(e) => setOnlineForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. Mathematics — Chapter 5 Revision"
                  />
                </div>
                <div>
                  <label className="label" htmlFor="oc-class">
                    Class
                  </label>
                  <select
                    id="oc-class"
                    className="select"
                    value={onlineForm.classId}
                    onChange={(e) => setOnlineForm((f) => ({ ...f, classId: e.target.value }))}
                  >
                    <option value="">Select a class</option>
                    {data.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} — Section {c.section}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div>
                  <label className="label" htmlFor="oc-subject">
                    Subject
                  </label>
                  <input
                    id="oc-subject"
                    className="input"
                    value={onlineForm.subject}
                    onChange={(e) => setOnlineForm((f) => ({ ...f, subject: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="oc-date">
                    Date
                  </label>
                  <input
                    id="oc-date"
                    type="date"
                    className="input"
                    value={onlineForm.classDate}
                    onChange={(e) => setOnlineForm((f) => ({ ...f, classDate: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="oc-time">
                    Time
                  </label>
                  <input
                    id="oc-time"
                    type="time"
                    className="input"
                    value={onlineForm.classTime}
                    onChange={(e) => setOnlineForm((f) => ({ ...f, classTime: e.target.value }))}
                  />
                </div>
              </div>
              <label className="label" htmlFor="oc-link">
                Meeting Link (Zoom / Google Meet)
              </label>
              <input
                id="oc-link"
                className="input"
                value={onlineForm.meetLink}
                onChange={(e) => setOnlineForm((f) => ({ ...f, meetLink: e.target.value }))}
                placeholder="https://meet.google.com/…"
              />
              <div className="btn-row">
                <button type="submit" className="btn">
                  Schedule Live Class
                </button>
              </div>
            </form>
            </div>
          )}
          <div className="card">
            <h2>My Online Classes</h2>
            {myOnline.length === 0 && <p className="muted">No online classes scheduled yet.</p>}
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Class</th>
                    <th>Date / Time</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {myOnline.map((c) => (
                    <tr key={c.id}>
                      <td>{c.title}</td>
                      <td>{data.classes.find((cl) => cl.id === c.classId)?.name ?? '—'}</td>
                      <td>
                        {c.classDate} {c.classTime}
                      </td>
                      <td>
                        {c.status === 'live' ? (
                          <span className="badge badge-green">Live</span>
                        ) : c.status === 'ended' ? (
                          <span className="badge badge-grey">Ended</span>
                        ) : (
                          <span className="badge badge-blue">Scheduled</span>
                        )}
                      </td>
                      <td>
                        <div className="btn-row">
                          {!readOnly && c.status === 'scheduled' && (
                            <button type="button" className="btn btn-green btn-sm" onClick={() => setOnlineStatus(c.id, 'start')}>
                              Start Live Class
                            </button>
                          )}
                          {!readOnly && c.status === 'live' && (
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => setOnlineStatus(c.id, 'end')}>
                              End Class
                            </button>
                          )}
                          {c.meetLink && (
                            <a className="btn btn-secondary btn-sm" href={c.meetLink} target="_blank" rel="noreferrer">
                              Join
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

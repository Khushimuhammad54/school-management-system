'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { formatPKR, monthLabel, todayISO } from '@/lib/utils';

const DocumentsTab = dynamic(() => import('@/components/admin/DocumentsTab'), { ssr: false });
const ReportCardModal = dynamic(() => import('@/components/admin/ReportCardModal'), { ssr: false });

const PAGE_SIZE = 25;

interface Profile {
  id: number;
  name: string;
  fatherName: string;
  parentName: string;
  parentPhone: string;
  classId: number | null;
  className: string;
  rollNo: string;
  admissionDate: string;
  monthlyFee: number;
  address: string;
  photoPath: string;
  cardCode: string;
  status: string;
}
interface AttendanceHistoryItem {
  id: number;
  date: string;
  status: string;
  method: string;
  classId: number | null;
  snapshotPath: string;
}
interface FeeItem {
  id: number;
  month: string;
  amount: number;
  paidAmount: number;
  balance: number;
  status: string;
  paidDate: string;
}
interface ResultItem {
  examTitle: string;
  subject: string;
  examDate: string;
  obtainedMarks: number;
  totalMarks: number;
  pct: number;
  grade: string;
  comment: string;
}
interface TimetableItem {
  id: number;
  day: string;
  period: number;
  startTime: string;
  endTime: string;
  subject: string;
  teacherName: string;
}
interface LeaveItem {
  id: number;
  fromDate: string;
  toDate: string;
  leaveType: string;
  reason: string;
  status: string;
  reviewerNote: string;
  createdAt: string;
}
interface DocumentItem {
  id: number;
  docType: string;
  fileName: string;
  mime: string;
  size: number;
  path: string;
  uploadedAt: string;
}
interface StudentPayload {
  profile: Profile;
  attendance: { history: AttendanceHistoryItem[]; present: number; absent: number; leave: number; total: number; pct: number };
  fees: FeeItem[];
  feeDueTotal: number;
  results: ResultItem[];
  timetable: TimetableItem[];
  leaves: LeaveItem[];
  documents: DocumentItem[];
  missingDocs: string[];
}
interface ChildSummary {
  studentId: number;
  name: string;
  className: string;
  rollNo: string;
  photoPath: string;
  attendancePct: number;
  feeDue: number;
  pendingLeaves: number;
  missingDocs: string[];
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

type Tab = 'home' | 'attendance' | 'fees' | 'results' | 'timetable' | 'leave' | 'documents' | 'online';

const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'fees', label: 'Fees' },
  { id: 'results', label: 'Results' },
  { id: 'timetable', label: 'Timetable' },
  { id: 'leave', label: 'Leave' },
  { id: 'documents', label: 'Documents' },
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

function youtubeEmbed(url: string): string | null {
  const m = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{6,})/.exec(url);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

function driveEmbed(url: string): string | null {
  const m = /drive\.google\.com\/file\/d\/([\w-]+)/.exec(url);
  return m ? `https://drive.google.com/file/d/${m[1]}/preview` : null;
}

export default function StudentPanel({
  user,
  viewAs,
}: {
  user: SessionUser;
  /**
   * Admin view-as mode: show a student's panel, or a parent's panel with all
   * their linked children, read-only. Data is loaded from the admin view-as
   * endpoint instead of /api/student or /api/parent, and the leave
   * application form is hidden.
   */
  viewAs?: { mode: 'student'; studentId: number } | { mode: 'parent'; parentId: number };
}) {
  const isParent = viewAs ? viewAs.mode === 'parent' : user.role === 'parent';
  const readOnly = Boolean(viewAs);
  const [childPayloads, setChildPayloads] = useState<Record<number, StudentPayload>>({});
  const [tab, setTab] = useState<Tab>('home');
  const [children, setChildren] = useState<ChildSummary[]>([]);
  const [totalFeesDue, setTotalFeesDue] = useState(0);
  const [selectedChildId, setSelectedChildId] = useState<number | null>(null);
  const [data, setData] = useState<StudentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [onlineClasses, setOnlineClasses] = useState<OnlineClass[]>([]);
  const [showReportCard, setShowReportCard] = useState(false);
  const [attPage, setAttPage] = useState(1);
  const [leaveForm, setLeaveForm] = useState({ fromDate: todayISO(), toDate: todayISO(), leaveType: 'sick', reason: '' });

  const loadChild = useCallback(async (childId: number) => {
    setLoading(true);
    setError('');
    // Admin view-as parent mode: the child's full record was preloaded with
    // the parent payload — no extra request needed.
    if (viewAs?.mode === 'parent') {
      const payload = childPayloads[childId];
      if (payload) {
        setData(payload);
        setSelectedChildId(childId);
      } else {
        setError('Could not load the student record.');
      }
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`/api/parent?childId=${childId}`);
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not load the student record.');
      setData(d as StudentPayload);
      setSelectedChildId(childId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the student record.');
    } finally {
      setLoading(false);
    }
  }, [viewAs?.mode, childPayloads]);

  const loadOwn = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/student');
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not load your record.');
      setData(d as StudentPayload);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your record.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load: student loads their own record; parent loads the children list.
  // Admin view-as mode loads from the admin view-as endpoint instead.
  useEffect(() => {
    if (viewAs?.mode === 'student') {
      setLoading(true);
      setError('');
      fetch(`/api/admin/view-as?type=student&id=${viewAs.studentId}`)
        .then((r) => r.json())
        .then((d) => {
          if (!d.ok) throw new Error(d.error || 'Could not load the student record.');
          setData(d as StudentPayload);
          setLoading(false);
        })
        .catch((e) => {
          setError(e instanceof Error ? e.message : 'Could not load the student record.');
          setLoading(false);
        });
      return;
    }
    if (viewAs?.mode === 'parent') {
      setLoading(true);
      setError('');
      fetch(`/api/admin/view-as?type=parent&id=${viewAs.parentId}`)
        .then((r) => r.json())
        .then((d) => {
          if (!d.ok) throw new Error(d.error || 'Could not load the parent record.');
          setChildren(d.children as ChildSummary[]);
          setTotalFeesDue(d.totalFeesDue as number);
          const map: Record<number, StudentPayload> = {};
          for (const [k, v] of Object.entries((d.childPayloads || {}) as Record<string, StudentPayload>)) {
            if (v) map[Number(k)] = v;
          }
          setChildPayloads(map);
          const first = (d.children as ChildSummary[])[0];
          if (first && map[first.studentId]) {
            setData(map[first.studentId]);
            setSelectedChildId(first.studentId);
          }
          setLoading(false);
        })
        .catch((e) => {
          setError(e instanceof Error ? e.message : 'Could not load the parent record.');
          setLoading(false);
        });
      return;
    }
    if (!isParent) {
      loadOwn();
      return;
    }
    setLoading(true);
    fetch('/api/parent')
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok) throw new Error(d.error || 'Could not load your children.');
        setChildren(d.children as ChildSummary[]);
        setTotalFeesDue(d.totalFeesDue as number);
        if ((d.children as ChildSummary[]).length > 0) {
          void loadChild((d.children as ChildSummary[])[0].studentId);
        } else {
          setLoading(false);
        }
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : 'Could not load your children.');
        setLoading(false);
      });
  }, [isParent, loadOwn, loadChild, viewAs]);

  const loadOnline = useCallback(async () => {
    if (!data?.profile.classId) return;
    try {
      const res = await fetch(`/api/online-classes?classId=${data.profile.classId}`);
      const d = await res.json();
      const raw = (d.rows || d.classes || d.onlineClasses || []) as {
        id: number; title: string; class_id: number | null; subject: string;
        class_date: string; class_time: string; meet_link: string; type: string;
        video_url: string; video_path: string; status: string;
      }[];
      const list: OnlineClass[] = raw.map((c) => ({
        id: c.id, title: c.title, classId: c.class_id, subject: c.subject,
        classDate: c.class_date, classTime: c.class_time, meetLink: c.meet_link,
        type: c.type, videoUrl: c.video_url, videoPath: c.video_path, status: c.status,
      }));
      setOnlineClasses(list.filter((c) => !c.classId || c.classId === data.profile.classId));
    } catch {
      setOnlineClasses([]);
    }
  }, [data]);

  useEffect(() => {
    if (tab === 'online') loadOnline();
  }, [tab, loadOnline]);

  async function applyLeave(e: React.FormEvent) {
    e.preventDefault();
    const studentId = data?.profile.id;
    if (!studentId) return;
    if (!leaveForm.reason.trim()) {
      setError('Please enter a reason for the leave.');
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          studentId,
          fromDate: leaveForm.fromDate,
          toDate: leaveForm.toDate,
          leaveType: leaveForm.leaveType,
          reason: leaveForm.reason,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not submit the leave application.');
      setNotice('Leave application submitted.');
      setLeaveForm({ fromDate: todayISO(), toDate: todayISO(), leaveType: 'sick', reason: '' });
      if (isParent && selectedChildId) loadChild(selectedChildId);
      else loadOwn();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not submit the leave application.');
    }
  }

  const attPages = Math.max(1, Math.ceil((data?.attendance.history.length ?? 0) / PAGE_SIZE));
  const attPageRows = (data?.attendance.history ?? []).slice((attPage - 1) * PAGE_SIZE, attPage * PAGE_SIZE);
  const selectedChild = children.find((c) => c.studentId === selectedChildId) ?? null;
  const liveClasses = onlineClasses.filter((c) => c.status === 'live' && c.type === 'live');
  const recordedClasses = onlineClasses.filter((c) => c.type === 'recorded' || c.videoUrl || c.videoPath);

  return (
    <div>
      <div className="topbar">
        <div>
          <h1>{isParent ? 'Parent Panel' : `Welcome, ${data?.profile.name ?? user.displayName}`}</h1>
          <p className="muted">{user.username}</p>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {notice && <div className="success">{notice}</div>}

      {isParent && (
        <div className="card">
          <h2>My Children</h2>
          <div className="grid3">
            <div className="stat">
              <div className="num">{children.length}</div>
              <div className="lbl">Children Linked</div>
            </div>
            <div className="stat">
              <div className="num">{formatPKR(totalFeesDue)}</div>
              <div className="lbl">Total Fees Due</div>
            </div>
            <div className="stat">
              <div className="num">{children.reduce((s, c) => s + c.pendingLeaves, 0)}</div>
              <div className="lbl">Pending Leave Requests</div>
            </div>
          </div>
          {children.length === 0 && <p className="muted">No children are linked to this parent account yet. Please contact the academy office.</p>}
          <div className="grid3">
            {children.map((c) => (
              <div
                key={c.studentId}
                className="card"
              >
                {c.photoPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/files/${c.photoPath}`} alt={`Photo of ${c.name}`} style={{ width: 80 }} />
                ) : null}
                <h3>{c.name}</h3>
                <p className="muted">
                  {c.className} · Roll No {c.rollNo}
                  <br />
                  Attendance: {c.attendancePct}% · Fees due: {formatPKR(c.feeDue)}
                  <br />
                  Pending leaves: {c.pendingLeaves}
                  {c.missingDocs.length > 0 && (
                    <>
                      <br />
                      Missing documents: {c.missingDocs.join(', ')}
                    </>
                  )}
                </p>
                <button
                  type="button"
                  className={`btn btn-sm${selectedChildId === c.studentId ? '' : ' btn-secondary'}`}
                  onClick={() => loadChild(c.studentId)}
                >
                  {selectedChildId === c.studentId ? 'Viewing' : 'View Record'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && <p className="muted">Loading…</p>}

      {data && (
        <div>
          {isParent && selectedChild && (
            <p className="muted">
              Viewing record for <strong>{selectedChild.name}</strong> — switch child with one click above.
            </p>
          )}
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
                  <div className="num">{data.attendance.pct}%</div>
                  <div className="lbl">Attendance</div>
                </div>
                <div className="stat">
                  <div className="num">{formatPKR(data.feeDueTotal)}</div>
                  <div className="lbl">Fees Due</div>
                </div>
                <div className="stat">
                  <div className="num">{data.results.length}</div>
                  <div className="lbl">Results Recorded</div>
                </div>
                <div className="stat">
                  <div className="num">{data.leaves.filter((l) => l.status === 'pending').length}</div>
                  <div className="lbl">Pending Leaves</div>
                </div>
              </div>
              <div className="card">
                <h2>Profile</h2>
                {data.profile.photoPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/files/${data.profile.photoPath}`} alt={`Photo of ${data.profile.name}`} style={{ width: 120 }} />
                ) : null}
                <p>
                  <strong>{data.profile.name}</strong>
                  <br />
                  <span className="muted">
                    Class: {data.profile.className} · Roll No: {data.profile.rollNo}
                    <br />
                    Father Name: {data.profile.fatherName} · Parent Phone: {data.profile.parentPhone}
                    <br />
                    Card No: {data.profile.cardCode} · Admission Date: {data.profile.admissionDate}
                  </span>
                </p>
                {data.missingDocs.length > 0 && (
                  <div className="error">
                    Missing documents: {data.missingDocs.join(', ')}. Please submit them to the academy office.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'attendance' && (
            <div className="card">
              <h2>Attendance</h2>
              <div className="grid4">
                <div className="stat">
                  <div className="num">{data.attendance.present}</div>
                  <div className="lbl">Present</div>
                </div>
                <div className="stat">
                  <div className="num">{data.attendance.absent}</div>
                  <div className="lbl">Absent</div>
                </div>
                <div className="stat">
                  <div className="num">{data.attendance.leave}</div>
                  <div className="lbl">Leave</div>
                </div>
                <div className="stat">
                  <div className="num">{data.attendance.pct}%</div>
                  <div className="lbl">Attendance Rate</div>
                </div>
              </div>
              <div className="progress">
                <div style={{ width: `${data.attendance.pct}%` }} />
              </div>
              <hr className="hr" />
              {data.attendance.history.length === 0 && <p className="muted">No attendance recorded yet.</p>}
              {data.attendance.history.length > 0 && (
                <div>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Status</th>
                          <th>Method</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attPageRows.map((h) => (
                          <tr key={h.id}>
                            <td>{h.date}</td>
                            <td>
                              {h.status === 'present' ? (
                                <span className="badge badge-green">Present</span>
                              ) : h.status === 'absent' ? (
                                <span className="badge badge-red">Absent</span>
                              ) : h.status === 'leave' ? (
                                <span className="badge badge-amber">Leave</span>
                              ) : (
                                <span className="badge badge-blue">{h.status}</span>
                              )}
                            </td>
                            <td>{h.method}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pager page={attPage} pages={attPages} onPage={setAttPage} />
                </div>
              )}
            </div>
          )}

          {tab === 'fees' && (
            <div className="card">
              <h2>Fees</h2>
              <p>
                Total due: <strong>{formatPKR(data.feeDueTotal)}</strong>
              </p>
              {data.fees.length === 0 && <p className="muted">No fee records yet.</p>}
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Fee</th>
                      <th>Paid</th>
                      <th>Balance</th>
                      <th>Status</th>
                      <th>Challan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.fees.map((f) => (
                      <tr key={f.id}>
                        <td>{monthLabel(f.month)}</td>
                        <td>{formatPKR(f.amount)}</td>
                        <td>{formatPKR(f.paidAmount)}</td>
                        <td>{formatPKR(f.balance)}</td>
                        <td>
                          {f.status === 'paid' ? (
                            <span className="badge badge-green">Paid</span>
                          ) : f.status === 'partial' ? (
                            <span className="badge badge-amber">Partial</span>
                          ) : (
                            <span className="badge badge-red">Unpaid</span>
                          )}
                        </td>
                        <td>
                          <a
                            className="btn btn-secondary btn-sm"
                            href={`/api/fees/challan?feeId=${f.id}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Challan PDF
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'results' && (
            <div>
              <div className="card">
                <h2>Results</h2>
                <div className="btn-row">
                  <button type="button" className="btn" onClick={() => setShowReportCard(true)}>
                    View Report Card
                  </button>
                </div>
                {data.results.length === 0 && <p className="muted">No results recorded yet.</p>}
                <div className="grid2">
                  {data.results.map((r, i) => (
                    <div className="card" key={`${r.examTitle}-${r.subject}-${i}`}>
                      <h3>
                        {r.subject} — {r.examTitle}
                      </h3>
                      <p className="muted">{r.examDate}</p>
                      <p>
                        Marks: {r.obtainedMarks} / {r.totalMarks} ({r.pct}%)
                      </p>
                      <p>
                        Grade: <span className="badge badge-blue">{r.grade}</span>
                      </p>
                      <p className="muted">{r.comment}</p>
                    </div>
                  ))}
                </div>
              </div>
              {showReportCard && (
                <ReportCardModal user={user} studentId={data.profile.id} onClose={() => setShowReportCard(false)} />
              )}
            </div>
          )}

          {tab === 'timetable' && (
            <div className="card">
              <h2>Timetable — {data.profile.className}</h2>
              {data.timetable.length === 0 && <p className="muted">No timetable published for this class yet.</p>}
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Period</th>
                      <th>Time</th>
                      <th>Subject</th>
                      <th>Teacher</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.timetable.map((t) => (
                      <tr key={t.id}>
                        <td>{t.day}</td>
                        <td>{t.period}</td>
                        <td>
                          {t.startTime} — {t.endTime}
                        </td>
                        <td>{t.subject}</td>
                        <td>{t.teacherName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'leave' && (
            <div>
              {!readOnly && (
                <div className="card">
                  <h2>Apply for Leave{isParent ? ` — ${data.profile.name}` : ''}</h2>
                  <form onSubmit={applyLeave}>
                  <div className="form-row">
                    <div>
                      <label className="label" htmlFor="leave-from">
                        From
                      </label>
                      <input
                        id="leave-from"
                        type="date"
                        className="input"
                        value={leaveForm.fromDate}
                        onChange={(e) => setLeaveForm((f) => ({ ...f, fromDate: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="leave-to">
                        To
                      </label>
                      <input
                        id="leave-to"
                        type="date"
                        className="input"
                        value={leaveForm.toDate}
                        onChange={(e) => setLeaveForm((f) => ({ ...f, toDate: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="leave-type">
                        Type
                      </label>
                      <select
                        id="leave-type"
                        className="select"
                        value={leaveForm.leaveType}
                        onChange={(e) => setLeaveForm((f) => ({ ...f, leaveType: e.target.value }))}
                      >
                        <option value="sick">Sick</option>
                        <option value="personal">Personal</option>
                        <option value="family">Family</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>
                  <label className="label" htmlFor="leave-reason">
                    Reason
                  </label>
                  <textarea
                    id="leave-reason"
                    className="textarea"
                    value={leaveForm.reason}
                    onChange={(e) => setLeaveForm((f) => ({ ...f, reason: e.target.value }))}
                    placeholder="Please describe the reason for the leave."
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
                <h2>Leave History</h2>
                {data.leaves.length === 0 && <p className="muted">No leave applications yet.</p>}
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
                      {data.leaves.map((l) => (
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
                          <td>{l.status === 'rejected' ? l.reviewerNote || 'No reason given.' : l.reviewerNote || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'documents' && (
            <div className="card">
              <h2>Documents</h2>
              {data.missingDocs.length > 0 && (
                <div className="error">Missing documents: {data.missingDocs.join(', ')}. Please submit them to the academy office.</div>
              )}
              <DocumentsTab user={user} ownerType="student" ownerId={data.profile.id} ownerName={data.profile.name} readOnly={readOnly} />
            </div>
          )}

          {tab === 'online' && (
            <div>
              <div className="card">
                <h2>Live Classes</h2>
                {liveClasses.length === 0 && <p className="muted">No live class is running right now.</p>}
                {liveClasses.map((c) => (
                  <div key={c.id} className="card">
                    <h3>
                      {c.title} — {c.subject}
                    </h3>
                    <p className="muted">
                      {c.classDate} {c.classTime} · <span className="badge badge-green">Live</span>
                    </p>
                    {c.meetLink && (
                      <a className="btn btn-green" href={c.meetLink} target="_blank" rel="noreferrer">
                        Join Live Class
                      </a>
                    )}
                  </div>
                ))}
              </div>
              <div className="card">
                <h2>Recorded Classes</h2>
                {recordedClasses.length === 0 && <p className="muted">No recorded classes yet.</p>}
                {recordedClasses.map((c) => {
                  const yt = c.videoUrl ? youtubeEmbed(c.videoUrl) : null;
                  const drive = c.videoUrl ? driveEmbed(c.videoUrl) : null;
                  return (
                    <div key={c.id} className="card">
                      <h3>
                        {c.title} — {c.subject}
                      </h3>
                      <p className="muted">{c.classDate}</p>
                      {yt ? (
                        <iframe src={yt} title={c.title} allowFullScreen style={{ width: '100%' }} height={360} />
                      ) : drive ? (
                        <iframe src={drive} title={c.title} allowFullScreen style={{ width: '100%' }} height={360} />
                      ) : c.videoPath ? (
                        // eslint-disable-next-line jsx-a11y/media-has-caption
                        <video src={`/api/files/${c.videoPath}`} controls style={{ width: '100%' }} />
                      ) : c.videoUrl ? (
                        <a className="btn btn-secondary" href={c.videoUrl} target="_blank" rel="noreferrer">
                          Watch Recording
                        </a>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import ReportCardModal from './ReportCardModal';

interface ClassRow {
  id: number;
  name: string;
  section: string;
}

interface ExamRow {
  id: number;
  title: string;
  class_id: number;
  subject: string;
  exam_type: string;
  exam_date: string;
  total_marks: number;
  class_name: string | null;
  class_section: string | null;
}

interface ResultRow {
  studentId: number;
  studentName: string;
  rollNo: string;
  hasResult: boolean;
  obtained: number | null;
  pct: number | null;
  grade: string | null;
  comment: string | null;
  remarks: string;
}

const EXAM_TYPES = ['test', 'midterm', 'final', 'monthly', 'quiz'];

function gradeFromPct(pct: number): string {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'F';
}

function commentFromPct(pct: number): string {
  if (pct >= 90) return 'Outstanding performance! Keep up the excellent work.';
  if (pct >= 80) return 'Excellent work! A little more effort can take you to the top.';
  if (pct >= 70) return 'Good performance. Keep revising regularly to improve further.';
  if (pct >= 60) return 'Satisfactory performance. More focus and practice are needed.';
  if (pct >= 50) return 'Passed, but performance is weak. Please work harder and seek help where needed.';
  return 'Needs improvement. Please study regularly and ask your teacher for guidance.';
}

export default function ExamsTab({ user }: { user: SessionUser }) {
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const [title, setTitle] = useState('');
  const [classId, setClassId] = useState<number>(0);
  const [subject, setSubject] = useState('');
  const [examType, setExamType] = useState('test');
  const [examDate, setExamDate] = useState('');
  const [totalMarks, setTotalMarks] = useState('100');
  const [editingId, setEditingId] = useState<number | null>(null);

  const [selectedExam, setSelectedExam] = useState<ExamRow | null>(null);
  const [resultRows, setResultRows] = useState<ResultRow[]>([]);
  const [marksInput, setMarksInput] = useState<Record<number, string>>({});
  const [savingMarks, setSavingMarks] = useState<number | null>(null);
  const [reportStudentId, setReportStudentId] = useState<number | null>(null);
  void user;

  const loadExams = useCallback(async (p: number) => {
    setLoading(true);
    setErrMsg('');
    try {
      const res = await fetch(`/api/exams?page=${p}&limit=25`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load exams.');
      setExams(data.rows || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load exams.');
    } finally {
      setLoading(false);
    }
  }, []);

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
    loadExams(1);
  }, [loadExams]);

  useEffect(() => {
    loadExams(page);
  }, [page, loadExams]);

  async function loadResults(exam: ExamRow) {
    setSelectedExam(exam);
    const res = await fetch(`/api/results?examId=${exam.id}`);
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Could not load marks.');
      return;
    }
    const list: ResultRow[] = data.rows || [];
    setResultRows(list);
    const m: Record<number, string> = {};
    for (const r of list) m[r.studentId] = r.hasResult && r.obtained !== null ? String(r.obtained) : '';
    setMarksInput(m);
  }

  function resetForm() {
    setTitle('');
    setSubject('');
    setExamType('test');
    setExamDate('');
    setTotalMarks('100');
    setEditingId(null);
    if (classes.length > 0) setClassId(classes[0].id);
  }

  async function saveExam(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    const res = await fetch('/api/exams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: editingId ? 'update' : 'create',
        id: editingId || undefined,
        title,
        class_id: classId,
        subject,
        exam_type: examType,
        exam_date: examDate,
        total_marks: Number(totalMarks),
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Exam could not be saved.');
      return;
    }
    setMsg(editingId ? 'Exam updated.' : 'Exam created.');
    resetForm();
    loadExams(page);
  }

  function startEdit(exam: ExamRow) {
    setEditingId(exam.id);
    setTitle(exam.title);
    setClassId(exam.class_id);
    setSubject(exam.subject || '');
    setExamType(exam.exam_type || 'test');
    setExamDate(exam.exam_date || '');
    setTotalMarks(String(exam.total_marks));
  }

  async function deleteExam(exam: ExamRow) {
    if (!window.confirm(`Delete the exam "${exam.title}"? Saved marks for this exam will also be removed.`)) return;
    const res = await fetch(`/api/exams?id=${exam.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Exam could not be deleted.');
      return;
    }
    setMsg('Exam deleted.');
    if (selectedExam?.id === exam.id) {
      setSelectedExam(null);
      setResultRows([]);
    }
    loadExams(page);
  }

  async function saveMarks(row: ResultRow) {
    if (!selectedExam) return;
    const obtained = Number(marksInput[row.studentId]);
    if (Number.isNaN(obtained) || obtained < 0) {
      setErrMsg('Please enter valid obtained marks.');
      return;
    }
    setSavingMarks(row.studentId);
    setErrMsg('');
    const res = await fetch('/api/results', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ examId: selectedExam.id, studentId: row.studentId, obtainedMarks: obtained }),
    });
    const data = await res.json();
    setSavingMarks(null);
    if (!data.ok) {
      setErrMsg(data.error || 'Marks could not be saved.');
      return;
    }
    setMsg(`Marks saved for ${row.studentName}${data.smsQueued ? ' — result SMS queued for the parent.' : ''}`);
    loadResults(selectedExam);
  }

  return (
    <div>
      <h2>Exams &amp; Results</h2>
      <p className="muted">Create exams, enter marks and view report cards. Saving marks automatically queues a result SMS for the parent when result alerts are on.</p>
      {msg && <p className="success">{msg}</p>}
      {errMsg && <p className="error">{errMsg}</p>}

      <div className="card">
        <h3>{editingId ? 'Edit Exam' : 'Create Exam'}</h3>
        <form onSubmit={saveExam}>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="exam-title">Title</label>
              <input id="exam-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Monthly Test - January 2027" required />
            </div>
            <div>
              <label className="label" htmlFor="exam-class">Class</label>
              <select id="exam-class" className="select" value={classId} onChange={(e) => setClassId(Number(e.target.value))}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.section ? ` (${c.section})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-row">
            <div>
              <label className="label" htmlFor="exam-subject">Subject</label>
              <input id="exam-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Mathematics" />
            </div>
            <div>
              <label className="label" htmlFor="exam-type">Exam Type</label>
              <select id="exam-type" className="select" value={examType} onChange={(e) => setExamType(e.target.value)}>
                {EXAM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="exam-date">Exam Date</label>
              <input id="exam-date" className="input" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="exam-total">Total Marks</label>
              <input id="exam-total" className="input" type="number" min={1} value={totalMarks} onChange={(e) => setTotalMarks(e.target.value)} />
            </div>
          </div>
          <div className="btn-row">
            <button className="btn" type="submit">
              {editingId ? 'Update Exam' : 'Create Exam'}
            </button>
            {editingId && (
              <button className="btn btn-secondary" type="button" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      </div>

      {loading ? (
        <p className="muted">Loading exams…</p>
      ) : exams.length === 0 ? (
        <p className="muted">No exams yet. Create one above.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Class</th>
                  <th>Subject</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th>Total Marks</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {exams.map((ex) => (
                  <tr key={ex.id}>
                    <td>{ex.title}</td>
                    <td>
                      {ex.class_name || '—'}
                      {ex.class_section ? ` (${ex.class_section})` : ''}
                    </td>
                    <td>{ex.subject || '—'}</td>
                    <td>{ex.exam_type}</td>
                    <td>{ex.exam_date || '—'}</td>
                    <td>{ex.total_marks}</td>
                    <td>
                      <span className="btn-row" style={{ margin: 0 }}>
                        <button className="btn btn-sm" type="button" onClick={() => loadResults(ex)}>
                          Enter Marks
                        </button>
                        <button className="btn btn-sm btn-secondary" type="button" onClick={() => startEdit(ex)}>
                          Edit
                        </button>
                        <button className="btn btn-sm btn-danger" type="button" onClick={() => deleteExam(ex)}>
                          Delete
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="btn-row">
            <span className="muted">
              Page {page} of {pages} — {total} exam(s)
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

      {selectedExam && (
        <div className="card">
          <h3>
            Marks — {selectedExam.title} ({selectedExam.subject || 'General'}) · Total {selectedExam.total_marks}
          </h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Roll No</th>
                  <th>Student</th>
                  <th>Obtained</th>
                  <th>%</th>
                  <th>Grade</th>
                  <th>Comment</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {resultRows.map((r) => {
                  const val = Number(marksInput[r.studentId]);
                  const hasVal = marksInput[r.studentId] !== '' && !Number.isNaN(val);
                  const pct = hasVal ? Math.round((val / selectedExam.total_marks) * 1000) / 10 : null;
                  return (
                    <tr key={r.studentId}>
                      <td>{r.rollNo || '—'}</td>
                      <td>{r.studentName}</td>
                      <td>
                        <input
                          className="input"
                          style={{ width: 90 }}
                          type="number"
                          min={0}
                          max={selectedExam.total_marks}
                          value={marksInput[r.studentId] ?? ''}
                          onChange={(e) => setMarksInput((prev) => ({ ...prev, [r.studentId]: e.target.value }))}
                        />
                      </td>
                      <td>{pct !== null ? `${pct}%` : '—'}</td>
                      <td>{pct !== null ? gradeFromPct(pct) : '—'}</td>
                      <td>{pct !== null ? commentFromPct(pct) : '—'}</td>
                      <td>
                        <span className="btn-row" style={{ margin: 0 }}>
                          <button className="btn btn-sm btn-green" type="button" disabled={savingMarks === r.studentId} onClick={() => saveMarks(r)}>
                            {savingMarks === r.studentId ? 'Saving…' : 'Save'}
                          </button>
                          <button className="btn btn-sm btn-secondary" type="button" onClick={() => setReportStudentId(r.studentId)}>
                            Report Card
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {reportStudentId !== null && (
        <ReportCardModal user={user} studentId={reportStudentId} onClose={() => setReportStudentId(null)} />
      )}
    </div>
  );
}

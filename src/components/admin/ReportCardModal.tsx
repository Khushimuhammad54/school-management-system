'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

interface ReportSubject {
  subject: string;
  obtained: number;
  total: number;
  pct: number;
  grade: string;
}

interface ReportData {
  student: { id: number; name: string; fatherName: string; rollNo: string };
  class: string;
  classTeacher: string;
  scopeLabel: string;
  subjects: ReportSubject[];
  grandObtained: number;
  grandTotal: number;
  overallPct: number;
  overallGrade: string;
  comment: string;
  position: number | null;
  totalStudents: number;
  attendancePct: number | null;
  exams: { id: number; title: string; subject: string; examDate: string }[];
}

export default function ReportCardModal({ user, studentId, onClose }: { user: SessionUser; studentId: number; onClose: () => void }) {
  const [data, setData] = useState<ReportData | null>(null);
  const [examId, setExamId] = useState('');
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [downloading, setDownloading] = useState(false);
  void user;

  const load = useCallback(async (eid: string) => {
    setLoading(true);
    setErrMsg('');
    try {
      const res = await fetch(`/api/report-card?studentId=${studentId}&examId=${eid}`);
      const d = await res.json();
      if (!d.ok) throw new Error(d.error || 'Could not load the report card.');
      setData(d);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load the report card.');
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    load('');
  }, [load]);

  async function downloadPdf() {
    setDownloading(true);
    try {
      const res = await fetch(`/api/report-card?studentId=${studentId}&examId=${examId}&pdf=1`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: 'Could not download the PDF.' }));
        setErrMsg(d.error || 'Could not download the PDF.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `report-card-${studentId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  }

  function changeScope(eid: string) {
    setExamId(eid);
    load(eid);
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="topbar">
          <h2>Report Card</h2>
          <button className="btn btn-secondary btn-sm" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        {errMsg && <p className="error">{errMsg}</p>}
        <div className="form-row">
          <div>
            <label className="label" htmlFor="rc-scope">Exam Scope</label>
            <select id="rc-scope" className="select" value={examId} onChange={(e) => changeScope(e.target.value)}>
              <option value="">Sab Exams (Complete Record)</option>
              {(data?.exams || []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                  {ex.subject ? ` — ${ex.subject}` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="btn-row">
          <button className="btn" type="button" disabled={downloading || !data} onClick={downloadPdf}>
            {downloading ? 'Preparing PDF…' : 'Print Report Card (PDF)'}
          </button>
        </div>

        {loading ? (
          <p className="muted">Loading report card…</p>
        ) : data ? (
          <div className="card">
            <h3 style={{ textAlign: 'center' }}>Report Card</h3>
            <p className="muted" style={{ textAlign: 'center' }}>
              {data.scopeLabel}
            </p>
            <div className="grid2">
              <p>
                <strong>Student Name:</strong> {data.student.name}
                <br />
                <strong>Father Name:</strong> {data.student.fatherName || '—'}
                <br />
                <strong>Class Teacher:</strong> {data.classTeacher || '—'}
              </p>
              <p>
                <strong>Class:</strong> {data.class}
                <br />
                <strong>Roll No:</strong> {data.student.rollNo || '—'}
                <br />
                <strong>Class Position:</strong> {data.position ? `${data.position} of ${data.totalStudents}` : 'Not ranked'}
              </p>
            </div>
            {data.subjects.length === 0 ? (
              <p className="muted">No results recorded in this scope.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Obtained</th>
                      <th>Total</th>
                      <th>%</th>
                      <th>Grade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.subjects.map((s) => (
                      <tr key={s.subject}>
                        <td>{s.subject}</td>
                        <td>{s.obtained}</td>
                        <td>{s.total}</td>
                        <td>{s.pct}%</td>
                        <td>{s.grade}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <hr className="hr" />
            <p>
              <strong>Grand Total:</strong> {data.grandObtained} / {data.grandTotal}
              <br />
              <strong>Overall Percentage:</strong> {data.overallPct}%
              <br />
              <strong>Overall Grade:</strong> {data.overallGrade}
              <br />
              <strong>Attendance:</strong> {data.attendancePct === null ? 'Not recorded' : `${data.attendancePct}%`}
            </p>
            <p>
              <strong>Teacher&apos;s Comment:</strong> {data.comment}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

import type { DatabaseSync } from 'node:sqlite';
import { commentFromPct, gradeFromPct, pctOf } from './utils';

export const STUDENT_DOC_CHECKLIST = [
  'B-Form/CNIC',
  'Birth Certificate',
  'Admission Form',
  'Previous School Certificate / Last Result Card',
  'Passport Photo',
] as const;

export function isLinkedChild(db: DatabaseSync, parentUserId: number, studentId: number): boolean {
  const row = db
    .prepare('SELECT id FROM parent_children WHERE parent_user_id = ? AND student_id = ?')
    .get(parentUserId, studentId) as { id: number } | undefined;
  return Boolean(row);
}

/** Full student portal payload — the same shape returned by /api/student and /api/parent?childId=. */
export function buildStudentPayload(db: DatabaseSync, studentId: number) {
  const profileRow = db
    .prepare(
      `SELECT s.*, c.name AS class_name
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(studentId) as
    | {
        id: number;
        name: string;
        father_name: string;
        parent_name: string;
        parent_phone: string;
        class_id: number | null;
        roll_no: string;
        admission_date: string;
        monthly_fee: number;
        address: string;
        photo_path: string;
        card_code: string;
        status: string;
        class_name: string | null;
      }
    | undefined;
  if (!profileRow) return null;

  const profile = {
    id: profileRow.id,
    name: profileRow.name,
    fatherName: profileRow.father_name,
    parentName: profileRow.parent_name,
    parentPhone: profileRow.parent_phone,
    classId: profileRow.class_id,
    className: profileRow.class_name ?? '',
    rollNo: profileRow.roll_no,
    admissionDate: profileRow.admission_date,
    monthlyFee: profileRow.monthly_fee,
    address: profileRow.address,
    photoPath: profileRow.photo_path,
    cardCode: profileRow.card_code,
    status: profileRow.status,
  };

  const attRows = db
    .prepare(
      `SELECT id, student_id, class_id, date, status, method, snapshot_path
       FROM attendance WHERE student_id = ? ORDER BY date DESC`
    )
    .all(studentId) as {
    id: number;
    student_id: number;
    class_id: number | null;
    date: string;
    status: string;
    method: string;
    snapshot_path: string;
  }[];
  const present = attRows.filter((r) => r.status === 'present').length;
  const absent = attRows.filter((r) => r.status === 'absent').length;
  const leave = attRows.filter((r) => r.status === 'leave').length;
  const total = attRows.length;
  const attendance = {
    history: attRows.map((r) => ({
      id: r.id,
      date: r.date,
      status: r.status,
      method: r.method,
      classId: r.class_id,
      snapshotPath: r.snapshot_path,
    })),
    present,
    absent,
    leave,
    total,
    pct: total ? Math.round((present / total) * 1000) / 10 : 0,
  };

  const feeRows = db
    .prepare(
      `SELECT id, month, amount, paid_amount, status, paid_date
       FROM fees WHERE student_id = ? ORDER BY month DESC`
    )
    .all(studentId) as {
    id: number;
    month: string;
    amount: number;
    paid_amount: number;
    status: string;
    paid_date: string;
  }[];
  const fees = feeRows.map((f) => ({
    id: f.id,
    month: f.month,
    amount: f.amount,
    paidAmount: f.paid_amount,
    balance: Math.max(0, f.amount - f.paid_amount),
    status: f.status,
    paidDate: f.paid_date,
  }));
  const feeDueTotal = fees.reduce((sum, f) => sum + f.balance, 0);

  const resultRows = db
    .prepare(
      `SELECT e.title AS exam_title, e.subject, e.exam_date, e.total_marks,
              r.obtained_marks
       FROM results r JOIN exams e ON e.id = r.exam_id
       WHERE r.student_id = ? ORDER BY e.exam_date DESC, e.subject ASC`
    )
    .all(studentId) as {
    exam_title: string;
    subject: string;
    exam_date: string;
    total_marks: number;
    obtained_marks: number;
  }[];
  const results = resultRows.map((r) => {
    const pct = pctOf(r.obtained_marks, r.total_marks);
    return {
      examTitle: r.exam_title,
      subject: r.subject,
      examDate: r.exam_date,
      obtainedMarks: r.obtained_marks,
      totalMarks: r.total_marks,
      pct,
      grade: gradeFromPct(pct),
      comment: commentFromPct(pct),
    };
  });

  const timetable = profileRow.class_id
    ? (db
        .prepare(
          `SELECT t.id, t.day, t.period, t.start_time, t.end_time, t.subject,
                  te.name AS teacher_name
           FROM timetable t LEFT JOIN teachers te ON te.id = t.teacher_id
           WHERE t.class_id = ?
           ORDER BY CASE t.day
             WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
             WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6
             ELSE 7 END, t.period ASC`
        )
        .all(profileRow.class_id) as {
        id: number;
        day: string;
        period: number;
        start_time: string;
        end_time: string;
        subject: string;
        teacher_name: string | null;
      }[]
      ).map((t) => ({
        id: t.id,
        day: t.day,
        period: t.period,
        startTime: t.start_time,
        endTime: t.end_time,
        subject: t.subject,
        teacherName: t.teacher_name ?? '',
      }))
    : [];

  const leaves = (
    db
      .prepare(
        `SELECT id, from_date, to_date, leave_type, reason, status, reviewer_note, created_at
         FROM leaves WHERE student_id = ? ORDER BY created_at DESC`
      )
      .all(studentId) as {
      id: number;
      from_date: string;
      to_date: string;
      leave_type: string;
      reason: string;
      status: string;
      reviewer_note: string;
      created_at: string;
    }[]
  ).map((l) => ({
    id: l.id,
    fromDate: l.from_date,
    toDate: l.to_date,
    leaveType: l.leave_type,
    reason: l.reason,
    status: l.status,
    reviewerNote: l.reviewer_note,
    createdAt: l.created_at,
  }));

  const documents = (
    db
      .prepare(
        `SELECT id, doc_type, file_name, mime, size, path, uploaded_at
         FROM documents WHERE owner_type = 'student' AND owner_id = ?
         ORDER BY uploaded_at DESC`
      )
      .all(studentId) as {
      id: number;
      doc_type: string;
      file_name: string;
      mime: string;
      size: number;
      path: string;
      uploaded_at: string;
    }[]
  ).map((d) => ({
    id: d.id,
    docType: d.doc_type,
    fileName: d.file_name,
    mime: d.mime,
    size: d.size,
    path: d.path,
    uploadedAt: d.uploaded_at,
  }));
  const uploadedTypes = new Set(documents.map((d) => d.docType));
  const missingDocs = STUDENT_DOC_CHECKLIST.filter((t) => !uploadedTypes.has(t));

  return { profile, attendance, fees, feeDueTotal, results, timetable, leaves, documents, missingDocs };
}


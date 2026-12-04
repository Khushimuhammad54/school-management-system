import { getDb } from '@/lib/db';
import { err, json, requireAuth, type SessionUser } from '@/lib/auth';
import { commentFromPct, gradeFromPct, pctOf } from '@/lib/utils';
import { buildReportCardPdf, type ReportCardData } from '@/lib/pdf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Db = ReturnType<typeof getDb>;

function teacherClassIds(db: Db, teacherId: number): number[] {
  const a = db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(teacherId) as { id: number }[];
  const b = db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(teacherId) as { class_id: number }[];
  return [...new Set([...a.map((r) => r.id), ...b.map((r) => r.class_id)])];
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const url = new URL(req.url);
  const studentId = Number(url.searchParams.get('studentId') || 0);
  const examIdParam = url.searchParams.get('examId') || '';
  const wantPdf = url.searchParams.get('pdf') === '1';
  if (!studentId) return err('Please provide a studentId.');

  const student = db
    .prepare(
      `SELECT s.*, c.name AS class_name, c.section AS class_section, c.teacher_id AS class_teacher_id
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
    )
    .get(studentId) as
    | {
        id: number;
        name: string;
        father_name: string;
        roll_no: string;
        class_id: number;
        class_name: string | null;
        class_section: string | null;
        class_teacher_id: number | null;
      }
    | undefined;
  if (!student) return err('Student not found.', 404);

  // Server-side scope checks
  if (user.role === 'student' && studentId !== user.refId) return err('You can only view your own report card.', 403);
  if (user.role === 'parent') {
    const link = db.prepare('SELECT id FROM parent_children WHERE parent_user_id = ? AND student_id = ?').get(user.id, studentId);
    if (!link) return err('This student is not linked to your account.', 403);
  }
  if (user.role === 'teacher' && (!student.class_id || !teacherClassIds(db, user.refId || 0).includes(student.class_id)))
    return err('This student is not in one of your classes.', 403);

  const classTeacher = student.class_teacher_id
    ? ((db.prepare('SELECT name FROM teachers WHERE id = ?').get(student.class_teacher_id) as { name: string } | undefined)?.name || '')
    : '';
  const className = student.class_name ? `${student.class_name}${student.class_section ? ` (${student.class_section})` : ''}` : '';

  // Exams in scope
  let exams: { id: number; title: string; subject: string; total_marks: number; exam_date: string }[];
  let scopeLabel = 'Sab Exams (Complete Record)';
  if (examIdParam) {
    const examId = Number(examIdParam);
    const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
      | { id: number; title: string; subject: string; total_marks: number; exam_date: string; class_id: number }
      | undefined;
    if (!exam) return err('Exam not found.', 404);
    if (exam.class_id !== student.class_id) return err('This exam is not for this student’s class.', 403);
    exams = [exam];
    scopeLabel = `${exam.title}${exam.subject ? ` — ${exam.subject}` : ''}`;
  } else {
    exams = db.prepare('SELECT * FROM exams WHERE class_id = ? ORDER BY exam_date ASC, id ASC').all(student.class_id) as typeof exams;
  }
  const examIds = exams.map((e) => e.id);

  // Subjects: subject name ONLY, aggregated across exams in scope
  const subjects: { subject: string; obtained: number; total: number; pct: number; grade: string }[] = [];
  if (examIds.length > 0) {
    const placeholders = examIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT e.subject AS subject, SUM(r.obtained_marks) AS obtained, SUM(e.total_marks) AS total
         FROM results r JOIN exams e ON e.id = r.exam_id
         WHERE r.student_id = ? AND r.exam_id IN (${placeholders})
         GROUP BY e.subject ORDER BY MIN(e.id)`
      )
      .all(studentId, ...examIds) as { subject: string; obtained: number; total: number }[];
    for (const r of rows) {
      const pct = pctOf(r.obtained, r.total);
      subjects.push({ subject: r.subject || 'General', obtained: r.obtained, total: r.total, pct, grade: gradeFromPct(pct) });
    }
  }
  const grandObtained = subjects.reduce((s, x) => s + x.obtained, 0);
  const grandTotal = subjects.reduce((s, x) => s + x.total, 0);
  const overallPct = pctOf(grandObtained, grandTotal);
  const overallGrade = gradeFromPct(overallPct);
  const comment = commentFromPct(overallPct);

  // Class position: rank by total among class students with results in scope
  let position: number | null = null;
  let totalStudents = 0;
  if (examIds.length > 0 && grandTotal > 0) {
    const placeholders = examIds.map(() => '?').join(',');
    const totals = db
      .prepare(
        `SELECT r.student_id AS student_id, SUM(r.obtained_marks) AS total
         FROM results r JOIN exams e ON e.id = r.exam_id
         WHERE r.exam_id IN (${placeholders})
         AND r.student_id IN (SELECT id FROM students WHERE class_id = ?)
         GROUP BY r.student_id ORDER BY total DESC`
      )
      .all(...examIds, student.class_id) as { student_id: number; total: number }[];
    totalStudents = totals.length;
    const myTotal = totals.find((t) => t.student_id === studentId)?.total;
    if (myTotal !== undefined) {
      position = 1 + totals.filter((t) => t.total > myTotal).length;
    }
  }

  // Attendance as % only
  const att = db.prepare('SELECT status, COUNT(*) AS c FROM attendance WHERE student_id = ? GROUP BY status').all(studentId) as {
    status: string;
    c: number;
  }[];
  let attTotal = 0;
  let attPresent = 0;
  for (const r of att) {
    attTotal += r.c;
    if (r.status === 'present' || r.status === 'late') attPresent += r.c;
  }
  const attendancePct = attTotal ? Math.round((attPresent / attTotal) * 1000) / 10 : null;

  const data: ReportCardData = {
    academyName: (db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as { academy_name: string } | undefined)?.academy_name || 'My Academy',
    studentName: student.name,
    fatherName: student.father_name || '',
    className,
    rollNo: student.roll_no || '',
    classTeacher,
    scopeLabel,
    subjects,
    grandObtained,
    grandTotal,
    overallPct,
    overallGrade,
    position,
    totalStudents,
    attendancePct,
  };

  if (wantPdf) {
    const pdf = buildReportCardPdf(data);
    return new Response(pdf as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="report-card-${studentId}.pdf"`,
        'Content-Length': String(pdf.length),
      },
    });
  }

  return json({
    ok: true,
    student: { id: student.id, name: student.name, fatherName: student.father_name, rollNo: student.roll_no },
    class: className,
    classTeacher,
    scopeLabel,
    subjects,
    grandObtained,
    grandTotal,
    overallPct,
    overallGrade,
    comment,
    position,
    totalStudents,
    attendancePct,
    exams: exams.map((e) => ({ id: e.id, title: e.title, subject: e.subject, examDate: e.exam_date })),
  });
}

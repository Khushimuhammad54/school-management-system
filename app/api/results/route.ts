import { getDb } from '@/lib/db';
import { err, json, requireAuth, type SessionUser } from '@/lib/auth';
import { commentFromPct, gradeFromPct, pctOf } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Db = ReturnType<typeof getDb>;

function teacherClassIds(db: Db, teacherId: number): number[] {
  const a = db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(teacherId) as { id: number }[];
  const b = db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(teacherId) as { class_id: number }[];
  return [...new Set([...a.map((r) => r.id), ...b.map((r) => r.class_id)])];
}

function canManageExam(db: Db, user: SessionUser, examClassId: number): boolean {
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher') return false;
  return teacherClassIds(db, user.refId || 0).includes(examClassId);
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const examId = Number(new URL(req.url).searchParams.get('examId') || 0);
  if (!examId) return err('Please provide an examId.');
  const exam = db.prepare(
    `SELECT e.*, c.name AS class_name, c.section AS class_section FROM exams e
     LEFT JOIN classes c ON c.id = e.class_id WHERE e.id = ?`
  ).get(examId) as
    | { id: number; title: string; class_id: number; subject: string; exam_type: string; exam_date: string; total_marks: number; class_name: string | null; class_section: string | null }
    | undefined;
  if (!exam) return err('Exam not found.', 404);
  if (user.role === 'teacher' && !teacherClassIds(db, user.refId || 0).includes(exam.class_id))
    return err('This exam is not for one of your classes.', 403);
  if (user.role === 'student') {
    const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(user.refId || 0) as { class_id: number } | undefined;
    if (!st || st.class_id !== exam.class_id) return err('This exam is not for your class.', 403);
  }
  if (user.role === 'parent') {
    const kids = db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(user.id) as { student_id: number }[];
    const classIds = kids.map((k) => (db.prepare('SELECT class_id FROM students WHERE id = ?').get(k.student_id) as { class_id: number } | undefined)?.class_id);
    if (!classIds.includes(exam.class_id)) return err('This exam is not for one of your linked children.', 403);
  }

  const students = db
    .prepare("SELECT id, name, roll_no FROM students WHERE class_id = ? AND status = 'active' ORDER BY roll_no ASC, name ASC")
    .all(exam.class_id) as { id: number; name: string; roll_no: string }[];
  const saved = db.prepare('SELECT * FROM results WHERE exam_id = ?').all(examId) as {
    student_id: number;
    obtained_marks: number;
    remarks: string;
  }[];
  const byStudent = new Map(saved.map((r) => [r.student_id, r]));
  let rows = students.map((s) => {
    const r = byStudent.get(s.id);
    if (!r) {
      return { studentId: s.id, studentName: s.name, rollNo: s.roll_no, hasResult: false, obtained: null, pct: null, grade: null, comment: null, remarks: '' };
    }
    const pct = pctOf(r.obtained_marks, exam.total_marks);
    return {
      studentId: s.id,
      studentName: s.name,
      rollNo: s.roll_no,
      hasResult: true,
      obtained: r.obtained_marks,
      pct,
      grade: gradeFromPct(pct),
      comment: commentFromPct(pct),
      remarks: r.remarks || '',
    };
  });
  if (user.role === 'student') rows = rows.filter((r) => r.studentId === user.refId);
  if (user.role === 'parent') {
    const kids = (db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(user.id) as { student_id: number }[]).map(
      (k) => k.student_id
    );
    rows = rows.filter((r) => kids.includes(r.studentId));
  }
  return json({ ok: true, exam, rows });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as {
    examId?: number;
    studentId?: number;
    obtainedMarks?: number;
    remarks?: string;
  };
  const examId = Number(body.examId || 0);
  const studentId = Number(body.studentId || 0);
  const obtained = Number(body.obtainedMarks);
  if (!examId || !studentId) return err('Please provide an exam and a student.');
  if (Number.isNaN(obtained) || obtained < 0) return err('Please enter valid obtained marks.');
  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | { id: number; title: string; class_id: number; subject: string; total_marks: number }
    | undefined;
  if (!exam) return err('Exam not found.', 404);
  if (!canManageExam(db, user, exam.class_id)) return err('You can only enter marks for your own classes.', 403);
  if (obtained > exam.total_marks) return err(`Obtained marks cannot exceed total marks (${exam.total_marks}).`);
  const st = db.prepare('SELECT * FROM students WHERE id = ? AND class_id = ?').get(studentId, exam.class_id) as
    | { id: number; name: string; parent_name: string; parent_phone: string }
    | undefined;
  if (!st) return err('Student not found in this exam class.', 404);

  const existing = db.prepare('SELECT id FROM results WHERE exam_id = ? AND student_id = ?').get(examId, studentId) as
    | { id: number }
    | undefined;
  let resultId: number;
  if (existing) {
    db.prepare('UPDATE results SET obtained_marks = ?, remarks = ? WHERE id = ?').run(obtained, String(body.remarks || ''), existing.id);
    resultId = existing.id;
  } else {
    const ins = db
      .prepare('INSERT INTO results (exam_id, student_id, obtained_marks, remarks) VALUES (?, ?, ?, ?)')
      .run(examId, studentId, obtained, String(body.remarks || ''));
    resultId = Number(ins.lastInsertRowid);
  }

  // Auto SMS: one result SMS to the parent (dedupe on exam + student).
  let smsQueued = false;
  const settings = db.prepare('SELECT result_alert FROM sms_settings WHERE id = 1').get() as { result_alert: number } | undefined;
  if ((settings?.result_alert ?? 1) === 1 && st.parent_phone) {
    const dup = db.prepare("SELECT id FROM sms_logs WHERE type = 'result' AND related_id = ?").get(resultId) as { id: number } | undefined;
    if (!dup) {
      const pct = pctOf(obtained, exam.total_marks);
      const grade = gradeFromPct(pct);
      const comment = commentFromPct(pct);
      const academy = (db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as { academy_name: string } | undefined)
        ?.academy_name || 'My Academy';
      const subjectLabel = exam.subject || exam.title;
      db.prepare(
        "INSERT INTO sms_logs (recipient_name, recipient_phone, message, type, status, related_id) VALUES (?, ?, ?, 'result', 'queued', ?)"
      ).run(
        st.parent_name || st.name,
        st.parent_phone,
        `Dear Parent, ${st.name} scored ${obtained}/${exam.total_marks} (${pct}%, Grade ${grade}) in ${subjectLabel} — ${exam.title}. ${comment} — ${academy}`,
        resultId
      );
      smsQueued = true;
    }
  }
  const pct = pctOf(obtained, exam.total_marks);
  return json({ ok: true, resultId, pct, grade: gradeFromPct(pct), comment: commentFromPct(pct), smsQueued });
}

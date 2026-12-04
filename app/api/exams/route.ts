import { getDb } from '@/lib/db';
import { err, json, requireAuth, type SessionUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Db = ReturnType<typeof getDb>;

function teacherClassIds(db: Db, teacherId: number): number[] {
  const a = db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(teacherId) as { id: number }[];
  const b = db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(teacherId) as { class_id: number }[];
  return [...new Set([...a.map((r) => r.id), ...b.map((r) => r.class_id)])];
}

function canManageClass(db: Db, user: SessionUser, classId: number): boolean {
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher') return false;
  return teacherClassIds(db, user.refId || 0).includes(classId);
}

const EXAM_TYPES = new Set(['test', 'midterm', 'final', 'monthly', 'quiz']);

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const url = new URL(req.url);
  const classIdParam = url.searchParams.get('classId');
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25)));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (classIdParam) {
    where.push('e.class_id = ?');
    params.push(Number(classIdParam));
  }
  if (user.role === 'teacher') {
    const ids = teacherClassIds(db, user.refId || 0);
    if (ids.length === 0) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push(`e.class_id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  } else if (user.role === 'student') {
    const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(user.refId || 0) as { class_id: number } | undefined;
    if (!st?.class_id) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push('e.class_id = ?');
    params.push(st.class_id);
  } else if (user.role === 'parent') {
    const kids = db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(user.id) as { student_id: number }[];
    const classIds = [...new Set(kids.map((k) => (db.prepare('SELECT class_id FROM students WHERE id = ?').get(k.student_id) as { class_id: number } | undefined)?.class_id).filter((v): v is number => !!v))];
    if (classIds.length === 0) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push(`e.class_id IN (${classIds.map(() => '?').join(',')})`);
    params.push(...classIds);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM exams e ${whereSql}`).get(...params) as { c: number }).c;
  const rows = db
    .prepare(
      `SELECT e.*, c.name AS class_name, c.section AS class_section
       FROM exams e LEFT JOIN classes c ON c.id = e.class_id
       ${whereSql} ORDER BY e.exam_date DESC, e.id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  return json({ ok: true, rows, total, page, pages: Math.ceil(total / limit) });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || 'create');

  if (action === 'delete') {
    const id = Number(body.id || 0);
    if (!id) return err('Please provide an exam id.');
    const exam = db.prepare('SELECT class_id FROM exams WHERE id = ?').get(id) as { class_id: number } | undefined;
    if (!exam) return err('Exam not found.', 404);
    if (!canManageClass(db, user, exam.class_id)) return err('You can only manage exams for your own classes.', 403);
    db.prepare('DELETE FROM exams WHERE id = ?').run(id);
    return json({ ok: true, deleted: true });
  }

  if (action === 'update') {
    const id = Number(body.id || 0);
    if (!id) return err('Please provide an exam id.');
    const exam = db.prepare('SELECT class_id FROM exams WHERE id = ?').get(id) as { class_id: number } | undefined;
    if (!exam) return err('Exam not found.', 404);
    if (!canManageClass(db, user, exam.class_id)) return err('You can only manage exams for your own classes.', 403);
    const classId = Number(body.class_id ?? body.classId ?? exam.class_id);
    if (!canManageClass(db, user, classId)) return err('You can only manage exams for your own classes.', 403);
    const examType = String(body.exam_type ?? body.examType ?? 'test');
    if (!EXAM_TYPES.has(examType)) return err('Please select a valid exam type.');
    const totalMarks = Number(body.total_marks ?? body.totalMarks ?? 100);
    if (!totalMarks || totalMarks <= 0) return err('Total marks must be greater than zero.');
    db.prepare(
      'UPDATE exams SET title = ?, class_id = ?, subject = ?, exam_type = ?, exam_date = ?, total_marks = ? WHERE id = ?'
    ).run(
      String(body.title || ''),
      classId,
      String(body.subject || ''),
      examType,
      String(body.exam_date ?? body.examDate ?? ''),
      totalMarks,
      id
    );
    return json({ ok: true, exam: db.prepare('SELECT * FROM exams WHERE id = ?').get(id) });
  }

  // create (default)
  const title = String(body.title || '').trim();
  const classId = Number(body.class_id ?? body.classId ?? 0);
  const subject = String(body.subject || '').trim();
  const examType = String(body.exam_type ?? body.examType ?? 'test');
  const examDate = String(body.exam_date ?? body.examDate ?? '');
  const totalMarks = Number(body.total_marks ?? body.totalMarks ?? 100);
  if (!title) return err('Please enter an exam title.');
  if (!classId) return err('Please select a class.');
  if (!EXAM_TYPES.has(examType)) return err('Please select a valid exam type.');
  if (!totalMarks || totalMarks <= 0) return err('Total marks must be greater than zero.');
  if (!canManageClass(db, user, classId)) return err('You can only create exams for your own classes.', 403);
  const ins = db
    .prepare('INSERT INTO exams (title, class_id, subject, exam_type, exam_date, total_marks) VALUES (?, ?, ?, ?, ?, ?)')
    .run(title, classId, subject, examType, examDate, totalMarks);
  return json({ ok: true, exam: db.prepare('SELECT * FROM exams WHERE id = ?').get(Number(ins.lastInsertRowid)) });
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const id = Number(new URL(req.url).searchParams.get('id') || 0);
  if (!id) return err('Please provide an exam id.');
  const exam = db.prepare('SELECT class_id FROM exams WHERE id = ?').get(id) as { class_id: number } | undefined;
  if (!exam) return err('Exam not found.', 404);
  if (!canManageClass(db, user, exam.class_id)) return err('You can only manage exams for your own classes.', 403);
  db.prepare('DELETE FROM exams WHERE id = ?').run(id);
  return json({ ok: true, deleted: true });
}

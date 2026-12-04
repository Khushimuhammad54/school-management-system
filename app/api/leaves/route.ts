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

function linkedStudentIds(db: Db, parentUserId: number): number[] {
  return (db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(parentUserId) as { student_id: number }[]).map(
    (r) => r.student_id
  );
}

function datesInRange(from: string, to: string): string[] {
  const out: string[] = [];
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return out;
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25)));
  const offset = (page - 1) * limit;
  const statusFilter = url.searchParams.get('status') || '';

  const studentLeaves: unknown[] = [];
  const teacherLeaves: unknown[] = [];
  let total = 0;

  if (user.role === 'admin') {
    const where = statusFilter ? 'WHERE l.status = ?' : '';
    const params: (string | number)[] = statusFilter ? [statusFilter] : [];
    total = (db.prepare(`SELECT COUNT(*) AS c FROM leaves l ${where}`).get(...params) as { c: number }).c;
    const rows = db
      .prepare(
        `SELECT l.*, s.name AS student_name, s.roll_no, c.name AS class_name, c.section AS class_section
         FROM leaves l JOIN students s ON s.id = l.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         ${where} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);
    studentLeaves.push(...rows);
    const tRows = db
      .prepare(
        `SELECT tl.*, t.name AS teacher_name FROM teacher_leaves tl
         JOIN teachers t ON t.id = tl.teacher_id
         ${statusFilter ? 'WHERE tl.status = ?' : ''} ORDER BY tl.created_at DESC, tl.id DESC LIMIT ? OFFSET ?`
      )
      .all(...(statusFilter ? [statusFilter] : []), limit, offset);
    teacherLeaves.push(...tRows);
  } else if (user.role === 'teacher') {
    const classIds = teacherClassIds(db, user.refId || 0);
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (classIds.length > 0) {
      where.push(`s.class_id IN (${classIds.map(() => '?').join(',')})`);
      params.push(...classIds);
    } else {
      where.push('1 = 0');
    }
    if (statusFilter) {
      where.push('l.status = ?');
      params.push(statusFilter);
    }
    total = (
      db.prepare(`SELECT COUNT(*) AS c FROM leaves l JOIN students s ON s.id = l.student_id WHERE ${where.join(' AND ')}`).get(...params) as {
        c: number;
      }
    ).c;
    const rows = db
      .prepare(
        `SELECT l.*, s.name AS student_name, s.roll_no, c.name AS class_name, c.section AS class_section
         FROM leaves l JOIN students s ON s.id = l.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         WHERE ${where.join(' AND ')} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);
    studentLeaves.push(...rows);
    // Own teacher leaves
    const tRows = db
      .prepare(
        `SELECT tl.*, t.name AS teacher_name FROM teacher_leaves tl JOIN teachers t ON t.id = tl.teacher_id
         WHERE tl.teacher_id = ? ${statusFilter ? 'AND tl.status = ?' : ''} ORDER BY tl.created_at DESC, tl.id DESC`
      )
      .all(user.refId || 0, ...(statusFilter ? [statusFilter] : []));
    teacherLeaves.push(...tRows);
  } else if (user.role === 'student') {
    const where = statusFilter ? 'AND l.status = ?' : '';
    total = (
      db.prepare(`SELECT COUNT(*) AS c FROM leaves l WHERE l.student_id = ? ${where}`).get(user.refId || 0, ...(statusFilter ? [statusFilter] : [])) as {
        c: number;
      }
    ).c;
    const rows = db
      .prepare(
        `SELECT l.*, s.name AS student_name, s.roll_no, c.name AS class_name, c.section AS class_section
         FROM leaves l JOIN students s ON s.id = l.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         WHERE l.student_id = ? ${where} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`
      )
      .all(user.refId || 0, ...(statusFilter ? [statusFilter] : []), limit, offset);
    studentLeaves.push(...rows);
  } else {
    // parent: linked children
    const ids = linkedStudentIds(db, user.id);
    if (ids.length > 0) {
      const inSql = ids.map(() => '?').join(',');
      const where = statusFilter ? 'AND l.status = ?' : '';
      total = (
        db.prepare(`SELECT COUNT(*) AS c FROM leaves l WHERE l.student_id IN (${inSql}) ${where}`).get(...ids, ...(statusFilter ? [statusFilter] : [])) as {
          c: number;
        }
      ).c;
      const rows = db
        .prepare(
          `SELECT l.*, s.name AS student_name, s.roll_no, c.name AS class_name, c.section AS class_section
           FROM leaves l JOIN students s ON s.id = l.student_id
           LEFT JOIN classes c ON c.id = s.class_id
           WHERE l.student_id IN (${inSql}) ${where} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`
        )
        .all(...ids, ...(statusFilter ? [statusFilter] : []), limit, offset);
      studentLeaves.push(...rows);
    }
  }
  return json({ ok: true, leaves: studentLeaves, teacherLeaves, total, page, pages: Math.ceil(total / limit) });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || 'apply');

  if (action === 'review') {
    const leaveId = Number(body.leaveId || 0);
    const applicantType = String(body.applicantType || 'student');
    const status = String(body.status || '');
    const reviewerNote = String(body.reviewerNote ?? body.reviewer_note ?? '').trim();
    if (!leaveId) return err('Please provide a leaveId.');
    if (status !== 'approved' && status !== 'rejected') return err('Status must be approved or rejected.');
    if (status === 'rejected' && !reviewerNote) return err('A reason is required when rejecting a leave application.', 400);

    if (applicantType === 'teacher') {
      if (user.role !== 'admin') return err('Only an administrator can review teacher leave applications.', 403);
      const row = db.prepare('SELECT * FROM teacher_leaves WHERE id = ?').get(leaveId) as { id: number } | undefined;
      if (!row) return err('Leave application not found.', 404);
      db.prepare('UPDATE teacher_leaves SET status = ?, reviewer_note = ?, reviewed_by = ? WHERE id = ?').run(
        status,
        reviewerNote,
        user.id,
        leaveId
      );
      return json({ ok: true, leave: db.prepare('SELECT * FROM teacher_leaves WHERE id = ?').get(leaveId) });
    }

    // student leave — admin or the class teacher
    const row = db.prepare('SELECT l.*, s.class_id FROM leaves l JOIN students s ON s.id = l.student_id WHERE l.id = ?').get(leaveId) as
      | { id: number; student_id: number; class_id: number; from_date: string; to_date: string }
      | undefined;
    if (!row) return err('Leave application not found.', 404);
    if (user.role === 'admin') {
      // allowed
    } else if (user.role === 'teacher') {
      if (!teacherClassIds(db, user.refId || 0).includes(row.class_id))
        return err('You can only review leave applications for your own classes.', 403);
    } else {
      return err('You do not have permission to review leave applications.', 403);
    }
    db.prepare('UPDATE leaves SET status = ?, reviewer_note = ?, reviewed_by = ? WHERE id = ?').run(status, reviewerNote, user.id, leaveId);
    if (status === 'approved') {
      // Auto-mark attendance as leave for every date in range
      for (const d of datesInRange(row.from_date, row.to_date)) {
        db.prepare(
          `INSERT INTO attendance (student_id, class_id, date, status, method, marked_by)
           VALUES (?, ?, ?, 'leave', 'manual', ?)
           ON CONFLICT(student_id, date) DO UPDATE SET status = 'leave', method = 'manual', marked_by = excluded.marked_by`
        ).run(row.student_id, row.class_id, d, user.id);
      }
    }
    return json({ ok: true, leave: db.prepare('SELECT * FROM leaves WHERE id = ?').get(leaveId) });
  }

  // apply
  const applicantType = String(body.applicantType || 'student');
  const fromDate = String(body.fromDate ?? body.from_date ?? '');
  const toDate = String(body.toDate ?? body.to_date ?? '');
  const leaveType = String(body.leaveType ?? body.leave_type ?? 'sick');
  const reason = String(body.reason || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) return err('Please provide valid from and to dates.');
  if (toDate < fromDate) return err('The end date cannot be before the start date.');
  if (!reason) return err('Please provide a reason for the leave.');

  if (applicantType === 'teacher') {
    if (user.role !== 'teacher') return err('Only a teacher can apply for teacher leave.', 403);
    const teacherId = user.refId || 0;
    const teacher = db.prepare('SELECT id FROM teachers WHERE id = ?').get(teacherId) as { id: number } | undefined;
    if (!teacher) return err('Teacher record not found.', 404);
    const ins = db
      .prepare('INSERT INTO teacher_leaves (teacher_id, from_date, to_date, leave_type, reason, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(teacherId, fromDate, toDate, leaveType, reason, 'pending');
    return json({ ok: true, leave: db.prepare('SELECT * FROM teacher_leaves WHERE id = ?').get(Number(ins.lastInsertRowid)) });
  }

  // student leave
  let studentId: number;
  if (user.role === 'student') {
    studentId = user.refId || 0;
    if (body.studentId && Number(body.studentId) !== studentId) return err('You can only apply for leave for yourself.', 403);
  } else if (user.role === 'parent') {
    studentId = Number(body.studentId || 0);
    if (!studentId || !linkedStudentIds(db, user.id).includes(studentId))
      return err('Please select one of your linked children.', 403);
  } else if (user.role === 'admin' || user.role === 'teacher') {
    studentId = Number(body.studentId || 0);
    if (!studentId) return err('Please select a student.');
    if (user.role === 'teacher') {
      const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(studentId) as { class_id: number } | undefined;
      if (!st || !teacherClassIds(db, user.refId || 0).includes(st.class_id))
        return err('This student is not in one of your classes.', 403);
    }
  } else {
    return err('You cannot apply for leave.', 403);
  }
  const student = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId) as { id: number } | undefined;
  if (!student) return err('Student not found.', 404);
  const ins = db
    .prepare('INSERT INTO leaves (student_id, from_date, to_date, leave_type, reason, status) VALUES (?, ?, ?, ?, ?, ?)')
    .run(studentId, fromDate, toDate, leaveType, reason, 'pending');
  return json({ ok: true, leave: db.prepare('SELECT * FROM leaves WHERE id = ?').get(Number(ins.lastInsertRowid)) });
}

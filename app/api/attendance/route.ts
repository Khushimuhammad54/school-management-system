import { getDb } from '@/lib/db';
import { err, json, requireAuth, type SessionUser } from '@/lib/auth';
import { todayISO } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Db = ReturnType<typeof getDb>;

function teacherClassIds(db: Db, teacherId: number): number[] {
  const a = db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(teacherId) as { id: number }[];
  const b = db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(teacherId) as { class_id: number }[];
  return [...new Set([...a.map((r) => r.id), ...b.map((r) => r.class_id)])];
}

function canTeachClass(db: Db, user: SessionUser, classId: number): boolean {
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher') return false;
  return teacherClassIds(db, user.refId || 0).includes(classId);
}

function smsEnabled(db: Db, key: string): boolean {
  const row = db.prepare('SELECT * FROM sms_settings WHERE id = 1').get() as Record<string, number> | undefined;
  return row ? row[key] === 1 : true;
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const url = new URL(req.url);
  const action = url.searchParams.get('action') || '';

  if (action === 'summary') {
    const studentId = Number(url.searchParams.get('studentId') || 0);
    const month = url.searchParams.get('month') || '';
    if (!studentId) return err('Please provide a studentId.');
    if (user.role === 'student' && studentId !== user.refId) return err('You can only view your own attendance.', 403);
    if (user.role === 'parent') {
      const link = db.prepare('SELECT id FROM parent_children WHERE parent_user_id = ? AND student_id = ?').get(user.id, studentId);
      if (!link) return err('This student is not linked to your account.', 403);
    }
    if (user.role === 'teacher') {
      const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(studentId) as { class_id: number } | undefined;
      if (!st || !teacherClassIds(db, user.refId || 0).includes(st.class_id))
        return err('This student is not in one of your classes.', 403);
    }
    const like = month ? `${month}%` : '%';
    const rows = db
      .prepare("SELECT status, COUNT(*) AS c FROM attendance WHERE student_id = ? AND date LIKE ? GROUP BY status")
      .all(studentId, like) as { status: string; c: number }[];
    const counts: Record<string, number> = { present: 0, absent: 0, leave: 0, late: 0 };
    for (const r of rows) counts[r.status] = r.c;
    const total = counts.present + counts.absent + counts.leave + counts.late;
    const attended = counts.present + counts.late;
    const pct = total ? Math.round((attended / total) * 1000) / 10 : 0;
    return json({ ok: true, present: counts.present, absent: counts.absent, leave: counts.leave, late: counts.late, total, pct });
  }

  const classId = Number(url.searchParams.get('classId') || 0);
  const date = url.searchParams.get('date') || todayISO();
  if (!classId) return err('Please provide a classId.');
  if (user.role === 'teacher' && !canTeachClass(db, user, classId))
    return err('This class is not assigned to you.', 403);
  if (user.role === 'student' || user.role === 'parent') {
    const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(user.role === 'student' ? user.refId || 0 : 0) as
      | { class_id: number }
      | undefined;
    if (user.role === 'student' && (!st || st.class_id !== classId)) return err('You can only view your own class attendance.', 403);
    if (user.role === 'parent') {
      const kids = db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(user.id) as { student_id: number }[];
      const kidClass = kids
        .map((k) => (db.prepare('SELECT class_id FROM students WHERE id = ?').get(k.student_id) as { class_id: number } | undefined)?.class_id)
        .filter(Boolean);
      if (!kidClass.includes(classId)) return err('This class is not linked to your account.', 403);
    }
  }
  const students = db
    .prepare("SELECT id, name, roll_no FROM students WHERE class_id = ? AND status = 'active' ORDER BY roll_no ASC, name ASC")
    .all(classId) as { id: number; name: string; roll_no: string }[];
  const marked = db.prepare('SELECT * FROM attendance WHERE class_id = ? AND date = ?').all(classId, date) as {
    student_id: number;
    status: string;
    method: string;
  }[];
  const byStudent = new Map(marked.map((m) => [m.student_id, m]));
  const rows = students.map((s) => ({
    studentId: s.id,
    studentName: s.name,
    rollNo: s.roll_no,
    status: byStudent.get(s.id)?.status || '',
    method: byStudent.get(s.id)?.method || '',
  }));
  return json({ ok: true, rows, date, classId });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as {
    classId?: number;
    date?: string;
    records?: { studentId: number; status: string }[];
  };
  const classId = Number(body.classId || 0);
  const date = String(body.date || todayISO());
  const records = Array.isArray(body.records) ? body.records : [];
  if (!classId) return err('Please select a class.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return err('Please provide a valid date.');
  if (!canTeachClass(db, user, classId)) return err('You can only mark attendance for your own classes.', 403);
  if (records.length === 0) return err('No attendance records provided.');

  const valid = new Set(['present', 'absent', 'leave', 'late']);
  let saved = 0;
  const newlyAbsent: { studentId: number; attendanceId: number }[] = [];
  for (const rec of records) {
    const studentId = Number(rec.studentId || 0);
    const status = String(rec.status || '');
    if (!studentId || !valid.has(status)) continue;
    const st = db.prepare('SELECT id, class_id FROM students WHERE id = ?').get(studentId) as
      | { id: number; class_id: number }
      | undefined;
    if (!st || st.class_id !== classId) continue;
    const prev = db.prepare('SELECT id, status FROM attendance WHERE student_id = ? AND date = ?').get(studentId, date) as
      | { id: number; status: string }
      | undefined;
    if (prev) {
      db.prepare("UPDATE attendance SET status = ?, method = 'manual', marked_by = ?, class_id = ? WHERE id = ?").run(
        status,
        user.id,
        classId,
        prev.id
      );
      if (status === 'absent' && prev.status !== 'absent') newlyAbsent.push({ studentId, attendanceId: prev.id });
    } else {
      const ins = db
        .prepare("INSERT INTO attendance (student_id, class_id, date, status, method, marked_by) VALUES (?, ?, ?, ?, 'manual', ?)")
        .run(studentId, classId, date, status, user.id);
      if (status === 'absent') newlyAbsent.push({ studentId, attendanceId: Number(ins.lastInsertRowid) });
    }
    saved++;
  }

  // Auto SMS: one absent alert per newly-absent student (dedupe on attendance row).
  let alertsQueued = 0;
  if (smsEnabled(db, 'absent_alert')) {
    const academy = (
      db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as { academy_name: string } | undefined
    )?.academy_name || 'My Academy';
    for (const na of newlyAbsent) {
      const st = db.prepare('SELECT name, parent_name, parent_phone FROM students WHERE id = ?').get(na.studentId) as
        | { name: string; parent_name: string; parent_phone: string }
        | undefined;
      if (!st?.parent_phone) continue;
      const dup = db.prepare("SELECT id FROM sms_logs WHERE type = 'absent' AND related_id = ?").get(na.attendanceId) as
        | { id: number }
        | undefined;
      if (dup) continue;
      db.prepare(
        "INSERT INTO sms_logs (recipient_name, recipient_phone, message, type, status, related_id) VALUES (?, ?, ?, 'absent', 'queued', ?)"
      ).run(
        st.parent_name || st.name,
        st.parent_phone,
        `Dear Parent, your child ${st.name} was absent from school on ${date}. Please contact the academy if this was not expected. — ${academy}`,
        na.attendanceId
      );
      alertsQueued++;
    }
  }
  return json({ ok: true, saved, alertsQueued });
}

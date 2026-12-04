import { getDb } from '@/lib/db';
import { err, json, requireAuth, type SessionUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Db = ReturnType<typeof getDb>;

interface Member {
  name: string;
  role: string;
  phone: string;
  studentName?: string;
}

function teacherClassIds(db: Db, teacherId: number): number[] {
  const a = db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(teacherId) as { id: number }[];
  const b = db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(teacherId) as { class_id: number }[];
  return [...new Set([...a.map((r) => r.id), ...b.map((r) => r.class_id)])];
}

function buildGroup(db: Db, cls: { id: number; name: string; section: string; teacher_id: number | null }) {
  const members: Member[] = [];
  // Class teacher
  if (cls.teacher_id) {
    const t = db.prepare('SELECT name, phone FROM teachers WHERE id = ?').get(cls.teacher_id) as
      | { name: string; phone: string }
      | undefined;
    if (t) members.push({ name: t.name, role: 'Class Teacher', phone: t.phone || '' });
  }
  // Lecture teachers from the timetable
  const lecturers = db
    .prepare(
      `SELECT DISTINCT t.id, t.name, t.phone FROM timetable tt JOIN teachers t ON t.id = tt.teacher_id
       WHERE tt.class_id = ? AND tt.teacher_id IS NOT NULL AND tt.teacher_id != ?`
    )
    .all(cls.id, cls.teacher_id || 0) as { id: number; name: string; phone: string }[];
  for (const t of lecturers) members.push({ name: t.name, role: 'Teacher', phone: t.phone || '' });
  // Students via parent phones
  const students = db
    .prepare("SELECT name, parent_name, parent_phone FROM students WHERE class_id = ? AND status = 'active' ORDER BY roll_no ASC, name ASC")
    .all(cls.id) as { name: string; parent_name: string; parent_phone: string }[];
  for (const s of students) {
    members.push({ name: s.parent_name || s.name, role: 'Parent', phone: s.parent_phone || '', studentName: s.name });
  }
  return {
    classId: cls.id,
    className: `${cls.name}${cls.section ? ` (${cls.section})` : ''}`,
    members,
  };
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const url = new URL(req.url);

  // History for one class group
  if (url.searchParams.get('action') === 'messages') {
    const classId = Number(url.searchParams.get('classId') || 0);
    if (!classId) return err('Please provide a classId.');
    if (user.role === 'teacher' && !teacherClassIds(db, user.refId || 0).includes(classId))
      return err('This class is not assigned to you.', 403);
    if (user.role === 'student') {
      const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(user.refId || 0) as { class_id: number } | undefined;
      if (!st || st.class_id !== classId) return err('This group is not for your class.', 403);
    }
    if (user.role === 'parent') {
      const kids = db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(user.id) as { student_id: number }[];
      const classIds = kids.map((k) => (db.prepare('SELECT class_id FROM students WHERE id = ?').get(k.student_id) as { class_id: number } | undefined)?.class_id);
      if (!classIds.includes(classId)) return err('This group is not for one of your linked children.', 403);
    }
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25)));
    const offset = (page - 1) * limit;
    const total = (db.prepare('SELECT COUNT(*) AS c FROM group_messages WHERE class_id = ?').get(classId) as { c: number }).c;
    const rows = db
      .prepare('SELECT * FROM group_messages WHERE class_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?')
      .all(classId, limit, offset);
    return json({ ok: true, rows, total, page, pages: Math.ceil(total / limit) });
  }

  let classes = db.prepare('SELECT * FROM classes ORDER BY name ASC, section ASC').all() as {
    id: number;
    name: string;
    section: string;
    teacher_id: number | null;
  }[];
  if (user.role === 'teacher') {
    const ids = teacherClassIds(db, user.refId || 0);
    classes = classes.filter((c) => ids.includes(c.id));
  } else if (user.role === 'student') {
    const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(user.refId || 0) as { class_id: number } | undefined;
    classes = st ? classes.filter((c) => c.id === st.class_id) : [];
  } else if (user.role === 'parent') {
    const kids = db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(user.id) as { student_id: number }[];
    const classIds = kids.map((k) => (db.prepare('SELECT class_id FROM students WHERE id = ?').get(k.student_id) as { class_id: number } | undefined)?.class_id);
    classes = classes.filter((c) => classIds.includes(c.id));
  }
  const groups = classes.map((c) => buildGroup(db, c));
  return json({ ok: true, groups });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as { classId?: number; message?: string };
  const classId = Number(body.classId || 0);
  const message = String(body.message || '').trim();
  if (!classId) return err('Please select a class group.');
  if (!message) return err('Please write a message.');
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId) as
    | { id: number; name: string; section: string; teacher_id: number | null }
    | undefined;
  if (!cls) return err('Class not found.', 404);

  const group = buildGroup(db, cls);
  const academy = (db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as { academy_name: string } | undefined)
    ?.academy_name || 'My Academy';

  // One SMS per member phone. Parent messages include the child's name(s).
  const byPhone = new Map<string, { name: string; role: string; studentNames: string[] }>();
  for (const m of group.members) {
    if (!m.phone) continue;
    const existing = byPhone.get(m.phone);
    if (existing) {
      if (m.studentName && !existing.studentNames.includes(m.studentName)) existing.studentNames.push(m.studentName);
    } else {
      byPhone.set(m.phone, { name: m.name, role: m.role, studentNames: m.studentName ? [m.studentName] : [] });
    }
  }
  const ins = db
    .prepare('INSERT INTO group_messages (class_id, message, sent_by, recipients_count, sms_queued) VALUES (?, ?, ?, ?, 0)')
    .run(classId, message, user.id, byPhone.size);
  const groupMessageId = Number(ins.lastInsertRowid);
  let smsQueued = 0;
  for (const [phone, member] of byPhone) {
    const text =
      member.role === 'Parent' && member.studentNames.length > 0
        ? `For ${member.studentNames.join(', ')}: ${message} — ${academy}`
        : `${message} — ${academy}`;
    db.prepare(
      "INSERT INTO sms_logs (recipient_name, recipient_phone, message, type, status, related_id) VALUES (?, ?, ?, 'group', 'queued', ?)"
    ).run(member.name, phone, text, groupMessageId);
    smsQueued++;
  }
  db.prepare('UPDATE group_messages SET sms_queued = ? WHERE id = ?').run(smsQueued, groupMessageId);
  return json({
    ok: true,
    groupMessageId,
    recipients_count: byPhone.size,
    sms_queued: smsQueued,
    message: db.prepare('SELECT * FROM group_messages WHERE id = ?').get(groupMessageId),
  });
}

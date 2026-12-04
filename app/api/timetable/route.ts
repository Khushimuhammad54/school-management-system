import { getDb } from '@/lib/db';
import { requireAuth, json, err, type SessionUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Class ids a teacher is allowed to see: classes they teach, or classes where they have lectures. */
function teacherClassIds(db: ReturnType<typeof getDb>, user: SessionUser): number[] {
  if (user.refId == null) return [];
  const fromClasses = db
    .prepare('SELECT id FROM classes WHERE teacher_id = ?')
    .all(user.refId) as { id: number }[];
  const fromTimetable = db
    .prepare('SELECT DISTINCT class_id AS id FROM timetable WHERE teacher_id = ?')
    .all(user.refId) as { id: number }[];
  return [...new Set([...fromClasses, ...fromTimetable].map((r) => r.id))];
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const u = new URL(req.url);
  const classId = u.searchParams.get('classId');
  const day = u.searchParams.get('day');
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (auth.role === 'teacher') {
    const allowed = teacherClassIds(db, auth);
    if (classId) {
      if (!allowed.includes(Number(classId))) {
        return err('You do not have access to this class timetable.', 403);
      }
      where.push('t.class_id = ?');
      params.push(Number(classId));
    } else if (allowed.length) {
      where.push(`t.class_id IN (${allowed.map(() => '?').join(',')})`);
      params.push(...allowed);
    } else {
      return json({ ok: true, rows: [] });
    }
  } else if (classId) {
    where.push('t.class_id = ?');
    params.push(Number(classId));
  }
  if (day) {
    where.push('t.day = ?');
    params.push(day);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT t.*, c.name AS class_name, c.section AS class_section, te.name AS teacher_name
       FROM timetable t
       LEFT JOIN classes c ON c.id = t.class_id
       LEFT JOIN teachers te ON te.id = t.teacher_id
       ${whereSql}
       ORDER BY t.class_id, t.day, t.period`
    )
    .all(...params);
  return json({ ok: true, rows });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const body = await req.json().catch(() => null);
  if (!body) return err('Invalid request data.', 400);
  const classId = Number(body.class_id);
  if (!classId) return err('Class is required.', 400);
  if (typeof body.day !== 'string' || !DAYS.includes(body.day)) {
    return err('Day must be Monday to Saturday.', 400);
  }
  const period = Number(body.period);
  if (!period || period < 1 || period > 12) return err('Period must be between 1 and 12.', 400);
  const db = getDb();
  const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(classId);
  if (!cls) return err('The selected class does not exist.', 400);
  if (auth.role === 'teacher' && !teacherClassIds(db, auth).includes(classId)) {
    return err('You do not have access to this class timetable.', 403);
  }
  const teacherId = body.teacher_id ? Number(body.teacher_id) : null;
  if (teacherId) {
    const t = db.prepare('SELECT id FROM teachers WHERE id = ?').get(teacherId);
    if (!t) return err('The selected teacher does not exist.', 400);
  }
  const subject = (body.subject || '').toString().trim();
  const startTime = (body.start_time || '').toString().trim();
  const endTime = (body.end_time || '').toString().trim();
  // One period per class/day slot: replace an existing entry in the same slot.
  const existing = db
    .prepare('SELECT id FROM timetable WHERE class_id = ? AND day = ? AND period = ?')
    .get(classId, body.day, period) as { id: number } | undefined;
  if (existing) {
    db.prepare(
      'UPDATE timetable SET start_time = ?, end_time = ?, subject = ?, teacher_id = ? WHERE id = ?'
    ).run(startTime, endTime, subject, teacherId, existing.id);
    const row = db.prepare('SELECT * FROM timetable WHERE id = ?').get(existing.id);
    return json({ ok: true, period: row });
  }
  const info = db
    .prepare(
      'INSERT INTO timetable (class_id, day, period, start_time, end_time, subject, teacher_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(classId, body.day, period, startTime, endTime, subject, teacherId);
  const row = db.prepare('SELECT * FROM timetable WHERE id = ?').get(Number(info.lastInsertRowid));
  return json({ ok: true, period: row }, 201);
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!id) return err('Timetable entry id is required.', 400);
  const row = db.prepare('SELECT * FROM timetable WHERE id = ?').get(id) as
    | { id: number; class_id: number }
    | undefined;
  if (!row) return err('Timetable entry not found.', 404);
  if (auth.role === 'teacher' && !teacherClassIds(db, auth).includes(row.class_id)) {
    return err('You do not have access to this class timetable.', 403);
  }
  db.prepare('DELETE FROM timetable WHERE id = ?').run(id);
  return json({ ok: true, deleted: true });
}

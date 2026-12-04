import { getDb } from '@/lib/db';
import { requireAuth, json, err } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getId(params: Promise<{ id: string }>) {
  return Number((await params).id);
}

function withAssignments(db: ReturnType<typeof getDb>, teacher: { id: number }) {
  const classTeacherClasses = db
    .prepare('SELECT id, name, section FROM classes WHERE teacher_id = ? ORDER BY name, section')
    .all(teacher.id);
  const lectureClasses = db
    .prepare(
      `SELECT DISTINCT t.class_id AS class_id, c.name AS class_name, c.section AS section, t.subject AS subject
       FROM timetable t JOIN classes c ON c.id = t.class_id
       WHERE t.teacher_id = ? ORDER BY c.name, c.section, t.subject`
    )
    .all(teacher.id);
  return { ...teacher, classTeacherClasses, lectureClasses };
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const row = db.prepare('SELECT * FROM teachers WHERE id = ?').get(await getId(params)) as
    | { id: number }
    | undefined;
  if (!row) return err('Teacher not found.', 404);
  return json({ ok: true, teacher: withAssignments(db, row) });
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = await getId(params);
  const existing = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id) as
    | Record<string, string | number>
    | undefined;
  if (!existing) return err('Teacher not found.', 404);
  const body = await req.json().catch(() => null);
  if (!body) return err('Invalid request data.', 400);
  if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) {
    return err('Teacher name is required.', 400);
  }
  const pick = (key: string) =>
    body[key] !== undefined ? String(body[key]).trim() : String(existing[key] ?? '');
  db.prepare(
    `UPDATE teachers SET name = ?, subject = ?, phone = ?, email = ?, qualification = ?,
     salary = ?, join_date = ?, address = ?, status = ? WHERE id = ?`
  ).run(
    pick('name'),
    pick('subject'),
    pick('phone'),
    pick('email'),
    pick('qualification'),
    body.salary !== undefined ? Number(body.salary) || 0 : Number(existing.salary) || 0,
    pick('join_date'),
    pick('address'),
    body.status === 'inactive' ? 'inactive' : 'active',
    id
  );
  const row = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id) as { id: number };
  return json({ ok: true, teacher: withAssignments(db, row) });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = await getId(params);
  const existing = db.prepare('SELECT * FROM teachers WHERE id = ?').get(id);
  if (!existing) return err('Teacher not found.', 404);
  // Clear references that have no cascade, then remove related rows.
  db.prepare('UPDATE classes SET teacher_id = NULL WHERE teacher_id = ?').run(id);
  db.prepare('UPDATE timetable SET teacher_id = NULL WHERE teacher_id = ?').run(id);
  db.prepare('DELETE FROM documents WHERE owner_type = ? AND owner_id = ?').run('teacher', id);
  db.prepare('DELETE FROM users WHERE role = ? AND ref_id = ?').run('teacher', id);
  db.prepare('DELETE FROM teachers WHERE id = ?').run(id);
  return json({ ok: true, deleted: true });
}

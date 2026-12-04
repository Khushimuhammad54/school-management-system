import { getDb } from '@/lib/db';
import { requireAuth, json, err } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function pageParams(req: Request) {
  const u = new URL(req.url);
  const page = Math.max(1, parseInt(u.searchParams.get('page') || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(u.searchParams.get('limit') || '25', 10) || 25));
  return { page, limit, offset: (page - 1) * limit };
}

type TeacherRow = {
  id: number;
  name: string;
  subject: string;
  phone: string;
  email: string;
  qualification: string;
  salary: number;
  join_date: string;
  address: string;
  status: string;
};

function withAssignments(db: ReturnType<typeof getDb>, teacher: TeacherRow) {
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

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const u = new URL(req.url);
  const { page, limit, offset } = pageParams(req);
  const search = (u.searchParams.get('search') || '').trim();
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (search) {
    where.push('(name LIKE ? OR subject LIKE ? OR phone LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = db.prepare(`SELECT COUNT(*) AS c FROM teachers ${whereSql}`).get(...params) as { c: number };
  const rows = db
    .prepare(`SELECT * FROM teachers ${whereSql} ORDER BY name ASC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as TeacherRow[];
  return json({
    ok: true,
    rows: rows.map((t) => withAssignments(db, t)),
    total: totalRow.c,
    page,
    pages: Math.max(1, Math.ceil(totalRow.c / limit)),
  });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.name !== 'string' || !body.name.trim()) {
    return err('Teacher name is required.', 400);
  }
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO teachers (name, subject, phone, email, qualification, salary, join_date, address, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      body.name.trim(),
      (body.subject || '').toString().trim(),
      (body.phone || '').toString().trim(),
      (body.email || '').toString().trim(),
      (body.qualification || '').toString().trim(),
      Number(body.salary) || 0,
      (body.join_date || '').toString().trim(),
      (body.address || '').toString().trim(),
      body.status === 'inactive' ? 'inactive' : 'active'
    );
  const row = db.prepare('SELECT * FROM teachers WHERE id = ?').get(Number(info.lastInsertRowid)) as TeacherRow;
  return json({ ok: true, teacher: withAssignments(db, row) }, 201);
}

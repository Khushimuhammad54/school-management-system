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

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const { page, limit, offset } = pageParams(req);
  const totalRow = db.prepare('SELECT COUNT(*) AS c FROM classes').get() as { c: number };
  const rows = db
    .prepare(
      `SELECT cl.*, t.name AS teacher_name,
        (SELECT COUNT(*) FROM students s WHERE s.class_id = cl.id) AS student_count
       FROM classes cl LEFT JOIN teachers t ON t.id = cl.teacher_id
       ORDER BY cl.name ASC, cl.section ASC LIMIT ? OFFSET ?`
    )
    .all(limit, offset);
  return json({ ok: true, rows, total: totalRow.c, page, pages: Math.max(1, Math.ceil(totalRow.c / limit)) });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.name !== 'string' || !body.name.trim()) {
    return err('Class name is required.', 400);
  }
  const db = getDb();
  const teacherId = body.teacher_id ? Number(body.teacher_id) : null;
  if (teacherId) {
    const t = db.prepare('SELECT id FROM teachers WHERE id = ?').get(teacherId);
    if (!t) return err('The selected class teacher does not exist.', 400);
  }
  const info = db
    .prepare('INSERT INTO classes (name, section, monthly_fee, teacher_id) VALUES (?, ?, ?, ?)')
    .run(
      body.name.trim(),
      (body.section || 'A').toString().trim() || 'A',
      Number(body.monthly_fee) || 0,
      teacherId
    );
  const row = db.prepare('SELECT * FROM classes WHERE id = ?').get(Number(info.lastInsertRowid));
  return json({ ok: true, class: row }, 201);
}

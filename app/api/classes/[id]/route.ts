import { getDb } from '@/lib/db';
import { requireAuth, json, err } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getId(params: Promise<{ id: string }>) {
  return Number((await params).id);
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT cl.*, t.name AS teacher_name,
        (SELECT COUNT(*) FROM students s WHERE s.class_id = cl.id) AS student_count
       FROM classes cl LEFT JOIN teachers t ON t.id = cl.teacher_id WHERE cl.id = ?`
    )
    .get(await getId(params));
  if (!row) return err('Class not found.', 404);
  return json({ ok: true, class: row });
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = await getId(params);
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(id) as
    | Record<string, string | number | null>
    | undefined;
  if (!existing) return err('Class not found.', 404);
  const body = await req.json().catch(() => null);
  if (!body) return err('Invalid request data.', 400);
  if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) {
    return err('Class name is required.', 400);
  }
  const teacherId = body.teacher_id === undefined ? existing.teacher_id : body.teacher_id ? Number(body.teacher_id) : null;
  if (teacherId) {
    const t = db.prepare('SELECT id FROM teachers WHERE id = ?').get(teacherId);
    if (!t) return err('The selected class teacher does not exist.', 400);
  }
  db.prepare('UPDATE classes SET name = ?, section = ?, monthly_fee = ?, teacher_id = ? WHERE id = ?').run(
    body.name !== undefined ? body.name.trim() : existing.name,
    body.section !== undefined ? String(body.section).trim() || 'A' : existing.section,
    body.monthly_fee !== undefined ? Number(body.monthly_fee) || 0 : existing.monthly_fee,
    teacherId,
    id
  );
  const row = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  return json({ ok: true, class: row });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = await getId(params);
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  if (!existing) return err('Class not found.', 404);
  const count = db.prepare('SELECT COUNT(*) AS c FROM students WHERE class_id = ?').get(id) as { c: number };
  if (count.c > 0) {
    return err(
      `This class has ${count.c} student${count.c === 1 ? '' : 's'}. Move or remove the students first.`,
      400
    );
  }
  // Timetable rows for the class are removed by ON DELETE CASCADE.
  db.prepare('DELETE FROM classes WHERE id = ?').run(id);
  return json({ ok: true, deleted: true });
}

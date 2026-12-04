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
      `SELECT s.*, c.name AS class_name, c.section AS class_section,
        COALESCE((SELECT SUM(amount - paid_amount) FROM fees f WHERE f.student_id = s.id AND f.status <> 'paid'), 0) AS fee_due
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
    )
    .get(await getId(params));
  if (!row) return err('Student not found.', 404);
  return json({ ok: true, student: row });
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = await getId(params);
  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as
    | Record<string, string | number | null>
    | undefined;
  if (!existing) return err('Student not found.', 404);
  const body = await req.json().catch(() => null);
  if (!body) return err('Invalid request data.', 400);
  if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())) {
    return err('Student name is required.', 400);
  }
  const classId = body.class_id === undefined ? (existing.class_id as number | null) : body.class_id ? Number(body.class_id) : null;
  let monthlyFee = body.monthly_fee === undefined ? Number(existing.monthly_fee) || 0 : Number(body.monthly_fee) || 0;
  if (classId) {
    const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId) as
      | { monthly_fee: number }
      | undefined;
    if (!cls) return err('The selected class does not exist.', 400);
    if (!monthlyFee && cls.monthly_fee) monthlyFee = cls.monthly_fee;
  }
  const pick = (key: string) =>
    body[key] !== undefined ? String(body[key]).trim() : String(existing[key] ?? '');
  db.prepare(
    `UPDATE students SET name = ?, father_name = ?, parent_name = ?, parent_phone = ?, class_id = ?,
     roll_no = ?, admission_date = ?, monthly_fee = ?, address = ?, photo_path = ?, status = ? WHERE id = ?`
  ).run(
    pick('name'),
    pick('father_name'),
    pick('parent_name'),
    pick('parent_phone'),
    classId,
    pick('roll_no'),
    pick('admission_date'),
    monthlyFee,
    pick('address'),
    body.photo_path !== undefined ? String(body.photo_path) : String(existing.photo_path ?? ''),
    body.status === 'inactive' ? 'inactive' : 'active',
    id
  );
  const row = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  return json({ ok: true, student: row });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = await getId(params);
  const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!existing) return err('Student not found.', 404);
  // Related rows: documents have no FK, student login accounts, parent links.
  // Attendance, fees, results and leaves are removed by ON DELETE CASCADE.
  db.prepare('DELETE FROM documents WHERE owner_type = ? AND owner_id = ?').run('student', id);
  db.prepare('DELETE FROM users WHERE role = ? AND ref_id = ?').run('student', id);
  db.prepare('DELETE FROM parent_children WHERE student_id = ?').run(id);
  db.prepare('DELETE FROM students WHERE id = ?').run(id);
  return json({ ok: true, deleted: true });
}

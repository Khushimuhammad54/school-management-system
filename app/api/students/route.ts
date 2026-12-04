import { getDb } from '@/lib/db';
import { requireAuth, json, err } from '@/lib/auth';
import { nextCardCode } from '@/lib/qr';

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
  const u = new URL(req.url);
  const { page, limit, offset } = pageParams(req);
  const search = (u.searchParams.get('search') || '').trim();
  const classId = u.searchParams.get('classId');
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (search) {
    where.push('(s.name LIKE ? OR s.roll_no LIKE ? OR s.parent_phone LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q);
  }
  if (classId) {
    where.push('s.class_id = ?');
    params.push(Number(classId));
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = db.prepare(`SELECT COUNT(*) AS c FROM students s ${whereSql}`).get(...params) as { c: number };
  const rows = db
    .prepare(
      `SELECT s.*, c.name AS class_name, c.section AS class_section,
        COALESCE((SELECT SUM(amount - paid_amount) FROM fees f WHERE f.student_id = s.id AND f.status <> 'paid'), 0) AS fee_due
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
       ${whereSql}
       ORDER BY s.name ASC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  return json({ ok: true, rows, total: totalRow.c, page, pages: Math.max(1, Math.ceil(totalRow.c / limit)) });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.name !== 'string' || !body.name.trim()) {
    return err('Student name is required.', 400);
  }
  const db = getDb();
  const classId = body.class_id ? Number(body.class_id) : null;
  let monthlyFee = Number(body.monthly_fee) || 0;
  if (classId) {
    const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId) as
      | { monthly_fee: number }
      | undefined;
    if (!cls) return err('The selected class does not exist.', 400);
    if (!monthlyFee && cls.monthly_fee) monthlyFee = cls.monthly_fee;
  }
  const cardCode = body.card_code && typeof body.card_code === 'string' && body.card_code.trim()
    ? body.card_code.trim()
    : nextCardCode(db);
  const info = db
    .prepare(
      `INSERT INTO students (name, father_name, parent_name, parent_phone, class_id, roll_no, admission_date, monthly_fee, address, card_code, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      body.name.trim(),
      (body.father_name || '').toString().trim(),
      (body.parent_name || '').toString().trim(),
      (body.parent_phone || '').toString().trim(),
      classId,
      (body.roll_no || '').toString().trim(),
      (body.admission_date || '').toString().trim(),
      monthlyFee,
      (body.address || '').toString().trim(),
      cardCode,
      body.status === 'inactive' ? 'inactive' : 'active'
    );
  const row = db.prepare('SELECT * FROM students WHERE id = ?').get(Number(info.lastInsertRowid));
  return json({ ok: true, student: row }, 201);
}

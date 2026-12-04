import { getDb } from '@/lib/db';
import { err, json, requireAuth, type SessionUser } from '@/lib/auth';
import { monthKey, monthLabel, todayISO } from '@/lib/utils';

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

function smsEnabled(db: Db, key: 'fee_reminder' | 'absent_alert' | 'result_alert' | 'online_class_alert'): boolean {
  const row = db.prepare('SELECT * FROM sms_settings WHERE id = 1').get() as Record<string, number> | undefined;
  return row ? row[key] === 1 : true;
}

function academyName(db: Db): string {
  const row = db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as { academy_name: string } | undefined;
  return row?.academy_name || 'My Academy';
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const url = new URL(req.url);
  const month = url.searchParams.get('month') || '';
  const studentIdParam = url.searchParams.get('studentId');
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25)));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (month) {
    where.push('f.month = ?');
    params.push(month);
  }
  if (user.role === 'teacher') {
    const ids = teacherClassIds(db, user.refId || 0);
    if (ids.length === 0) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push(`s.class_id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  } else if (user.role === 'student') {
    where.push('f.student_id = ?');
    params.push(user.refId || 0);
  } else if (user.role === 'parent') {
    const ids = linkedStudentIds(db, user.id);
    if (ids.length === 0) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push(`f.student_id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  if (studentIdParam) {
    const sid = Number(studentIdParam);
    if (user.role === 'student' && sid !== user.refId) return err('You can only view your own fee record.', 403);
    if (user.role === 'parent' && !linkedStudentIds(db, user.id).includes(sid))
      return err('This student is not linked to your account.', 403);
    if (user.role === 'teacher') {
      const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(sid) as { class_id: number } | undefined;
      if (!st || !teacherClassIds(db, user.refId || 0).includes(st.class_id))
        return err('This student is not in one of your classes.', 403);
    }
    where.push('f.student_id = ?');
    params.push(sid);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM fees f JOIN students s ON s.id = f.student_id ${whereSql}`)
      .get(...params) as { c: number }
  ).c;
  const rows = db
    .prepare(
      `SELECT f.*, s.name AS student_name, s.father_name, s.roll_no, s.parent_name, s.parent_phone,
              c.name AS class_name, c.section AS class_section
       FROM fees f JOIN students s ON s.id = f.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       ${whereSql} ORDER BY f.month DESC, s.name ASC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  return json({ ok: true, rows, total, page, pages: Math.ceil(total / limit) });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || '');

  if (action === 'generate') {
    const month = String(body.month || monthKey());
    if (!/^\d{4}-\d{2}$/.test(month)) return err('Please provide a valid month (YYYY-MM).');
    const students = db
      .prepare("SELECT id, name, class_id, monthly_fee, parent_name, parent_phone FROM students WHERE status = 'active'")
      .all() as { id: number; name: string; class_id: number; monthly_fee: number; parent_name: string; parent_phone: string }[];
    let created = 0;
    let remindersQueued = 0;
    const feeOn = smsEnabled(db, 'fee_reminder');
    const academy = academyName(db);
    for (const st of students) {
      const existing = db.prepare('SELECT id FROM fees WHERE student_id = ? AND month = ?').get(st.id, month) as { id: number } | undefined;
      if (existing) continue;
      let amount = st.monthly_fee || 0;
      if (!amount && st.class_id) {
        const cls = db.prepare('SELECT monthly_fee FROM classes WHERE id = ?').get(st.class_id) as { monthly_fee: number } | undefined;
        amount = cls?.monthly_fee || 0;
      }
      const ins = db.prepare('INSERT INTO fees (student_id, month, amount, paid_amount, status) VALUES (?, ?, ?, 0, ?)')
        .run(st.id, month, amount, 'unpaid');
      const feeId = Number(ins.lastInsertRowid);
      created++;
      if (feeOn && st.parent_phone) {
        const dup = db
          .prepare("SELECT id FROM sms_logs WHERE type = 'fee_reminder' AND related_id = ?")
          .get(feeId) as { id: number } | undefined;
        if (!dup) {
          const cls = st.class_id
            ? (db.prepare('SELECT name, section FROM classes WHERE id = ?').get(st.class_id) as { name: string; section: string } | undefined)
            : undefined;
          const classLabel = cls ? `${cls.name}${cls.section ? ` (${cls.section})` : ''}` : '';
          db.prepare(
            "INSERT INTO sms_logs (recipient_name, recipient_phone, message, type, status, related_id) VALUES (?, ?, ?, 'fee_reminder', 'queued', ?)"
          ).run(
            st.parent_name || st.name,
            st.parent_phone,
            `Dear Parent, the fee challan for ${st.name}${classLabel ? ` (${classLabel})` : ''} for ${monthLabel(month)} is Rs ${amount.toLocaleString('en-PK')}. Please pay at the academy. — ${academy}`,
            feeId
          );
          remindersQueued++;
        }
      }
    }
    return json({ ok: true, created, remindersQueued });
  }

  if (action === 'pay') {
    const feeId = Number(body.feeId || 0);
    const amount = Number(body.amount || 0);
    if (!feeId) return err('Please select a fee challan.');
    if (!amount || amount <= 0) return err('Please enter a payment amount greater than zero.');
    const fee = db.prepare('SELECT * FROM fees WHERE id = ?').get(feeId) as
      | { id: number; amount: number; paid_amount: number; status: string }
      | undefined;
    if (!fee) return err('Fee challan not found.', 404);
    const paid = (fee.paid_amount || 0) + amount;
    const status = paid >= fee.amount ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    db.prepare('UPDATE fees SET paid_amount = ?, status = ?, paid_date = ? WHERE id = ?').run(paid, status, todayISO(), feeId);
    const updated = db.prepare('SELECT * FROM fees WHERE id = ?').get(feeId);
    return json({ ok: true, fee: updated });
  }

  return err('Unknown action. Use generate or pay.');
}

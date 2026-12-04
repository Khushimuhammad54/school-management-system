import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { monthLabel } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Db = ReturnType<typeof getDb>;

function getSettings(db: Db) {
  const row = db.prepare('SELECT * FROM sms_settings WHERE id = 1').get() as
    | { absent_alert: number; fee_reminder: number; result_alert: number; online_class_alert: number }
    | undefined;
  return {
    absent_alert: row?.absent_alert ?? 1,
    fee_reminder: row?.fee_reminder ?? 1,
    result_alert: row?.result_alert ?? 1,
    online_class_alert: row?.online_class_alert ?? 1,
  };
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const url = new URL(req.url);
  if (url.searchParams.get('action') === 'settings') {
    return json({ ok: true, settings: getSettings(db) });
  }
  const status = url.searchParams.get('status') || '';
  const type = url.searchParams.get('type') || '';
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25)));
  const offset = (page - 1) * limit;
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (status) {
    where.push('status = ?');
    params.push(status);
  }
  if (type) {
    where.push('type = ?');
    params.push(type);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM sms_logs ${whereSql}`).get(...params) as { c: number }).c;
  const rows = db
    .prepare(`SELECT * FROM sms_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  return json({ ok: true, rows, total, page, pages: Math.ceil(total / limit), settings: getSettings(db) });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || '');

  if (action === 'settings') {
    const toInt = (v: unknown, fallback: number) => (v === undefined ? fallback : v ? 1 : 0);
    const cur = getSettings(db);
    const next = {
      absent_alert: toInt(body.absent_alert, cur.absent_alert),
      fee_reminder: toInt(body.fee_reminder, cur.fee_reminder),
      result_alert: toInt(body.result_alert, cur.result_alert),
      online_class_alert: toInt(body.online_class_alert, cur.online_class_alert),
    };
    db.prepare(
      `INSERT INTO sms_settings (id, absent_alert, fee_reminder, result_alert, online_class_alert)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET absent_alert = excluded.absent_alert, fee_reminder = excluded.fee_reminder,
         result_alert = excluded.result_alert, online_class_alert = excluded.online_class_alert`
    ).run(next.absent_alert, next.fee_reminder, next.result_alert, next.online_class_alert);
    return json({ ok: true, settings: getSettings(db) });
  }

  if (action === 'mark-sent') {
    const id = Number(body.id || 0);
    if (!id) return err('Please provide an SMS id.');
    const row = db.prepare('SELECT * FROM sms_logs WHERE id = ?').get(id) as { id: number } | undefined;
    if (!row) return err('SMS record not found.', 404);
    db.prepare("UPDATE sms_logs SET status = 'sent' WHERE id = ?").run(id);
    return json({ ok: true, sms: db.prepare('SELECT * FROM sms_logs WHERE id = ?').get(id) });
  }

  if (action === 'bulk-reminders') {
    const month = String(body.month || '');
    if (!/^\d{4}-\d{2}$/.test(month)) return err('Please provide a valid month (YYYY-MM).');
    const settings = getSettings(db);
    if (settings.fee_reminder !== 1) return err('Fee reminders are switched off in Auto SMS Alerts.', 400);
    const academy = (db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as { academy_name: string } | undefined)
      ?.academy_name || 'My Academy';
    const fees = db
      .prepare(
        `SELECT f.id AS fee_id, f.amount, f.paid_amount, s.name AS student_name, s.parent_name, s.parent_phone,
                c.name AS class_name, c.section AS class_section
         FROM fees f JOIN students s ON s.id = f.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         WHERE f.month = ? AND f.status != 'paid' AND (f.amount - f.paid_amount) > 0`
      )
      .all(month) as {
      fee_id: number;
      amount: number;
      paid_amount: number;
      student_name: string;
      parent_name: string;
      parent_phone: string;
      class_name: string | null;
      class_section: string | null;
    }[];
    let queued = 0;
    let skipped = 0;
    for (const f of fees) {
      if (!f.parent_phone) {
        skipped++;
        continue;
      }
      const dup = db.prepare("SELECT id FROM sms_logs WHERE type = 'fee_reminder' AND related_id = ?").get(f.fee_id) as
        | { id: number }
        | undefined;
      if (dup) {
        skipped++;
        continue;
      }
      const balance = f.amount - (f.paid_amount || 0);
      const classLabel = f.class_name ? `${f.class_name}${f.class_section ? ` (${f.class_section})` : ''}` : '';
      db.prepare(
        "INSERT INTO sms_logs (recipient_name, recipient_phone, message, type, status, related_id) VALUES (?, ?, ?, 'fee_reminder', 'queued', ?)"
      ).run(
        f.parent_name || f.student_name,
        f.parent_phone,
        `Dear Parent, this is a reminder that the fee balance for ${f.student_name}${classLabel ? ` (${classLabel})` : ''} for ${monthLabel(month)} is Rs ${balance.toLocaleString('en-PK')}. Please pay at the academy. — ${academy}`,
        f.fee_id
      );
      queued++;
    }
    return json({ ok: true, queued, skipped });
  }

  return err('Unknown action. Use settings, mark-sent or bulk-reminders.');
}

import { getDb } from '@/lib/db';
import { requireAuth, json, err, hashPassword } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Admin-only portal account management (logins + parent links). */
export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const users = db
    .prepare(
      `SELECT u.id, u.username, u.role, u.ref_id, u.display_name, u.phone, u.is_active,
              t.name AS teacher_name, s.name AS student_name
       FROM users u
       LEFT JOIN teachers t ON u.role = 'teacher' AND t.id = u.ref_id
       LEFT JOIN students s ON u.role = 'student' AND s.id = u.ref_id
       ORDER BY u.role, u.username`
    )
    .all() as Record<string, unknown>[];
  const links = db
    .prepare(
      `SELECT pc.id, pc.parent_user_id, pc.student_id, u.username AS parent_username,
              u.display_name AS parent_name, s.name AS student_name
       FROM parent_children pc
       JOIN users u ON u.id = pc.parent_user_id
       JOIN students s ON s.id = pc.student_id
       ORDER BY u.username, s.name`
    )
    .all();
  return json({ ok: true, users, links });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const body = await req.json().catch(() => ({}));
  const db = getDb();

  if (body.action === 'toggle') {
    const row = db.prepare('SELECT id, username FROM users WHERE id = ?').get(body.id) as
      | { id: number; username: string }
      | undefined;
    if (!row) return err('Account not found.', 404);
    if (row.id === auth.id) return err('You cannot disable your own account.', 400);
    db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(body.isActive ? 1 : 0, body.id);
    return json({ ok: true });
  }

  if (body.action === 'reset-password') {
    const pw = String(body.newPassword || '');
    if (pw.length < 6) return err('New password must be at least 6 characters.', 400);
    const row = db.prepare('SELECT id FROM users WHERE id = ?').get(body.id) as { id: number } | undefined;
    if (!row) return err('Account not found.', 404);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pw), body.id);
    return json({ ok: true });
  }

  // Create a new portal login.
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const role = String(body.role || '');
  if (!username) return err('Username is required.', 400);
  if (password.length < 6) return err('Password must be at least 6 characters.', 400);
  if (!['admin', 'teacher', 'student', 'parent'].includes(role)) return err('Please select a valid role.', 400);
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number } | undefined;
  if (exists) return err('That username is already taken.', 409);
  let refId: number | null = null;
  if (role === 'teacher' || role === 'student') {
    refId = Number(body.refId || 0) || null;
    if (!refId) return err('Please select the teacher or student this login belongs to.', 400);
    const table = role === 'teacher' ? 'teachers' : 'students';
    const ref = db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(refId) as { id: number } | undefined;
    if (!ref) return err('The selected person was not found.', 404);
    const dup = db
      .prepare('SELECT id FROM users WHERE role = ? AND ref_id = ?')
      .get(role, refId) as { id: number } | undefined;
    if (dup) return err('This person already has a login.', 409);
  }
  const info = db
    .prepare(
      'INSERT INTO users (username, password_hash, role, ref_id, display_name, phone) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      username,
      hashPassword(password),
      role,
      refId,
      String(body.displayName || username),
      String(body.phone || '')
    );
  return json({ ok: true, id: Number(info.lastInsertRowid) }, 201);
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const id = Number(new URL(req.url).searchParams.get('id') || 0);
  const db = getDb();
  const row = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id) as
    | { id: number; role: string }
    | undefined;
  if (!row) return err('Account not found.', 404);
  if (row.id === auth.id) return err('You cannot delete your own account.', 400);
  if (row.role === 'admin') {
    const admins = (db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1").get() as { c: number }).c;
    if (admins <= 1) return err('You cannot delete the last active administrator.', 400);
  }
  db.prepare('DELETE FROM parent_children WHERE parent_user_id = ?').run(id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return json({ ok: true });
}

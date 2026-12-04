import { getDb } from '@/lib/db';
import { requireAuth, hashPassword, verifyPassword, json, err } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/auth/change-password — verify the current password, then update it. */
export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth instanceof Response) return auth;

  let body: { currentPassword?: string; newPassword?: string };
  try {
    body = await req.json();
  } catch {
    return err('Invalid request.', 400);
  }
  const currentPassword = body.currentPassword || '';
  const newPassword = body.newPassword || '';
  if (!currentPassword || !newPassword) {
    return err('Current password and new password are required.', 400);
  }
  if (newPassword.length < 6) return err('New password must be at least 6 characters.', 400);

  const db = getDb();
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(auth.id) as
    | { password_hash: string }
    | undefined;
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    return err('Current password is incorrect.', 401);
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    hashPassword(newPassword),
    auth.id
  );
  return json({ ok: true });
}

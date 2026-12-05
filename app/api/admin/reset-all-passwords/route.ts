import { getDb } from '@/lib/db';
import { err, hashPassword, json, requireAuth } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/reset-all-passwords — admin-only.
 *
 * Resets the password of EVERY portal account (all roles: admin, teacher,
 * student, parent) to one shared password supplied in the request body.
 * The password is never hardcoded and never logged. Existing sessions are
 * NOT revoked — accounts already signed in stay signed in until their
 * session expires or they log out; the new password applies at the next
 * sign-in.
 */
export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;

  let body: { password?: unknown; confirmPassword?: unknown };
  try {
    body = await req.json();
  } catch {
    return err('Invalid request.', 400);
  }
  const password = String(body.password || '');
  const confirmPassword = String(body.confirmPassword || '');
  if (password.length < 6) return err('Password must be at least 6 characters.', 400);
  if (password !== confirmPassword) return err('Passwords do not match.', 400);

  const db = getDb();
  const result = db.prepare('UPDATE users SET password_hash = ?').run(hashPassword(password)) as {
    changes: number;
  };
  return json({ ok: true, updated: result.changes });
}

import { getDb } from '@/lib/db';
import {
  createSession,
  verifyPassword,
  json,
  err,
  sessionCookieHeader,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/auth/login — verify credentials, create a session, set the cookie. */
export async function POST(req: Request) {
  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return err('Invalid request.', 400);
  }
  const username = (body.username || '').trim();
  const password = body.password || '';
  if (!username || !password) return err('Username and password are required.', 400);

  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
    | {
        id: number;
        username: string;
        password_hash: string;
        role: string;
        ref_id: number | null;
        display_name: string;
        is_active: number;
      }
    | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) {
    return err('Invalid username or password.', 401);
  }
  if (!row.is_active) return err('This account is inactive. Please contact the administrator.', 403);

  const token = createSession(row.id);
  const user = {
    id: row.id,
    username: row.username,
    role: row.role,
    refId: row.ref_id,
    displayName: row.display_name,
  };
  return new Response(JSON.stringify({ ok: true, user }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': sessionCookieHeader(token),
    },
  });
}

export async function GET() {
  return json({ ok: false, error: 'Method not allowed.' }, 405);
}

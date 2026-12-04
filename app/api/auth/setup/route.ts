import { getDb } from '@/lib/db';
import {
  createSession,
  hashPassword,
  json,
  err,
  sessionCookieHeader,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function hasAdmin(): boolean {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'")
    .get() as { c: number };
  return row.c > 0;
}

/** GET /api/auth/setup — reports whether an admin account already exists. */
export async function GET() {
  return json({ ok: true, hasAdmin: hasAdmin() });
}

/** POST /api/auth/setup — create the first administrator account. */
export async function POST(req: Request) {
  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return err('Invalid request.', 400);
  }
  const username = (body.username || '').trim();
  const password = body.password || '';
  if (!username) return err('Username is required.', 400);
  if (password.length < 6) return err('Password must be at least 6 characters.', 400);
  if (hasAdmin()) return err('An administrator account already exists.', 409);

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username) as
    | { id: number }
    | undefined;
  if (existing) return err('That username is already taken.', 409);

  const result = db
    .prepare(
      'INSERT INTO users (username, password_hash, role, ref_id, display_name) VALUES (?, ?, ?, NULL, ?)'
    )
    .run(username, hashPassword(password), 'admin', username);
  const userId = Number(result.lastInsertRowid);
  const token = createSession(userId);
  return new Response(
    JSON.stringify({
      ok: true,
      user: { id: userId, username, role: 'admin', refId: null, displayName: username },
    }),
    {
      status: 201,
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': sessionCookieHeader(token),
      },
    }
  );
}

import { getDb } from '@/lib/db';
import {
  createSession,
  json,
  err,
  sessionCookieHeader,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Portal = 'admin' | 'teacher' | 'student';

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: string;
  ref_id: number | null;
  display_name: string;
  is_active: number;
}

/**
 * TEMPORARY no-password entry — added 2026-12-05 while password login is
 * removed at the owner's request. This creates a REAL session for the chosen
 * identity, so every role-scoped API route and the dashboard work unchanged.
 * To bring password login back: delete this route and restore the
 * username/password form on the login page (POST /api/auth/login is kept
 * intact for that).
 *
 * POST /api/auth/guest-login { portal, username? }
 * - admin: opens the administrator panel (the single admin account).
 * - teacher: opens the teacher panel (the single teacher account).
 * - student: without username returns the people picker (students + parents);
 *   with username opens that person's Student / Parent Panel.
 * When a portal has more than one account and no username is given, the
 * people picker is returned instead of guessing.
 */
export async function POST(req: Request) {
  let body: { portal?: string; username?: string };
  try {
    body = await req.json();
  } catch {
    return err('Invalid request.', 400);
  }
  const portal = body.portal as Portal | undefined;
  const username = (body.username || '').trim();
  if (portal !== 'admin' && portal !== 'teacher' && portal !== 'student') {
    return err('Please choose a portal.', 400);
  }

  const db = getDb();

  if (!username) {
    const roles = portal === 'student' ? ['student', 'parent'] : [portal];
    const placeholders = roles.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT username, display_name, role FROM users WHERE role IN (${placeholders}) AND is_active = 1 ORDER BY display_name`
      )
      .all(...roles) as { username: string; display_name: string; role: string }[];
    if (rows.length === 0) {
      return err('No account exists for this portal yet.', 404);
    }
    if (rows.length > 1) {
      return json({
        ok: true,
        needsPicker: true,
        people: rows.map((r) => ({ username: r.username, displayName: r.display_name, role: r.role })),
      });
    }
    return signIn(rows[0].username);
  }

  return signIn(username, portal);
}

function signIn(username: string, expectedPortal?: Portal) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE username = ? AND is_active = 1').get(username) as
    | UserRow
    | undefined;
  if (!row) return err('That account does not exist.', 404);
  if (expectedPortal === 'admin' && row.role !== 'admin') {
    return err('That account is not an administrator.', 403);
  }
  if (expectedPortal === 'teacher' && row.role !== 'teacher') {
    return err('That account is not a teacher.', 403);
  }
  if (expectedPortal === 'student' && row.role !== 'student' && row.role !== 'parent') {
    return err('That account is not a student or parent.', 403);
  }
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

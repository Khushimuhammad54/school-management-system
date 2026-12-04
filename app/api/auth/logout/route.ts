import { destroySession, json, SESSION_COOKIE, clearSessionCookieHeader } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/auth/logout — destroy the session and clear the cookie. */
export async function POST(req: Request) {
  const cookie = req.headers.get('cookie') || '';
  const token = cookie
    .split(';')
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  if (token) {
    try {
      destroySession(decodeURIComponent(token));
    } catch {
      // Session already gone — logout still succeeds.
    }
  }
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': clearSessionCookieHeader(),
    },
  });
}

export async function GET() {
  return json({ ok: false, error: 'Method not allowed.' }, 405);
}

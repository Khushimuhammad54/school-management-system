import { getSessionUser, json, err } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/auth/me — return the current session user, or 401 when not logged in. */
export async function GET(req: Request) {
  const user = getSessionUser(req);
  if (!user) return err('Your login session has expired — please log in again.', 401);
  return json({ ok: true, user });
}

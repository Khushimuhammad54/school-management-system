import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { getDb } from './db';

export const SESSION_COOKIE = 'sms_session';

export type Role = 'admin' | 'teacher' | 'student' | 'parent';

export interface SessionUser {
  id: number;
  username: string;
  role: Role;
  refId: number | null;
  displayName: string;
}

export function hashPassword(pw: string): string {
  return bcrypt.hashSync(pw, 10);
}

export function verifyPassword(pw: string, hash: string): boolean {
  return bcrypt.compareSync(pw, hash);
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Read the session user from a Request (route handlers). Returns null when not logged in. */
export function getSessionUser(req: Request): SessionUser | null {
  const token = parseCookies(req.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return null;
  return getUserByToken(token);
}

export function getUserByToken(token: string): SessionUser | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.role, u.ref_id, u.display_name, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND u.is_active = 1`
    )
    .get(token) as
    | { id: number; username: string; role: Role; ref_id: number | null; display_name: string; expires_at: string }
    | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    refId: row.ref_id,
    displayName: row.display_name,
  };
}

export function createSession(userId: number): string {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
  return token;
}

export function destroySession(token: string): void {
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function sessionCookieHeader(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}`;
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function err(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status);
}

export function requireAuth(req: Request, roles?: Role[]): SessionUser | Response {
  const user = getSessionUser(req);
  if (!user) return err('Your login session has expired — please log in again.', 401);
  if (roles && !roles.includes(user.role)) return err('You do not have access to this section.', 403);
  return user;
}

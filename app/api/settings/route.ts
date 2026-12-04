import { getDb } from '@/lib/db';
import { requireAuth, json, err } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as
    | { academy_name: string; address: string; phone: string; llm_api_key: string }
    | undefined;
  const settings = row || { academy_name: 'My Academy', address: '', phone: '', llm_api_key: '' };
  // The AI key is only visible to admins.
  return json({
    ok: true,
    settings: {
      academy_name: settings.academy_name,
      address: settings.address,
      phone: settings.phone,
      llm_api_key: auth.role === 'admin' ? settings.llm_api_key : '',
      llm_key_set: !!settings.llm_api_key,
    },
  });
}

export async function PUT(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const body = await req.json().catch(() => null);
  if (!body) return err('Invalid request data.', 400);
  if (body.academy_name !== undefined && (typeof body.academy_name !== 'string' || !body.academy_name.trim())) {
    return err('Academy name is required.', 400);
  }
  const db = getDb();
  const existing = db.prepare('SELECT * FROM settings WHERE id = 1').get() as
    | Record<string, string>
    | undefined;
  const pick = (key: string) =>
    body[key] !== undefined ? String(body[key]) : String(existing?.[key] ?? '');
  db.prepare(
    'UPDATE settings SET academy_name = ?, address = ?, phone = ?, llm_api_key = ? WHERE id = 1'
  ).run(pick('academy_name'), pick('address'), pick('phone'), pick('llm_api_key'));
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as {
    academy_name: string;
    address: string;
    phone: string;
    llm_api_key: string;
  };
  return json({
    ok: true,
    settings: {
      academy_name: row.academy_name,
      address: row.address,
      phone: row.phone,
      llm_api_key: row.llm_api_key,
      llm_key_set: !!row.llm_api_key,
    },
  });
}

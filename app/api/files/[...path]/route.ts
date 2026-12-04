import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOAD_DIR } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

/** Auth-gated file download. Any file stored under the uploads dir may be
 *  served to a logged-in user; stored file names are unguessable and the
 *  route still blocks path traversal. */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const user = getSessionUser(req);
  if (!user) return new NextResponse('Unauthorized', { status: 401 });
  const rel = (await params).path.join('/');
  // Only allow files inside the uploads dir (no traversal).
  const abs = path.resolve(UPLOAD_DIR, rel);
  if (!abs.startsWith(path.resolve(UPLOAD_DIR))) return new NextResponse('Forbidden', { status: 403 });
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return new NextResponse('Not found', { status: 404 });
  const ext = path.extname(abs).toLowerCase();
  const buf = fs.readFileSync(abs);
  return new NextResponse(buf, {
    headers: {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${path.basename(abs)}"`,
      'Content-Length': String(buf.length),
    },
  });
}
